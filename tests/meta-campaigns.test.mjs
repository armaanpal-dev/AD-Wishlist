import test from "node:test";
import assert from "node:assert/strict";
import { metaBudget, validateMetaCampaign, metaCampaignStep } from "../app/utils/meta-campaigns.js";
import { metaCampaignApi, MetaCampaignError } from "../app/utils/meta-campaign-api.server.js";
import { campaignForm, campaignNow, metaCampaignFixture } from "./helpers/meta-campaign-fixture.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";
import { permissionForPath, canRole } from "../app/utils/roles.js";
import path from "node:path";
import { load, root } from "./helpers/modules.mjs";

test("Meta budgets use exact provider offsets without silently rounding amounts", () => {
  assert.equal(metaBudget("10.25", "USD"), "1025"); assert.equal(metaBudget("100000000", "USD"), "10000000000"); assert.equal(metaBudget("10", "JPY"), "10"); assert.equal(metaBudget("10.25", "BHD"), "1025"); assert.equal(metaBudget("0.01", "INR"), "1");
  for (const [value, currency] of [["1.1", "JPY"], ["1.111", "USD"], ["-10", "USD"], ["Infinity", "USD"], ["0", "USD"], ["1", "XYZ"]]) assert.throws(() => metaBudget(value, currency));
});
test("draft validation rejects invalid UTC schedules, missing rights and bad assets", () => {
  const parsed = validateMetaCampaign(campaignForm(), campaignNow); assert.equal(parsed.dailyBudget, "1025"); assert.equal(parsed.startAt, "2026-12-01T12:00:00.000Z");
  for (const values of [{ terms: "" }, { startAt: "2026-11-30T12:01" }, { startAt: "2026-02-30T12:00" }, { endAt: "2027-05-01T12:00" }, { spendCap: "1" }, { pageId: "1/ads" }, { imageHash: "untrusted" }]) assert.throws(() => validateMetaCampaign(campaignForm(values), campaignNow));
});
test("paused publication creates four linked objects and no ACTIVE delivery write", async () => {
  const f = await metaCampaignFixture(), draft = await f.create(); assert.equal(f.state.calls.length, 0); assert.match(draft.linkUrl, /^https:\/\/fixture.myshopify.com\/pages\/wishlist\?wg_campaign=[a-f0-9]{48}$/);
  assert.equal((await f.publish(draft.id)).success, true); assert.equal(f.state.drafts[0].status, "paused");
  const writes = f.state.calls.filter(row => row.write); assert.equal(writes.length, 4);
  assert.ok(writes.every(row => row.body.status !== "ACTIVE"));
  assert.equal(writes[0].body.status, "PAUSED"); assert.equal(writes[1].body.campaign_id, f.state.drafts[0].remote.campaign);
  const targeting = JSON.parse(writes[1].body.targeting); assert.deepEqual(targeting.custom_audiences, [{ id: "22" }]); assert.equal(targeting.targeting_automation.advantage_audience, 0);
  assert.equal(writes[1].body.daily_budget, "1025"); assert.equal(writes[0].body.spend_cap, "10000");
  assert.equal(JSON.parse(writes[3].body.creative).creative_id, f.state.drafts[0].remote.creative);
  assert.equal(JSON.parse(writes[2].body.object_story_spec).link_data.link, draft.linkUrl);
  assert.ok(writes.every(row => row.options.headers.Authorization === "Bearer synthetic-access" && row.body.appsecret_proof));
  await assert.rejects(f.publish(draft.id), error => error.status === 409); assert.equal(f.state.calls.filter(row => row.write).length, 4);
});

for (const step of ["campaign", "adset", "creative", "ad"]) test(`known Meta rejection resumes only missing steps: ${step}`, async () => {
  const f = await metaCampaignFixture(), row = await f.create(); f.state.failStep = step; f.state.failMode = "reject";
  const result = await f.publish(row.id); assert.match(result.error, /code 100/); assert.doesNotMatch(result.error, /private upstream/); assert.equal(f.state.drafts[0].status, "rejected");
  const existing = { ...f.state.drafts[0].remote }; f.state.failStep = null; assert.equal((await f.publish(row.id)).success, true);
  for (const [name, id] of Object.entries(existing)) assert.equal(f.state.drafts[0].remote[name], id);
  assert.equal(f.state.remote.size, 4);
});

for (const mode of ["timeout", "local save failure"]) test(`uncertain outcome blocks duplicate creation and requires a verified object: ${mode}`, async () => {
  const f = await metaCampaignFixture(), row = await f.create();
  if (mode === "timeout") { f.state.failStep = "adset"; f.state.failMode = "timeout"; } else f.state.failSave = "adset";
  await f.publish(row.id); assert.equal(f.state.drafts[0].status, "uncertain"); assert.equal(f.state.drafts[0].pendingStep, "adset");
  const writes = f.state.calls.filter(row => row.write).length; await assert.rejects(f.publish(row.id), error => error.status === 409); assert.equal(f.state.calls.filter(row => row.write).length, writes);
  await assert.rejects(f.api.reconcileMetaCampaignDraft(f.context, row.id, "9999", f.now(), f.transport), error => error.status === 409);
  const remoteId = [...f.state.remote.values()].find(value => value.campaign_id)?.id;
  await f.api.reconcileMetaCampaignDraft(f.context, row.id, remoteId, f.now(), f.transport); f.state.failStep = null;
  assert.equal((await f.publish(row.id)).success, true); assert.equal(f.state.remote.size, 4);
});

