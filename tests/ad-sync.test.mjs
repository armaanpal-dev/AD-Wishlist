import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { createHash } from "node:crypto";
import { audienceHash } from "../app/utils/ad-providers.server.js";
import { load, root } from "./helpers/modules.mjs";
const shop = "a.myshopify.com", now = new Date("2026-10-27T12:00:00Z");
for (const mode of ["add", "remove", "paused", "plan expired", "revoked", "provider failure", "lease lost", "erasure", "cleanup only", "token unreadable"]) test(`audience worker consent/removal/lease boundary: ${mode}`, async () => {
  const sends = [], writes = [], state = { desired: !["remove", "paused", "plan expired", "revoked", "erasure"].includes(mode) };
  const connection = { id: "conn", shop, provider: "google", accountId: "1234567890", audienceId: "22", segment: "wishlist", enabled: !["paused", "erasure"].includes(mode), tokenEncrypted: "encrypted", ...(mode === "erasure" ? { eraseRequestedAt: new Date("2026-10-27T11:00:00Z") } : {}) };
  const consent = { granted: mode !== "revoked", expiresAt: new Date("2027-01-01"), providers: ["google"] };
  const db = { adConnection: { findMany: async query => { assert.equal(query.where.shop, shop); return [connection]; }, updateMany: async query => { writes.push(query.data); return { count: mode === "lease lost" ? 0 : 1 }; }, deleteMany: async query => writes.push({ deletedConnection: query.where.id }) },
    adConsent: { findMany: async () => [] },
    adMembership: { deleteMany: async () => ({ count: 0 }), updateMany: async query => { writes.push({ postponed: query.data.nextAttemptAt, due: query.where.nextAttemptAt }); }, findMany: async query => state.desired === query.where.desired ? [{ id: "member", desired: state.desired, encryptedHash: "encrypted-hash", consent }] : [], findFirst: async () => ({ id: "member", desired: state.desired }), delete: async () => writes.push({ deletedMember: true }), update: async query => writes.push(query.data), count: async () => 0 } };
  const api = await load("app/utils/ad-sync.server.js", {
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async () => ({ admin: { graphql: () => assert.fail("Empty source must not read customer contacts") } }) } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (tenant, operation) => { assert.equal(tenant, shop); return operation(db); } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => mode !== "plan expired" },
    [path.join(root, "app/utils/credential-vault.server.js")]: { credentialVaultReady: () => false, openCredential: (_value, tenant, purpose) => { assert.equal(tenant, shop); if (mode === "token unreadable") throw new Error("Key changed"); return purpose === "ad_token" ? "fixture-token" : "a".repeat(64); }, sealCredential: () => "sealed" },
    [path.join(root, "app/utils/ad-providers.server.js")]: { audienceHash: () => "a".repeat(64), sendAudienceBatch: async (actual, _token, operation, hashes) => { assert.equal(actual.shop, shop); assert.equal(hashes.length, 1); sends.push(operation); return { accepted: mode !== "provider failure" }; } },
  });
  const result = await api.runAudienceSync(shop, now, { cleanupOnly: mode === "cleanup only" });
  if (mode === "cleanup only") { assert.equal(sends.length, 0); assert.equal(result.accepted, 0); return; }
  if (mode === "lease lost") { assert.equal(result.skipped, 1); assert.equal(sends.length, 0); return; }
  if (mode === "token unreadable") {
    // Found by the full-project test on 2026-12-15: due members kept selecting the store every 30 seconds.
    assert.equal(result.failed, 1); assert.equal(sends.length, 0);
    assert.ok(writes.some(row => row.postponed && +row.postponed === +now + 3600000 && +row.due.lte === +now));
    return;
  }
  assert.equal(sends[0], state.desired ? "add" : "remove");
  assert.equal(result.failed, mode === "provider failure" ? 1 : 0);
  if (mode === "erasure") assert.ok(writes.some(row => row.deletedConnection === "conn"));
});

test("audience source pagination rechecks consent, verifies Shopify IDs and does not re-upload accepted hashes", async () => {
  const consent = { id: "c1", customerId: "42", granted: true, providers: ["google"], expiresAt: new Date("2027-01-01"), updatedAt: now }, writes = [];
  const connection = { id: "conn", shop, provider: "google", accountId: "1234567890", audienceId: "22", segment: "high-intent", enabled: true, cursor: "" };
  const fingerprint = createHash("sha256").update(audienceHash("fixture@example.test", "google")).digest("hex");
  const db = { adConsent: { findMany: async query => { assert.equal(query.take, 50); assert.equal(query.where.shop, shop); return [consent]; }, findFirst: async () => consent }, wishlist: { findMany: async query => { assert.equal(query.where.shop, shop); return [{ id: "w1", customerId: "42", _count: { items: 3 } }]; } }, analytics: { findMany: async () => [] }, adConnection: { findFirst: async () => connection, update: async () => {} }, adMembership: { findMany: async () => [{ fingerprint }], updateMany: async () => {}, upsert: async query => writes.push(query) } };
  const api = await load("app/utils/ad-sync.server.js", {
    [path.join(root, "app/db.server.js")]: { default: db }, [path.join(root, "app/shopify.server.js")]: {},
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (_shop, operation) => operation(db) },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/credential-vault.server.js")]: { credentialVaultReady: () => false, openCredential() {}, sealCredential: () => "fixture-encrypted-hash" },
  });
  await api.prepareAudiencePage(connection, { graphql: async () => ({ json: async () => ({ data: { nodes: [{ id: "gid://shopify/Customer/42", email: "fixture@example.test", verifiedEmail: true }] } }) }) }, now);
  assert.equal(writes.length, 1); assert.equal(writes[0].create.consentId, "c1"); assert.equal(writes[0].update.status, "accepted"); assert.ok(!JSON.stringify(writes).includes("fixture@example.test"));
  await assert.rejects(api.prepareAudiencePage(connection, { graphql: async () => ({ json: async () => ({ data: { nodes: [{ id: "gid://shopify/Customer/99", email: "other@example.test", verifiedEmail: true }] } }) }) }, now), /unavailable/);
});
