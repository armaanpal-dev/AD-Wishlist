import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { reconcileAmounts, reconcileOrder } from "../app/utils/order-reconciliation.server.js";
import { load, root } from "./helpers/modules.mjs";

const markedLine = overrides => ({ id: 101, product_id: 11, variant_id: 22, quantity: 2, price: "10.00", discount_allocations: [{ amount: "2.00" }], properties: [{ name: "_eventType", value: "PURCHASE" }, { name: "_wishlistId", value: "w1" }], ...overrides });
const order = overrides => ({ id: 123, updated_at: "2026-10-27T12:00:00Z", currency: "USD", financial_status: "paid", refunds: [], line_items: [markedLine()], ...overrides });
const refund = overrides => ({ id: 501, refund_line_items: [{ id: 601, line_item_id: 101, quantity: 1, subtotal: "9.00", ...overrides }] });

test("reconciles discounts, partial/full refunds, unpaid orders, and cancellations exactly", () => {
  assert.equal(reconcileAmounts(order())[0].netRevenue, "18.000000");
  const partial = reconcileAmounts(order({ financial_status: "partially_refunded", refunds: [refund()] }))[0];
  assert.equal(partial.netRevenue, "9.000000"); assert.equal(partial.refundedRevenue, "9.000000");
  for (const status of ["pending", "authorized", "unpaid", "voided", "refunded"]) assert.equal(reconcileAmounts(order({ financial_status: status }))[0].netRevenue, "0.000000");
  assert.equal(reconcileAmounts(order({ cancelled_at: "2026-10-27T12:00:00Z" }))[0].netRevenue, "0.000000");
  for (const status of ["partially_paid", "unknown"]) assert.equal(reconcileAmounts(order({ financial_status: status }))[0].netRevenue, null);
});
test("tax-inclusive prices subtract refunded tax; shop money wins over presentment", () => {
  const result = reconcileAmounts(order({ taxes_included: true, refunds: [refund({ subtotal: "900", subtotal_set: { shop_money: { amount: "8", currency_code: "USD" } }, total_tax: "1" })] }))[0];
  assert.equal(result.netRevenue, "9.000000"); assert.equal(result.refundedRevenue, "9.000000");
  assert.equal(reconcileAmounts(order({ taxes_included: true, refunds: [refund()] }))[0].netRevenue, null);
});
test("refunds of unmarked lines with the same variant never reduce attributed lines", () => {
  const result = reconcileAmounts(order({ line_items: [markedLine(), markedLine({ id: 102, properties: [] })], refunds: [refund({ line_item_id: 102 })] }))[0];
  assert.equal(result.netRevenue, "18.000000"); assert.equal(result.refundedRevenue, "0.000000");
});
test("repeated refund entries deduplicate; contradictory entries or partial edits remain unknown", () => {
  assert.equal(reconcileAmounts(order({ refunds: [refund(), refund()] }))[0].netRevenue, "9.000000");
  assert.equal(reconcileAmounts(order({ refunds: [refund(), refund({ subtotal: "8" })] }))[0].netRevenue, null);
  assert.equal(reconcileAmounts(order({ line_items: [markedLine({ current_quantity: 1 })] }))[0].netRevenue, null);
  assert.equal(reconcileAmounts(order({ line_items: [markedLine({ current_quantity: 1 })], refunds: [refund()] }))[0].netRevenue, "9.000000");
});
for (const payload of [order({ refunds: undefined }), order({ refunds: [{ id: 1 }] }), order({ refunds: [refund({ subtotal: "bad" })] }), order({ refunds: [refund({ subtotal: "19" })] }), order({ refunds: [refund({ subtotal_set: { shop_money: { amount: "9", currency_code: "EUR" } } })] }), order({ line_items: [markedLine({ id: undefined })] })]) {
  test(`incomplete or inconsistent refund data is excluded: ${JSON.stringify(payload.refunds)}`, () => assert.equal(reconcileAmounts(payload)[0].netRevenue, null));
}

