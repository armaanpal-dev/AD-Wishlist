import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { load, root } from "./helpers/modules.mjs";
const current = "a.myshopify.com", remote = "b.myshopify.com", operationId = "12345678-1234-1234-1234-123456789abc";
async function fixture(role = "owner", expired = false) {
  const created = new Map(), audits = [];
  const context = { session: { shop: current }, access: { role, configured: true, staffId: "42" } };
  const client = { teamMember: { findMany: async query => { assert.equal(query.where.staffId, "42"); assert.ok(!query.where.role.in.includes("analyst")); assert.ok(query.where.verifiedUntil.gt); return [{ shop: remote }]; } }, session: { findMany: async query => query.where.shop.in.map(shop => ({ shop })) } };
  const tx = { session: { findFirst: async () => ({ id: "offline" }) }, teamMember: { findFirst: async query => expired && query.where.shop === remote ? null : { id: "member" } }, campaign: {
    findUnique: async ({ where }) => created.get(where.shop_operationId.shop), count: async () => 0,
    create: async ({ data }) => { created.set(data.shop, data); return data; },
  }, auditEntry: { create: async query => audits.push(query) } };
  const api = await load("app/utils/workspace-campaigns.server.js", { [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock() { throw new Error("Use test transaction"); } } });
  const form = name => { const fields = new URLSearchParams({ name: name || "Summer", provider: "shopify", operationId }); fields.append("shops", current); fields.append("shops", remote); return fields; };
  const run = fields => api.createWorkspaceCampaigns(client, context, fields || form(), async (_shop, callback) => callback(tx), () => new Date("2026-10-27"));
  return { run, form, created, audits };
}
test("cross-store campaign creation revalidates marketing proof and makes retries idempotent", async () => {
  const f = await fixture();
  assert.ok((await f.run()).every(row => row.status === "created_or_existing")); assert.equal(f.created.size, 2); assert.equal(f.audits.length, 2);
  assert.ok((await f.run()).every(row => row.status === "created_or_existing")); assert.equal(f.audits.length, 2);
  assert.ok((await f.run(f.form("Changed"))).every(row => row.status === "failed")); assert.equal(f.created.size, 2);
  assert.ok(f.audits.every(row => row.data.actor === "42" && row.data.details.sourceShop === current));
});
test("analysts and foreign targets are rejected before any store mutation", async () => {
  const analyst = await fixture("analyst"); await assert.rejects(analyst.run(), error => error.status === 403); assert.equal(analyst.created.size, 0);
  const f = await fixture(); const form = f.form(); form.append("shops", "foreign.myshopify.com");
  await assert.rejects(f.run(form), error => error.status === 403); assert.equal(f.created.size, 0);
});
test("proof expiry after selection yields an explicit partial result and no remote write", async () => {
  const f = await fixture("owner", true), results = await f.run();
  assert.equal(results[0].status, "created_or_existing"); assert.equal(results[1].status, "failed"); assert.equal(results[1].url, null); assert.equal(f.created.has(remote), false);
});
