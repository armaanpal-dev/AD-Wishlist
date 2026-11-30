import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { load, root } from "./helpers/modules.mjs";
const shop = "a.myshopify.com", now = new Date("2026-10-27T12:00:00Z"), email = "fixture@example.test";
async function setup() {
  const state = { proofs: [], consumed: false, customerEmail: email, subscribed: true }, sends = [], writes = [], queued = [];
  const settings = { recoveryEnabled: true, recoveryProvider: "shopify", shopifyFlowEnabled: true, guestRecoveryEnabled: true }, owner = { id: "w1", customerId: null, sessionId: "guest_fixture_1234567890123456", items: [{ id: "i1" }] };
  const tx = { settings: { findUnique: async () => settings }, wishlist: { findFirst: async query => { assert.equal(query.where.shop, shop); return owner.customerId === null ? owner : null; }, update: async query => { writes.push(query); owner.sessionId = query.data.sessionId; } },
    guestEmailProof: { count: async () => state.proofs.length, deleteMany: async () => {}, create: async ({ data }) => { const proof = { id: "proof1", ...data }; state.proofs.push(proof); return proof; }, findFirst: async query => state.proofs.find(row => row.tokenHash === query.where.tokenHash && !state.consumed && new Date(row.expiresAt) > query.where.expiresAt.gt), updateMany: async () => { if (state.consumed) return { count: 0 }; state.consumed = true; return { count: 1 }; } },
    guestRecovery: { upsert: async query => writes.push(query) }, recoveryJob: { createMany: async query => queued.push(...query.data) } };
  const api = await load("app/utils/guest-recovery.server.js", {
    [path.join(root, "app/db.server.js")]: { default: tx },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (tenant, operation) => { assert.equal(tenant, shop); return operation(tx); } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/flow.server.js")]: { triggerShopifyFlowEvent: async (_admin, handle, payload) => { sends.push({ handle, payload }); return true; } },
  });
  const admin = { graphql: async query => ({ json: async () => ({ data: query.includes("GuestRecoveryContact") ? { customers: { nodes: [{ id: "gid://shopify/Customer/42", email: state.customerEmail, emailMarketingConsent: { marketingState: state.subscribed ? "SUBSCRIBED" : "UNSUBSCRIBED" } }] } } : { customer: { email: state.customerEmail, emailMarketingConsent: { marketingState: state.subscribed ? "SUBSCRIBED" : "UNSUBSCRIBED" } } } }) }) };
  return { api, state, sends, writes, queued, settings, owner, admin };
}
test("guest proof issuance never returns a bearer link, hashes tokens and limits repeated mail requests", async () => {
  const f = await setup();
  assert.equal(await f.api.requestGuestRecovery(shop, f.admin, f.owner.sessionId, email, now), undefined);
  assert.equal(f.sends.length, 1); assert.equal(f.sends[0].handle, "wishlist-guest-verification"); assert.equal(f.sends[0].payload.customer_id, 42);
  const token = new URL(f.sends[0].payload.verificationUrl).hash.split("=")[1];
  assert.match(token, /^[a-f0-9]{64}$/); assert.equal(f.state.proofs[0].tokenHash, f.api.emailDigest(token)); assert.ok(!JSON.stringify(f.state.proofs).includes(token)); assert.ok(!JSON.stringify(f.state.proofs).includes(email));
  await f.api.requestGuestRecovery(shop, f.admin, f.owner.sessionId, email, now); assert.equal(f.sends.length, 1);
});
test("guest confirmation consumes proof once, rotates only the guest bearer and schedules all four stages", async () => {
  const f = await setup(); await f.api.requestGuestRecovery(shop, f.admin, f.owner.sessionId, email, now);
  const token = new URL(f.sends[0].payload.verificationUrl).hash.split("=")[1], previous = f.owner.sessionId;
  const result = await f.api.confirmGuestRecovery(shop, f.admin, token, null, now);
  assert.notEqual(result.sessionId, previous); assert.match(result.sessionId, /^guest_[a-f0-9]{64}$/); assert.equal(f.owner.customerId, null);
  assert.equal(f.queued.length, 4); assert.equal(f.queued[0].dueAt.toISOString(), "2026-10-27T13:00:00.000Z");
  assert.equal(f.writes[1].create.customerId, "42");
  await assert.rejects(f.api.confirmGuestRecovery(shop, f.admin, token, null, now), error => [401, 409].includes(error.status));
});
for (const mode of ["email changed", "unsubscribed", "expired", "different account", "already signed owner"]) test(`guest proof rejects ${mode}`, async () => {
  const f = await setup(); await f.api.requestGuestRecovery(shop, f.admin, f.owner.sessionId, email, now);
  const token = new URL(f.sends[0].payload.verificationUrl).hash.split("=")[1];
  if (mode === "email changed") f.state.customerEmail = "other@example.test";
  if (mode === "unsubscribed") f.state.subscribed = false;
  if (mode === "already signed owner") f.owner.customerId = "42";
  await assert.rejects(f.api.confirmGuestRecovery(shop, f.admin, token, mode === "different account" ? "99" : null, mode === "expired" ? new Date(now.getTime() + 3600000) : now), error => [401, 409].includes(error.status));
  assert.equal(f.queued.length, 0);
});
