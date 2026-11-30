import { randomUUID, randomBytes } from "node:crypto";
import db from "../db.server";
import { withWishlistLock } from "./wishlist-store.server";
import { roadmapForShop } from "./rollout.server";
import { canRole } from "./roles";
import { requireIntegrationAccess } from "./planLimit.server";
import { adOAuthConfig, adAccessToken } from "./ad-oauth.server";
import { validateMetaCampaign, metaCampaignStep, META_CAMPAIGN_STEPS } from "./meta-campaigns.js";
import { metaCampaignApi, verifyMetaCampaignDestination, MetaCampaignError } from "./meta-campaign-api.server.js";

const manager = context => { if (!canRole(context.access?.role || "legacy", "marketing.manage")) throw new Response("Marketing access required", { status: 403 }); };
const validId = value => typeof value === "string" && /^[1-9]\d{0,31}$/.test(value);
function connectionReady(connection, config) {
  return connection && !connection.eraseRequestedAt && connection.authMode === "meta_oauth" && config && connection.apiVersion === config.apiVersion;
}
export async function createMetaCampaignDraft(context, form, now = new Date()) {
  manager(context);
  if (!roadmapForShop(context.session.shop)) throw new Response("Campaigns are disabled for this store.", { status: 404 });
  const shop = context.session.shop, config = validateMetaCampaign(form, now), operator = adOAuthConfig("meta");
  await requireIntegrationAccess(shop);
  return withWishlistLock(shop, async tx => {
    const connection = await tx.adConnection.findUnique({ where: { shop_provider: { shop, provider: "meta" } } });
    if (!connectionReady(connection, operator)) throw new Response("Connect Meta through provider sign-in before creating an ad draft.", { status: 409 });
    if (await tx.adCampaignDraft.count({ where: { shop } }) >= 100) throw new Response("Maximum 100 ad drafts per store.", { status: 409 });
    const tracking = await tx.campaign.create({ data: { shop, name: config.name, provider: "meta", linkToken: randomBytes(24).toString("hex") } });
    const row = await tx.adCampaignDraft.create({ data: { shop, provider: "meta", accountId: connection.accountId, audienceId: connection.audienceId, apiVersion: connection.apiVersion, operationKey: randomUUID(), trackingCampaignId: tracking.id, linkUrl: `https://${shop}/pages/wishlist?wg_campaign=${tracking.linkToken}`, config, remote: {} } });
    await tx.auditEntry.create({ data: { shop, actor: context.access?.staffId || "shop-admin", action: "ad_draft_created", target: "ad-campaigns", details: { id: row.id, provider: "meta" } } });
    return row;
  });
}

async function claimDraft(shop, id, now) {
  const claimed = await withWishlistLock(shop, async tx => {
    const row = await tx.adCampaignDraft.findFirst({ where: { shop, id } });
    if (!row) throw new Response("Ad draft not found", { status: 404 });
    if (row.status === "publishing" && (!row.lockedUntil || new Date(row.lockedUntil) <= now)) {
      const uncertain = Boolean(row.pendingStep);
      await tx.adCampaignDraft.update({ where: { id: row.id }, data: { status: uncertain ? "uncertain" : "partial", lockedUntil: null, lockToken: null, message: uncertain ? "A worker stopped during publication. Verify the pending step in Meta before retrying." : "Publication stopped before a provider write. Retry when ready." } });
      return { interrupted: true };
    }
    if (!["draft", "partial", "rejected"].includes(row.status)) throw new Response("This draft is busy, already published, or needs reconciliation.", { status: 409 });
    if (new Date(row.config.startAt).getTime() < now.getTime() + 600000) throw new Response("The planned start is too close or in the past. Create a fresh draft with a future schedule.", { status: 409 });
    return tx.adCampaignDraft.update({ where: { id: row.id }, data: { status: "publishing", lockToken: randomUUID(), lockedUntil: new Date(now.getTime() + 120000), message: null } });
  });
  if (claimed.interrupted) throw new Response("Previous publication stopped. Refresh the page to review its outcome.", { status: 409 });
  return claimed;
}

async function savePublication(row, values) {
  const saved = await db.adCampaignDraft.updateMany({ where: { id: row.id, shop: row.shop, status: "publishing", lockToken: row.lockToken, lockedUntil: { gt: new Date() } }, data: values });
  if (saved.count !== 1) throw new MetaCampaignError(true);
  return { ...row, ...values };
}

