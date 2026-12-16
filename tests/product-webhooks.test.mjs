import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";

async function productFixture({ settingsOverride = {}, payloadOverride = {}, extraSaved = [], queueFails = false, previousInventory = 10, inventory = 10, previousPrice = 20, price = 20, customerId = "42", enabled = true, flow = false, klaviyoKey = "pk_test", tracked = true, email = "a@example.test", metafields = "success", flowSuccess = true, topic = "PRODUCTS_UPDATE", empty = false, settingsMode = "default", lowStockThreshold, live, previousAvailable } = {}) {
  const calls = { klaviyo: [], flow: [], history: [], updates: [], chunks: [], queries: [], alerts: [], stock: [] };
  const item = { id: "item-1", variantId: "22", lastPrice: previousPrice, lastInventoryCount: previousInventory, variantItem: { product_title: "Dress", price: 2000, ...(previousAvailable === undefined ? {} : { available: previousAvailable }) }, wishlist: { customerId } };
  const settings = { priceDropAlerts: true, restockAlerts: true, shopifyFlowEnabled: flow, klaviyoPrivateKey: klaviyoKey, ...(lowStockThreshold ? { lowStockThreshold } : {}), ...settingsOverride };
  calls.deleted = []; calls.extra = []; calls.channel = [];
  let settingsReads = 0;
  const admin = { graphql: async (query, options) => {
    if (query.includes("WishlistVariantStock")) {
      calls.stock.push(options.variables.ids);
      if (live === "throw") throw new Error("Admin API unavailable");
      // Shopify's own answer: availableForSale already covers untracked stock and "keep selling".
      return { json: async () => ({ data: { nodes: options.variables.ids.map(id => ({ id, availableForSale: live?.available ?? (tracked === false || inventory > 0), inventoryItem: { tracked: live?.tracked ?? tracked !== false } })) } }) };
    }
    if (query.includes("WishlistExtraVariants")) { calls.extra.push(options.variables.ids); return { json: async () => ({ data: { nodes: options.variables.ids.map(id => ({ id, title: "Late", price: "10.00", inventoryQuantity: 4, inventoryPolicy: "DENY", inventoryItem: { tracked: true } })) } }) }; }
    if (query.includes("metafieldsDelete")) { calls.deleted.push(...options.variables.metafields); return { json: async () => ({ data: { metafieldsDelete: { userErrors: [] } } }) }; }
    if (query.includes("getCustomer")) {
      if (email === "error") throw new Error("Customer API unavailable");
      return { json: async () => ({ data: { customer: { email } } }) };
    }
    if (metafields === "throw") throw new Error("Metafield API unavailable");
    calls.chunks.push(options.variables.metafields);
    return { json: async () => metafields === "missing" ? { data: {} } : { data: { metafieldsSet: { userErrors: metafields === "error" ? [{ message: "Denied" }] : [] } } } };
  } };
  const api = await load("app/routes/webhooks.products_update.jsx", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { webhook: async () => ({ shop: "a.myshopify.com", topic, admin, payload: { id: 11, title: "Dress", handle: "dress", variants: [{ id: 22, title: "Small", price: String(price), inventory_quantity: inventory, inventory_policy: "deny",
      // "absent" is the 2026-07 payload shape, which no longer carries inventory_management.
      ...(tracked === "absent" ? {} : { inventory_management: tracked ? "shopify" : null }) }], ...payloadOverride } }) } },
    [path.join(root, "app/db.server.js")]: { default: {
      settings: { findUnique: async () => {
        settingsReads++;
        if (settingsMode === "deleted" && settingsReads > 1) return null;
        if (settingsMode === "configured") return new Proxy(settings, { get: (target, key) => key in target ? target[key] : String(key).includes("Url") || String(key).includes("Social") ? "https://example.test" : "Configured" });
        return { ...settings };
      } },
      wishlistItem: { findMany: async input => { if (input.where.productId) return extraSaved.map(variantId => ({ variantId })); calls.queries.push(input); return empty ? [] : [item]; }, update: async input => { calls.updates.push(input); Object.assign(item, input.data); } },
      wishlistEvent: { create: async input => ({ id: "event-1", ...input.data }) },
      notificationHistory: { create: async input => calls.history.push(input.data) },
    } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => enabled },
    [path.join(root, "app/utils/marketing-queue.server.js")]: { productEmailsActive: async () => true, queueBackInStockEmails: async () => { if (queueFails) throw new Error("Database unavailable"); return 0; }, queueWishlistAlertEmails: async (...args) => { calls.alerts.push(args); return 0; } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (_shop, operation) => operation({}) },
    [path.join(root, "app/utils/product-alerts.server.js")]: { queueProductAlerts: async (...args) => { calls.channel.push(args); } },
    [path.join(root, "app/utils/klaviyo.server.js")]: { trackKlaviyoEvent: async (...args) => { calls.klaviyo.push(args); return true; } },
    [path.join(root, "app/utils/flow.server.js")]: { triggerShopifyFlowEvent: async (...args) => { calls.flow.push(args); return flowSuccess; } },
  });
  return { api, calls, item, run: () => api.action({ request: new Request("https://app.test/webhooks/products_update", { method: "POST" }) }) };
}

