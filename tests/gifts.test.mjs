import assert from "node:assert/strict";
import test from "node:test";
import { retainedGiftQuantity, giftProgress, reconcileGiftOrder } from "../app/utils/gifts.server.js";
const line = { id: 101, variant_id: 22, quantity: 3, properties: [{ name: "_wgRegistryEntry", value: "entry1" }] };
const payload = overrides => ({ id: 123, updated_at: "2026-10-27T12:00:00Z", financial_status: "paid", refunds: [], line_items: [line], ...overrides });
test("gift counts follow paid retained quantities and never infer delivery", () => {
  assert.equal(retainedGiftQuantity(line, payload({})), 3);
  const refunded = payload({ financial_status: "partially_refunded", refunds: [{ id: 501, refund_line_items: [{ id: 601, line_item_id: 101, quantity: 1 }] }] });
  assert.equal(retainedGiftQuantity(line, refunded), 2);
  assert.equal(retainedGiftQuantity({ ...line, current_quantity: 1 }, refunded), 1);
  assert.equal(retainedGiftQuantity(line, payload({ cancelled_at: "2026-10-27" })), 0);
  assert.equal(retainedGiftQuantity(line, payload({ financial_status: "pending" })), 0);
  assert.equal(retainedGiftQuantity(line, payload({ refunds: undefined })), null);
  assert.equal(retainedGiftQuantity(line, payload({ financial_status: "partially_refunded" })), null);
  assert.equal(retainedGiftQuantity(line, payload({ refunds: [{ id: 501, refund_line_items: [{ id: 601, line_item_id: 101, quantity: 1 }, { id: 601, line_item_id: 101, quantity: 2 }] }] })), null);
});
test("public gift progress strips purchase records and exposes aggregate counts only", () => {
  const progress = giftProgress({ id: "entry1", desired: 3, giftPurchases: [{ quantity: 2 }, { quantity: null }] });
  assert.equal(progress.purchased, 2); assert.equal(progress.unverifiedPurchases, 1); assert.equal(progress.giftPurchases, undefined);
});
test("gift order updates isolate shop and variant, deduplicate retries, and reject stale/conflicting states", async () => {
  let guard = null; const purchases = new Map();
  const tx = {
    giftOrder: { findUnique: async () => guard, upsert: async ({ create, update }) => { guard = guard ? { ...guard, ...update } : { id: "guard1", ...create }; return guard; }, update: async ({ data }) => Object.assign(guard, data) },
    savedListEntry: { findMany: async query => { assert.equal(query.where.list.wishlist.shop, "a.myshopify.com"); assert.equal(query.where.list.kind.not, "favorites"); return [{ id: "entry1", item: { variantId: "22" } }]; } },
    giftPurchase: { updateMany: async ({ data }) => { for (const row of purchases.values()) Object.assign(row, data); }, upsert: async ({ create, update }) => purchases.set(create.entryId, purchases.has(create.entryId) ? { ...purchases.get(create.entryId), ...update } : create) },
  };
  await reconcileGiftOrder(tx, "a.myshopify.com", payload({})); assert.equal(purchases.get("entry1").quantity, 3);
  await reconcileGiftOrder(tx, "a.myshopify.com", payload({})); assert.equal(purchases.size, 1);
  await reconcileGiftOrder(tx, "a.myshopify.com", payload({ updated_at: "2026-10-27T13:00:00Z", line_items: [{ ...line, current_quantity: 2 }] })); assert.equal(purchases.get("entry1").quantity, 2);
  await reconcileGiftOrder(tx, "a.myshopify.com", payload({})); assert.equal(purchases.get("entry1").quantity, 2);
  await reconcileGiftOrder(tx, "a.myshopify.com", payload({ updated_at: "2026-10-27T13:00:00Z", cancelled_at: "2026-10-27" })); assert.equal(purchases.get("entry1").quantity, null); assert.equal(guard.conflicted, true);
  await reconcileGiftOrder(tx, "a.myshopify.com", payload({ updated_at: "2026-10-27T14:00:00Z", cancelled_at: "2026-10-27" })); assert.equal(purchases.get("entry1").quantity, 0);
});