// All created delivery objects are PAUSED. No activation or charge is authorized
// by this method. Unknown write results require an explicit verified attachment.
export async function publishMetaCampaignDraft(context, id, now = new Date(), transport) {
  manager(context);
  const shop = context.session.shop;
  if (!roadmapForShop(shop)) throw new Response("Campaigns are disabled for this store.", { status: 404 });
  await requireIntegrationAccess(shop);
  let row = await claimDraft(shop, id, now);
  try {
    const connection = await db.adConnection.findUnique({ where: { shop_provider: { shop, provider: "meta" } } }), config = adOAuthConfig("meta");
    if (!connectionReady(connection, config) || row.accountId !== connection.accountId || row.audienceId !== connection.audienceId || row.apiVersion !== connection.apiVersion) throw new MetaCampaignError();
    const api = metaCampaignApi(config, await adAccessToken(connection, now), transport);
    for (const step of META_CAMPAIGN_STEPS) {
      if (row.remote[step]) continue;
      const current = await db.adConnection.findUnique({ where: { shop_provider: { shop, provider: "meta" } } });
      if (!connectionReady(current, config) || current.tokenEncrypted !== connection.tokenEncrypted || current.accountId !== row.accountId || current.audienceId !== row.audienceId) throw new MetaCampaignError();
      await verifyMetaCampaignDestination(api, row);
      const operation = metaCampaignStep(row, step);
      row = await savePublication(row, { pendingStep: step });
      const result = await api(`act_${row.accountId}/${operation.edge}`, operation.body, true);
      if (!validId(result?.id)) throw new MetaCampaignError(true);
      // If this local commit fails, pendingStep persists and publication is
      // uncertain. A subsequent request never blindly repeats the provider write.
      row = await savePublication(row, { remote: { ...row.remote, [step]: result.id }, pendingStep: null });
    }
    await verifyMetaCampaignDestination(api, row);
    const adset = await api(row.remote.adset, { fields: "id,account_id,campaign_id,status" });
    const ad = await api(row.remote.ad, { fields: "id,account_id,adset_id,status,creative{id}" });
    if (String(adset.id) !== row.remote.adset || String(adset.account_id) !== row.accountId || String(adset.campaign_id) !== row.remote.campaign || adset.status !== "PAUSED" || String(ad.id) !== row.remote.ad || String(ad.account_id) !== row.accountId || String(ad.adset_id) !== row.remote.adset || ad.status !== "PAUSED" || String(ad.creative?.id) !== row.remote.creative) throw new MetaCampaignError();
    await withWishlistLock(shop, async tx => {
      const saved = await tx.adCampaignDraft.updateMany({ where: { id: row.id, shop, status: "publishing", lockToken: row.lockToken, lockedUntil: { gt: new Date() } }, data: { status: "paused", lockToken: null, lockedUntil: null, message: "Campaign, ad set and ad were created paused. No ad delivery was activated." } });
      if (saved.count !== 1) throw new MetaCampaignError(true);
      await tx.auditEntry.create({ data: { shop, actor: context.access?.staffId || "shop-admin", action: "meta_ad_published_paused", target: "ad-campaigns", details: { id } } });
    });
    return { success: true };
  } catch (error) {
    const uncertain = row.pendingStep && (!(error instanceof MetaCampaignError) || error.uncertain);
    const message = error instanceof MetaCampaignError ? error.message : "Publication could not be saved. Check the pending step in Meta before retrying.";
    await db.adCampaignDraft.updateMany({ where: { id: row.id, shop, lockToken: row.lockToken }, data: { status: uncertain ? "uncertain" : "rejected", message, lockedUntil: null, lockToken: null, ...(!uncertain ? { pendingStep: null } : {}) } });
    return { error: message };
  }
}

export async function reconcileMetaCampaignDraft(context, id, remoteId, now = new Date(), transport) {
  manager(context);
  if (!validId(remoteId)) throw new Response("Enter the exact Meta object ID for the pending step.", { status: 400 });
  const shop = context.session.shop;
  const row = await db.adCampaignDraft.findFirst({ where: { shop, id, status: "uncertain" } });
  if (!row || !META_CAMPAIGN_STEPS.includes(row.pendingStep)) throw new Response("No uncertain publication to reconcile.", { status: 409 });
  const connection = await db.adConnection.findUnique({ where: { shop_provider: { shop, provider: "meta" } } }), config = adOAuthConfig("meta");
  if (!connectionReady(connection, config) || connection.accountId !== row.accountId || connection.apiVersion !== row.apiVersion) throw new Response("Reconnect the original Meta account/version.", { status: 409 });
  const api = metaCampaignApi(config, await adAccessToken(connection, now), transport);
  const step = row.pendingStep, fields = "id,name,account_id" + (step === "adset" ? ",campaign_id,status" : step === "ad" ? ",adset_id,status" : step === "campaign" ? ",status" : "");
  const result = await api(remoteId, { fields });
  if (String(result.id) !== remoteId || String(result.account_id) !== row.accountId || result.name !== `${row.config.name} [wg:${row.operationKey}]` || step !== "creative" && result.status !== "PAUSED" || step === "adset" && String(result.campaign_id) !== row.remote.campaign || step === "ad" && String(result.adset_id) !== row.remote.adset) throw new Response("This Meta object does not match the pending paused publication.", { status: 409 });
  const updated = await db.adCampaignDraft.updateMany({ where: { shop, id, status: "uncertain", pendingStep: step }, data: { remote: { ...row.remote, [step]: remoteId }, pendingStep: null, status: "partial", message: "Verified object attached. Continue publishing the remaining paused steps." } });
  if (updated.count !== 1) throw new Response("Draft changed during reconciliation.", { status: 409 });
  return { success: true };
}
