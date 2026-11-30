import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { evaluateSalesSeries, forecastWindow, summarizeSalesForecast } from "../app/utils/sales-forecast.js";
import { loadSalesForecast } from "../app/utils/sales-forecast.server.js";
import { permissionForPath, canRole } from "../app/utils/roles.js";
import { load, root } from "./helpers/modules.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";
const now = new Date("2026-11-30T15:00:00Z"), DAY = 86400000, variant = "gid://shopify/ProductVariant/22";
function history() {
  return Array.from({ length: 56 }, (_, day) => ({ id: `gid://shopify/Order/${day + 1}`, createdAt: new Date(forecastWindow(now).start.getTime() + day * DAY + 3600000).toISOString(), test: false, cancelledAt: null, displayFinancialStatus: "PAID", currentSubtotalPriceSet: { shopMoney: { amount: "20.10", currencyCode: "USD" } }, lineItems: { nodes: [{ currentQuantity: 2, variant: { id: variant } }], pageInfo: { hasNextPage: false } } }));
}
const stock = { id: variant, displayName: '<script>fixture</script>', inventoryQuantity: 3, inventoryItem: { tracked: true }, inventoryPolicy: "DENY" };
function provider(rows = history(), mutate = value => value, stockFailure = false) {
  const calls = [];
  return { calls, graphql: async (query, { variables }) => {
    calls.push({ query, variables });
    if (query.includes("ForecastStock")) { if (stockFailure) throw new Error("private upstream diagnostic"); return { json: async () => ({ data: { nodes: variables.ids.map(() => stock) } }) }; }
    const offset = Number(variables.after || 0), end = offset + 5;
    return { json: async () => mutate({ data: { shop: { createdAt: "2020-01-01T00:00:00Z" }, orders: { nodes: rows.slice(offset, end), pageInfo: { hasNextPage: end < rows.length, endCursor: String(end) } } } }) };
  } };
}

