import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { metaCampaignFixture } from "./helpers/meta-campaign-fixture.mjs";
import { parseMetaCampaignMetrics } from "../app/utils/meta-campaign-metrics.js";
import { requireNoLiveMetaCampaigns } from "../app/utils/ad-campaign-guard.server.js";
import { load, root } from "./helpers/modules.mjs";

async function ready() {
  const f = await metaCampaignFixture(), row = await f.create(); await f.publish(row.id); f.state.calls = [];
  f.control = (intent, values = {}, transport = f.transport) => f.controls.controlMetaCampaign(f.context, row.id, intent, new URLSearchParams({ revision: String(f.state.drafts[0].controlRevision), ...values }), f.now(), transport);
  return f;
}
test("activation requires current confirmation, starts children before parent and pause works without paid access", async () => {
  const f = await ready(); await assert.rejects(f.control("activate"), error => error.status === 400); assert.equal(f.state.calls.length, 0);
  assert.equal((await f.control("activate", { confirmSpend: "on" })).success, true);
  assert.equal(f.state.drafts[0].status, "active");
  const writes = f.state.calls.filter(row => row.write); assert.deepEqual(writes.map(row => new URL(row.url).pathname.split("/").at(-1)), [f.state.drafts[0].remote.adset, f.state.drafts[0].remote.ad, f.state.drafts[0].remote.campaign]);
  assert.ok(writes.every(row => row.body.status === "ACTIVE"));
  f.state.paid = false; f.state.rollout = false; assert.equal((await f.control("pause")).success, true); assert.equal(f.state.drafts[0].status, "paused");
});
test("stale financial review and disabled rollout do not make provider requests", async () => {
  const f = await ready(); await f.control("refresh"); f.state.calls = [];
  await assert.rejects(f.control("activate", { confirmSpend: "on", revision: "0" }), error => error.status === 409); assert.equal(f.state.calls.length, 0);
  f.state.rollout = false; await assert.rejects(f.control("activate", { confirmSpend: "on" }), error => error.status === 404); assert.equal(f.state.calls.length, 0);
  f.state.rollout = true; f.state.paid = false; await assert.rejects(f.control("activate", { confirmSpend: "on" }), error => error.status === 403);
});
test("budget update pauses first, persists verified amounts and never resumes automatically", async () => {
  const f = await ready(); await f.control("activate", { confirmSpend: "on" }); f.state.calls = [];
  const result = await f.control("budget", { confirmBudget: "on", dailyBudget: "12.25", spendCap: "150" });
  assert.equal(result.success, true); assert.equal(f.state.drafts[0].status, "paused"); assert.equal(f.state.drafts[0].config.dailyBudget, "1225"); assert.equal(f.state.drafts[0].config.spendCap, "15000");
  const writes = f.state.calls.filter(row => row.write); assert.equal(writes[0].body.status, "PAUSED"); assert.equal(writes[1].body.daily_budget, "1225"); assert.equal(writes[2].body.spend_cap, "15000"); assert.ok(!writes.some(row => row.body.status === "ACTIVE"));
});
for (const mode of ["budget", "targeting", "creative", "extra delivery", "pending stop"]) test(`activation is withheld before spending when review cannot be verified: ${mode}`, async () => {
  const f = await ready(), row = f.state.drafts[0];
  if (mode === "budget") f.state.remote.get(row.remote.adset).daily_budget = "99999";
  if (mode === "targeting") f.state.remote.get(row.remote.adset).targeting.targeting_automation.advantage_audience = 1;
  if (mode === "creative") f.state.remote.get(row.remote.creative).object_story_spec.link_data.link = "https://unreviewed.test";
  if (mode === "extra delivery") f.state.remote.set("7777", { id: "7777", campaign_id: row.remote.campaign });
  if (mode === "pending stop") f.state.stopJobs.push({ id: "pending", shop: f.context.session.shop });
  const result = await f.control("activate", { confirmSpend: "on" }).catch(error => ({ error }));
  assert.ok(result.error); assert.equal(f.state.calls.filter(row => row.write).length, 0);
});
test("lost activation reply triggers a stop attempt and does not blindly retry spending", async () => {
  const f = await ready(); f.state.failControl = "timeout";
  const result = await f.control("activate", { confirmSpend: "on" }); assert.ok(result.error); assert.equal(f.state.drafts[0].status, "paused");
  const writes = f.state.calls.filter(row => row.write); assert.equal(writes.at(-1).body.status, "PAUSED"); assert.equal(f.state.remote.get(f.state.drafts[0].remote.campaign).status, "PAUSED");
});
test("report refresh is read-only and preserves raw monetary strings and separate action metrics", async () => {
  const f = await ready(); assert.equal((await f.control("refresh")).success, true); assert.equal(f.state.calls.filter(row => row.write).length, 0);
  const metrics = f.state.drafts[0].metrics; assert.equal(metrics.spend, "12.50"); assert.equal(metrics.roas[0].value, "4"); assert.equal(metrics.clickWindow, "7d_click");
  const request = f.state.calls.find(row => row.url.includes("/insights")); assert.equal(request.body.date_preset, "last_30d"); assert.equal(request.body.action_report_time, "conversion");
  const absent = parseMetaCampaignMetrics({ data: [] }, "USD"); assert.equal(absent.available, false); assert.equal(absent.spend, undefined);
  assert.throws(() => parseMetaCampaignMetrics({ data: [{ ...metrics, account_currency: "EUR" }] }, "USD"));
});
test("active or uncertain campaigns guard credential removal", async () => {
  const f = await ready(); await requireNoLiveMetaCampaigns(f.db, f.context.session.shop);
  f.state.drafts[0].status = "active"; await assert.rejects(requireNoLiveMetaCampaigns(f.db, f.context.session.shop), error => error.status === 409);
});
test("stop queue survives source deletion, sends only PAUSED, confirms repeatedly and clears credentials", async () => {
  const f = await ready(), row = f.state.drafts[0]; await f.control("activate", { confirmSpend: "on" }); f.state.rollout = false;
  const records = await load("app/utils/meta-campaign-stop-records.server.js"); await records.prepareMetaCampaignStops(f.db, f.context.session.shop, f.now());
  assert.equal(f.state.stopJobs.length, 1); f.state.drafts = []; f.state.connection = null; f.state.calls = [];
  for (let i = 0; i < 3; i++) { assert.equal((await f.stops.runMetaCampaignStops(f.context.session.shop, f.now(), f.transport)).paused, 1); f.advance(60000); }
  assert.equal(f.state.stopJobs.length, 0); assert.ok(f.state.calls.filter(row => row.write).every(row => row.body.status === "PAUSED")); assert.equal(f.state.remote.get(row.remote.campaign).status, "PAUSED");
});
test("rollback cleanup is stop-only, marks local status paused and does not requeue completed paused rows", async () => {
  const f = await ready(); await f.control("activate", { confirmSpend: "on" }); f.state.rollout = false; f.state.calls = [];
  for (let i = 0; i < 4; i++) { await f.stops.runMetaCampaignStops(f.context.session.shop, f.now(), f.transport); f.advance(60000); }
  assert.equal(f.state.stopJobs.length, 0); assert.equal(f.state.drafts[0].status, "paused"); assert.ok(f.state.calls.filter(row => row.write).every(row => row.body.status === "PAUSED"));
});
test("failed stop delivery retries until the bounded credential deadline then requires operator review", async () => {
  const f = await ready(); await f.control("activate", { confirmSpend: "on" }); f.state.failControl = "reject";
  assert.equal((await f.stops.runMetaCampaignStops(f.context.session.shop, f.now(), f.transport)).failed, 1); assert.equal(f.state.stopJobs.length, 1);
  f.advance(48 * 3600000); assert.equal((await f.stops.runMetaCampaignStops(f.context.session.shop, f.now(), f.transport)).expired, 1); assert.equal(f.state.stopJobs.length, 0); assert.equal(f.state.drafts[0].status, "stop_unverified");
});

