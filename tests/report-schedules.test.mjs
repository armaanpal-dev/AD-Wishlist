import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { load, root } from "./helpers/modules.mjs";
import { validJobAuthorization } from "../app/utils/job-auth.server.js";
import { serviceEnvironment, startServices } from "../scripts/start-services.mjs";

process.env.SHOPIFY_APP_URL = "https://app.test";

async function setup(mode = "accepted", report = "products") {
  const calls = [], updates = [];
  const schedule = { id: "schedule1", nextRunAt: new Date("2026-10-20T12:00:00Z"), intervalDays: 1, days: 30, report, format: "xlsx", attempts: 0 };
  const db = { settings: { findUnique: async () => ({ shopifyFlowEnabled: mode !== "disabled" }) }, reportSchedule: {
    findMany: async query => { assert.equal(query.where.shop, "a.myshopify.com"); return [schedule]; },
    updateMany: async query => { if (query.where.attempts.gte === 5) { assert.equal(query.where.shop, "a.myshopify.com"); assert.equal(query.data.enabled, false); return { count: 0 }; } assert.equal(query.where.id, "schedule1"); return { count: mode === "lease lost" ? 0 : 1 }; },
    update: async query => updates.push(query.data),
  } };
  const api = await load("app/utils/report-schedules.server.js", {
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async () => ({ admin: {} }) } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/flow.server.js")]: { triggerShopifyFlowEvent: async (_admin, handle, payload) => { calls.push({ handle, payload }); return mode !== "rejected"; } },
  });
  return { api, calls, updates };
}
test("report schedule validation rejects invalid periods and rollover dates", async () => {
  const { api } = await setup();
  const fields = { report: "products", format: "csv", days: "30", intervalDays: "7", nextRunAt: "2026-10-28T12:00", enabled: "on" };
  const now = new Date("2026-10-27T12:00:00Z");
  assert.equal(api.validateReportSchedule(new URLSearchParams(fields), now).enabled, true);
  for (const overrides of [{ report: "unknown" }, { format: "html" }, { days: "0" }, { intervalDays: "2" }, { nextRunAt: "2027-02-30T12:00" }, { nextRunAt: "2025-01-01T00:00" }]) assert.throws(() => api.validateReportSchedule(new URLSearchParams({ ...fields, ...overrides }), now), error => error.status === 400);
});
for (const mode of ["accepted", "rejected", "disabled", "lease lost"]) test(`scheduled report dispatch ${mode}`, async () => {
  const f = await setup(mode); const result = await f.api.runReportSchedules("a.myshopify.com", new Date("2026-10-27T12:30:00Z"));
  if (mode === "disabled") { assert.equal(result.disabled, true); assert.equal(f.calls.length, 0); return; }
  if (mode === "lease lost") { assert.equal(f.calls.length, 0); assert.equal(f.updates.length, 0); return; }
  assert.equal(f.calls[0].handle, "wishlist-report-ready");
  const url = new URL(f.calls[0].payload.reportUrl);
  assert.equal(url.origin, "https://app.test");
  assert.equal(url.searchParams.get("shop"), "a.myshopify.com"); assert.equal(url.searchParams.get("asOf"), "2026-10-27T12:00:00.000Z"); assert.ok(!url.searchParams.has("token"));
  assert.equal(f.calls[0].payload.jobId, "schedule1:2026-10-27T12:00:00.000Z");
  assert.equal(f.updates[0].lastStatus, mode === "accepted" ? "accepted" : "failed");
  if (mode === "accepted") { assert.equal(result.accepted, 1); assert.equal(f.updates[0].nextRunAt.toISOString(), "2026-10-28T12:00:00.000Z"); }
  else assert.equal(result.failed, 1);
});
test("scheduled reports refuse to build links without the configured app URL", async () => {
  const f = await setup(); const saved = process.env.SHOPIFY_APP_URL; delete process.env.SHOPIFY_APP_URL;
  try { await assert.rejects(f.api.runReportSchedules("a.myshopify.com", new Date("2026-10-27T12:30:00Z")), /SHOPIFY_APP_URL/); assert.equal(f.calls.length, 0); }
  finally { process.env.SHOPIFY_APP_URL = saved; }
});
test("job authentication rejects byte-length mismatches without throwing", () => {
  assert.equal(validJobAuthorization("Bearer " + "x".repeat(40), "x".repeat(40)), true);
  for (const header of [null, "Bearer wrong", "Bearer " + "é".repeat(40)]) assert.equal(validJobAuthorization(header, "x".repeat(40)), false);
  assert.equal(validJobAuthorization("Bearer short", "short"), false);
});

for (const report of ["products", "customers", "inventory", "options", "collections", "campaigns", "cohorts"]) test(`scheduled ${report} links target the protected report route`, async () => {
  const f = await setup("accepted", report);
  await f.api.runReportSchedules("a.myshopify.com", new Date("2026-10-27T12:30:00Z"));
  const url = new URL(f.calls[0].payload.reportUrl);
  assert.equal(url.pathname, report === "collections" ? "/app/collection-reports" : report === "campaigns" ? "/app/campaigns" : "/app/reports"); assert.equal(url.searchParams.has("download"), false); assert.equal(url.searchParams.get("report"), report);
  assert.equal(f.api.validateReportSchedule(new URLSearchParams({ report, format: "csv", days: "30", intervalDays: "7", nextRunAt: "2026-10-28T12:00" }), new Date("2026-10-27T12:00:00Z")).report, report);
});
test("service bootstrap shares a private runtime key and supports an explicit scheduler opt-out", () => {
  const first = serviceEnvironment({ PORT: "3001" }), second = serviceEnvironment({});
  assert.equal(first.INTERNAL_APP_URL, "http://127.0.0.1:3001"); assert.equal(first.RECOVERY_CRON_SECRET.length, 64); assert.notEqual(first.RECOVERY_CRON_SECRET, second.RECOVERY_CRON_SECRET);
  assert.throws(() => serviceEnvironment({ RECOVERY_CRON_SECRET: "short" }), /32/);
  const children = []; const spawn = (_exe, args, options) => { const child = { killed: false, kill() { this.killed = true; }, args, options }; children.push(child); return child; };
  const services = startServices({ PORT: "3001" }, spawn);
  assert.equal(children.length, 2, "the worker runs for every store so marketing emails are delivered"); assert.equal(children[0].options.windowsHide, true);
  services.stop(); assert.ok(children.every(child => child.killed));
  children.length = 0; startServices({ APP_JOBS_DISABLED: "true" }, spawn); assert.equal(children.length, 1);
  children.length = 0; const enabled = startServices({ APP_ROADMAP_SHOPS: "fixture.myshopify.com" }, spawn); assert.equal(children.length, 2); enabled.stop();
  children.length = 0; startServices({ APP_ROADMAP_SHOPS: "fixture.myshopify.com", APP_JOBS_DISABLED: "true" }, spawn); assert.equal(children.length, 1);
  children.length = 0; startServices({ APP_ROADMAP_SHOPS: "*" }, spawn); assert.equal(children.length, 2);
  children.length = 0; startServices({ APP_ROADMAP_CLEANUP: "true" }, spawn); assert.equal(children.length, 2);
});
