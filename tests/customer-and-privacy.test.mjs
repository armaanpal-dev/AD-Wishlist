import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";

const dbPath = path.join(root, "app/db.server.js");
const shopifyPath = path.join(root, "app/shopify.server.js");
for (const mode of ["success", "legacy GID customer ID", "duplicate ID formats", "empty", "limit exceeded", "currency unavailable", "missing customer", "uninstalled", "database failure"]) {
  test(`customer account wishlist ${mode}`, async () => {
    const calls = [];
    const api = await load("app/routes/api.customer.profile.wishlist.jsx", {
      [shopifyPath]: { authenticate: { public: { customerAccount: async () => ({ sessionToken: { dest: "https://a.myshopify.com", sub: mode === "missing customer" ? null : "gid://shopify/Customer/42" }, cors: response => { response.headers.set("X-Test-Cors", "applied"); return response; } }) } }, unauthenticated: { admin: async shop => { assert.equal(shop, "a.myshopify.com"); if (mode === "currency unavailable") throw new Error("Fixture lookup unavailable"); return { admin: { graphql: async () => ({ json: async () => ({ data: { shop: { currencyCode: "CAD" } } }) }) } }; } } },
      [dbPath]: { default: { session: { findFirst: async input => { calls.push(input); return mode === "uninstalled" ? null : {}; } }, wishlist: { findMany: async input => {
        calls.push(input);
        if (mode === "database failure") throw new Error("secret database URL");
        if (mode === "empty") return [];
        if (mode === "legacy GID customer ID") return [{ items: [{ variantId: "22" }] }];
        if (mode === "duplicate ID formats") return [{ items: [{ variantId: "22" }, { variantId: "23" }] }, { items: [{ variantId: "22" }] }];
        return [{ items: [{ variantId: "22" }] }];
      } } } },
      [path.join(root, "app/utils/planLimit.server.js")]: { checkPlanLimit: async () => ({ isExceeded: mode === "limit exceeded" }) },
    });
    const response = await api.loader({ request: new Request("https://app.test?customerId=999&shop=b.myshopify.com") });
    assert.equal(response.headers.get("X-Test-Cors"), "applied");
    assert.equal(response.status, mode === "missing customer" ? 401 : mode === "uninstalled" ? 404 : mode === "database failure" ? 500 : 200);
    if (["success", "legacy GID customer ID", "duplicate ID formats", "empty", "limit exceeded", "currency unavailable"].includes(mode)) {
      assert.equal(response.headers.get("Cache-Control"), "private, no-store");
      const json = await response.json();
      assert.equal(json.customerId, "42");
      assert.equal(json.currency, mode === "currency unavailable" ? null : "CAD");
      assert.equal(json.isExceeded, mode === "limit exceeded");
      assert.equal(json.items.length, mode === "empty" ? 0 : mode === "duplicate ID formats" ? 2 : 1);
      assert.equal(calls[1].where.shop, "a.myshopify.com");
      assert.deepEqual(Array.from(calls[1].where.customerId.in), ["42", "gid://shopify/Customer/42"]);
    }
    if (mode === "database failure") assert.equal((await response.json()).error, "Internal Server Error");
  });
}
test("customer export gathers only the requested shop and customer", async () => {
  const calls = [];
  const api = await load("app/utils/privacy.server.js", { [dbPath]: { default: {
    wishlist: { findMany: async input => { calls.push(input); return [{ id: "w1", items: [], analytics: [] }]; } },
    wishlistEvent: { findMany: async input => { calls.push(input); return [{ id: "event-a" }]; } },
    notificationHistory: { findMany: async input => { calls.push(input); return [{ status: "sent" }]; } },
    recoveryOffer: { findMany: async () => [] },
    creator: { findMany: async () => [] },
    pushSubscription: { findMany: async () => [], deleteMany: async () => {} },
    channelDispatch: { findMany: async () => [], deleteMany: async () => {} },
    adConsent: { findUnique: async () => null, deleteMany: async () => {} }, adMembership: { updateMany: async () => {} }, adConnection: { updateMany: async () => {} },
    guestRecovery: { findMany: async () => [] }, guestEmailProof: { findMany: async () => [], deleteMany: async () => {} },
    marketingEmailJob: { findMany: async input => { calls.push(input); return [{ kind: "first_reminder", status: "sent" }]; } },
    customerListMember: { findMany: async input => { calls.push(input); return [{ mode: "include", list: { name: "VIP" } }]; } },
    loyaltyTransaction: { findMany: async input => { calls.push(input); return [{ kind: "order", points: 200 }]; } },
    loyaltyReward: { findMany: async input => { calls.push(input); return [{ code: "WL-AAAA1111", status: "active" }]; } },
  } } });
  const result = await api.exportCustomer("a.myshopify.com", "42");
  assert.equal(result.marketingEmails.length, 1); assert.equal(result.customerLists[0].list.name, "VIP");
  assert.equal(result.loyaltyPoints[0].points, 200); assert.equal(result.loyaltyRewards[0].code, "WL-AAAA1111");
  for (const input of calls.slice(-4)) assert.equal(input.where.shop, "a.myshopify.com");
  for (const input of calls.slice(-2)) assert.ok(Array.from(input.where.customerId.in).includes("42"));
  assert.deepEqual(Array.from(calls.at(-4).where.wishlistId.in), ["w1"]);
  assert.equal(result.customerId, "42");
  assert.equal(calls[0].where.shop, "a.myshopify.com");
  assert.equal(calls[0].where.customerId.in[1], "gid://shopify/Customer/42");
  assert.equal(calls[2].where.eventId.in[0], "event-a");
  assert.equal(result.notifications.length, 1);
});