function fixture() {
  const events = [], snapshots = new Map();
  const match = (row, where) => Object.entries(where).every(([key, value]) => row[key] === value);
  const tx = {
    wishlist: { findFirst: async ({ where }) => where.shop === "a.myshopify.com" && where.id === "w1" ? { id: "w1" } : null },
    analytics: {
      findMany: async ({ where }) => events.filter(row => match(row, where)),
      create: async ({ data }) => { events.push({ ...data }); return data; },
      updateMany: async ({ where, data }) => { for (const row of events.filter(row => match(row, where))) Object.assign(row, data); },
    },
    orderReconciliation: {
      findUnique: async ({ where }) => snapshots.get(`${where.shop_orderId.shop}/${where.shop_orderId.orderId}`),
      upsert: async ({ where, create, update }) => { const key = `${where.shop_orderId.shop}/${where.shop_orderId.orderId}`; snapshots.set(key, snapshots.has(key) ? { ...snapshots.get(key), ...update } : create); },
      update: async ({ where, data }) => Object.assign(snapshots.get(`${where.shop_orderId.shop}/${where.shop_orderId.orderId}`), data),
    },
  };
  return { tx, events, snapshots, run: payload => reconcileOrder(tx, "a.myshopify.com", payload) };
}

test("replays, stale events and timestamp conflicts cannot double count or restore old revenue", async () => {
  const f = fixture(); await f.run(order()); assert.equal(f.events[0].netRevenue, "18.000000");
  assert.equal((await f.run(order())).duplicate, true); assert.equal(f.events.length, 1);
  await f.run(order({ updated_at: "2026-10-27T13:00:00Z", refunds: [refund()] })); assert.equal(f.events[0].netRevenue, "9.000000");
  assert.equal((await f.run(order())).stale, true); assert.equal(f.events[0].netRevenue, "9.000000");
  assert.equal((await f.run(order({ updated_at: "2026-10-27T13:00:00Z", cancelled_at: "2026-10-27T13:00:00Z" }))).conflicted, true); assert.equal(f.events[0].netRevenue, null);
  await f.run(order({ updated_at: "2026-10-27T14:00:00Z", cancelled_at: "2026-10-27T13:00:00Z" })); assert.equal(f.events[0].netRevenue, "0.000000");
  assert.equal(f.events[0].revenue, "18.000000"); assert.equal(f.events.length, 1);
});
test("order updates are shop-scoped and cannot change currency under a stored amount", async () => {
  const f = fixture(); await f.run(order());
  await f.run(order({ updated_at: "2026-10-27T13:00:00Z", currency: "EUR" }));
  assert.equal(f.events[0].currency, "USD"); assert.equal(f.events[0].netRevenue, null); assert.equal(f.events[0].financialStatus, "currency_changed");
  await reconcileOrder(f.tx, "b.myshopify.com", order()); assert.equal(f.events.length, 2); assert.equal(f.events[1].wishlistId, undefined);
});
test("missing lines remain unknown while cancelled missing lines contribute zero", async () => {
  const f = fixture(); await f.run(order());
  await f.run(order({ updated_at: "2026-10-27T13:00:00Z", line_items: [] })); assert.equal(f.events[0].netRevenue, null);
  await f.run(order({ updated_at: "2026-10-27T14:00:00Z", line_items: [], cancelled_at: "2026-10-27T14:00:00Z" })); assert.equal(f.events[0].netRevenue, "0.000000");
});

