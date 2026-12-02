import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { campaignProfit, loadCampaignProfit, saveCampaignCosts } from "../app/utils/campaign-profit.server.js";
import { load, root } from "./helpers/modules.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";
import { permissionForPath } from "../app/utils/roles.js";

const now = new Date("2026-12-01T00:00:00Z"), window = { days: 30, from: new Date("2026-11-01T00:00:00Z"), to: now }, shop = "fixture.myshopify.com";
const event = overrides => ({ id: "purchase1", orderId: "1", variantId: "22", currency: "USD", quantity: 1, netRevenue: "100.000001", refundedRevenue: "0", financialStatus: "paid", ...overrides });
const costs = (events, overrides = {}) => ({ currency: "USD", investment: "20", goodsCosts: "30", otherCosts: "10", sourceFingerprint: campaignProfit(events, "USD").fingerprint, ...overrides });

function fixture() {
  const state = { events: [event()], reviews: [], queries: [], audits: [], role: "marketing", locks: 0 };
  const check = query => { assert.equal(query.where.shop, shop); state.queries.push(query); };
  const client = {
    campaign: { findFirst: async query => { check(query); return query.where.id === "campaign1" ? { id: "campaign1", name: "Synthetic campaign" } : null; }, findMany: async query => { check(query); return [{ id: "campaign1", name: "Synthetic campaign" }]; } },
    analytics: { findMany: async query => { check(query); assert.equal(query.where.campaignId, "campaign1"); assert.equal(query.where.eventType, "PURCHASE"); assert.equal(query.take, 10001); return structuredClone(state.events); } },
    campaignCostReview: {
      findMany: async query => { check(query); assert.equal(query.take, 30); return state.reviews; },
      findFirst: async query => { check(query); assert.equal(query.where.windowEnd.toISOString(), now.toISOString()); return state.reviews.find(row => row.campaignId === query.where.campaignId && row.currency === query.where.currency && row.windowStart.toISOString() === query.where.windowStart.toISOString() && row.windowEnd.toISOString() === query.where.windowEnd.toISOString()) || null; },
      create: async ({ data }) => { const row = { id: "cost1", ...data, revision: 1, updatedAt: now }; state.reviews.push(row); return row; },
      update: async ({ where, data }) => { const row = state.reviews.find(item => item.id === where.id); Object.assign(row, { ...data, revision: row.revision + 1 }); return row; },
    },
    auditEntry: { create: async ({ data }) => state.audits.push(data) },
  };
  const form = (overrides = {}) => new URLSearchParams({ intent: "reviewCosts", campaignId: "campaign1", currency: "USD", days: "30", asOf: now.toISOString(), sourceFingerprint: campaignProfit(state.events, "USD").fingerprint, revision: String(state.reviews[0]?.revision || 0), investment: "20", goodsCosts: "30", otherCosts: "10", completeCosts: "on", ...overrides });
  return { client, state, form };
}

test("campaign contribution keeps six-place money exact, currencies separate and ROI distinct from ROAS", () => {
  const events = [event(), event({ id: "euro", currency: "EUR", netRevenue: "999" })], result = campaignProfit(events, "USD", costs(events));
  assert.equal(result.available, true); assert.equal(result.profit, "40.000001"); assert.equal(result.roi, "200.00"); assert.equal(result.netRevenue, "100.000001"); assert.equal(result.purchases, 1);
  const loss = campaignProfit([event({ netRevenue: "0.000001" })], "USD", costs([event({ netRevenue: "0.000001" })], { investment: "0.000002", goodsCosts: "0", otherCosts: "0" }));
  assert.equal(loss.profit, "-0.000001"); assert.equal(loss.roi, "-50.00");
  const large = [event({ netRevenue: "999999999999999999.123456" })];
  assert.equal(campaignProfit(large, "USD", costs(large, { investment: "0", goodsCosts: "0", otherCosts: "0" })).profit, "999999999999999999.123456");
});

test("unknown, truncated, changed and missing-cost results never become zero or available profit", () => {
  for (const events of [[event({ netRevenue: null })], [event({ currency: null })], Array(10001).fill(event())]) assert.equal(campaignProfit(events, "USD").known, false);
  const events = [event()], review = costs(events);
  assert.equal(campaignProfit(events, "USD").available, false);
  for (const overrides of [{ netRevenue: "70" }, { refundedRevenue: "5" }, { quantity: 2 }, { id: "replacement" }, { financialStatus: "refunded" }]) {
    assert.equal(campaignProfit([event(overrides)], "USD", review).available, false);
  }
  assert.equal(campaignProfit([], "USD", review).available, false);
  assert.equal(campaignProfit(events, "USD", { ...review, currency: "EUR" }).available, false);
  const zero = campaignProfit([], "USD", costs([], { investment: "0", goodsCosts: "0", otherCosts: "0" }));
  assert.equal(zero.available, true); assert.equal(zero.profit, "0.000000"); assert.equal(zero.roi, null);
});

