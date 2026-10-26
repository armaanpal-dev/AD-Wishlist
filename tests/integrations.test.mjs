import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./helpers/modules.mjs";

for (const [name, result, expected] of [
  ["accepted", { data: { flowTriggerReceive: { userErrors: [] } } }, true],
  ["user errors", { data: { flowTriggerReceive: { userErrors: [{ message: "Invalid" }] } } }, false],
  ["GraphQL errors", { errors: [{ message: "Throttled" }] }, false],
  ["missing mutation result", { data: {} }, false],
  ["null mutation result", { data: { flowTriggerReceive: null } }, false],
]) {
  test(`Flow ${name}`, async () => {
    const api = await load("app/utils/flow.server.js");
    let args;
    const admin = { graphql: async (...input) => { args = input; return { json: async () => result }; } };
    assert.equal(await api.triggerShopifyFlowEvent(admin, "added-to-wishlist", { customer_id: 42 }), expected);
    assert.equal(args[1].variables.handle, "added-to-wishlist");
    assert.equal(args[1].variables.payload.customer_id, 42);
  });
}
test("Flow transport failure and missing context fail safely", async () => {
  const api = await load("app/utils/flow.server.js");
  assert.equal(await api.triggerShopifyFlowEvent(null, "event", {}), false);
  assert.equal(await api.triggerShopifyFlowEvent({}, "", {}), false);
  assert.equal(await api.triggerShopifyFlowEvent({ graphql: async () => { throw new Error("offline"); } }, "event", {}), false);
});
test("Klaviyo sends the private key, identity, metric and properties", async () => {
  let call;
  const api = await load("app/utils/klaviyo.server.js", {}, { fetch: async (...args) => { call = args; return { ok: true }; } });
  const properties = { productId: "11", source: "untrusted" };
  assert.equal(await api.trackKlaviyoEvent("pk_test", "a@example.test", "Added to Wishlist", properties), true);
  assert.equal(call[0], "https://a.klaviyo.com/api/events/");
  assert.equal(call[1].headers.Authorization, "Klaviyo-API-Key pk_test");
  const payload = JSON.parse(call[1].body).data.attributes;
  assert.equal(payload.profile.data.attributes.email, "a@example.test");
  assert.equal(payload.metric.data.attributes.name, "Added to Wishlist");
  assert.equal(payload.properties.source, "Shopify Wishlist App");
  assert.equal(properties.source, "untrusted");
});
for (const status of [401, 429, 500]) {
  test(`Klaviyo HTTP ${status} returns failure`, async () => {
    const api = await load("app/utils/klaviyo.server.js", {}, { fetch: async () => ({ ok: false, status, json: async () => ({ message: "rejected" }) }) });
    assert.equal(await api.trackKlaviyoEvent("pk_test", "a@example.test", "Event", {}), false);
  });
}
test("Klaviyo missing credentials never makes a request", async () => {
  const api = await load("app/utils/klaviyo.server.js", {}, { fetch: async () => { assert.fail("Unexpected network request"); } });
  assert.equal(await api.trackKlaviyoEvent(null, "a@example.test", "Event", {}), false);
  assert.equal(await api.trackKlaviyoEvent("pk_test", null, "Event", {}), false);
});
for (const [name, fetch] of [["transport error", async () => { throw new Error("offline"); }], ["non-JSON error", async () => ({ ok: false, json: async () => { throw new Error("HTML response"); } })]]) {
  test(`Klaviyo ${name} returns failure`, async () => {
    const api = await load("app/utils/klaviyo.server.js", {}, { fetch });
    assert.equal(await api.trackKlaviyoEvent("pk_test", "a@example.test", "Event", {}), false);
  });
}
