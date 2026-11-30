import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { load, root } from "./helpers/modules.mjs";
const token = "a".repeat(48), proof = "b".repeat(48), sessionId = "guest_12345678901234567890";
test("storefront campaign capture respects both privacy purposes, owner identity, expiry and revocation", async () => {
  let consent = false; const calls = [], listeners = {}, storage = new Map([["wishlist_session_id", sessionId]]);
  const window = { Shopify: { customerPrivacy: { analyticsProcessingAllowed: () => consent, marketingAllowed: () => consent } } };
  const localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
  const touch = { token: proof, wishlistId: "owner1", expiresAt: new Date(Date.now() + 86400000).toISOString() };
  vm.runInNewContext(await readFile(path.join(root, "extensions/theme-extension/assets/campaign.js"), "utf8"), {
    window, localStorage, URL, AbortSignal, location: { href: `https://a.myshopify.com/pages/wishlist?wg_campaign=${token}` },
    document: { addEventListener: (name, listener) => { listeners[name] = listener; } }, setTimeout,
    fetch: async (_url, options) => { calls.push(JSON.parse(options.body)); return { ok: true, json: async () => touch }; },
  });
  assert.equal(await window.wishlistCampaignToken("owner1"), ""); assert.equal(calls.length, 0);
  consent = true; listeners.visitorConsentCollected();
  assert.equal(await window.wishlistCampaignToken("owner1"), proof); assert.equal(calls[0].analyticsConsent, true); assert.equal(calls[0].marketingConsent, true);
  assert.equal(await window.wishlistCampaignToken("other-owner"), "");
  storage.set("wg_campaign_touch", JSON.stringify({ ...touch, expiresAt: "2000-01-01" })); assert.equal(await window.wishlistCampaignToken("owner1"), "");
  storage.set("wg_campaign_touch", JSON.stringify(touch)); consent = false; listeners.visitorConsentCollected();
  assert.equal(await window.wishlistCampaignToken("owner1"), ""); assert.equal(calls.at(-1).intent, "revoke"); assert.equal(calls.at(-1).token, proof); assert.equal(storage.has("wg_campaign_touch"), false);
});

test("campaign API derives owner/shop from signed context and scopes revocation to that owner", async () => {
  const writes = []; let merges = 0;
  const tx = { campaign: { findFirst: async query => { assert.equal(query.where.shop, "a.myshopify.com"); return { id: "campaign1" }; } }, campaignTouch: { updateMany: async query => writes.push(query) } };
  const api = await load("app/routes/api.campaign.jsx", {
    "react-router": { data: (data, options) => ({ data, ...options }) },
    [path.join(root, "app/utils/storefront.server.js")]: { authenticateStorefront: async () => ({ shop: "a.myshopify.com", customerId: "42" }), privateHeaders: { "Cache-Control": "private, no-store" } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (shop, callback) => { assert.equal(shop, "a.myshopify.com"); return callback(tx); }, findOrMergeWishlist: async (_tx, shop, customer) => { merges++; assert.equal(shop, "a.myshopify.com"); assert.equal(customer, "42"); return { id: "verified-owner" }; } },
    [path.join(root, "app/utils/campaigns.server.js")]: { recordCampaignTouch: async (_tx, shop, owner) => { assert.equal(shop, "a.myshopify.com"); assert.equal(owner.id, "verified-owner"); return { token: proof, expiresAt: new Date(), wishlistId: owner.id }; } },
  });
  const run = body => api.action({ request: new Request("https://app.test/api/campaign?shop=spoof.myshopify.com&customerId=999", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  for (const body of [{ linkToken: token, sessionId }, { linkToken: "bad", sessionId, analyticsConsent: true, marketingConsent: true }]) assert.equal((await run(body)).status, 400);
  assert.equal(merges, 0);
  const result = await run({ linkToken: token, sessionId, customerId: "999", analyticsConsent: true, marketingConsent: true });
  assert.equal(result.data.wishlistId, "verified-owner"); assert.equal(result.headers["Cache-Control"], "private, no-store");
  await run({ intent: "revoke", token: proof, sessionId, wishlistId: "spoof-owner" });
  assert.equal(writes[0].where.wishlistId, "verified-owner"); assert.equal(writes[0].where.campaign.shop, "a.myshopify.com"); assert.ok(Number.isFinite(writes[0].data.revokedAt.getTime()));
});