for (const [name, input, event] of [
  ["price drop", { price: 15 }, "Wishlist Price Drop"],
  ["unchanged price", {}, null],
  ["price increase", { price: 25 }, null],
  ["missing baseline price", { previousPrice: null, price: 15 }, null],
  ["out of stock", { inventory: 0 }, "Wishlist Out of Stock"],
  ["low stock", { inventory: 5 }, "Wishlist Low Stock"],
  ["small restock", { previousInventory: 0, inventory: 2 }, "Wishlist Back in Stock"],
  ["five to six", { previousInventory: 5, inventory: 6 }, null],
  ["untracked inventory", { inventory: 0, tracked: false }, null],
  ["guest wishlist", { customerId: null, inventory: 0 }, null],
  ["unpaid plan", { enabled: false, inventory: 0 }, null],
  ["missing customer email", { email: null, inventory: 0 }, null],
  ["customer API failure", { email: "error", inventory: 0 }, null],
  ["missing inventory baseline", { previousInventory: null, inventory: 0 }, null],
  ["low stock without inventory_management (2026-07 payload)", { inventory: 5, tracked: "absent" }, "Wishlist Low Stock"],
  ["restock without inventory_management (2026-07 payload)", { previousInventory: 0, inventory: 2, tracked: "absent" }, "Wishlist Back in Stock"],
  ["the store's low-stock level: above it", { inventory: 5, lowStockThreshold: 3 }, null],
  ["the store's low-stock level: at it", { inventory: 3, lowStockThreshold: 3 }, "Wishlist Low Stock"],
]) {
  test(`product webhook ${name}`, async () => {
    const f = await productFixture(input);
    assert.equal((await f.run()).status, 200);
    assert.equal(f.calls.klaviyo.length, event ? 1 : 0);
    if (event) {
      assert.equal(f.calls.klaviyo[0][0], "pk_test");
      assert.equal(f.calls.klaviyo[0][2], event);
    }
    assert.equal(f.calls.updates.length, 1);
    assert.equal(f.item.lastInventoryCount, input.inventory ?? 10);
    assert.equal(f.calls.queries[0].where.wishlist.shop, "a.myshopify.com");
    assert.equal(f.item.variantItem.available, input.tracked === false || (input.inventory ?? 10) > 0);
  });
}
test("saved variants take availability and tracking from Shopify, not the payload", async () => {
  // 2026-07 payloads have no inventory_management: an untracked variant at 0 must stay available.
  const untracked = await productFixture({ inventory: 0, tracked: "absent", live: { available: true, tracked: false } });
  await untracked.run();
  assert.equal(untracked.item.variantItem.available, true);
  assert.equal(untracked.calls.klaviyo.length, 0, "no out-of-stock event for untracked stock");
  assert.deepEqual(Array.from(untracked.calls.stock[0]), ["gid://shopify/ProductVariant/22"]);
  // Shopify says it cannot be bought (for example, stock reserved elsewhere): trust Shopify.
  const blocked = await productFixture({ inventory: 4, live: { available: false, tracked: true } });
  await blocked.run();
  assert.equal(blocked.item.variantItem.available, false);
});
test("when Shopify can't be asked, a payload without inventory_management keeps the saved availability", async () => {
  // Sold out before, still 0, and the payload can't say whether stock is tracked: keep "sold out".
  const f = await productFixture({ inventory: 0, tracked: "absent", live: "throw", previousAvailable: false });
  assert.equal((await f.run()).status, 200);
  assert.equal(f.item.variantItem.available, false);
  assert.equal(f.item.lastInventoryCount, 0);
  // Nothing saved before: count what the payload shows.
  const fresh = await productFixture({ inventory: 3, tracked: "absent", live: "throw" });
  await fresh.run();
  assert.equal(fresh.item.variantItem.available, true);
});
test("products nobody saved don't cost a Shopify stock lookup", async () => {
  const f = await productFixture({ empty: true, inventory: 0 });
  await f.run();
  assert.equal(f.calls.stock.length, 0);
});
test("product webhook replay does not repeat a delivered price drop", async () => {
  const f = await productFixture({ price: 15 });
  await f.run();
  await f.run();
  assert.equal(f.calls.klaviyo.length, 1);
});
test("product webhook skips unconfigured Klaviyo and still saves the new baseline", async () => {
  const f = await productFixture({ price: 15, klaviyoKey: null });
  await f.run();
  assert.equal(f.calls.klaviyo.length, 0);
  assert.equal(f.calls.flow.length, 0);
  assert.equal(f.calls.chunks.length, 0);
  assert.equal(f.item.lastPrice, 15);
});
test("product webhook keeps Flow delivery when Klaviyo is unconfigured", async () => {
  const f = await productFixture({ price: 15, flow: true, klaviyoKey: null });
  await f.run();
  assert.equal(f.calls.klaviyo.length, 0);
  assert.equal(f.calls.flow.length, 1);
  assert.equal(f.calls.history[0].status, "sent");
});
test("unrelated product webhook topic does no work", async () => {
  const f = await productFixture({ topic: "PRODUCTS_CREATE" });
  await f.run();
  assert.equal(f.calls.queries.length, 0);
});
for (const [name, input, expected] of [
  ["success", {}, "sent"], ["Flow failure", { flowSuccess: false }, "failed"],
  ["metafield errors", { metafields: "error" }, "failed"], ["missing metafield response", { metafields: "missing" }, "failed"],
  ["metafield transport failure", { metafields: "throw" }, "failed"],
]) {
  test(`notification history ${name}`, async () => {
    const f = await productFixture({ price: 15, flow: true, ...input });
    await f.run();
    assert.equal(f.calls.history[0].status, expected);
    assert.equal(f.calls.history[0].customerId, "42");
    assert.equal(f.calls.history[0].eventId, "event-1");
    assert.ok(f.calls.chunks.every(chunk => chunk.length <= 25));
    if (input.metafields) assert.equal(f.calls.flow.length, 0);
  });
}
test("product updates without saved items send no notifications", async () => {
  const f = await productFixture({ empty: true });
  await f.run();
  assert.equal(f.calls.updates.length, 0);
  assert.equal(f.calls.klaviyo.length, 0);
});
for (const [name, input, handle] of [
  ["restock", { previousInventory: 0, inventory: 2 }, "wishlist-back-in-stock"],
  ["out of stock", { inventory: 0 }, "wishlist-out-of-stock"],
  ["low stock", { inventory: 5 }, "wishlist-low-stock"],
  ["custom branding", { price: 15, settingsMode: "configured" }, "wishlist-price-drop"],
  ["settings deleted during delivery", { price: 15, settingsMode: "deleted" }, "wishlist-price-drop"],
]) {
  test(`Flow stock delivery ${name}`, async () => {
    const f = await productFixture({ flow: true, ...input });
    await f.run();
    assert.equal(f.calls.flow[0][1], handle);
    assert.equal(f.calls.history[0].status, "sent");
    assert.ok(f.calls.chunks.flat().some(field => field.key === "event_id" && field.value === "event-1"));
  });
}