test("customer export includes only requested order metadata from an in-progress forecast", async () => {
  const empty = { findMany: async () => [] };
  const api = await load("app/utils/privacy.server.js", { [dbPath]: { default: {
    analytics: empty, orderReconciliation: empty, wishlist: empty, wishlistEvent: empty, notificationHistory: empty, guestRecovery: empty, giftOrder: empty, recoveryOffer: empty, creator: empty, pushSubscription: empty, channelDispatch: empty, guestEmailProof: empty, adConsent: { findUnique: async () => null }, marketingEmailJob: empty, customerListMember: empty, loyaltyTransaction: empty, loyaltyReward: empty,
    forecastJob: { findUnique: async ({ where }) => { assert.equal(where.shop, "fixture.myshopify.com"); return { id: "job1", status: "running", requestedAt: "2026-11-30", state: { page: { nodes: [{ id: "gid://shopify/Order/1", createdAt: "2026-11-01" }, { id: "gid://shopify/Order/2", createdAt: "other-order" }] } } }; } },
    forecastOrderSeen: { findMany: async ({ where }) => { assert.equal(where.jobId, "job1"); assert.deepEqual(Array.from(where.orderId.in), ["gid://shopify/Order/1"]); return [{ orderId: "gid://shopify/Order/1" }]; } },
  } } });
  const report = await api.exportCustomer("fixture.myshopify.com", "42", [1]);
  assert.equal(report.forecastProcessing.pendingOrders.length, 1); assert.doesNotMatch(JSON.stringify(report.forecastProcessing), /other-order|Order\/2/);
});
test("privacy deletion failure propagates and stops subsequent deletions", async () => {
  const tx = { forecastJob: { deleteMany: async () => {} }, analytics: { findMany: async () => [], deleteMany: async () => { throw new Error("database down"); } } };
  tx.adConsent = { deleteMany: async () => {} }; tx.adMembership = { updateMany: async () => {} };
  tx.guestRecovery = { findMany: async () => [] }; tx.guestEmailProof = { deleteMany: async () => {} };
  const api = await load("app/utils/privacy.server.js", { [dbPath]: { default: { $transaction: operation => operation(tx) } } });
  await assert.rejects(api.redactCustomer("a.myshopify.com", "42"), /database down/);
});

