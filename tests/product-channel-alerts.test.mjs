import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { load, root } from "./helpers/modules.mjs";

const shop = "a.myshopify.com", now = new Date("2026-10-27T12:00:00Z");
async function fixture(mode = "accepted", provider = "twilio") {
  const settings = { recoveryEnabled: true, recoveryProvider: provider, priceDropAlerts: true, restockAlerts: true };
  const item = { id: "i1", variantId: "22", lastPrice: 20, lastInventoryCount: 0, createdAt: new Date("2026-10-20"), variantItem: {}, wishlist: { id: "w1", customerId: "42" } };
  const job = { id: "a1", itemId: "i1", kind: "price_drop", oldPrice: 20, newPrice: 15, attempts: 0, expiresAt: new Date("2026-10-28") };
  const calls = { writes: [], sends: [], creates: [], reserved: 0 };
  const db = { settings: { findUnique: async () => settings }, wishlistItem: { findMany: async query => { assert.equal(query.where.wishlist.shop, shop); assert.equal(query.take, 100); return [item]; }, update: async query => Object.assign(item, query.data), findFirst: async () => mode === "removed" ? null : item },
    analytics: { findFirst: async () => mode === "purchased" ? { id: "purchase" } : null },
    productAlertJob: { createMany: async query => { calls.creates.push(...query.data); return { count: query.data.length }; }, findMany: async () => [{ ...job }], updateMany: async query => ({ count: mode === "lease lost" && query.where.id ? 0 : 1 }), update: async query => calls.writes.push(query.data) } };
  const api = await load("app/utils/product-alerts.server.js", {
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async () => ({ admin: { graphql: async (_query, options) => { assert.equal(options.variables.sms, provider === "twilio"); if (mode === "lookup outage") throw new Error("Lookup outage"); return { json: async () => ({ data: { productVariant: { id: "gid://shopify/ProductVariant/22", price: mode === "price recovered" ? "25" : "15", inventoryQuantity: 2, inventoryItem: { tracked: true }, product: { status: "ACTIVE" } }, customer: { phone: "+15005550009", smsMarketingConsent: { marketingState: mode === "unsubscribed" ? "UNSUBSCRIBED" : "SUBSCRIBED" } } } }) }; } } }) } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (tenant, operation) => { assert.equal(tenant, shop); return operation(db); } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/channel-dispatch.server.js")]: { reserveChannelDispatch: async () => { calls.reserved++; return mode !== "cap"; } },
    [path.join(root, "app/utils/sms.server.js")]: { smsConfigured: () => true, validSmsPhone: () => true, recoverySms: (_shop, actual) => { assert.equal(actual.notificationKind, "price_drop"); return "fixture"; }, sendRecoverySms: async () => { calls.sends.push(1); return mode === "provider failure" ? "failed" : "accepted"; } },
    [path.join(root, "app/utils/push.server.js")]: { pushKeys: () => ({ publicKey: "fixture" }), deliverPush: async (_db, tenant, customerId, actual) => { assert.equal(tenant, shop); assert.equal(customerId, "42"); assert.equal(actual.notificationKind, "price_drop"); calls.sends.push(1); return "accepted"; } },
  });
  return { api, calls, item, job, settings };
}
test("product alerts queue once per source timestamp, ignore old payloads and update variant metadata atomically", async () => {
  const f = await fixture();
  const product = { id: "11", handle: "dress", updated_at: "2026-10-27T11:00:00Z", variants: [{ id: "22", price: "15", inventory_quantity: 2, inventory_management: "shopify" }] };
  assert.equal((await f.api.queueProductAlerts(shop, product, now)).queued, 2);
  assert.deepEqual(f.calls.creates.map(row => row.kind), ["price_drop", "back_in_stock"]); assert.ok(f.calls.creates.every(row => row.shop === shop));
  assert.equal((await f.api.queueProductAlerts(shop, product, now)).queued, 0);
  await f.api.queueProductAlerts(shop, { ...product, updated_at: "2026-10-26T11:00:00Z", variants: [{ ...product.variants[0], price: "30" }] }, now);
  assert.equal(f.item.lastPrice, 15);
  assert.equal((await f.api.queueProductAlerts(shop, { ...product, updated_at: "invalid" }, now)).invalidSource, true);
});
for (const mode of ["accepted", "removed", "purchased", "price recovered", "unsubscribed", "cap", "provider failure", "lookup outage", "lease lost"]) test(`SMS product alert suppression/delivery: ${mode}`, async () => {
  const f = await fixture(mode); const result = await f.api.runProductAlerts(shop, now);
  assert.equal(f.calls.sends.length, ["accepted", "provider failure"].includes(mode) ? 1 : 0);
  if (mode === "lease lost") assert.equal(f.calls.writes.length, 0);
  else assert.equal(f.calls.writes.at(-1).status, mode === "accepted" ? "sent" : mode === "provider failure" ? "failed" : mode === "lookup outage" ? "pending" : "skipped");
  if (mode === "accepted") assert.equal(result.sent, 1);
});
test("push price alerts use browser subscriptions without email permission", async () => {
  const f = await fixture("accepted", "push"); await f.api.runProductAlerts(shop, now); assert.equal(f.calls.sends.length, 1);
  assert.equal(f.api.currentAlertValid({ kind: "back_in_stock" }, { inventoryQuantity: 2, inventoryItem: { tracked: true }, product: { status: "ACTIVE" } }), true);
  assert.equal(f.api.currentAlertValid({ kind: "low_stock" }, { inventoryQuantity: 8, inventoryItem: { tracked: true }, product: { status: "ACTIVE" } }), false);
  assert.equal(f.api.currentAlertValid({ kind: "back_in_stock" }, { inventoryQuantity: 2, inventoryItem: { tracked: false }, product: { status: "ACTIVE" } }), false);
});


// Regressions found by the full-project test on 2026-12-15.
test("SMS and push alerts follow the store's thresholds and the current webhook shape", async () => {
  const f = await fixture();
  const item = { lastPrice: 100, lastInventoryCount: 20 };
  const settings = { priceDropAlerts: true, restockAlerts: true, priceDropMinPercent: 10, lowStockThreshold: 3 };
  // 2026-07 payloads have no inventory_management field.
  const kinds = (price, quantity, more = {}, live) => Array.from(f.api.alertKinds(item, { id: "22", price: String(price), inventory_quantity: quantity, inventory_policy: "deny", ...more }, settings, live));
  assert.deepEqual(kinds(95, 20), [], "5% is below the store's smallest drop");
  assert.deepEqual(kinds(90, 20), ["price_drop"]);
  assert.deepEqual(kinds(100, 5), [], "above the store's low-stock level");
  assert.deepEqual(kinds(100, 3), ["low_stock"]);
  assert.deepEqual(kinds(100, 3, { inventory_management: null }), []);
  assert.deepEqual(kinds(100, 3, {}, { tracked: false, available: true }), [], "Shopify says the stock is not tracked");
  const variant = { inventoryQuantity: 5, inventoryItem: { tracked: true }, product: { status: "ACTIVE" } };
  assert.equal(f.api.currentAlertValid({ kind: "low_stock" }, variant, 10), true);
  assert.equal(f.api.currentAlertValid({ kind: "low_stock" }, variant, 3), false);
});