test("product webhook queues the app's price-drop and low-stock emails with the store's settings", async () => {
  const f = await productFixture({ price: 15, lowStockThreshold: 3 });
  await f.run();
  assert.equal(f.calls.alerts.length, 1);
  const [, shop, product, settings] = f.calls.alerts[0];
  assert.equal(shop, "a.myshopify.com");
  assert.equal(product.variants[0].price, "15");
  assert.equal(settings.lowStockThreshold, 3);
  assert.equal(f.calls.updates.length, 1, "the baseline is still saved after queueing");
});

// Regressions found by the full-project test on 2026-12-15.
test("Klaviyo and Flow price drops respect the store's smallest drop", async () => {
  const small = await productFixture({ previousPrice: 100, price: 95, settingsOverride: { priceDropMinPercent: 10 } });
  await small.run(); assert.equal(small.calls.klaviyo.length, 0);
  const big = await productFixture({ previousPrice: 100, price: 90, settingsOverride: { priceDropMinPercent: 10 } });
  await big.run(); assert.equal(big.calls.klaviyo.length, 1);
});

test("a redelivered product update carries the same Klaviyo event ID", async () => {
  const ids = [];
  for (let i = 0; i < 2; i++) { const f = await productFixture({ price: 15, payloadOverride: { updated_at: "2026-12-15T10:00:00Z" } }); await f.run(); ids.push(f.calls.klaviyo[0][4]); }
  assert.ok(ids[0]); assert.equal(ids[0], ids[1]);
});

