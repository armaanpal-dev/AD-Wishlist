import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { reviewCampaign } from "../app/utils/campaign-review.js";
import { load, root } from "./helpers/modules.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";

const now = new Date("2026-12-02T12:00:00Z");
const draft = () => ({
  id: "draft1", status: "active", control: {}, remote: { campaign: "1", adset: "2", creative: "3", ad: "4" },
  config: { name: "Synthetic review", currency: "USD", dailyBudget: "1000", spendCap: "10000", startAt: "2026-11-25T00:00:00Z", endAt: "2026-12-08T00:00:00Z" },
  observed: { asOf: now.toISOString(), campaign: { status: "ACTIVE", spendCap: "10000" }, adset: { status: "ACTIVE", dailyBudget: "1000" }, ad: { status: "ACTIVE" } },
  metrics: { asOf: now.toISOString(), available: true, preset: "last_30d", clickWindow: "7d_click", viewWindow: "1d_view", reportTime: "conversion", currency: "USD", start: "2026-11-02", end: "2026-12-01", spend: "150", impressions: "10000", clicks: "300", actions: [], values: [], roas: [] },
});

test("campaign review compares exact traffic cost and keeps overlapping conversion reports out of advice", () => {
  const row = draft(); row.metrics.roas = [{ type: "purchase", value: "100" }, { type: "omni_purchase", value: "100" }];
  const result = reviewCampaign(row, "0.5", now);
  assert.equal(result.available, true); assert.equal(result.decision, "within-target");
  assert.equal(result.cpc, "0.500000"); assert.equal(result.ctr, "3.00"); assert.equal(result.cpm, "15.000000");
  assert.equal(reviewCampaign(row, "0.499999", now).decision, "review-cost");
  row.metrics.spend = "150.000001";
  assert.equal(reviewCampaign(row, "0.5", now).cpc, "0.500000");
  assert.equal(reviewCampaign(row, "0.5", now).decision, "review-cost");
  row.metrics.clicks = "99999999999999999999"; row.metrics.impressions = "99999999999999999999";
  assert.equal(reviewCampaign(row, "0.5", now).ctr, "100.00");
});

test("freshness, account settings, schedule and unresolved controls withhold campaign advice", () => {
  const cases = [
    row => { row.metrics.asOf = "2026-12-01T11:59:59Z"; },
    row => { row.metrics.asOf = "2026-12-02T12:00:01Z"; },
    row => { row.observed.asOf = "2026-12-01T11:59:59Z"; },
    row => { row.metrics.asOf = "2026-12-02T11:59:59Z"; },
    row => { row.metrics.currency = "EUR"; },
    row => { row.metrics.preset = "lifetime"; },
    row => { row.metrics.end = "2026-11-29"; },
    row => { row.metrics.end = "2026-12-03"; },
    row => { row.metrics.start = "2026-02-30"; },
    row => { row.metrics.start = "2026-10-01"; },
    row => { row.config.endAt = now.toISOString(); },
    row => { row.config.startAt = "2026-12-03T00:00:00Z"; },
    row => { row.status = "control_uncertain"; },
    row => { row.control = { intent: "budget" }; },
    row => { row.pendingStep = "ad"; },
    row => { delete row.remote.ad; },
    row => { row.observed.campaign.status = "PAUSED"; },
    row => { row.observed.ad.status = "PAUSED"; },
    row => { row.observed.adset.dailyBudget = "999"; },
    row => { row.observed.campaign.spendCap = "999"; },
    row => { row.metrics.available = false; },
    row => { row.metrics.spend = null; },
    row => { row.metrics.clicks = "1e3"; },
  ];
  for (const change of cases) { const row = draft(); change(row); assert.equal(reviewCampaign(row, "0.5", now).available, false, change.toString()); }
  for (const target of ["", "0", "-1", "NaN", "1e3", "0.0000001", "9".repeat(1000)]) assert.equal(reviewCampaign(draft(), target, now).available, false);
});

test("low samples and zero denominators stay unknown rather than claiming poor or free performance", () => {
  const row = draft(); row.metrics.clicks = "0"; row.metrics.impressions = "0"; row.metrics.spend = "0";
  const result = reviewCampaign(row, "0.5", now);
  assert.equal(result.available, false); assert.equal(result.cpc, null); assert.equal(result.ctr, null); assert.equal(result.cpm, null);
  row.metrics.clicks = "99"; row.metrics.impressions = "1000"; row.metrics.spend = "50";
  assert.equal(reviewCampaign(row, "0.5", now).available, false);
  row.metrics.clicks = "100";
  assert.equal(reviewCampaign(row, "0.5", now).available, true);
  row.status = "paused"; row.observed.campaign.status = "PAUSED";
  assert.equal(reviewCampaign(row, "0.5", now).available, true);
});

test("campaign review loader uses only this shop's cached drafts and performs no provider writes", async () => {
  const row = draft(), queries = [];
  const route = await load("app/routes/app.ad-campaigns.jsx", {
    "react-router": { Form() {}, useActionData() {}, useLoaderData() {} },
    "../styles/settings.css?url": { default: "settings.css" }, "../styles/ad-campaigns.css?url": { default: "ad-campaigns.css" }, "../styles/analytics.css?url": { default: "analytics.css" },
    [path.join(root, "app/db.server.js")]: { default: {
      adCampaignDraft: { findMany: async query => { queries.push(query); return [row]; } },
      adConnection: { findUnique: async query => { queries.push(query); return null; } },
    } },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: "fixture.myshopify.com" }, access: { role: "analyst" } }) } },
    [path.join(root, "app/utils/rollout.server.js")]: { roadmapForShop: () => true },
    [path.join(root, "app/utils/ad-oauth.server.js")]: { adOAuthReady: () => false, adOAuthConfig: () => null, adAccessToken: () => { throw new Error("Review must not request a provider token"); } },
  }, { Date: class extends Date { constructor(...args) { super(...(args.length ? args : [now])); } } }, { transform: source => source.slice(0, source.indexOf("export default function")) });
  const data = await route.loader({ request: new Request("https://app.test/app/ad-campaigns?reviewDraft=draft1&targetCpc=0.5") });
  assert.equal(data.review.available, true); assert.equal(data.canManage, false);
  assert.equal(queries[0].where.shop, "fixture.myshopify.com"); assert.equal(queries[1].where.shop_provider.shop, "fixture.myshopify.com");
  const unknown = await route.loader({ request: new Request("https://app.test/app/ad-campaigns?reviewDraft=another-shop&targetCpc=0.5") });
  assert.equal(unknown.review.available, false); assert.match(unknown.review.reason, /this store/);
  const html = await renderAdmin("app.ad-campaigns", data);
  assert.match(html, /Review cached performance/); assert.match(html, /method="get"/); assert.match(html, /cost per click: USD 0.500000/);
  assert.doesNotMatch(html, /name="confirmBudget"|name="confirmSpend"/); assert.match(html, /does not measure purchase profitability/);
});
