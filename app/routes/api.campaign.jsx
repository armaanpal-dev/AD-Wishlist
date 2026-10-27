import { data } from "react-router";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { withWishlistLock, findOrMergeWishlist } from "../utils/wishlist-store.server";
import { recordCampaignTouch } from "../utils/campaigns.server";
export async function action({ request }) {
  const { shop, customerId } = await authenticateStorefront(request);
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) return new Response("JSON required", { status: 415 });
  let body; try { body = await request.json(); } catch { return new Response("Invalid JSON", { status: 400 }); }
  if (body?.intent === "revoke") {
    if (!/^[a-f0-9]{48}$/.test(body.token || "") || !/^[\w-]{20,128}$/.test(body.sessionId || "")) return new Response("Invalid revocation", { status: 400 });
    await withWishlistLock(shop, async tx => {
      const owner = await findOrMergeWishlist(tx, shop, customerId, body.sessionId);
      if (owner) await tx.campaignTouch.updateMany({ where: { token: body.token, wishlistId: owner.id, campaign: { shop }, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    return data({ success: true }, { headers: privateHeaders });
  }
  if (!/^[a-f0-9]{48}$/.test(body?.linkToken || "") || !/^[\w-]{20,128}$/.test(body?.sessionId || "") || body?.analyticsConsent !== true || body?.marketingConsent !== true) return new Response("Invalid campaign visit or missing consent", { status: 400 });
  const touch = await withWishlistLock(shop, async tx => {
    // Validate the public campaign before allocating an owner for an arbitrary token.
    if (!await tx.campaign.findFirst({ where: { shop, linkToken: body.linkToken, active: true }, select: { id: true } })) throw new Response("Campaign unavailable", { status: 404 });
    const owner = await findOrMergeWishlist(tx, shop, customerId, body.sessionId, true);
    return recordCampaignTouch(tx, shop, owner, body.linkToken);
  });
  return data({ token: touch.token, expiresAt: touch.expiresAt, wishlistId: touch.wishlistId }, { headers: privateHeaders });
}