test("updates that change neither price nor stock write nothing and do not look up the customer", async () => {
  const f = await productFixture({ previousAvailable: true });
  await f.run(); assert.equal(f.calls.updates.length, 0); assert.equal(f.calls.klaviyo.length, 0);
});

test("a product update without variants is accepted", async () => {
  const f = await productFixture({ payloadOverride: { variants: undefined } });
  assert.equal((await f.run()).status, 200);
});

test("saved variants beyond the 100 Shopify includes are still checked", async () => {
  const variants = Array.from({ length: 100 }, (_, index) => ({ id: 1000 + index, title: "V", price: "20", inventory_quantity: 10, inventory_policy: "deny" }));
  const f = await productFixture({ payloadOverride: { variants }, extraSaved: ["1000", "22"] });
  await f.run();
  assert.deepEqual(f.calls.extra.map(ids => Array.from(ids)), [["gid://shopify/ProductVariant/22"]], "only saved variants missing from the webhook are read");
  assert.equal(f.calls.klaviyo.length, 2, "price drop 20 to 10 and low stock 10 to 4");
});

test("if alert emails cannot be queued, Shopify retries and the saved price is untouched", async () => {
  const f = await productFixture({ price: 15, queueFails: true });
  assert.equal((await f.run()).status, 500);
  assert.equal(f.calls.updates.length, 0); assert.equal(f.calls.klaviyo.length, 0);
});

test("SMS and push alerts receive Shopify's live stock answer", async () => {
  const f = await productFixture({ settingsOverride: { recoveryProvider: "twilio", recoveryEnabled: true }, tracked: "absent", live: { available: true, tracked: false } });
  await f.run();
  assert.deepEqual({ ...f.calls.channel[0][3].get("22") }, { available: true, tracked: false });
});

test("a blanked email menu link is removed, and an unusable logo does not stop the email", async () => {
  const f = await productFixture({ price: 15, flow: true, settingsOverride: { headerNav1Label: "Sale", headerNav1Url: "/collections/sale", headerNav2Label: "", headerNav2Url: "", emailLogoUrl: "my logo", emailSocialInstagram: "instagram.com/brand" } });
  await f.run();
  const written = Object.fromEntries(f.calls.chunks.flat().map(field => [field.key, field.value]));
  assert.equal(written.hnav1_l, "Sale"); assert.ok(!("hnav2_l" in written), "no sample label is put back");
  assert.ok(f.calls.deleted.some(field => field.key === "hnav2_l") && f.calls.deleted.some(field => field.key === "hnav2_u"), "the old link is cleared");
  assert.ok(Object.values(written).every(value => value !== "" && value != null), "Shopify refuses blank values");
  assert.equal(written.social_instagram, "https://instagram.com/brand");
  assert.match(written.shop_logo, /^https:\/\//);
  assert.equal(f.calls.flow.length, 1);
});
