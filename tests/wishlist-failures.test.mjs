import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fixture, load, root } from "./helpers/modules.mjs";

for (const [name, context, customer, status] of [
  ["missing installation", {}, "42", 401], ["missing admin client", { session: { shop: "a.myshopify.com" } }, "42", 401],
  ["malformed signed customer", { session: { shop: "a.myshopify.com" }, admin: {} }, "abc", 400],
]) {
  test(`storefront rejects ${name}`, async () => {
    const api = await load("app/utils/storefront.server.js", { [path.join(root, "app/shopify.server.js")]: { authenticate: { public: { appProxy: async () => context } } } });
    await assert.rejects(api.authenticateStorefront(new Request(`https://app.test?logged_in_customer_id=${customer}`)), error => error.status === status);
  });
}
test("signed shop and guest identity override untrusted query IDs", async () => {
  const api = await load("app/utils/storefront.server.js", { [path.join(root, "app/shopify.server.js")]: { authenticate: { public: { appProxy: async () => ({ session: { shop: "a.myshopify.com" }, admin: {} }) } } } });
  const result = await api.authenticateStorefront(new Request("https://app.test?shop=other.myshopify.com&customerId=999"));
  assert.equal(result.shop, "a.myshopify.com");
  assert.equal(result.customerId, null);
});

