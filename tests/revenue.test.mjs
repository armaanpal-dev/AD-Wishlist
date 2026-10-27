import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { attributedPurchases, revenueSummary } from "../app/utils/revenue.server.js";
import { load, root } from "./helpers/modules.mjs";

const line = overrides => ({ product_id: 11, variant_id: 22, quantity: 3, price: "0.10", properties: [{ name: "_eventType", value: "PURCHASE" }, { name: "_wishlistId", value: "w1" }], ...overrides });
const purchase = overrides => attributedPurchases({ currency: "USD", line_items: [line(overrides)] })[0];

test("money is exact and discounts apply to the entire line", () => {
  assert.equal(purchase().revenue, "0.300000");
  assert.equal(purchase({ price: "10.25", quantity: 2, discount_allocations: [{ amount: "1.10" }, { amount: "0.40" }] }).revenue, "19.000000");
  assert.equal(purchase({ price: "10", quantity: 2, total_discount: "2" }).revenue, "18.000000");
  assert.equal(purchase({ price: "0", quantity: 1 }).revenue, "0.000000");
});

test("shop money takes priority over presentment values", () => {
  const result = purchase({ price: "100", price_set: { shop_money: { amount: "2.123456", currency_code: "KWD" } }, discount_allocations: [{ amount: "50", amount_set: { shop_money: { amount: "0.000001", currency_code: "KWD" } } }] });
  assert.equal(result.revenue, "6.370367");
  assert.equal(result.currency, "KWD");
});

for (const overrides of [{ price: "bad" }, { quantity: 0 }, { quantity: -1 }, { quantity: 1.5 }, { price: "-1" }, { price: "1.1234567" }, { price: "Infinity" }, { total_discount: "bad" }, { discount_allocations: [{ amount: "1" }] }, { discount_allocations: [{ amount_set: { shop_money: { amount: "0.1", currency_code: "EUR" } } }] }]) {
  test(`invalid money remains unpriced: ${JSON.stringify(overrides)}`, () => assert.equal(purchase(overrides).revenue, null));
}

test("unmarked lines are excluded and split marked lines are combined", () => {
  const rows = attributedPurchases({ currency: "USD", line_items: [line(), line({ quantity: 2 }), line({ properties: [] }), line({ variant_id: null })] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].revenue, "0.500000");
  assert.equal(rows[0].quantity, 5);
  assert.deepEqual(rows[0].wishlistIds, ["w1"]);
});

test("mixed currencies and partially invalid split lines cannot undercount", () => {
  for (const extra of [line({ price: "bad" }), line({ price_set: { shop_money: { amount: "1", currency_code: "EUR" } } })]) {
    assert.equal(attributedPurchases({ currency: "USD", line_items: [line(), extra] })[0].revenue, null);
  }
});

test("missing currency, malformed discounts, and database numeric overflow stay unpriced", () => {
  assert.equal(attributedPurchases({ line_items: [line()] })[0].revenue, null);
  assert.equal(purchase({ discount_allocations: {} }).revenue, null);
  assert.equal(purchase({ quantity: 2147483648 }).quantity, null);
  assert.equal(purchase({ price: "99999999999999", quantity: 2 }).revenue, null);
  assert.equal(attributedPurchases({ currency: "USD", line_items: [line({ quantity: 2147483647 }), line()] })[0].quantity, null);
});

test("summary isolates shops, currencies and unpriced history", async () => {
  const db = { analytics: {
    groupBy: async query => {
      assert.equal(query.where.shop, "a.myshopify.com");
      assert.equal(query.where.eventType, "PURCHASE");
      assert.deepEqual(query.by, ["currency"]);
      if (query._sum.netRevenue) return [{ currency: "USD", _sum: { netRevenue: "8.34", refundedRevenue: "4" } }];
      assert.deepEqual(query.where.revenue, { not: null });
      return [{ currency: "USD", _sum: { revenue: "12.34" } }, { currency: "EUR", _sum: { revenue: "5" } }];
    },
    count: async query => { assert.equal(query.where.shop, "a.myshopify.com"); if (query.where.OR.some(clause => Object.hasOwn(clause, "netRevenue"))) return 2; assert.equal(query.where.OR.length, 2); return 4; },
  } };
  assert.deepEqual(await revenueSummary(db, "a.myshopify.com"), { totals: [{ currency: "EUR", amount: "5" }, { currency: "USD", amount: "12.34" }], unpricedPurchases: 4, reconciled: [{ currency: "USD", amount: "8.34", refunded: "4" }], unreconciledPurchases: 2 });
});

test("webhook persists discounted split-line value once across retries", async () => {
  const rows = [];
  const tx = { analytics: { findFirst: async () => rows[0], create: async ({ data }) => rows.push(data) } };
  const api = await load("app/routes/webhooks.order_create.jsx", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { webhook: async () => ({ shop: "a.myshopify.com", session: {}, payload: { id: 123, currency: "USD", line_items: [line(), line({ quantity: 2 })] } }) } },
    [path.join(root, "app/db.server.js")]: { default: { wishlist: { findFirst: async () => ({ id: "w1" }) } } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (_shop, fn) => fn(tx) },
  });
  await api.action({ request: new Request("https://app.test") });
  await api.action({ request: new Request("https://app.test") });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].revenue, "0.500000");
  assert.equal(rows[0].currency, "USD");
  assert.equal(rows[0].quantity, 5);
});
