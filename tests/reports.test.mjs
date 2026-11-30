import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import ts from "typescript";
import { load, root } from "./helpers/modules.mjs";
import { csv, loadReports, reportRows, reportWindow, summarizeReports } from "../app/utils/reports.js";

test("report period boundaries are deterministic and invalid windows are rejected", () => {
  const now = new Date("2026-10-27T12:00:00Z");
  const window = reportWindow(new URLSearchParams("days=7"), now);
  assert.equal(window.from.toISOString(), "2026-10-20T12:00:00.000Z");
  assert.equal(window.to, now);
  for (const days of ["0", "-1", "all", "7 OR 1=1", "1000000000"]) assert.throws(() => reportWindow(new URLSearchParams({ days })), error => error.status === 400);
});

test("scheduled report links freeze the activity window and reject future/ancient dates", () => {
  const now = new Date("2026-10-27T12:00:00Z");
  const window = reportWindow(new URLSearchParams({ days: "7", asOf: "2026-10-20T12:00:00Z" }), now);
  assert.equal(window.from.toISOString(), "2026-10-13T12:00:00.000Z");
  for (const asOf of ["bad", "2027-01-01", "2020-01-01"]) assert.throws(() => reportWindow(new URLSearchParams({ asOf }), now), error => error.status === 400);
});

test("report arithmetic preserves currencies and distinguishes behavioral segments", () => {
  const events = [
    ["VIEW", "v1", "w1", 10, null, null], ["ADD", "v1", "w1", 4, null, null], ["ADD_TO_CART", "v1", "w1", 2, null, null],
    ["PURCHASE", "v1", "w1", 1, "USD", "0.100001"], ["PURCHASE", "v1", "w1", 1, "USD", "0.200001"], ["PURCHASE", "v1", "w1", 1, "EUR", "5"],
    ["ADD", "v2", "w2", 3, null, null], ["ADD_TO_CART", "v2", "w2", 1, null, null], ["ADD", "v3", "w3", 4, null, null], ["ADD", "v4", "w4", 1, null, null],
  ].map(([eventType, variantId, wishlistId, count, currency, revenue]) => ({ eventType, productId: "p1", variantId, wishlistId, currency, _count: { _all: count }, _sum: { revenue } }));
  const report = summarizeReports(events, [{ variantId: "v1", count: 6, inventory: 0, title: "Dress" }], 7);
  assert.equal(report.totals.PURCHASE, 3);
  assert.equal(report.funnel.saveToCart, 25);
  assert.deepEqual(report.products.find(row => row.variantId === "v1").revenue, [{ currency: "EUR", amount: "5.000000" }, { currency: "USD", amount: "0.300002" }]);
  const segments = Object.fromEntries(report.customers.map(row => [row.wishlistId, row.segment]));
  assert.equal(segments.w1, "Purchaser"); assert.equal(segments.w2, "High intent"); assert.equal(segments.w3, "Multiple saved products"); assert.equal(segments.w4, "Wishlist without purchase");
  assert.equal(report.inventory[0].outOfStock, true);
  assert.equal(report.inventory[0].dailySaveRate, 0.57);
  assert.equal(reportRows(report, "products").length, 6);
  assert.throws(() => reportRows(report, "unknown"), error => error.status === 400);
});

test("empty reports avoid invalid percentages and preserve unknown inventory", () => {
  const report = summarizeReports([], [{ variantId: "v", inventory: null, count: 1 }], 30);
  assert.equal(report.funnel.saveToCart, 0); assert.equal(report.inventory[0].outOfStock, false);
  assert.equal(reportRows(report, "customers").length, 1);
});

test("restock review suggestions never turn unknown stock or saved intent into forecast sales", () => {
  const report = summarizeReports([], [{ variantId: "unknown", count: 5, inventory: null }, { variantId: "out", count: 5, inventory: -2 }, { variantId: "low", count: 5, inventory: 2 }, { variantId: "enough", count: 5, inventory: 8 }], 30);
  assert.equal(report.inventory[0].savedCoverageGap, null); assert.equal(report.inventory[0].restockReview, "Check inventory");
  assert.equal(report.inventory[1].savedCoverageGap, 5); assert.equal(report.inventory[1].restockReview, "Review restocking");
  assert.equal(report.inventory[2].savedCoverageGap, 3); assert.equal(report.inventory[2].restockReview, "Review saved demand");
  assert.equal(report.inventory[3].savedCoverageGap, 0); assert.equal(report.inventory[3].restockReview, "Monitor");
  assert.equal(reportRows(report, "inventory")[0].at(-1), "Restock review");
});

test("size/color demand uses authoritative option metadata and reports unclassified historical demand", () => {
  const report = summarizeReports([], [
    { variantId: "v1", count: 3, inventory: 0, options: [{ name: "Size", value: "Small" }, { name: "Color", value: "Red" }, { name: "Color", value: "Red" }] },
    { variantId: "v2", count: 2, inventory: 4, options: [{ name: "Size", value: "Small" }, { name: "Color", value: "Blue" }] },
    { variantId: "v3", count: 4, inventory: null, title: "Red/Small (must not be parsed)" },
  ], 30);
  const size = report.optionDemand.find(row => row.option === "Size");
  assert.equal(size.saved, 5); assert.equal(size.outOfStock, 3); assert.equal(size.variants, 2);
  assert.equal(report.optionDemand.find(row => row.value === "Red").saved, 3);
  assert.equal(report.unclassifiedDemand, 4); assert.equal(reportRows(report, "options").length, 4);
});