test("a second signed-in device reads the same wishlist without a guest bearer", async () => {
  const f = fixture();
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  await api.action({ request: f.request({}) });
  const originalId = f.state.wishlists[0].id;
  const response = await api.loader({ request: new Request("https://app.test/api/wishlist?logged_in_customer_id=42&customerId=999&sessionId=guest_second_device_1234567890") });
  assert.equal(response.data.wishlistId, originalId);
  assert.equal(response.data.items.length, 1);
  assert.equal(response.data.items[0].variantId, "22");
  assert.equal(f.state.wishlists.length, 1);
  assert.equal(f.state.wishlists[0].customerId, "42");
});
test("roadmap proxy endpoints are hidden while original proxy endpoints remain signed", async () => {
  let authenticated = 0;
  const api = await load("app/utils/storefront.server.js", { [path.join(root, "app/shopify.server.js")]: { authenticate: { public: { appProxy: async () => { authenticated++; return { session: { shop: "a.myshopify.com" }, admin: {} }; } } } } });
  await assert.rejects(api.authenticateStorefront(new Request("https://app.test/api/campaign")), error => error.status === 404);
  assert.equal(authenticated, 1);
  for (const route of ["wishlist", "customization", "plan-status", "handle/wishlist/page", "unsubscribe"]) {
    const context = await api.authenticateStorefront(new Request(`https://app.test/api/${route}`));
    assert.equal(context.shop, "a.myshopify.com");
  }
  assert.equal(authenticated, 6);
});
for (const [method, contentType, body, status] of [["PUT", "application/json", "{}", 405], ["POST", "text/plain", "{}", 415], ["POST", "application/json", "{", 400], ["POST", "application/json", '{"status":"unknown"}', 400]]) {
  test(`wishlist rejects ${method}/${contentType}/${body}`, async () => {
    const f = fixture();
    const api = await load("app/routes/api.wishlist.jsx", f.mocks);
    const response = await api.action({ request: new Request("https://app.test/api/wishlist?logged_in_customer_id=42", { method, headers: { "Content-Type": contentType }, body }) });
    assert.equal(response.status, status);
    assert.equal(f.state.locks, 0);
  });
}
for (const [name, graphql] of [
  ["network failure", async () => { throw new Error("private token must not leak"); }],
  ["GraphQL errors", async () => ({ json: async () => ({ errors: [{ message: "secret" }] }) })],
  ["deleted variant", async () => ({ json: async () => ({ data: { nodes: [null] } }) })],
  ["mismatched product", async () => ({ json: async () => ({ data: { nodes: [{ product: { id: "gid://shopify/Product/999" } }] } }) })],
]) {
  test(`wishlist preserves data on ${name}`, async () => {
    const f = fixture();
    f.admin.graphql = graphql;
    const api = await load("app/routes/api.wishlist.jsx", f.mocks);
    const response = await api.action({ request: f.request({}) });
    assert.equal(response.status, 500);
    assert.equal(response.data.error, "Unable to update wishlist");
    assert.equal(f.state.wishlists.length, 0);
    assert.equal(f.state.analytics.length, 0);
  });
}
test("analytics failure rolls back the new wishlist and saved item", async () => {
  const f = fixture();
  f.tx.analytics.createMany = async () => { throw new Error("Database unavailable"); };
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  const response = await api.action({ request: f.request({}) });
  assert.equal(response.status, 500);
  assert.equal(f.state.wishlists.length, 0);
  assert.equal(f.state.items.length, 0);
});
test("two additions competing for the last quota slot save only one", async () => {
  const f = fixture({ used: 48 });
  let id = 21;
  const original = f.admin.graphql;
  f.admin.graphql = async (...args) => {
    const response = await original(...args);
    const json = await response.json();
    if (json.data?.nodes) json.data.nodes[0].id = `gid://shopify/ProductVariant/${++id}`;
    return { json: async () => json };
  };
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  const results = await Promise.all([api.action({ request: f.request({ variantId: "22" }) }), api.action({ request: f.request({ variantId: "23" }) })]);
  assert.equal(results.filter(result => result.status === 403).length, 1);
  assert.equal(f.state.items.length, 1);
  assert.equal(f.state.analytics.length, 1);
});
test("guest saves ignore spoofed customer IDs and retain their guest session", async () => {
  const f = fixture({ customerId: null });
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  await api.action({ request: f.request({ customerId: "999" }) });
  assert.equal(f.state.wishlists[0].customerId, null);
  assert.equal(f.state.wishlists[0].sessionId, "guest_12345678901234567890");
});
test("removal stays available after the quota is exhausted", async () => {
  const f = fixture({ used: 49 });
  f.state.wishlists.push({ id: "mine", shop: "a.myshopify.com", customerId: "42", sessionId: null });
  f.state.items.push({ id: "i1", wishlistId: "mine", productId: "11", variantId: "22" });
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  const response = await api.action({ request: f.request({ status: "remove" }) });
  assert.equal(response.data.success, true);
  assert.equal(f.state.items.length, 0);
  assert.equal(f.state.analytics[0].eventType, "REMOVE");
});
test("cart events use saved product metadata and never add missing variants", async () => {
  const f = fixture();
  f.state.wishlists.push({ id: "mine", shop: "a.myshopify.com", customerId: "42", sessionId: null });
  f.state.items.push({ id: "i1", wishlistId: "mine", productId: "11", variantId: "22" });
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  await api.action({ request: f.request({ status: "cart_add", productId: "999" }) });
  await api.action({ request: f.request({ status: "cart_add", variantId: "999" }) });
  assert.equal(f.state.analytics.length, 1);
  assert.equal(f.state.analytics[0].productId, "11");
  assert.equal(f.state.analytics[0].eventType, "ADD_TO_CART");
});
test("guest conversion clears its bearer session without losing items", async () => {
  const f = fixture();
  f.state.wishlists.push({ id: "guest", shop: "a.myshopify.com", customerId: null, sessionId: "guest_12345678901234567890" });
  f.state.items.push({ id: "i1", wishlistId: "guest", productId: "11", variantId: "22" });
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  const response = await api.loader({ request: new Request("https://app.test?logged_in_customer_id=42&sessionId=guest_12345678901234567890") });
  assert.equal(response.data.items.length, 1);
  assert.equal(f.state.wishlists[0].customerId, "42");
  assert.equal(f.state.wishlists[0].sessionId, null);
  assert.equal(response.headers["Cache-Control"], "private, no-store");
});
