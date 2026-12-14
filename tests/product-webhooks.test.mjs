import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";

async function productFixture({ previousInventory = 10, inventory = 10, previousPrice = 20, price = 20, customerId = "42", enabled = true, flow = false, klaviyoKey = "pk_test", tracked = true, email = "a@example.test", metafields = "success", flowSuccess = true, topic = "PRODUCTS_UPDATE", empty = false, settingsMode = "default", lowStockThreshold, live, previousAvailable } = {}) {
  const calls = { klaviyo: [], flow: [], history: [], updates: [], chunks: [], queries: [], alerts: [], stock: [] };
  const item = { id: "item-1", variantId: "22", lastPrice: previousPrice, lastInventoryCount: previousInventory, variantItem: { product_title: "Dress", price: 2000, ...(previousAvailable === undefined ? {} : { available: previousAvailable }) }, wishlist: { customerId } };
  const settings = { priceDropAlerts: true, restockAlerts: true, shopifyFlowEnabled: flow, klaviyoPrivateKey: klaviyoKey, ...(lowStockThreshold ? { lowStockThreshold } : {}) };
  let settingsReads = 0;
  const admin = { graphql: async (query, options) => {
    if (query.includes("WishlistVariantStock")) {
      calls.stock.push(options.variables.ids);
      if (live === "throw") throw new Error("Admin API unavailable");
      // Shopify's own answer: availableForSale already covers untracked stock and "keep selling".
      return { json: async () => ({ data: { nodes: options.variables.ids.map(id => ({ id, availableForSale: live?.available ?? (tracked === false || inventory > 0), inventoryItem: { tracked: live?.tracked ?? tracked !== false } })) } }) };
    }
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
      ...(tracked === "absent" ? {} : { inventory_management: tracked ? "shopify" : null }) }] } }) } },
    [path.join(root, "app/db.server.js")]: { default: {
      settings: { findUnique: async () => {
        settingsReads++;
        if (settingsMode === "deleted" && settingsReads > 1) return null;
        if (settingsMode === "configured") return new Proxy(settings, { get: (target, key) => key in target ? target[key] : String(key).includes("Url") || String(key).includes("Social") ? "https://example.test" : "Configured" });
        return { ...settings };
      } },
      wishlistItem: { findMany: async input => { calls.queries.push(input); return empty ? [] : [item]; }, update: async input => { calls.updates.push(input); Object.assign(item, input.data); } },
      wishlistEvent: { create: async input => ({ id: "event-1", ...input.data }) },
      notificationHistory: { create: async input => calls.history.push(input.data) },
    } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => enabled },
    [path.join(root, "app/utils/marketing-queue.server.js")]: { queueBackInStockEmails: async () => 0, queueWishlistAlertEmails: async (...args) => { calls.alerts.push(args); return 0; } },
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
