import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./helpers/modules.mjs";

test("scheduled worker selects only due allowlisted forecasts and dispatches through the private installed-shop gate", async () => {
  const handlers = {}, requests = [], empty = { findMany: async () => [] };
  let disconnected = false, purged = false;
  const db = { settings: empty, reportSchedule: empty, dataPolicy: empty, productAlertJob: empty, adConnection: empty, adOAuthAttempt: { deleteMany: async () => {} },
    forecastJob: {
      deleteMany: async query => { assert.ok(new Date(query.where.requestedAt.lt) < new Date()); purged = true; },
      findMany: async query => {
        assert.deepEqual(Array.from(query.where.shop.in), ["fixture.myshopify.com"]);
        assert.deepEqual(Array.from(query.where.status.in), ["queued", "running"]);
        assert.ok(query.where.nextAttemptAt.lte);
        return [{ shop: "fixture.myshopify.com" }];
      },
    }, $disconnect: async () => { disconnected = true; },
  };
  await load("scripts/scheduled-jobs.mjs", {
    "@prisma/client": { PrismaClient: class { constructor() { return db; } } },
    "node:timers/promises": { setTimeout: async () => handlers.SIGTERM() },
  }, { process: { env: { INTERNAL_APP_URL: "http://127.0.0.1:4181", RECOVERY_CRON_SECRET: "x".repeat(40), APP_ROADMAP_SHOPS: "fixture.myshopify.com" }, on: (name, callback) => { handlers[name] = callback; } }, AbortController, AbortSignal,
    fetch: async (url, options) => {
      if (url.pathname === "/auth/login") return new Response("ready");
      assert.equal(url.pathname, "/internal/jobs"); assert.equal(options.headers.Authorization, `Bearer ${"x".repeat(40)}`); requests.push(JSON.parse(options.body)); return new Response("{}");
    },
  });
  assert.deepEqual(requests, [{ shop: "fixture.myshopify.com", task: "forecasts" }]); assert.ok(disconnected && purged);
});