test("customer redaction removes orphan order guards and retains guards used by other events", async () => {
  let removal;
  const tx = { forecastJob: { deleteMany: async () => {} },
    analytics: { findMany: async ({ where }) => where.wishlist ? [{ orderId: "123" }, { orderId: "456" }] : [{ orderId: "456" }], deleteMany: async () => {} },
    orderReconciliation: { deleteMany: async query => { removal = query; } },
    affiliateEarning: { deleteMany: async () => {} }, affiliatePayout: { updateMany: async () => {} }, campaign: { deleteMany: async () => {} },
    pushSubscription: { deleteMany: async () => {} },
    channelDispatch: { deleteMany: async () => {} },
    adConsent: { deleteMany: async () => {} }, adMembership: { updateMany: async () => {} }, adConnection: { updateMany: async () => {} },
    guestRecovery: { findMany: async () => [] }, guestEmailProof: { findMany: async () => [], deleteMany: async () => {} },
    brandPortal: { deleteMany: async () => {} }, agencyClient: { deleteMany: async () => {} },
    wishlistEvent: { findMany: async () => [] }, notificationHistory: { deleteMany: async () => {} }, dataRequest: { deleteMany: async () => {} }, wishlist: { deleteMany: async () => {} }, recoveryOffer: { deleteMany: async () => {} },
    marketingEmailJob: { deleteMany: async () => {} }, customerListMember: { deleteMany: async () => {} },
    loyaltyTransaction: { deleteMany: async () => {} }, loyaltyReward: { deleteMany: async () => {} },
  };
  const api = await load("app/utils/privacy.server.js", { [dbPath]: { default: { $transaction: operation => operation(tx) } } });
  await api.redactCustomer("a.myshopify.com", "42");
  assert.equal(removal.where.shop, "a.myshopify.com"); assert.deepEqual(Array.from(removal.where.orderId.in), ["123"]);
});
test("data request webhook stores a JSON-safe export using a shop-scoped idempotency key", async () => {
  let input;
  const api = await load("app/routes/webhooks.customers.data_request.jsx", {
    [shopifyPath]: { authenticate: { webhook: async () => ({ shop: "a.myshopify.com", payload: { customer: { id: 42 }, data_request: { id: 7 } } }) } },
    [dbPath]: { default: { dataRequest: { upsert: async data => { input = data; } } } },
    [path.join(root, "app/utils/privacy.server.js")]: { exportCustomer: async (shop, customerId) => ({ shop, customerId, createdAt: new Date("2026-10-26T00:00:00Z") }) },
  });
  assert.equal((await api.action({ request: new Request("https://app.test", { method: "POST" }) })).status, 200);
  assert.equal(input.where.shop_requestId.shop, "a.myshopify.com");
  assert.equal(input.where.shop_requestId.requestId, "7");
  assert.equal(input.create.customerId, "42");
  assert.equal(input.create.data.createdAt, "2026-10-26T00:00:00.000Z");
});
for (const file of ["webhooks.customers.redact.jsx", "webhooks.shop.redact.jsx", "webhooks.app.uninstalled.jsx"]) {
  test(`${file} rejects failed authentication before deleting data`, async () => {
    const api = await load(`app/routes/${file}`, {
      [shopifyPath]: { authenticate: { webhook: async () => { throw new Response("Invalid signature", { status: 401 }); } } },
      [path.join(root, "app/utils/privacy.server.js")]: { redactCustomer: () => assert.fail("Unauthorized deletion"), redactShop: () => assert.fail("Unauthorized deletion") },
    });
    await assert.rejects(api.action({ request: new Request("https://app.test", { method: "POST" }) }), error => error.status === 401);
  });
}
