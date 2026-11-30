import assert from "node:assert/strict";
import test from "node:test";
import { recordCampaignTouch, purchaseCampaign, validateCampaign, loadCampaignReports } from "../app/utils/campaigns.server.js";
import { reportRows } from "../app/utils/reports.js";
const now = new Date("2026-10-27T12:00:00Z"), token = "a".repeat(48);
const line = (overrides = {}) => ({ variant_id: 22, properties: [{ name: "_eventType", value: "PURCHASE" }, { name: "_wishlistId", value: "owner1" }, { name: "_wgCampaignTouch", value: token }], ...overrides });
const order = lines => ({ created_at: now.toISOString(), customer: { id: 42 }, line_items: lines });
test("campaign configuration validates sources, bounded names and control characters", () => {
  assert.deepEqual(validateCampaign(new URLSearchParams({ name: " Summer ", provider: "shopify" })), { name: "Summer", provider: "shopify" });
  for (const values of [{ name: "", provider: "shopify" }, { name: "x".repeat(81), provider: "meta" }, { name: "x\n", provider: "unknown" }, { name: "a\u0000b", provider: "shopify" }]) assert.throws(() => validateCampaign(new URLSearchParams(values)), error => error.status === 400);
});
test("campaign visits are shop scoped, deduplicated and bounded before allocating fresh proofs", async () => {
  let existing = null, count = 0, created = 0;
  const tx = { campaign: { findFirst: async query => { assert.equal(query.where.shop, "a.myshopify.com"); assert.equal(query.where.active, true); return { id: "campaign1" }; } }, campaignTouch: {
    findFirst: async query => { assert.equal(query.where.wishlistId, "owner1"); assert.equal(query.where.revokedAt, null); return existing; }, count: async () => count,
    create: async ({ data }) => { created++; existing = data; return data; },
  } };
  const first = await recordCampaignTouch(tx, "a.myshopify.com", { id: "owner1" }, token, now);
  assert.equal(first.expiresAt.toISOString(), "2026-11-03T12:00:00.000Z"); assert.match(first.token, /^[a-f0-9]{48}$/);
  assert.equal(await recordCampaignTouch(tx, "a.myshopify.com", { id: "owner1" }, token, now), first); assert.equal(created, 1);
  existing = null; count = 100; await assert.rejects(recordCampaignTouch(tx, "a.myshopify.com", { id: "owner1" }, token, now), error => error.status === 429);
});
test("order attribution requires agreement of every marked variant line and same shopper proof", async () => {
  let calls = 0, customer = "42";
  const tx = { campaignTouch: { findFirst: async query => {
    calls++; assert.equal(query.where.campaign.shop, "a.myshopify.com"); assert.equal(query.where.wishlistId, "owner1");
    assert.equal(query.where.createdAt.lte.toISOString(), now.toISOString()); assert.equal(query.where.expiresAt.gte.toISOString(), now.toISOString()); assert.equal(query.where.OR[1].revokedAt.gt.toISOString(), now.toISOString());
    return { campaignId: "campaign1", wishlist: { customerId: customer } };
  } } };
  assert.equal(await purchaseCampaign(tx, "a.myshopify.com", order([line(), line()]), "22", "owner1"), "campaign1");
  customer = "99"; assert.equal(await purchaseCampaign(tx, "a.myshopify.com", order([line()]), "22", "owner1"), null);
  customer = null; assert.equal(await purchaseCampaign(tx, "a.myshopify.com", order([line()]), "22", "owner1"), "campaign1");
  const prior = calls;
  for (const lines of [[line({ properties: [] })], [line(), line({ properties: line().properties.slice(0, 2) })], [line(), line({ properties: [...line().properties.slice(0, 2), { name: "_wgCampaignTouch", value: "b".repeat(48) }] })], [line({ properties: [...line().properties, { name: "_wgCampaignTouch", value: token }] })], [line({ properties: [{ name: "_eventType", value: "PURCHASE" }, { name: "_wishlistId", value: "other" }, { name: "_wgCampaignTouch", value: token }] })]]) assert.equal(await purchaseCampaign(tx, "a.myshopify.com", order(lines), "22", "owner1"), null);
  assert.equal(calls, prior);
});
test("expired, revoked and foreign-shop proofs cannot yield a campaign match", async () => {
  const tx = { campaignTouch: { findFirst: async () => null } };
  assert.equal(await purchaseCampaign(tx, "a.myshopify.com", order([line()]), "22", "owner1"), null);
  assert.equal(await purchaseCampaign(tx, "a.myshopify.com", { ...order([line()]), created_at: "bad" }, "22", "owner1"), null);
});
test("campaign reports query only the authenticated shop and preserve separate exact currency strings", async () => {
  const queries = [], window = { from: now, to: now };
  const db = { campaign: { findMany: async query => { queries.push(query); return [{ id: "campaign1", name: "Summer", provider: "meta", active: true, _count: { touches: 2 } }]; } }, analytics: { groupBy: async query => { queries.push(query); return [
    { campaignId: "campaign1", currency: "USD", _count: { _all: 2, netRevenue: 1 }, _sum: { revenue: "0.300003", netRevenue: "0.100001", refundedRevenue: "0.200002" } },
    { campaignId: "campaign1", currency: "EUR", _count: { _all: 1, netRevenue: 1 }, _sum: { revenue: "5", netRevenue: "5", refundedRevenue: "0" } },
  ]; } } };
  const report = await loadCampaignReports(db, "a.myshopify.com", window);
  assert.ok(queries.every(query => query.where.shop === "a.myshopify.com")); assert.equal(report[0].unreconciled, 1); assert.equal(report[0].purchases, 3);
  assert.equal(report[0].netRevenue[1].amount, "0.100001"); assert.equal(reportRows({ campaigns: report }, "campaigns").length, 3);
});

test("creator campaign proofs snapshot eligible variants and rate, and paused collections reject fresh tracking", async () => {
  let active = true, written;
  const tx = { campaign: { findFirst: async () => ({ id: "campaign1", creator: { active, commissionBps: 1250, list: { visibility: "public", kind: "favorites", entries: [{ item: { variantId: "22" } }, { item: { variantId: "22" } }, { item: { variantId: "23" } }] } } }) }, campaignTouch: { findFirst: async () => null, count: async () => 0, create: async ({ data }) => { written = data; return data; } } };
  await recordCampaignTouch(tx, "a.myshopify.com", { id: "owner1" }, token, now);
  assert.equal(written.creatorBps, 1250); assert.deepEqual(written.creatorVariants, ["22", "23"]);
  active = false; await assert.rejects(recordCampaignTouch(tx, "a.myshopify.com", { id: "owner1" }, token, now), error => error.status === 404);
});