test("sales forecasts evaluate untouched later days and retain a perfect weekly baseline", () => {
  const result = evaluateSalesSeries(Array(56).fill(2));
  assert.equal(result.available, true); assert.equal(result.next7, 14); assert.equal(result.observed56, 112); assert.equal(result.holdoutMAE, 0); assert.equal(result.baselineMAE, 0); assert.equal(result.method, "Previous weekday");
  const pattern = Array.from({ length: 56 }, (_, i) => i % 7 + 1);
  assert.equal(evaluateSalesSeries(pattern).next7, 28);
});
test("sparse, malformed and deteriorating holdouts withhold estimates", () => {
  assert.equal(evaluateSalesSeries(Array(56).fill(0)).available, false);
  assert.equal(evaluateSalesSeries(Array(55).fill(2)).available, false);
  assert.equal(evaluateSalesSeries([...Array(55).fill(2), NaN]).available, false);
  // Early isolated weekday shocks select a mean, then a stable weekly pattern
  // makes that choice lose on genuinely later data. Holdout is never used to tune.
  const days = Array.from({ length: 56 }, (_, i) => i < 49 ? 2 + (i % 13 === 0 ? 20 : 0) : 2 + (i % 7 === 0 ? 20 : 0));
  const report = evaluateSalesSeries(days);
  assert.equal(report.available, false); assert.ok(report.holdoutMAE > report.baselineMAE); assert.equal(report.next7, undefined);
});
test("complete UTC sales separate currencies and current stock gaps without treating saved events as sales", () => {
  const orders = history(); orders[0].currentSubtotalPriceSet.shopMoney.currencyCode = "EUR";
  const result = summarizeSalesForecast(orders, new Map([[variant, stock]]), now);
  assert.equal(result.start, "2026-10-05T00:00:00.000Z"); assert.equal(result.end, "2026-11-30T00:00:00.000Z");
  assert.deepEqual(result.revenue.map(row => row.currency), ["EUR", "USD"]);
  assert.equal(result.revenue[0].available, false); assert.equal(result.variants[0].coverageGap, 11);
  assert.equal(summarizeSalesForecast(orders, new Map(), now).variants[0].coverageGap, null);
  assert.equal(summarizeSalesForecast(orders, new Map([[variant, { ...stock, inventoryQuantity: -3 }]]), now).variants[0].coverageGap, 14);
  assert.equal(summarizeSalesForecast(orders, new Map([[variant, { ...stock, inventoryItem: { tracked: false } }]]), now).variants[0].coverageGap, null);
});
test("test, cancelled, fully refunded and unpaid orders are excluded and deleted variants are accounted for", () => {
  const rows = history(); rows[0].test = true; rows[1].cancelledAt = now.toISOString(); rows[2].displayFinancialStatus = "REFUNDED"; rows[3].displayFinancialStatus = "PARTIALLY_PAID"; rows[4].lineItems.nodes[0].variant = null;
  const report = summarizeSalesForecast(rows, new Map(), now); assert.equal(report.excludedOrders, 4); assert.equal(report.unassignedUnits, 2);
  assert.equal(report.variants[0].observed56, 102);
});
for (const flaw of ["lines", "quantity", "money", "future", "date"]) test(`forecast fails closed for invalid ${flaw}`, async () => {
  const rows = history();
  if (flaw === "lines") rows[0].lineItems.pageInfo.hasNextPage = true;
  if (flaw === "quantity") rows[0].lineItems.nodes[0].currentQuantity = null;
  if (flaw === "money") rows[0].currentSubtotalPriceSet.shopMoney.amount = null;
  if (flaw === "future") rows[0].createdAt = now.toISOString();
  if (flaw === "date") rows[0].createdAt = "invalid";
  const report = await loadSalesForecast(provider(rows), now); assert.equal(report.available, false); assert.equal(report.variants, undefined);
});
test("Shopify history is paginated fully before forecasting, with live stock and no customer fields", async () => {
  const admin = provider(); const result = await loadSalesForecast(admin, now);
  assert.equal(result.available, true); assert.equal(result.orders, 56); assert.equal(result.variants[0].next7, 14); assert.equal(result.variants[0].coverageGap, 11);
  assert.equal(admin.calls.length, 13); assert.match(admin.calls[0].variables.query, /created_at:>='2026-10-05/);
  assert.doesNotMatch(admin.calls[0].query, /email|customer|shippingAddress|mutation/);
  assert.equal((await loadSalesForecast(provider(history(), value => value, true), now)).variants[0].coverageGap, null);
});
for (const flaw of ["permissions", "new shop", "missing cursor", "repeated cursor", "duplicate order", "limit"]) test(`incomplete Shopify history is withheld: ${flaw}`, async () => {
  const admin = provider(history(), value => {
    if (flaw === "permissions") value.errors = [{ message: "private diagnostic" }];
    if (flaw === "new shop") value.data.shop.createdAt = now.toISOString();
    if (flaw === "missing cursor") value.data.orders.pageInfo.endCursor = null;
    if (flaw === "repeated cursor") value.data.orders.pageInfo = { hasNextPage: true, endCursor: "0" };
    if (flaw === "duplicate order") value.data.orders.nodes.push(value.data.orders.nodes[0]);
    if (flaw === "limit") { value.data.orders.nodes = [{ ...history()[0], id: `gid://shopify/Order/${++admin.sequence}` }]; value.data.orders.pageInfo = { hasNextPage: true, endCursor: String(admin.sequence) }; }
    return value;
  }); admin.sequence = 0;
  const result = await loadSalesForecast(admin, now); assert.equal(result.available, false); assert.doesNotMatch(JSON.stringify(result), /private diagnostic/);
});
test("forecast page is permission-gated, explicit to run and explains model and stock limits", async () => {
  assert.equal(permissionForPath("/app/forecasts"), "reports.read"); assert.equal(canRole("support", permissionForPath("/app/forecasts")), false);
  let calls = 0;
  const route = await load("app/routes/app.forecasts.jsx", {
    "react/jsx-runtime": { jsx() {}, jsxs() {} }, "react-router": { Form() {}, useLoaderData() {}, redirect() {} }, "../styles/analytics.css?url": { default: "analytics.css" },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ admin: {}, session: { shop: "fixture.myshopify.com" } }) } },
    [path.join(root, "app/utils/forecast-jobs.server.js")]: { loadBackgroundForecast: async () => ({ job: null }), queueForecast() {}, cancelForecast() {} },
    [path.join(root, "app/utils/sales-forecast.server.js")]: { loadSalesForecast: () => { calls++; return { available: false }; } },
  }, {}, { transform: source => source.slice(0, source.indexOf("export default function")) });
  await route.loader({ request: new Request("https://app.test/app/forecasts") }); assert.equal(calls, 0);
  await route.loader({ request: new Request("https://app.test/app/forecasts?run=1") }); assert.equal(calls, 1);
  const html = await renderAdmin("app.forecasts", summarizeSalesForecast(history(), new Map([[variant, stock]]), now));
  assert.match(html, /Generate in background/); assert.match(html, /retrospective checks/); assert.match(html, /supplier lead times/); assert.match(html, /USD/); assert.doesNotMatch(html, /<script>fixture/);
  const empty = await renderAdmin("app.forecasts", { available: false, reason: "Incomplete history" }); assert.match(empty, /Incomplete history/); assert.doesNotMatch(empty, /<tbody>/);
});
