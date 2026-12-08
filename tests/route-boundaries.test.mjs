import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";

const dbPath = path.join(root, "app/db.server.js");
const shopifyPath = path.join(root, "app/shopify.server.js");
for (const mode of ["missing customer", "product only", "any item", "database failure"]) {
  test(`Flow action ${mode}`, async () => {
    let query;
    const properties = mode === "missing customer" ? {} : { customerId: "42", ...(mode === "product only" ? { productId: "11" } : {}) };
    const api = await load("app/routes/api.flow.check-wishlist.jsx", {
      [shopifyPath]: { authenticate: { flow: async () => ({ session: { shop: "a.myshopify.com" }, payload: { properties } }) } },
      [dbPath]: { default: { wishlistItem: { findFirst: async input => { query = input; if (mode === "database failure") throw new Error("secret"); return {}; } } } },
      "react-router": { data: (data, options = {}) => ({ data, ...options }) },
    });
    assert.equal(api.loader().status, 405);
    const result = await api.action({ request: new Request("https://app.test", { method: "POST" }) });
    if (mode === "database failure") assert.equal(result.status, 500);
    else if (mode === "missing customer") { assert.equal(result.data.success, false); assert.equal(query, undefined); }
    else { assert.equal(result.data.isInWishlist, true); if (mode === "product only") assert.equal(query.where.productId, "11"); }
  });
}
for (const [file, functionName, customer] of [["webhooks.customers.redact.jsx", "redactCustomer", true], ["webhooks.shop.redact.jsx", "redactShop", false], ["webhooks.app.uninstalled.jsx", "redactShop", false]]) {
  test(`${file} acknowledges only after awaited deletion`, async () => {
    let completed = false;
    const api = await load(`app/routes/${file}`, {
      [shopifyPath]: { authenticate: { webhook: async () => ({ shop: "a.myshopify.com", payload: { customer: { id: 42 } } }) } },
      [path.join(root, "app/utils/privacy.server.js")]: { [functionName]: async (shop, id) => { assert.equal(shop, "a.myshopify.com"); if (customer) assert.equal(id, 42); await Promise.resolve(); completed = true; } },
    });
    const response = await api.action({ request: new Request("https://app.test", { method: "POST" }) });
    assert.equal(completed, true);
    assert.equal(response.status, 200);
  });
}
test("wishlist lock uses a parameterized shop key and bounded transaction", async () => {
  const calls = [];
  const tx = { $queryRaw: async (...args) => calls.push(["lock", args]) };
  const api = await load("app/utils/wishlist-store.server.js", { [dbPath]: { default: { $transaction: async (operation, options) => { assert.ok(options.timeout <= 15000); return operation(tx); } } } });
  const result = await api.withWishlistLock("shop'); DROP TABLE Wishlist; --", async received => { assert.equal(received, tx); calls.push(["write"]); return 42; });
  assert.equal(result, 42);
  assert.equal(calls[0][0], "lock");
  assert.equal(calls[0][1][1], "shop'); DROP TABLE Wishlist; --");
  assert.equal(calls[1][0], "write");
});
test("customer account action rejects mutations with authenticated CORS", async () => {
  const api = await load("app/routes/api.customer.profile.wishlist.jsx", {
    [shopifyPath]: { authenticate: { public: { customerAccount: async () => ({ cors: response => response }) } }, unauthenticated: { admin: () => assert.fail("Unexpected Admin API access") } },
    [dbPath]: { default: {} },
    [path.join(root, "app/utils/planLimit.server.js")]: { checkPlanLimit: () => assert.fail("Unexpected database read") },
  });
  assert.equal((await api.action({ request: new Request("https://app.test", { method: "POST" }) })).status, 405);
});
test("billing return URL points to the requesting shop admin and configured app", async () => {
  const api = await load("app/billingPlanText/planDetails.js");
  assert.equal(api.getBillingReturnUrl("example-store.myshopify.com", "fixture-client-id"), "https://admin.shopify.com/store/example-store/apps/fixture-client-id/app");
  assert.throws(() => api.getBillingReturnUrl("example-store.myshopify.com", ""), /SHOPIFY_API_KEY/);
});