test("rollout-off authorization permits existing campaign reads/pause but rejects financial intents", async () => {
  const f = await ready();
  const client = { ...f.db, teamMember: { count: async () => 1, findUnique: async () => ({ role: "marketing" }) } };
  const auth = await load("app/utils/access.server.js", { [path.join(root, "app/db.server.js")]: { default: client } });
  const request = intent => new Request("https://app.test/app/ad-campaigns", { method: "POST", body: new URLSearchParams({ intent }) });
  const context = { ...f.context, sessionToken: { sub: "42" } };
  await auth.authorizeAdminContext(context, request("pause"), client, {});
  await auth.authorizeAdminContext(context, request("refresh"), client, {});
  await assert.rejects(auth.authorizeAdminContext(context, request("activate"), client, {}), error => error.status === 404);
  await assert.rejects(auth.authorizeAdminContext(context, request("budget"), client, {}), error => error.status === 404);
  await assert.rejects(auth.authorizeAdminContext({ ...context, session: { shop: "other.myshopify.com" } }, request("pause"), client, {}), error => error.status === 404);
});
test("shop erasure captures stop credentials before removing drafts and sessions", async () => {
  const f = await ready(), row = f.state.drafts[0]; let removed = false;
  const tx = new Proxy(f.db, { get(target, name) { if (name in target) return target[name]; return { findMany: async () => [], deleteMany: async () => {}, updateMany: async () => ({ count: 0 }) }; } });
  f.db.adCampaignDraft.deleteMany = async ({ where }) => { assert.equal(where.shop, f.context.session.shop); assert.equal(f.state.stopJobs[0].campaignId, row.remote.campaign); removed = true; f.state.drafts = []; };
  f.db.adConnection.updateMany = async () => ({ count: 1 }); f.db.auditEntry.deleteMany = async () => {}; f.db.campaign.deleteMany = async () => {};
  const privacy = await load("app/utils/privacy.server.js", { [path.join(root, "app/db.server.js")]: { default: { $transaction: operation => operation(tx) } } });
  await privacy.redactShop(f.context.session.shop); assert.ok(removed); assert.equal(f.state.stopJobs.length, 1); assert.equal(f.state.stopJobs[0].tokenEncrypted, "synthetic-saved-credential");
});
