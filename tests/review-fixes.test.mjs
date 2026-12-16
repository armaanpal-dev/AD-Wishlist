import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { normalizeId, stockTransitions, validateWishlistInput } from "../app/utils/wishlist-rules.js";

import { root, load, fixture } from "./helpers/modules.mjs";

test("stock transitions include small restocks and exclude 5-to-6 increases", () => {
  assert.deepEqual(stockTransitions(0, 3), ["back_in_stock"]);
  assert.deepEqual(stockTransitions(5, 6), []);
  assert.deepEqual(stockTransitions(8, 3), ["low_stock"]);
  assert.deepEqual(stockTransitions(2, 0), ["out_of_stock"]);
  assert.deepEqual(stockTransitions(null, 0), []);
});
test("IDs and bulk payloads reject injection and oversized imports", () => {
  assert.equal(normalizeId("gid://shopify/Product/123"), "123");
  assert.throws(() => normalizeId('22") { shop { name } }'));
  assert.throws(() => validateWishlistInput({ status: "added", sessionId: "guessable" }));
  assert.throws(() => validateWishlistInput({ status: "bulk_add", sessionId: "guest_12345678901234567890", items: Array(101).fill({}) }));
});
test("invalid proxy authentication stops all data access", async () => {
  const f = fixture({ authError: true });
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  await assert.rejects(api.action({ request: f.request({}) }), error => error.status === 400);
  assert.equal(f.state.locks, 0);
});
test("writes use signed customer and authoritative product metadata", async () => {
  const f = fixture();
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  const response = await api.action({ request: f.request({ customerId: "999", variantItem: { product_title: "<img onerror=alert(1)>" } }) });
  assert.equal(response.data.success, true);
  assert.equal(f.state.wishlists[0].customerId, "42");
  assert.equal(f.state.wishlists[0].sessionId, null);
  assert.equal(f.state.items[0].variantItem.product_title, "Dress");
  assert.equal(f.state.items[0].lastInventoryCount, 3);
});
test("concurrent duplicate additions produce one item and one ADD event", async () => {
  const f = fixture();
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  await Promise.all([api.action({ request: f.request({}) }), api.action({ request: f.request({}) })]);
  assert.equal(f.state.wishlists.length, 1);
  assert.equal(f.state.items.length, 1);
  assert.equal(f.state.analytics.length, 1);
});
test("plan limits block single and bulk additions without partial writes", async () => {
  for (const body of [{}, { status: "bulk_add", items: [{ productId: "11", variantId: "22" }] }]) {
    const f = fixture({ used: 49 });
    const api = await load("app/routes/api.wishlist.jsx", f.mocks);
    const response = await api.action({ request: f.request(body) });
    assert.equal(response.status, 403);
    assert.equal(f.state.items.length, 0);
    assert.equal(f.state.wishlists.length, 0);
  }
});
test("guest login merge preserves analytics and removes duplicate variants", async () => {
  const f = fixture();
  f.state.wishlists.push({ id: "customer", shop: "a.myshopify.com", customerId: "42", sessionId: null }, { id: "guest", shop: "a.myshopify.com", customerId: null, sessionId: "guest_12345678901234567890" });
  f.state.items.push({ id: "a", wishlistId: "customer", variantId: "22" }, { id: "b", wishlistId: "guest", variantId: "22" }, { id: "c", wishlistId: "guest", variantId: "23" });
  f.state.analytics.push({ wishlistId: "guest", eventType: "ADD" });
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  const response = await api.loader({ request: new Request("https://app.test/api/wishlist?logged_in_customer_id=42&sessionId=guest_12345678901234567890") });
  assert.equal(response.data.items.length, 2);
  assert.equal(f.state.wishlists.length, 1);
  assert.equal(f.state.analytics[0].wishlistId, "customer");
});
test("shared wishlist lookup is scoped to authenticated shop", async () => {
  const f = fixture();
  f.state.wishlists.push({ id: "other", shop: "b.myshopify.com", customerId: "99", sessionId: null });
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  const response = await api.loader({ request: new Request("https://app.test/api/wishlist?sharedId=other") });
  assert.equal(response.data.wishlistId, null);
});

