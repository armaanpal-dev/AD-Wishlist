import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { load, root } from "./helpers/modules.mjs";
test("automatic jobs require the private key, installed shop and known task before dispatch", async () => {
  const calls = []; const key = "x".repeat(40);
  const api = await load("app/routes/internal.jobs.jsx", {
    [path.join(root, "app/db.server.js")]: { default: { session: { findFirst: async query => { assert.equal(query.where.isOnline, false); return query.where.shop === "installed.myshopify.com" ? { id: "offline" } : null; } } } },
    [path.join(root, "app/utils/recovery.server.js")]: { runRecovery: async shop => { calls.push([shop, "recovery"]); return { sent: 0 }; } },
    [path.join(root, "app/utils/product-alerts.server.js")]: { runProductAlerts: async shop => { calls.push([shop, "alerts"]); return { sent: 0 }; } },
    [path.join(root, "app/utils/ad-sync.server.js")]: { runAudienceSync: async shop => { calls.push([shop, "audiences"]); return { accepted: 0 }; } },
    [path.join(root, "app/utils/report-schedules.server.js")]: { runReportSchedules: async shop => { calls.push([shop, "reports"]); return { accepted: 0 }; } },
    [path.join(root, "app/utils/retention.server.js")]: { applyRetention: async shop => { calls.push([shop, "retention"]); return { activity: 0 }; } },
  }, { process: { env: { RECOVERY_CRON_SECRET: key } } });
  const send = (body, auth = key) => api.action({ request: new Request("https://example.test/internal/jobs", { method: "POST", headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  assert.equal((await send({ shop: "installed.myshopify.com", task: "retention" }, "wrong")).status, 401);
  assert.equal((await send({ shop: "absent.myshopify.com", task: "retention" })).status, 404);
  assert.equal((await send({ shop: "installed.myshopify.com", task: "arbitrary" })).status, 400);
  assert.equal(calls.length, 0);
  for (const task of ["recovery", "reports", "retention", "alerts", "audiences"]) assert.equal((await send({ shop: "installed.myshopify.com", task })).status, 200);
  assert.deepEqual(calls.map(row => row[1]), ["recovery", "reports", "retention", "alerts", "audiences"]);
});
