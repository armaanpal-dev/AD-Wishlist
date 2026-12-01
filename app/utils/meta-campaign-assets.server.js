import { Buffer } from "node:buffer";
import db from "../db.server";
import { canRole } from "./roles";
import { roadmapForShop } from "./rollout.server";
import { requireIntegrationAccess } from "./planLimit.server";
import { adOAuthConfig, adAccessToken } from "./ad-oauth.server";
import { metaCampaignApi, MetaCampaignError } from "./meta-campaign-api.server.js";

export const META_IMAGE_BYTES = 4 * 1024 * 1024;
const FORM_BYTES = META_IMAGE_BYTES + 64 * 1024;
const hashValid = value => typeof value === "string" && /^[a-f0-9]{32}$/i.test(value);

// Bound the streamed body before multipart parsing, including absent/false length headers.
export async function readMetaCampaignForm(request) {
  if (Number(request.headers.get("content-length")) > FORM_BYTES) throw new Response("Campaign form is too large. Images must be at most 4 MiB.", { status: 413 });
  const reader = request.body?.getReader(), chunks = [];
  let size = 0;
  if (reader) try {
    let part;
    while (!(part = await reader.read()).done) {
      const { value } = part;
      size += value.byteLength;
      if (size > FORM_BYTES) { await reader.cancel(); throw new Response("Campaign form is too large. Images must be at most 4 MiB.", { status: 413 }); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  try { return await new Response(Buffer.concat(chunks), { headers: { "Content-Type": request.headers.get("content-type") || "" } }).formData(); }
  catch { throw new Response("Send a valid campaign form.", { status: 400 }); }
}

async function assetAccess(context, form, now, transport) {
  if (!canRole(context.access?.role || "legacy", "marketing.manage")) throw new Response("Marketing access required", { status: 403 });
  const shop = context.session.shop;
  if (!roadmapForShop(shop)) throw new Response("Campaigns are disabled for this store.", { status: 404 });
  await requireIntegrationAccess(shop);
  const config = adOAuthConfig("meta");
  const connection = await db.adConnection.findUnique({ where: { shop_provider: { shop, provider: "meta" } } });
  if (!config || !connection || connection.eraseRequestedAt || connection.authMode !== "meta_oauth" || connection.apiVersion !== config.apiVersion || !/^[1-9]\d{0,31}$/.test(connection.accountId) || form.get("accountId") !== connection.accountId) throw new Response("The Meta account changed or is unavailable. Refresh and reconnect if needed.", { status: 409 });
  const api = metaCampaignApi(config, await adAccessToken(connection, now), transport);
  const account = await api(`act_${connection.accountId}`, { fields: "account_id,account_status" });
  if (String(account.account_id) !== connection.accountId || account.account_status !== 1) throw new MetaCampaignError();
  return { api, shop, connection };
}

export async function listMetaCampaignImages(context, form, now = new Date(), transport) {
  const after = String(form.get("after") || "");
  if (after.length > 2048 || /[^A-Za-z0-9_=-]/.test(after)) throw new Response("Invalid image-library page. Load the library again.", { status: 400 });
  const { api, connection } = await assetAccess(context, form, now, transport);
  const result = await api(`act_${connection.accountId}/adimages`, { fields: "hash,name", limit: 50, ...(after ? { after } : {}) });
  if (!Array.isArray(result?.data) || result.data.length > 50 || result.data.some(image => !hashValid(image?.hash))) throw new MetaCampaignError();
  const cursor = result.paging?.next ? result.paging?.cursors?.after : null;
  if (cursor != null && (typeof cursor !== "string" || !cursor || cursor.length > 2048 || /[^A-Za-z0-9_=-]/.test(cursor))) throw new MetaCampaignError();
  return { assets: { accountId: connection.accountId, images: result.data.map(image => ({ hash: image.hash.toLowerCase(), name: typeof image.name === "string" ? image.name.slice(0, 160) : "Untitled image" })), after: cursor || null } };
}

export async function uploadMetaCampaignImage(context, form, now = new Date(), transport) {
  if (form.get("confirmImageRights") !== "on") throw new Response("Confirm you have permission to upload this image to Meta.", { status: 400 });
  const file = form.get("image");
  if (!file || typeof file.arrayBuffer !== "function" || !["image/png", "image/jpeg"].includes(file.type) || !Number.isSafeInteger(file.size) || file.size < 12 || file.size > META_IMAGE_BYTES) throw new Response("Choose a PNG or JPEG image of at most 4 MiB.", { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (bytes.length !== file.size || !(file.type === "image/png" ? png : jpeg)) throw new Response("The file content does not match its PNG or JPEG type.", { status: 400 });
  const { api, shop, connection } = await assetAccess(context, form, now, transport);
  let result;
  try { result = await api(`act_${connection.accountId}/adimages`, { bytes: bytes.toString("base64") }, true); }
  catch (error) {
    if (error instanceof MetaCampaignError && error.uncertain) throw new Response("Meta may have received this image. Load the account library before retrying the upload.", { status: 409 });
    throw error;
  }
  const images = result?.images && typeof result.images === "object" ? Object.values(result.images) : [];
  if (images.length !== 1 || !hashValid(images[0]?.hash)) throw new Response("Meta may have received this image. Load the account library before retrying the upload.", { status: 409 });
  const hash = images[0].hash.toLowerCase();
  // Store only the asset identifier. Original filename, bytes and provider URLs are not retained.
  try { await db.auditEntry.create({ data: { shop, actor: context.access?.staffId || "shop-admin", action: "meta_image_uploaded", target: "ad-campaigns", details: { accountId: connection.accountId, hash } } }); }
  catch { throw new Response("The image was uploaded but its local receipt could not be saved. Load the account library before uploading again.", { status: 409 }); }
  return { uploadedImage: { accountId: connection.accountId, hash }, assetMessage: "Image uploaded to the Meta account. It is selected for the next draft; no campaign was created or activated." };
}