test("Flow verifies requests and scopes checks to shop and exact variant", async () => {
  let query;
  const mocks = {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { flow: async () => ({ session: { shop: "a.myshopify.com" }, payload: { properties: { customerId: "gid://shopify/Customer/42", variantId: "22", productId: "11" } } }) } },
    [path.join(root, "app/db.server.js")]: { default: { wishlistItem: { findFirst: async input => { query = input; return null; } } } },
    "react-router": { data: (data, options = {}) => ({ data, ...options }) },
  };
  const api = await load("app/routes/api.flow.check-wishlist.jsx", mocks);
  const response = await api.action({ request: new Request("https://app.test/api/flow/check-wishlist", { method: "POST" }) });
  assert.equal(query.where.wishlist.shop, "a.myshopify.com");
  assert.equal(query.where.wishlist.customerId, "42");
  assert.equal(query.where.variantId, "22");
  assert.equal(query.where.OR, undefined);
  assert.equal(response.data.isInWishlist, false);
});

test("customer redaction deletes personal records only within the shop", async () => {
  const calls = [];
  const tx = {
    forecastJob: { deleteMany: async input => calls.push(["forecasts", input]) },
    wishlistEvent: { findMany: async input => { calls.push(["events", input]); return [{ id: "event-a" }]; } },
    analytics: { findMany: async () => [], deleteMany: async input => calls.push(["analytics", input]) },
    notificationHistory: { deleteMany: async input => calls.push(["notifications", input]) },
    dataRequest: { deleteMany: async input => calls.push(["requests", input]) },
    wishlist: { deleteMany: async input => calls.push(["wishlists", input]) },
    recoveryOffer: { deleteMany: async input => calls.push(["offers", input]) },
    affiliatePayout: { updateMany: async () => {} }, campaign: { deleteMany: async () => {} },
    pushSubscription: { deleteMany: async () => {} },
    channelDispatch: { deleteMany: async () => {} },
    headlessNonce: { deleteMany: async () => {} },
    adConsent: { deleteMany: async () => {} }, adMembership: { updateMany: async () => {} }, adConnection: { updateMany: async () => {} },
    guestRecovery: { findMany: async () => [] }, guestEmailProof: { deleteMany: async () => {} },
    marketingEmailJob: { deleteMany: async input => calls.push(["marketingEmails", input]) },
    customerListMember: { deleteMany: async input => calls.push(["listMembers", input]) },
    loyaltyTransaction: { deleteMany: async input => calls.push(["loyaltyPoints", input]) },
    loyaltyReward: { deleteMany: async input => calls.push(["loyaltyRewards", input]) },
  };
  const api = await load("app/utils/privacy.server.js", { [path.join(root, "app/db.server.js")]: { default: { $transaction: operation => operation(tx) } } });
  await api.redactCustomer("a.myshopify.com", "42");
  assert.deepEqual(Array.from(calls.find(([name]) => name === "listMembers")[1].where.customerId.in), ["42", "gid://shopify/Customer/42"]);
  assert.ok(calls.findIndex(([name]) => name === "marketingEmails") < calls.findIndex(([name]) => name === "wishlists"));
  for (const [name, input] of calls) {
    if (name !== "notifications") assert.equal(input.where.shop, "a.myshopify.com");
    else assert.deepEqual(Array.from(input.where.eventId.in), ["event-a"]);
  }
  assert.equal(calls.find(([name]) => name === "wishlists")[1].where.customerId.in[0], "42");
  for (const name of ["loyaltyPoints", "loyaltyRewards"]) assert.ok(Array.from(calls.find(([table]) => table === name)[1].where.customerId.in).includes("42"), name);
});

