import assert from "node:assert/strict";
import test from "node:test";
import { createECDH } from "node:crypto";
import vm from "node:vm";
import path from "node:path";
import { validatePushSubscription, encryptPush, deliverPush, pushKeys } from "../app/utils/push.server.js";
import { PUSH_WORKER } from "../app/utils/push-worker.js";
import { load, root } from "./helpers/modules.mjs";

const curve = createECDH("prime256v1"); curve.setPrivateKey(Buffer.alloc(32, 7));
const keys = { RECOVERY_CREDENTIAL_KEY: Buffer.alloc(32, 7).toString("base64"), WEB_PUSH_PUBLIC_KEY: curve.getPublicKey().toString("base64url"), WEB_PUSH_PRIVATE_KEY: curve.getPrivateKey().toString("base64url") };
const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/fixture-only", keys: { p256dh: keys.WEB_PUSH_PUBLIC_KEY, auth: Buffer.alloc(16, 8).toString("base64url") } }, shop = "a.myshopify.com";
test("push subscriptions reject arbitrary hosts, ports, credentials and malformed browser keys", () => {
  assert.equal(validatePushSubscription(subscription).endpoint, subscription.endpoint);
  for (const endpoint of ["http://fcm.googleapis.com/send/x", "https://fcm.googleapis.com.evil.test/send/x", "https://127.0.0.1/a", "https://localhost/a", "https://fcm.googleapis.com:444/a", "https://user:pass@fcm.googleapis.com/a", "https://fcm.googleapis.com/a#fragment", "https://web.push.apple.com/"]) assert.throws(() => validatePushSubscription({ ...subscription, endpoint }));
  assert.throws(() => validatePushSubscription({ ...subscription, keys: { ...subscription.keys, auth: "x" } }));
});
test("push sends use scoped encrypted subscriptions, bounded delivery options and expired endpoint cleanup", async () => {
  const previous = Object.fromEntries(Object.keys(keys).map(key => [key, process.env[key]])); Object.assign(process.env, keys);
  try {
    assert.equal(pushKeys().publicKey, keys.WEB_PUSH_PUBLIC_KEY);
    for (const mode of ["accepted", "gone", "outage", "wrong tenant", "none"]) {
      const deletes = [], calls = [];
      const db = { pushSubscription: { findMany: async query => { assert.deepEqual({ shop: query.where.shop, customerId: query.where.customerId }, { shop, customerId: "42" }); assert.equal(query.take, 3); return mode === "none" ? [] : [{ id: "p1", encrypted: encryptPush(subscription, mode === "wrong tenant" ? "other.myshopify.com" : shop) }]; }, deleteMany: async query => deletes.push(query) } };
      const result = await deliverPush(db, shop, "42", { variantId: "22", variantItem: { product_handle: "dress" } }, new Date(), async (_subscription, payload, options) => { calls.push(1); const value = JSON.parse(payload); assert.equal(value.url, "/products/dress?variant=22"); assert.equal(options.timeout, 15000); assert.equal(options.vapidDetails.subject, `https://${shop}`); if (mode === "gone") throw { statusCode: 410 }; if (mode === "outage") throw new Error("fixture timeout"); });
      assert.equal(result, mode === "accepted" ? "accepted" : ["gone", "none"].includes(mode) ? "skipped" : "failed");
      assert.equal(calls.length, ["wrong tenant", "none"].includes(mode) ? 0 : 1);
      assert.equal(deletes.length, mode === "gone" ? 1 : 0); if (deletes.length) assert.deepEqual(deletes[0].where, { id: "p1", shop, customerId: "42" });
    }
    process.env.WEB_PUSH_PRIVATE_KEY = Buffer.alloc(32, 8).toString("base64url"); assert.equal(pushKeys(), null);
  } finally { for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value; }
});
test("service worker refuses cross-origin/script click targets and uses notification text safely", async () => {
  const handlers = {}, shown = [], opened = [], waits = [];
  vm.runInNewContext(PUSH_WORKER, { URL, self: { location: { origin: "https://store.example.test" }, addEventListener: (event, handler) => handlers[event] = handler, registration: { showNotification: async (...args) => shown.push(args) }, clients: { openWindow: async url => opened.push(url) } } });
  const push = value => handlers.push({ data: { json: () => value }, waitUntil: promise => waits.push(promise) });
  push({ title: "Fixture", body: "<script>text</script>", url: "/products/dress" });
  push({ title: "Fixture", body: "text", url: "https://evil.test/products/dress" });
  push({ title: "Fixture", body: "text", url: "javascript:alert(1)" });
  assert.equal(shown.length, 1); assert.equal(shown[0][1].body, "<script>text</script>");
  for (const url of ["https://store.example.test/products/dress", "https://evil.test/products/dress", "javascript:alert(1)"]) handlers.notificationclick({ notification: { close() {}, data: { url } }, waitUntil: promise => waits.push(promise) });
  await Promise.all(waits); assert.deepEqual(opened, ["https://store.example.test/products/dress"]);
});
test("push API binds to signed customer, encrypts subscription and permits withdrawal after disabling", async () => {
  const writes = [], removals = [], state = { customerId: "42", enabled: true, existing: null, count: 0 };
  const tx = { settings: { findUnique: async () => ({ recoveryEnabled: state.enabled, recoveryProvider: "push" }) }, pushSubscription: { findUnique: async () => state.existing, count: async () => state.count, deleteMany: async query => removals.push(query), upsert: async query => writes.push(query) } };
  const api = await load("app/routes/api.push.jsx", {
    "react-router": { data: (value, options = {}) => ({ value, ...options }) },
    [path.join(root, "app/db.server.js")]: { default: tx },
    [path.join(root, "app/utils/storefront.server.js")]: { authenticateStorefront: async () => ({ shop, customerId: state.customerId }), privateHeaders: { "Cache-Control": "private, no-store" } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (tenant, operation) => { assert.equal(tenant, shop); return operation(tx); } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/channel-dispatch.server.js")]: { reserveChannelDispatch: async () => true },
  }, { process: { env: keys } });
  const run = input => api.action({ request: new Request("https://app.test/api/push", { method: "POST", body: JSON.stringify(input) }) });
  assert.equal((await run({ intent: "subscribe", consent: true, customerId: "other", shop: "other.myshopify.com", subscription })).value.success, true);
  assert.equal(writes[0].create.shop, shop); assert.equal(writes[0].create.customerId, "42"); assert.ok(!JSON.stringify(writes).includes(subscription.endpoint)); assert.ok(!JSON.stringify(writes).includes(subscription.keys.auth));
  assert.ok((await api.loader({ request: new Request("https://app.test") })).value.publicKey);
  state.existing = { customerId: "other" }; await assert.rejects(run({ intent: "subscribe", consent: true, subscription }), error => error.status === 409);
  state.existing = null; state.count = 3; await assert.rejects(run({ intent: "subscribe", consent: true, subscription }), error => error.status === 409);
  state.enabled = false; await assert.rejects(run({ intent: "subscribe", consent: true, subscription }), error => error.status === 403);
  assert.equal((await run({ intent: "remove", customerId: "other" })).value.success, true); assert.equal(removals.at(-1).where.customerId, "42");
  state.customerId = null; assert.equal((await run({ intent: "subscribe", consent: true, subscription })).status, 401);
});

for (const mode of ["accepted", "skipped", "failed", "removed", "purchased"]) test(`queued browser recovery: ${mode}`, async () => {
  const writes = [], sends = [];
  const db = { settings: { findUnique: async () => ({ recoveryEnabled: true, recoveryProvider: "push" }) }, recoveryJob: { findMany: async () => [{ id: "j1", itemId: "i1", hours: 24, attempts: 0, createdAt: new Date("2026-10-26") }], updateMany: async () => ({ count: 1 }), update: async query => writes.push(query.data) }, wishlistItem: { findFirst: async () => mode === "removed" ? null : { id: "i1", variantId: "22", wishlist: { id: "w1", customerId: "42" } } }, analytics: { findFirst: async () => mode === "purchased" ? { id: "purchase" } : null } };
  const api = await load("app/utils/recovery.server.js", {
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async () => ({ admin: { graphql: () => assert.fail("Push must use browser subscription consent, not email permission") } }) } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/push.server.js")]: { pushKeys: () => ({ publicKey: "fixture" }), deliverPush: async (_db, tenant, customerId) => { assert.equal(tenant, shop); assert.equal(customerId, "42"); assert.equal(writes.at(-1).status, "failed"); sends.push(1); return mode; } },
    [path.join(root, "app/utils/channel-dispatch.server.js")]: { reserveChannelDispatch: async () => true },
  });
  await api.runRecovery(shop, new Date("2026-10-27"));
  assert.equal(sends.length, ["removed", "purchased"].includes(mode) ? 0 : 1);
  assert.equal(writes.at(-1).status, mode === "accepted" ? "sent" : mode === "failed" ? "failed" : "skipped");
});