test("paid/refund exports retain exact amounts and disclose unreconciled events", () => {
  const report = summarizeReports([{ eventType: "PURCHASE", productId: "11", variantId: "22", wishlistId: "w1", currency: "USD", _count: { _all: 3, netRevenue: 2 }, _sum: { revenue: "30.000003", netRevenue: "15.000002", refundedRevenue: "5.000001" } }], [], 30);
  assert.deepEqual(report.products[0].netRevenue, [{ currency: "USD", amount: "15.000002" }]);
  assert.equal(report.products[0].unreconciled, 1); assert.equal(report.customers[0].unreconciled, 1);
  const rows = reportRows(report, "products");
  assert.equal(rows[1][9], "15.000002"); assert.equal(rows[1][10], "5.000001"); assert.equal(rows[1][11], 1);
  assert.equal(reportRows(report, "customers")[1].at(-1), 1);
});

test("CSV escapes quotes, embedded newlines, unicode and formula injection", () => {
  const result = csv([["Title", "Amount"], ['Dress "red", silk\nNext', 12], ["=HYPERLINK(1)", "  +1"], ["@SUM(A1)", "-2"], ["مرحبا", null]]);
  assert.ok(result.startsWith("\uFEFF")); assert.ok(result.includes('"Dress ""red"", silk\nNext"'));
  assert.ok(result.includes('"\'=HYPERLINK(1)"')); assert.ok(result.includes('"\'  +1"')); assert.ok(result.includes('"\'@SUM(A1)"'));
  assert.ok(result.includes('"مرحبا",""'));
});

test("report queries isolate every source by shop and apply event dates", async () => {
  const calls = [];
  const capture = result => async query => { calls.push(query); return result; };
  const db = { analytics: { groupBy: capture([]), findMany: capture([]) }, wishlistItem: { groupBy: capture([]), findMany: capture([]) } };
  const window = reportWindow(new URLSearchParams());
  await loadReports(db, "a.myshopify.com", window);
  assert.equal(calls[0].where.shop, "a.myshopify.com");
  assert.equal(calls[0].where.createdAt.gte, window.from);
  assert.equal(calls[1].where.wishlist.shop, "a.myshopify.com");
  assert.equal(calls[2].where.wishlist.shop, "a.myshopify.com");
  assert.equal(calls[3].where.shop, "a.myshopify.com");
  assert.equal(calls[3].where.createdAt.lte, window.to);
  assert.equal(calls[3].take, 20001);
});

test("oversized cohort scans cannot export misleading partial counts", async () => {
  const db = { analytics: { groupBy: async () => [], findMany: async () => Array.from({ length: 20001 }, () => ({})) }, wishlistItem: { groupBy: async () => [], findMany: async () => [] } };
  const report = await loadReports(db, "a.myshopify.com", reportWindow(new URLSearchParams()));
  assert.equal(report.cohorts.available, false);
  assert.throws(() => reportRows(report, "cohorts"), error => error.status === 409);
  assert.equal(reportRows(report, "products").length, 1);
});

test("cohort download route authenticates, fixes the cutoff and protects CSV and Excel exports", async () => {
  let oversized = false, denied = false, authenticated = 0;
  class FixedDate extends Date { constructor(...args) { super(...(args.length ? args : ["2026-11-30T13:00:00Z"])); } }
  const queries = [];
  const db = { analytics: { groupBy: async () => [], findMany: async query => {
    queries.push(query); return oversized ? Array.from({ length: 20001 }, () => ({})) : [{ wishlistId: "fixture-owner", variantId: "11", eventType: "ADD", createdAt: "2026-11-02T12:00:00Z" }];
  } }, wishlistItem: { groupBy: async () => [], findMany: async () => [] } };
  const api = await load("app/routes/app.reports.jsx", {
    "react-router": { useLoaderData() {}, Form() {} }, "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: Symbol.for("react.fragment") },
    "../styles/analytics.css?url": { default: "analytics.css" },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => { authenticated++; if (denied) throw new Response("Denied", { status: 403 }); return { session: { shop: "a.myshopify.com" } }; } } },
    [path.join(root, "app/db.server.js")]: { default: db },
  }, { Buffer, Date: FixedDate }, { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } }).outputText : source });
  const run = format => api.loader({ request: new Request(`https://app.test/app/reports?download=cohorts&format=${format}&days=30&asOf=2026-11-30T12:00:00Z&shop=spoof.myshopify.com`) });
  const response = await run("csv");
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  const body = await response.text(); assert.match(body, /Wishlist activity retention/); assert.match(body, /2026-11-30T12:00:00.000Z/); assert.doesNotMatch(body, /fixture-owner/);
  const excel = await run("xlsx"); assert.match(excel.headers.get("Content-Type"), /spreadsheetml/); assert.equal(Buffer.from(await excel.arrayBuffer()).subarray(0, 2).toString(), "PK");
  assert.ok(queries.every(query => query.where.shop === "a.myshopify.com" && query.where.createdAt.lte.toISOString() === "2026-11-30T12:00:00.000Z"));
  oversized = true; await assert.rejects(run("csv"), error => error.status === 409);
  denied = true; await assert.rejects(run("csv"), error => error.status === 403);
  assert.equal(queries.length, 3); assert.equal(authenticated, 4);
});