test("interrupted worker is marked uncertain after its lease rather than repeating a pending create", async () => {
  const f = await metaCampaignFixture(), row = await f.create(); Object.assign(f.state.drafts[0], { status: "publishing", pendingStep: "campaign", lockToken: "old", lockedUntil: new Date(f.now().getTime() - 1) });
  await assert.rejects(f.publish(row.id), error => error.status === 409); assert.equal(f.state.drafts[0].status, "uncertain"); assert.equal(f.state.calls.length, 0);
});
test("roles, paid access and captured account guard publication before provider writes", async () => {
  const f = await metaCampaignFixture(); f.context.access.role = "analyst"; await assert.rejects(f.create(), error => error.status === 403); f.context.access.role = "marketing";
  f.state.paid = false; await assert.rejects(f.create(), error => error.status === 403); f.state.paid = true;
  const row = await f.create(); f.state.connection.accountId = "999"; await f.publish(row.id); assert.equal(f.state.calls.filter(row => row.write).length, 0);
  await assert.rejects(f.api.publishMetaCampaignDraft({ ...f.context, session: { shop: "other.myshopify.com" } }, row.id, f.now(), f.transport), error => error.status === 404);
});
test("provider API uses fixed hosts, refuses arbitrary resources and classifies unreadable write responses uncertain", async () => {
  const call = metaCampaignApi({ apiVersion: "v27.0", clientSecret: "synthetic" }, "synthetic", async () => new Response("not json"));
  await assert.rejects(call("https://attacker.test/ads", {}, true), error => error instanceof MetaCampaignError);
  await assert.rejects(call("act_1/campaigns", {}, true), error => error.uncertain === true);
});
for (const mode of ["currency", "audience", "image", "active parent", "active child", "disconnected"]) test(`Meta publication stops on changed destination or delivery state: ${mode}`, async () => {
  const f = await metaCampaignFixture(), row = await f.create(), transport = f.transport;
  const changed = async (url, options) => {
    const response = await transport(url, options), value = await response.json(), resource = new URL(url).pathname.split("/").at(-1);
    if (options.method === "GET") {
      if (mode === "currency" && resource === "act_1234567890") value.currency = "EUR";
      if (mode === "audience" && resource === "22") value.account_id = "999";
      if (mode === "image" && resource === "adimages") value.data = [];
      if (mode === "active parent" && value.status && !value.campaign_id && !value.adset_id) value.status = "ACTIVE";
      if (mode === "active child" && value.adset_id) value.status = "ACTIVE";
    } else if (mode === "disconnected") f.state.connection = null;
    return Response.json(value);
  };
  const result = await f.api.publishMetaCampaignDraft(f.context, row.id, f.now(), changed);
  assert.ok(result.error); assert.notEqual(f.state.drafts[0].status, "paused"); assert.equal(f.state.calls.filter(row => row.write && row.body.status === "ACTIVE").length, 0);
});
test("campaign screen exposes labelled copy/budget/schedule controls only to managers and distinguishes paused publication from activation", async () => {
  const f = await metaCampaignFixture(), row = await f.create();
  const html = await renderAdmin("app.ad-campaigns", { drafts: [row], canManage: true, ready: true, connection: f.state.connection });
  assert.match(html, /id="ad-dailyBudget"/); assert.match(html, /id="ad-startAt"/); assert.match(html, /name="confirmPaused"/); assert.match(html, /Activating is a separate confirmed action/);
  const analyst = await renderAdmin("app.ad-campaigns", { drafts: [row], canManage: false, ready: true }); assert.doesNotMatch(analyst, /name="confirmPaused"|Save local ad draft/);
  assert.equal(permissionForPath("/app/ad-campaigns", "POST"), "marketing.manage"); assert.equal(canRole("support", permissionForPath("/app/ad-campaigns")), false);
  assert.throws(() => metaCampaignStep(row, "ad"));
});
test("route requires paused confirmation and catches asynchronous reconciliation failures", async () => {
  const f = await metaCampaignFixture(), row = await f.create(); let calls = 0;
  const route = await load("app/routes/app.ad-campaigns.jsx", {
    "react-router": { Form() {}, useActionData() {}, useLoaderData() {} }, "../styles/settings.css?url": { default: "settings.css" }, "../styles/ad-campaigns.css?url": { default: "ad-campaigns.css" }, "../styles/analytics.css?url": { default: "analytics.css" },
    [path.join(root, "app/db.server.js")]: { default: f.db },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => f.context } },
    [path.join(root, "app/utils/ad-oauth.server.js")]: { adOAuthReady: () => true, adOAuthConfig: () => f.config },
    [path.join(root, "app/utils/rollout.server.js")]: { roadmapForShop: () => true },
    [path.join(root, "app/utils/meta-campaign-controls.server.js")]: { controlMetaCampaign() {} },
    [path.join(root, "app/utils/meta-campaign-assets.server.js")]: { ...f.assets },
    [path.join(root, "app/utils/ad-campaigns.server.js")]: { createMetaCampaignDraft() {}, publishMetaCampaignDraft: async () => { calls++; return { success: true }; }, reconcileMetaCampaignDraft: async () => { throw new Response("No matching object", { status: 409 }); } },
  }, {}, { transform: source => source.slice(0, source.indexOf("export default function")) });
  const send = values => route.action({ request: new Request("https://app.test/app/ad-campaigns", { method: "POST", body: new URLSearchParams({ id: row.id, ...values }) }) });
  assert.match((await send({ intent: "publish" })).error, /Confirm paused/); assert.equal(calls, 0);
  assert.equal((await send({ intent: "publish", confirmPaused: "on" })).success, true); assert.equal(calls, 1);
  assert.equal((await send({ intent: "reconcile", remoteId: "999" })).error, "No matching object");
  f.state.connection.apiVersion = "v26.0"; assert.equal((await route.loader({ request: new Request("https://app.test/app/ad-campaigns") })).ready, false);
});