test("campaign attribution follows recorded refunds and is removed when variant markers disagree", async () => {
  const f = fixture();
  f.tx.campaignTouch = { findFirst: async () => ({ campaignId: "campaign1", wishlist: { customerId: "42" } }) };
  const payload = extra => order({ created_at: "2026-10-27T10:00:00Z", customer: { id: 42 }, line_items: [markedLine({ properties: [{ name: "_eventType", value: "PURCHASE" }, { name: "_wishlistId", value: "w1" }, { name: "_wgCampaignTouch", value: "a".repeat(48) }] })], ...extra });
  await f.run(payload()); assert.equal(f.events[0].campaignId, "campaign1");
  await f.run(payload({ updated_at: "2026-10-27T13:00:00Z", refunds: [refund()] })); assert.equal(f.events[0].campaignId, "campaign1"); assert.equal(f.events[0].netRevenue, "9.000000");
  await f.run(payload({ updated_at: "2026-10-27T14:00:00Z", line_items: [markedLine()] })); assert.equal(f.events[0].campaignId, null);
});
test("orders with no attribution skip persistence; malformed snapshots fail before writing", async () => {
  const f = fixture(); assert.equal((await f.run(order({ line_items: [markedLine({ properties: [] })] }))).skipped, true); assert.equal(f.snapshots.size, 0);
  for (const payload of [order({ updated_at: undefined }), order({ updated_at: "bad" }), order({ id: null }), order({ line_items: null })]) await assert.rejects(f.run(payload), error => error.status === 400);
});
for (const topic of ["ORDERS_UPDATED", "ORDERS_PAID", "ORDERS_CANCELLED", "UNRELATED"]) test(`order update route accepts only expected topics: ${topic}`, async () => {
  let calls = 0;
  const api = await load("app/routes/webhooks.orders_updated.jsx", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { webhook: async () => ({ shop: "a.myshopify.com", session: {}, topic, payload: order() }) } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (shop, fn) => { assert.equal(shop, "a.myshopify.com"); return fn({}); } },
    [path.join(root, "app/utils/order-reconciliation.server.js")]: { reconcileOrder: async () => { calls++; } },
    [path.join(root, "app/utils/gifts.server.js")]: { reconcileGiftOrder: async () => {} },
    [path.join(root, "app/utils/affiliates.server.js")]: { reconcileAffiliateOrder: async () => {} },
    [path.join(root, "app/db.server.js")]: { default: { loyaltyProgram: { findUnique: async () => null } } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
  });
  assert.equal((await api.action({ request: new Request("https://app.test", { method: "POST" }) })).status, 200);
  assert.equal(calls, topic === "UNRELATED" ? 0 : 1);
});

function loyaltyWebhook({ program = { enabled: true }, paid = true, failLoyalty = false } = {}) {
  const seen = { loyalty: [], locks: 0 };
  return load("app/routes/webhooks.orders_updated.jsx", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { webhook: async () => ({ shop: "a.myshopify.com", session: {}, topic: "ORDERS_PAID", payload: order() }) } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (shop, fn) => { seen.locks++; return fn({ tx: seen.locks }); } },
    [path.join(root, "app/utils/order-reconciliation.server.js")]: { reconcileOrder: async () => {} },
    [path.join(root, "app/utils/gifts.server.js")]: { reconcileGiftOrder: async () => {} },
    [path.join(root, "app/utils/affiliates.server.js")]: { reconcileAffiliateOrder: async () => {} },
    [path.join(root, "app/db.server.js")]: { default: { loyaltyProgram: { findUnique: async ({ where }) => { assert.equal(where.shop, "a.myshopify.com"); return program; } } } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => paid },
    [path.join(root, "app/utils/loyalty.server.js")]: {
      loyaltyProgram: row => ({ enabled: Boolean(row?.enabled), pointsPerUnit: 5 }),
      markRewardsUsed: async () => {},
      reconcileLoyaltyOrder: async (tx, shop, payload, options) => { if (failLoyalty) throw new Error("loyalty failed"); seen.loyalty.push({ tx, shop, id: payload.id, canEarn: options.canEarn }); },
    },
  }).then(api => ({ api, seen, run: () => api.action({ request: new Request("https://app.test", { method: "POST" }) }) }));
}

test("order webhooks also settle loyalty points, in their own locked step", async () => {
  const on = await loyaltyWebhook();
  assert.equal((await on.run()).status, 200);
  assert.equal(on.seen.loyalty.length, 1); assert.equal(on.seen.loyalty[0].canEarn, true); assert.equal(on.seen.loyalty[0].shop, "a.myshopify.com");
  assert.equal(on.seen.loyalty[0].tx.tx, 2, "loyalty runs after the purchase records are saved, in a separate transaction");
  for (const [options, label] of [[{ program: { enabled: false } }, "paused program"], [{ program: null }, "no program"], [{ paid: false }, "unpaid plan"]]) {
    const f = await loyaltyWebhook(options);
    await f.run();
    assert.equal(f.seen.loyalty[0].canEarn, false, `${label}: no new points, but refunds still apply`);
  }
  const failing = await loyaltyWebhook({ failLoyalty: true });
  assert.equal((await failing.run()).status, 200, "a loyalty error never fails the order webhook");
});