test("cost receipt is shop/campaign/window scoped and rejects unconfirmed, stale or malformed reviews", async () => {
  const f = fixture();
  await saveCampaignCosts(f.client, shop, f.form(), window, "42");
  const result = await loadCampaignProfit(f.client, shop, "campaign1", "USD", window);
  assert.equal(result.result.available, true); assert.equal(result.costs.investment, "20.000000"); assert.equal(f.state.audits[0].action, "campaign_costs_reviewed");
  for (const values of [{ completeCosts: "" }, { investment: "-1" }, { goodsCosts: "1.0000001" }, { otherCosts: "NaN" }, { investment: "100000000000000" }, { revision: "0" }, { sourceFingerprint: "b".repeat(64) }]) {
    await assert.rejects(saveCampaignCosts(f.client, shop, f.form(values), window, "42"), error => error instanceof Response);
  }
  assert.equal(f.state.reviews.length, 1); assert.equal(f.state.audits.length, 1);
  await assert.rejects(loadCampaignProfit(f.client, shop, "foreign", "USD", window), error => error.status === 404);
  f.state.events[0].netRevenue = "50";
  assert.equal((await loadCampaignProfit(f.client, shop, "campaign1", "USD", window)).result.available, false);
  await saveCampaignCosts(f.client, shop, f.form({ goodsCosts: "10" }), window, "42");
  assert.equal(f.state.reviews[0].revision, 2);
  assert.equal((await loadCampaignProfit(f.client, shop, "campaign1", "USD", window)).result.profit, "10.000000");
});

test("profit loader rejects overlarge/unknown purchase data and never selects customer identity", async () => {
  const f = fixture(); f.state.events = [event({ netRevenue: null })];
  await assert.rejects(saveCampaignCosts(f.client, shop, f.form(), window), error => error.status === 409);
  assert.equal(f.state.reviews.length, 0);
  const select = f.state.queries.find(query => query.select?.netRevenue).select;
  assert.ok(!Object.keys(select).some(key => /customer|email|wishlist/i.test(key)));
});

async function routeFixture() {
  const f = fixture(), context = { session: { shop }, access: { role: "marketing", staffId: "42" } };
  const route = await load("app/routes/app.campaign-profit.jsx", {
    "react-router": { Form() {}, Link() {}, useActionData() {}, useLoaderData() {} }, "../styles/settings.css?url": { default: "settings.css" }, "../styles/analytics.css?url": { default: "analytics.css" },
    [path.join(root, "app/db.server.js")]: { default: f.client },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => context } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (_shop, operation) => { f.state.locks++; return operation(f.client); } },
    [path.join(root, "app/utils/campaign-profit.server.js")]: { campaignProfit, loadCampaignProfit, saveCampaignCosts },
  }, { Buffer }, { transform: source => source.slice(0, source.indexOf("export default function")) });
  const params = new URLSearchParams({ campaignId: "campaign1", currency: "USD", days: "30", asOf: now.toISOString() });
  const url = `https://app.test/app/campaign-profit?${params}`;
  return { ...f, route, context, url };
}

test("profit route requires manager confirmation and exact displayed window, while analysts can only read", async () => {
  const f = await routeFixture();
  const send = (form = f.form(), url = f.url) => f.route.action({ request: new Request(url, { method: "POST", body: form }) });
  f.context.access.role = "analyst"; await assert.rejects(send(), error => error.status === 403); assert.equal(f.state.locks, 0); f.context.access.role = "marketing";
  assert.match((await send(f.form({ completeCosts: "" }))).error, /Confirm all costs/);
  assert.match((await send(f.form(), f.url.replace("currency=USD", "currency=EUR"))).error, /Refresh and review/);
  assert.equal((await send()).success, true); assert.equal(f.state.reviews.length, 1);
  assert.equal(permissionForPath("/app/campaign-profit", "GET"), "reports.read"); assert.equal(permissionForPath("/app/campaign-profit", "POST"), "marketing.manage");
});

test("profit exports freeze the period, preserve money and block stale or incomplete reviews", async () => {
  const f = await routeFixture();
  const download = () => f.route.loader({ request: new Request(`${f.url}&download=1`) });
  await assert.rejects(download(), error => error.status === 409);
  await saveCampaignCosts(f.client, shop, f.form(), window, "42");
  const csv = await download(); assert.equal(csv.headers.get("Cache-Control"), "private, no-store"); assert.match(await csv.text(), /40.000001/);
  const excel = await f.route.loader({ request: new Request(`${f.url}&download=1&format=xlsx`) }); assert.match(excel.headers.get("Content-Type"), /spreadsheetml/);
  f.state.events[0].refundedRevenue = "50";
  await assert.rejects(download(), error => error.status === 409);
});

test("saved cost periods remain discoverable after navigating back to the report", async () => {
  const f = await routeFixture();
  await saveCampaignCosts(f.client, shop, f.form(), window, "42");
  const data = await f.route.loader({ request: new Request(f.url) });
  assert.equal(data.reviews.length, 1); assert.equal(data.reviews[0].days, 30); assert.equal(data.reviews[0].asOf, now.toISOString());
  assert.equal(data.report.result.available, true);
});

test("profit screen labels manual costs, fixed period and causal limitations and withholds editing from analysts", async () => {
  const f = fixture(), report = await loadCampaignProfit(f.client, shop, "campaign1", "USD", window);
  const data = { campaigns: [{ id: "campaign1", name: "Synthetic campaign" }], campaignId: "campaign1", currency: "USD", days: 30, asOf: now.toISOString(), from: window.from.toISOString(), report, canManage: true };
  const html = await renderAdmin("app.campaign-profit", data);
  assert.match(html, /name="completeCosts" required/); assert.match(html, /merchant-entered costs/); assert.match(html, /causal lift/); assert.match(html, /name="sourceFingerprint"/);
  const analyst = await renderAdmin("app.campaign-profit", { ...data, canManage: false }); assert.doesNotMatch(analyst, /name="completeCosts"/);
});
