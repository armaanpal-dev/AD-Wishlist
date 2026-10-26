import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fixture, load, root } from "./helpers/modules.mjs";

const dbPath = path.join(root, "app/db.server.js");
const shopifyPath = path.join(root, "app/shopify.server.js");
for (const mode of ["paid add", "paid cart", "no email", "email failure", "metafield failure", "klaviyo outage", "flow outage"]) {
  test(`wishlist tracking ${mode}`, async () => {
    const f = fixture();
    const calls = { klaviyo: [], flow: [] };
    f.db.plan.findUnique = async () => ({ planName: "Starter Monthly", status: "ACTIVE" });
    f.db.settings.findUnique = async () => ({ klaviyoPrivateKey: "pk_private", klaviyoPublicId: "public", shopifyFlowEnabled: true });
    const original = f.admin.graphql;
    f.admin.graphql = async (...args) => {
      if (args[0].includes("getCustomer")) {
        if (mode === "email failure") throw new Error("Shopify offline");
        return { json: async () => ({ data: { customer: { email: mode === "no email" ? null : "a@example.test" } } }) };
      }
      if (mode === "metafield failure" && args[0].includes("metafieldsSet")) throw new Error("Metafields offline");
      return original(...args);
    };
    for (const channel of ["klaviyo", "flow"]) {
      f.mocks[path.join(root, `app/utils/${channel}.server.js`)] = { [channel === "flow" ? "triggerShopifyFlowEvent" : "trackKlaviyoEvent"]: async (...args) => {
        calls[channel].push(args);
        if (mode === `${channel} outage`) throw new Error("service outage");
        return true;
      } };
    }
    const api = await load("app/routes/api.wishlist.jsx", f.mocks);
    const added = await api.action({ request: f.request({}) });
    assert.equal(added.data.success, true);
    if (mode === "paid cart") await api.action({ request: f.request({ status: "cart_add" }) });
    const hasEmail = !["no email", "email failure"].includes(mode);
    assert.equal(calls.klaviyo.length, hasEmail ? mode === "paid cart" ? 2 : 1 : 0);
    assert.equal(calls.flow.length, calls.klaviyo.length);
    if (hasEmail) {
      assert.equal(calls.klaviyo[0][0], "pk_private");
      assert.equal(calls.flow[0][2].customer_id, 42);
      assert.equal(calls.flow[0][2].product_id, 11);
      if (mode === "paid cart") assert.equal(calls.flow[1][1], "wishlist-item-to-cart");
    }
    assert.equal(f.state.items.length, 1);
  });
}

for (const mode of ["purchase", "replay", "wrong shop wishlist", "unmarked item", "uninstalled", "write failure"]) {
  test(`order webhook ${mode}`, async () => {
    const records = [];
    const tx = { analytics: {
      findFirst: async ({ where }) => records.find(row => row.orderId === where.orderId && row.variantId === where.variantId) || null,
      create: async ({ data }) => { if (mode === "write failure") throw new Error("DB unavailable"); records.push(data); },
    } };
    const properties = mode === "unmarked item" ? [] : [{ name: "_eventType", value: "PURCHASE" }, { name: "_wishlistId", value: "claimed" }];
    const api = await load("app/routes/webhooks.order_create.jsx", {
      [shopifyPath]: { authenticate: { webhook: async () => ({ shop: "a.myshopify.com", topic: "ORDERS_CREATE", session: mode === "uninstalled" ? null : {}, payload: { id: 123, line_items: [{ product_id: 11, variant_id: 22, properties }] } }) } },
      [dbPath]: { default: { wishlist: { findFirst: async ({ where }) => { assert.equal(where.shop, "a.myshopify.com"); return mode === "wrong shop wishlist" ? null : { id: "local" }; } } } },
      [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (shop, operation) => { assert.equal(shop, "a.myshopify.com"); return operation(tx); } },
    });
    const run = () => api.action({ request: new Request("https://app.test", { method: "POST" }) });
    if (mode === "write failure") {
      await assert.rejects(run(), /DB unavailable/);
      assert.equal(records.length, 0);
      return;
    }
    await run();
    if (mode === "replay") await run();
    assert.equal(records.length, ["unmarked item", "uninstalled"].includes(mode) ? 0 : 1);
    if (records.length) {
      assert.equal(records[0].eventType, "PURCHASE");
      assert.equal(records[0].shop, "a.myshopify.com");
      assert.equal(records[0].wishlistId, mode === "wrong shop wishlist" ? undefined : "local");
    }
  });
}
