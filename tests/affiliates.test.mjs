import assert from "node:assert/strict";
import test from "node:test";
import { commissionAmount, affiliateBalances, reconcileAffiliateOrder, recordAffiliatePayout } from "../app/utils/affiliates.server.js";
const shop = "a.myshopify.com", proof = "a".repeat(48);
test("affiliate money stays exact, keeps currencies separate and exposes refund debt and unknown holds", () => {
  assert.equal(commissionAmount("0.000005", 1000), "0.000001"); assert.equal(commissionAmount("12.345678", 1250), "1.543210");
  assert.equal(commissionAmount("bad", 1000), null); assert.equal(commissionAmount("1", 5001), null);
  const rows = affiliateBalances([{ currency: "USD", commission: "3.000001" }, { currency: "EUR", commission: null }], [{ currency: "USD", amount: "5.000002" }]);
  assert.equal(rows.find(row => row.currency === "USD").balance, "-2.000001"); assert.equal(rows.find(row => row.currency === "EUR").held, true); assert.equal(rows.find(row => row.currency === "USD").held, false);
  assert.ok(affiliateBalances([{ currency: null, commission: null }, { currency: "USD", commission: "1" }], []).every(row => row.held));
});
function fixture() {
  const earnings = []; const guard = { sourceDate: new Date("2026-10-27T12:00:00Z"), conflicted: false };
  const event = { wishlistId: "buyer", variantId: "22", currency: "USD", netRevenue: "10.000001", campaignId: "campaign1", campaign: { creator: { id: "creator1", customerId: "99", commissionBps: 5000, active: false } } };
  const touch = { creatorBps: 1000, creatorVariants: ["22"] };
  const payload = { id: "123", created_at: "2026-10-27T10:00:00Z", updated_at: "2026-10-27T12:00:00Z", customer: { id: 42 }, line_items: [{ variant_id: 22, properties: [{ name: "_eventType", value: "PURCHASE" }, { name: "_wgCampaignTouch", value: proof }, { name: "_wishlistId", value: "buyer" }] }] };
  const tx = { orderReconciliation: { findUnique: async query => { assert.equal(query.where.shop_orderId.shop, shop); return guard; } }, analytics: { findMany: async query => { assert.equal(query.where.shop, shop); return [event]; } }, campaignTouch: { findFirst: async query => { assert.equal(query.where.wishlistId, "buyer"); assert.equal(query.where.campaign.shop, shop); assert.ok(query.where.expiresAt.gte); return touch; } }, affiliateEarning: {
    findMany: async () => earnings,
    upsert: async ({ create, update }) => { if (earnings.length) Object.assign(earnings[0], update); else earnings.push(create); },
  } };
  return { earnings, event, touch, guard, payload, run: () => reconcileAffiliateOrder(tx, shop, payload) };
}
test("creator earnings honor snapshot terms after a program pauses, and refunds update rather than duplicate", async () => {
  const f = fixture(); await f.run(); assert.equal(f.earnings[0].commission, "1.000000"); assert.equal(f.earnings[0].basisPoints, 1000);
  await f.run(); assert.equal(f.earnings.length, 1);
  f.event.netRevenue = "4.5"; f.touch.creatorBps = 2000; await f.run(); assert.equal(f.earnings[0].commission, "0.450000");
  f.event.netRevenue = null; await f.run(); assert.equal(f.earnings[0].commission, null);
  f.payload.financial_status = "refunded"; await f.run(); assert.equal(f.earnings[0].commission, "0.000000");
  f.guard.conflicted = true; await f.run(); assert.equal(f.earnings[0].commission, null);
});
test("creator self-purchases, unsnapshotted variants and stale order updates cannot accrue new money", async () => {
  const self = fixture(); self.payload.customer.id = 99; await self.run(); assert.equal(self.earnings.length, 0);
  const variant = fixture(); variant.touch.creatorVariants = ["other"]; await variant.run(); assert.equal(variant.earnings.length, 0);
  const stale = fixture(); stale.guard.sourceDate = new Date("2026-10-28"); await stale.run(); assert.equal(stale.earnings.length, 0);
});
test("disappearing markers hold previous earnings; missing creator relations never crash reconciliation", async () => {
  const f = fixture(); await f.run(); f.payload.line_items = []; f.event.campaign = null; f.event.campaignId = null;
  await f.run(); assert.equal(f.earnings[0].commission, null); assert.equal(f.earnings.length, 1);
});
test("external payment bookkeeping is confirmed, bounded by available earnings, and idempotent", async () => {
  let payout = null, held = false; const audits = [];
  const tx = { creator: { findFirst: async query => { assert.equal(query.where.shop, shop); return { id: "creator1" }; } }, affiliateEarning: { aggregate: async () => ({ _sum: { commission: "10.000001" }, _count: { _all: 1, commission: held ? 0 : 1 } }), count: async () => 0 }, affiliatePayout: {
    findUnique: async () => payout, aggregate: async () => ({ _sum: { amount: "0" } }), create: async ({ data }) => { payout = { id: "payout1", ...data }; return payout; },
  }, auditEntry: { create: async input => audits.push(input) } };
  const fields = { confirmed: "on", currency: "USD", amount: "5.000001", operationId: "12345678-1234-1234-1234-123456789abc", reference: "fixture-external-transfer" };
  await assert.rejects(recordAffiliatePayout(tx, shop, "creator1", new URLSearchParams({ ...fields, confirmed: "" }), "42"), error => error.status === 400);
  held = true; await assert.rejects(recordAffiliatePayout(tx, shop, "creator1", new URLSearchParams(fields), "42"), error => error.status === 409); held = false;
  await assert.rejects(recordAffiliatePayout(tx, shop, "creator1", new URLSearchParams({ ...fields, amount: "11" }), "42"), error => error.status === 409);
  const first = await recordAffiliatePayout(tx, shop, "creator1", new URLSearchParams(fields), "42");
  assert.equal((await recordAffiliatePayout(tx, shop, "creator1", new URLSearchParams(fields), "42")).id, first.id); assert.equal(audits.length, 1);
  await assert.rejects(recordAffiliatePayout(tx, shop, "creator1", new URLSearchParams({ ...fields, amount: "6" }), "42"), error => error.status === 409);
});
