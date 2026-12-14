import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { load, root } from "./helpers/modules.mjs";
test("automatic jobs require the private key, installed shop and known task before dispatch", async () => {
  const calls = []; const key = "x".repeat(40);
  const api = await load("app/routes/internal.jobs.jsx", {
    [path.join(root, "app/utils/meta-campaign-stops.server.js")]: { runMetaCampaignStops() {} },
    [path.join(root, "app/utils/forecast-jobs.server.js")]: { runForecastJob: async shop => { calls.push([shop, "forecasts"]); return { status: "queued" }; } },
    [path.join(root, "app/db.server.js")]: { default: { adConnection: { findFirst: async () => null }, session: { findFirst: async query => { assert.equal(query.where.isOnline, false); return query.where.shop === "installed.myshopify.com" ? { id: "offline" } : null; } } } },
    [path.join(root, "app/utils/recovery.server.js")]: { runRecovery: async shop => { calls.push([shop, "recovery"]); return { sent: 0 }; } },
    [path.join(root, "app/utils/product-alerts.server.js")]: { runProductAlerts: async shop => { calls.push([shop, "alerts"]); return { sent: 0 }; } },
    [path.join(root, "app/utils/ad-sync.server.js")]: { runAudienceSync: async shop => { calls.push([shop, "audiences"]); return { accepted: 0 }; } },
    [path.join(root, "app/utils/report-schedules.server.js")]: { runReportSchedules: async shop => { calls.push([shop, "reports"]); return { accepted: 0 }; } },
    [path.join(root, "app/utils/retention.server.js")]: { applyRetention: async shop => { calls.push([shop, "retention"]); return { activity: 0 }; } },
    [path.join(root, "app/utils/marketing-emails.server.js")]: { runMarketingEmails: async shop => { calls.push([shop, "marketing-emails"]); return { sent: 0 }; } },
    [path.join(root, "app/utils/loyalty-jobs.server.js")]: { runLoyaltyExpiry: async shop => { calls.push([shop, "loyalty-expiry"]); return { expired: 0 }; } },
  }, { process: { env: { RECOVERY_CRON_SECRET: key, APP_ROADMAP_SHOPS: "installed.myshopify.com" } } });
  const send = (body, auth = key) => api.action({ request: new Request("https://example.test/internal/jobs", { method: "POST", headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  assert.equal((await send({ shop: "installed.myshopify.com", task: "retention" }, "wrong")).status, 401);
  assert.equal((await send({ shop: "absent.myshopify.com", task: "retention" })).status, 404);
  assert.equal((await send({ shop: "installed.myshopify.com", task: "arbitrary" })).status, 400);
  assert.equal(calls.length, 0);
  for (const task of ["recovery", "reports", "retention", "alerts", "audiences", "forecasts"]) assert.equal((await send({ shop: "installed.myshopify.com", task })).status, 200);
  assert.deepEqual(calls.map(row => row[1]), ["recovery", "reports", "retention", "alerts", "audiences", "forecasts"]);
  assert.equal((await send({ shop: "installed.myshopify.com", task: "marketing-emails" })).status, 200);
  assert.equal((await send({ shop: "absent.myshopify.com", task: "marketing-emails" })).status, 404, "marketing emails still need an installed store");
  assert.deepEqual(calls.at(-1), ["installed.myshopify.com", "marketing-emails"]);
  assert.equal((await send({ shop: "installed.myshopify.com", task: "loyalty-expiry" })).status, 200);
  assert.equal((await send({ shop: "absent.myshopify.com", task: "loyalty-expiry" })).status, 404, "points expiry needs an installed store");
  assert.deepEqual(calls.at(-1), ["installed.myshopify.com", "loyalty-expiry"]);
});

test("rollout rollback permits only disabled audience erasure and passes removal-only mode", async () => {
  const key = "x".repeat(40); let erasure = false, calls = 0, marketing = 0;
  const api = await load("app/routes/internal.jobs.jsx", {
    [path.join(root, "app/utils/meta-campaign-stops.server.js")]: { runMetaCampaignStops() {} },
    [path.join(root, "app/utils/forecast-jobs.server.js")]: { runForecastJob: () => assert.fail("Forecasts must remain stopped") },
    [path.join(root, "app/db.server.js")]: { default: {
      session: { findFirst: async () => ({ id: "offline" }) },
      adConnection: { findFirst: async query => { assert.equal(query.where.shop, "paused.myshopify.com"); assert.equal(query.where.enabled, false); assert.deepEqual(JSON.parse(JSON.stringify(query.where.eraseRequestedAt)), { not: null }); return erasure ? { id: "erasing" } : null; } },
    } },
    [path.join(root, "app/utils/recovery.server.js")]: { runRecovery: () => assert.fail("Recovery must remain stopped") },
    [path.join(root, "app/utils/product-alerts.server.js")]: { runProductAlerts: () => assert.fail("Alerts must remain stopped") },
    [path.join(root, "app/utils/report-schedules.server.js")]: { runReportSchedules: () => assert.fail("Reports must remain stopped") },
    [path.join(root, "app/utils/retention.server.js")]: { applyRetention: () => assert.fail("Retention must remain stopped") },
    [path.join(root, "app/utils/ad-sync.server.js")]: { runAudienceSync: async (shop, _now, options) => { assert.equal(shop, "paused.myshopify.com"); assert.equal(options.cleanupOnly, true); calls++; return { accepted: 0 }; } },
    [path.join(root, "app/utils/marketing-emails.server.js")]: { runMarketingEmails: async shop => { assert.equal(shop, "paused.myshopify.com"); marketing++; return { sent: 0 }; } },
    [path.join(root, "app/utils/loyalty-jobs.server.js")]: { runLoyaltyExpiry: async shop => { assert.equal(shop, "paused.myshopify.com"); marketing++; return { expired: 0 }; } },
  }, { process: { env: { RECOVERY_CRON_SECRET: key } } });
  const send = task => api.action({ request: new Request("https://app.test/internal/jobs", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ shop: "paused.myshopify.com", task }) }) });
  assert.equal((await send("recovery")).status, 404);
  assert.equal((await send("forecasts")).status, 404);
  assert.equal((await send("audiences")).status, 404);
  erasure = true; assert.equal((await send("audiences")).status, 200); assert.equal(calls, 1);
  assert.equal((await send("marketing-emails")).status, 200, "marketing emails are not a roadmap feature"); assert.equal(marketing, 1);
  assert.equal((await send("loyalty-expiry")).status, 200, "loyalty is not a roadmap feature"); assert.equal(marketing, 2);
});

test("campaign stop jobs survive uninstall and reinstallation without permitting ordinary work", async () => {
  const key = "x".repeat(40); let pending = true, calls = 0;
  const mocks = { [path.join(root, "app/db.server.js")]: { default: {
    metaCampaignStop: { findFirst: async () => pending ? { id: "stop1" } : null },
    adCampaignDraft: { findFirst: async () => null },
    session: { findFirst: async () => assert.fail("Stop-only cleanup must not need an installed session") },
  } }, [path.join(root, "app/utils/meta-campaign-stops.server.js")]: { runMetaCampaignStops: async shop => { assert.equal(shop, "erased.myshopify.com"); calls++; return { paused: 1 }; } } };
  for (const [file, name] of [["recovery", "runRecovery"], ["report-schedules", "runReportSchedules"], ["retention", "applyRetention"], ["product-alerts", "runProductAlerts"], ["ad-sync", "runAudienceSync"], ["forecast-jobs", "runForecastJob"], ["marketing-emails", "runMarketingEmails"], ["loyalty-jobs", "runLoyaltyExpiry"]]) mocks[path.join(root, `app/utils/${file}.server.js`)] = { [name]: () => assert.fail("Ordinary jobs are not part of stop-only dispatch") };
  const api = await load("app/routes/internal.jobs.jsx", mocks, { process: { env: { RECOVERY_CRON_SECRET: key, APP_ROADMAP_SHOPS: "erased.myshopify.com" } } });
  const send = auth => api.action({ request: new Request("https://app.test/internal/jobs", { method: "POST", headers: { Authorization: `Bearer ${auth}` }, body: JSON.stringify({ shop: "erased.myshopify.com", task: "campaign-stops" }) }) });
  assert.equal((await send("wrong")).status, 401); assert.equal(calls, 0);
  assert.equal((await send(key)).status, 200); assert.equal(calls, 1);
  pending = false; assert.equal((await send(key)).status, 404); assert.equal(calls, 1);
});
