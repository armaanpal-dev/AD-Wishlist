import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import ts from "typescript";
import { load, root } from "./helpers/modules.mjs";
import { loadCustomerValue, summarizeCustomerValue, customerValueRows } from "../app/utils/customer-value.server.js";
const owner = (id, customerId, items = 1) => ({ id, customerId, _count: { items } });
const node = (id, amount, orders, currency = "USD") => ({ id: `gid://shopify/Customer/${id}`, amountSpent: { amount, currencyCode: currency }, numberOfOrders: orders });

test("customer lifetime spend remains distinct from app revenue and keeps large currency values exact", () => {
  const report = summarizeCustomerValue([owner("w1", "42", 2), owner("w2", "gid://shopify/Customer/42", 1), owner("w3", "43"), owner("w4", "44")], [node("42", "100000000000000.300003", "3"), node("43", "5", "1", "EUR"), node("44", "0", "0")], [{ wishlistId: "w1", currency: "USD", _count: { _all: 2, netRevenue: 1 }, _sum: { netRevenue: "0.100001" } }, { wishlistId: "w2", currency: "USD", _count: { _all: 1, netRevenue: 1 }, _sum: { netRevenue: "0.200002" } }]);
  assert.equal(report.rows.length, 3); assert.equal(report.available, 3); assert.equal(report.rows[0].saved, 3);
  assert.equal(report.rows[0].lifetimeSpend, "100000000000000.300003"); assert.equal(report.rows[0].attributedPaid[0].amount, "0.300003"); assert.equal(report.rows[0].unreconciled, 1);
  assert.equal(report.rows[0].meanSpendPerOrder, "33333333333333.433334"); assert.equal(report.rows[2].meanSpendPerOrder, null);
  assert.equal(report.repeatPurchaserShare, 50); assert.equal(report.purchasers, 2); assert.equal(report.spendTotals.length, 2);
  const rows = customerValueRows(report); assert.equal(rows[1][5], "100000000000000.300003"); assert.equal(rows[1][8], "USD 0.300003");
});

test("missing/deleted/malformed Shopify values are unavailable rather than zero", () => {
  const report = summarizeCustomerValue([owner("w1", "42"), owner("w2", "43"), owner("w3", "44"), owner("w4", "bad"), owner("w5", "45")], [node("42", "1", "000"), node("43", "10", "18446744073709551616"), node("44", "bad", "2"), node("45", "0", "0")], []);
  assert.equal(report.available, 1); assert.equal(report.unavailable, 4); assert.equal(report.repeatPurchaserShare, null);
  assert.ok(report.rows.slice(0, 4).every(row => row.lifetimeSpend === null)); assert.equal(report.rows[4].lifetimeSpend, "0.000000");
});

test("mean lifetime spend rounds to six decimal places without floating-point arithmetic", () => {
  const report = summarizeCustomerValue([owner("w1", "42")], [node("42", "0.000001", "2")], []);
  assert.equal(report.rows[0].meanSpendPerOrder, "0.000001");
});

test("customer value loader uses shop-owned keyset cursors, bounded source data and no contact details", async () => {
  const calls = [];
  const db = { wishlist: {
    findFirst: async query => { calls.push(query); return { id: "cursor" }; },
    findMany: async query => { calls.push(query); return Array.from({ length: 51 }, (_, i) => owner(`w${String(i).padStart(2, "0")}`, String(i + 1))); },
  }, analytics: { groupBy: async query => { calls.push(query); return []; } } };
  const admin = { graphql: async (query, { variables }) => { assert.ok(!/email|phone|firstName|lastName/.test(query)); assert.equal(variables.ids.length, 50); return { json: async () => ({ data: { nodes: variables.ids.map(id => node(id.split("/").pop(), "0", "0")) } }) }; } };
  const report = await loadCustomerValue(db, admin, "a.myshopify.com", new URLSearchParams({ after: "cursor" }));
  assert.ok(calls.every(query => query.where.shop === "a.myshopify.com")); assert.equal(calls[1].where.id.gt, "cursor"); assert.equal(calls[1].take, 51); assert.equal(calls[2].where.wishlistId.in.length, 50);
  assert.equal(report.hasNext, true); assert.equal(report.next, "w49"); assert.equal(report.rows.length, 50); assert.equal(report.incomplete, false);
});

test("foreign cursors fail before querying customer data and Shopify outages are explicit", async () => {
  const db = { wishlist: { findFirst: async () => null, findMany: async () => [owner("w1", "42")] }, analytics: { groupBy: async () => [] } };
  const admin = { graphql: async () => { throw new Error("Unavailable"); } };
  await assert.rejects(loadCustomerValue(db, admin, "a.myshopify.com", new URLSearchParams({ after: "foreign" })), error => error.status === 404);
  await assert.rejects(loadCustomerValue(db, admin, "a.myshopify.com", new URLSearchParams({ after: "!" })), error => error.status === 400);
  const report = await loadCustomerValue(db, admin, "a.myshopify.com", new URLSearchParams());
  assert.equal(report.incomplete, true); assert.equal(report.rows[0].available, false);
});

test("unexpected Shopify node IDs are rejected without exposing another customer's values", async () => {
  const db = { wishlist: { findMany: async () => [owner("w1", "42")] }, analytics: { groupBy: async () => [] } };
  const report = await loadCustomerValue(db, { graphql: async () => ({ json: async () => ({ data: { nodes: [node("999", "100", "2")] } }) }) }, "a.myshopify.com", new URLSearchParams());
  assert.equal(report.incomplete, true); assert.equal(report.rows[0].available, false);
});

test("customer value exports require authentication and reject incomplete Shopify data", async () => {
  let incomplete = false, authenticated = 0;
  const report = summarizeCustomerValue([owner("w1", "42")], [node("42", "12.300001", "2")], []);
  const api = await load("app/routes/app.customer-value.jsx", {
    "react-router": { Link() {}, useLoaderData() {} }, "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: Symbol.for("react.fragment") },
    "../styles/analytics.css?url": { default: "analytics.css" },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => { authenticated++; return { session: { shop: "a.myshopify.com" }, admin: {} }; } } },
    [path.join(root, "app/db.server.js")]: { default: {} },
    [path.join(root, "app/utils/customer-value.server.js")]: { loadCustomerValue: async (_db, _admin, shop) => { assert.equal(shop, "a.myshopify.com"); return { ...report, incomplete }; }, customerValueRows },
  }, { Buffer }, { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } }).outputText : source });
  const run = format => api.loader({ request: new Request(`https://app.test/app/customer-value?download=page&format=${format}&shop=spoof.myshopify.com`) });
  const response = await run("csv"); assert.equal(response.headers.get("Cache-Control"), "private, no-store"); assert.match(await response.text(), /12.300001/);
  assert.equal((await run("xlsx")).headers.get("Content-Type"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  incomplete = true; await assert.rejects(run("csv"), error => error.status === 409); assert.equal(authenticated, 3);
});