test("shop redaction removes analytics before wishlists and sessions last", async () => {
  const calls = [];
  const tx = { wishlistEvent: { findMany: async () => [{ id: "event-a" }], deleteMany: async input => calls.push(["events", input]) } };
  tx.adConsent = { deleteMany: async () => {} }; tx.adMembership = { updateMany: async () => {} }; tx.adConnection = { updateMany: async () => {} };
  tx.brandPortal = { deleteMany: async () => {} }; tx.agencyClient = { deleteMany: async () => {} };
  tx.guestEmailProof = { deleteMany: async () => {} };
  tx.forecastJob = { deleteMany: async input => { assert.equal(input.where.shop, "a.myshopify.com"); } };
  tx.adConnection.findUnique = async () => null;
  tx.adCampaignDraft = { deleteMany: async input => { assert.equal(input.where.shop, "a.myshopify.com"); } };
  tx.adOAuthAttempt = { deleteMany: async input => { assert.equal(input.where.shop, "a.myshopify.com"); } };
  for (const name of ["notificationHistory", "orderReconciliation", "teamMember", "dataPolicy", "auditEntry", "reportSchedule", "giftOrder", "recoveryOffer", "pushSubscription", "channelDispatch", "headlessNonce", "affiliatePayout", "creator", "marketingEmailJob", "emailAutomation", "customerListMember", "customerList", "loyaltyTransaction", "loyaltyReward", "loyaltyProgram", "campaign", "analytics", "wishlist", "dataRequest", "plan", "wishlistPage", "settings", "customization", "session"]) tx[name] = { deleteMany: async input => calls.push([name, input]) };
  const api = await load("app/utils/privacy.server.js", { [path.join(root, "app/db.server.js")]: { default: { $transaction: operation => operation(tx) } } });
  await api.redactShop("a.myshopify.com");
  assert.ok(calls.findIndex(([name]) => name === "analytics") < calls.findIndex(([name]) => name === "wishlist"));
  assert.equal(calls.at(-1)[0], "session");
  assert.deepEqual(Array.from(calls[0][1].where.eventId.in), ["event-a"]);
  for (const name of ["marketingEmailJob", "emailAutomation", "customerListMember", "customerList", "loyaltyTransaction", "loyaltyReward", "loyaltyProgram"]) assert.equal(calls.find(([table]) => table === name)[1].where.shop, "a.myshopify.com", name);
});

test("paid usage windows use 30 days and annual quotas use the current UTC month", async () => {
  const api = await load("app/utils/planLimit.server.js", { [path.join(root, "app/db.server.js")]: { default: {} } });
  let where;
  const client = name => ({
    plan: { findUnique: async () => ({ planName: name, status: "ACTIVE", currentPeriodEnd: "2026-03-31T12:00:00.000Z" }) },
    analytics: { count: async input => { where = input.where; return 10; } },
  });
  await api.checkPlanLimit("a.myshopify.com", client("Starter Monthly"), [], new Date("2026-03-15T12:00:00.000Z"));
  assert.equal(where.createdAt.gte.toISOString(), "2026-03-01T12:00:00.000Z");
  await api.checkPlanLimit("a.myshopify.com", client("Starter Annual"));
  const now = new Date();
  assert.equal(where.createdAt.gte.toISOString(), new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString());
  const unknown = await api.checkPlanLimit("a.myshopify.com", client("Unknown Plan"));
  assert.equal(unknown.planName, "Free");
  assert.equal(where.createdAt.gte.toISOString(), new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(), "Free resets on the 1st, ignoring the old billing date");
});

test("removing a missing item does not create an empty wishlist or analytics", async () => {
  const f = fixture();
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  const response = await api.action({ request: f.request({ status: "remove" }) });
  assert.equal(response.data.success, true);
  assert.equal(f.state.wishlists.length, 0);
  assert.equal(f.state.analytics.length, 0);
});
