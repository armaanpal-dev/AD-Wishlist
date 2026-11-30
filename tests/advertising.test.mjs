import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { audienceHash, sendAudienceBatch, validateAdConnection } from "../app/utils/ad-providers.server.js";
import { prepareAdErasure } from "../app/utils/ad-erasure.server.js";
import { load, root } from "./helpers/modules.mjs";
const shop = "a.myshopify.com", hash = "a".repeat(64), token = "fixture_access_token";
test("audience identifiers are normalized, hashed and destinations cannot inject hosts or paths", () => {
  assert.equal(audienceHash("fixture.name@gmail.com", "google"), audienceHash("fixturename@gmail.com", "google"));
  assert.notEqual(audienceHash("fixture.name@gmail.com", "meta"), audienceHash("fixturename@gmail.com", "meta"));
  assert.equal(audienceHash("not-an-email", "google"), null);
  for (const accountId of ["../bad", "https://evil.test", "1\r\nBad"]) assert.equal(validateAdConnection({ provider: "pinterest", accountId, audienceId: "22" }), false);
});
for (const provider of ["meta", "google", "tiktok", "pinterest"]) for (const operation of ["add", "remove"]) test(`${provider} audience ${operation} uses the official fixed destination with hashed-only data`, async () => {
  const connection = { provider, accountId: "1234567890", audienceId: "22", apiVersion: "v26.0" }, calls = [];
  const result = await sendAudienceBatch(connection, token, operation, [hash], async (url, options) => {
    calls.push({ url, options }); assert.equal(options.redirect, "error"); assert.ok(options.signal);
    if (provider === "meta" && options.method !== "GET" && !options.method) return { ok: true, json: async () => ({ account_id: connection.accountId }) };
    if (provider === "tiktok" && url.includes("file/upload")) {
      assert.equal(options.body.get("calculate_type"), "FIRST_SHA256"); assert.equal(await options.body.get("file").text(), hash + "\n"); assert.equal(options.headers["Access-Token"], token);
      return { ok: true, json: async () => ({ code: 0, data: { file_path: "fixture-only-path" } }) };
    }
    const body = JSON.parse(options.body); assert.ok(JSON.stringify(body).includes(hash) || provider === "tiktok"); assert.ok(!JSON.stringify(body).includes("@"));
    if (provider === "meta") { assert.equal(options.method, operation === "add" ? "POST" : "DELETE"); assert.equal(body.payload.schema, "EMAIL_SHA256"); return { ok: true, json: async () => ({ num_received: 1, num_invalid_entries: 0 }) }; }
    if (provider === "google") { assert.ok(url.startsWith("https://datamanager.googleapis.com/v1/audienceMembers:")); assert.equal(body.destinations[0].operatingAccount.accountId, connection.accountId); assert.equal(body.encoding, "HEX"); if (operation === "add") assert.equal(body.consent.adUserData, "CONSENT_GRANTED"); else assert.equal(body.consent, undefined); return { ok: true, json: async () => ({ requestId: "fixture-request" }) }; }
    if (provider === "pinterest") { assert.equal(body.operation_type, operation === "add" ? "ADD" : "REMOVE"); return { ok: true, json: async () => ({ id: "22" }) }; }
    assert.equal(body.action, operation === "add" ? "APPEND" : "REMOVE"); return { ok: true, json: async () => ({ code: 0 }) };
  });
  assert.equal(result.accepted, true); assert.ok(calls.length >= 1);
});
test("provider outages, malformed acknowledgement and raw email payloads never report success", async () => {
  const connection = { provider: "pinterest", accountId: "11", audienceId: "22" };
  assert.equal((await sendAudienceBatch(connection, token, "add", ["fixture@example.test"], () => assert.fail("Raw identifier sent"))).accepted, false);
  for (const transport of [async () => { throw new Error("timeout"); }, async () => ({ ok: false }), async () => ({ ok: true, json: async () => ({}) })]) assert.equal((await sendAudienceBatch(connection, token, "add", [hash], transport)).accepted, false);
});
test("advertising erasure disconnects identities, queues scoped removals and bounds temporary identifiers", async () => {
  const calls = [], now = new Date("2026-10-27T12:00:00Z"), tx = { adMembership: { updateMany: async query => calls.push(["members", query]) }, adConsent: { deleteMany: async query => calls.push(["consents", query]) }, adConnection: { updateMany: async query => calls.push(["connections", query]) } };
  await prepareAdErasure(tx, shop, ["42"], now); assert.equal(calls[0][1].where.connection.shop, shop); assert.deepEqual(calls[0][1].where.consent.customerId.in, ["42"]); assert.equal(calls[0][1].data.consentId, null); assert.equal(calls[0][1].data.eraseAfter.toISOString(), "2026-10-29T12:00:00.000Z"); assert.equal(calls.length, 2);
  calls.length = 0; await prepareAdErasure(tx, shop, null, now); assert.equal(calls[2][1].where.shop, shop); assert.equal(calls[2][1].data.enabled, false);
});
test("advertising consent is signed-customer scoped, purpose/provider specific and always withdrawable", async () => {
  const state = { customerId: "42", providers: ["meta"] }, writes = [], removals = [];
  const tx = { adConnection: { findMany: async () => state.providers.map(provider => ({ provider })) }, adConsent: { upsert: async query => { writes.push(query); return { id: "c1" }; } }, adMembership: { updateMany: async query => removals.push(query) } };
  const api = await load("app/routes/api.ad-consent.jsx", {
    "react-router": { data: (value, options = {}) => ({ value, ...options }) },
    [path.join(root, "app/db.server.js")]: { default: tx },
    [path.join(root, "app/utils/storefront.server.js")]: { authenticateStorefront: async () => ({ shop, customerId: state.customerId }), privateHeaders: { "Cache-Control": "private, no-store" } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (_shop, operation) => operation(tx) },
  });
  const run = body => api.action({ request: new Request("https://app.test/api/ad-consent", { method: "POST", body: JSON.stringify(body) }) });
  await assert.rejects(run({ intent: "grant", providers: ["meta"], marketingAllowed: true }), error => error.status === 400);
  assert.equal((await run({ intent: "grant", providers: ["meta"], marketingAllowed: true, saleOfDataAllowed: true, customerId: "999" })).value.granted, true);
  assert.equal(writes[0].where.shop_customerId.customerId, "42"); assert.equal(writes[0].where.shop_customerId.shop, shop);
  state.providers = []; assert.equal((await run({ intent: "withdraw" })).value.granted, false); assert.equal(removals[0].where.connection.shop, shop); assert.equal(removals[0].data.status, "pending_remove");
  state.customerId = null; assert.equal((await run({ intent: "grant" })).status, 401);
});
