import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./helpers/modules.mjs";

test("scheduled worker selects only due allowlisted forecasts and dispatches through the private installed-shop gate", async () => {
  const handlers = {}, requests = [], empty = { findMany: async () => [] };
  let disconnected = false, purged = false;
  const db = { metaCampaignStop: { findMany: async query => { assert.ok(query.where.nextAttemptAt.lte); return [{ shop: "uninstalled.myshopify.com" }]; } }, adCampaignDraft: { findMany: async query => { assert.deepEqual(Array.from(query.where.shop.notIn), ["fixture.myshopify.com"]); return [{ shop: "rollback.myshopify.com" }]; } }, settings: empty, reportSchedule: empty, dataPolicy: empty, productAlertJob: empty, adConnection: empty, adOAuthAttempt: { deleteMany: async () => {} },
    // Marketing emails run for any store with an active email, rollout or not.
    emailAutomation: { findMany: async query => { assert.equal(query.where.active, true); assert.equal(query.where.shop, undefined); return [{ shop: "original.myshopify.com" }]; } },
    // Loyalty points expiry runs once a day for stores with the program on and an expiry set.
    loyaltyProgram: { findMany: async query => {
      assert.equal(query.where.enabled, true); assert.equal(query.where.pointsExpiryMonths.gt, 0); assert.equal(query.where.shop, undefined);
      const daily = query.where.OR.find(condition => condition.lastExpiryRunAt?.lte).lastExpiryRunAt.lte;
      assert.ok(Math.abs(Date.now() - 86400000 - new Date(daily)) < 60000);
      return [{ shop: "loyal.myshopify.com" }];
    } },
    loyaltyReward: { findMany: async query => { assert.equal(query.where.status, "pending"); return [{ shop: "loyal.myshopify.com" }, { shop: "half-made.myshopify.com" }]; } },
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
  db.session = { findMany: async () => [{ shop: "original.myshopify.com" }] };
  db.plan = { findMany: async query => { assert.equal(query.where.planName.not, "Custom Free"); assert.deepEqual(Array.from(query.where.shop.in), ["original.myshopify.com"]); return [{ shop: "original.myshopify.com" }]; } };
  await load("scripts/scheduled-jobs.mjs", {
    "@prisma/client": { PrismaClient: class { constructor() { return db; } } },
    "node:timers/promises": { setTimeout: async () => handlers.SIGTERM() },
  }, { process: { env: { INTERNAL_APP_URL: "http://127.0.0.1:4181", RECOVERY_CRON_SECRET: "x".repeat(40), APP_ROADMAP_SHOPS: "fixture.myshopify.com" }, on: (name, callback) => { handlers[name] = callback; } }, AbortController, AbortSignal,
    fetch: async (url, options) => {
      if (url.pathname === "/auth/login") return new Response("ready");
      assert.equal(url.pathname, JSON.parse(options.body).task === "billing" ? "/internal/billing" : "/internal/jobs"); assert.equal(options.headers.Authorization, `Bearer ${"x".repeat(40)}`); requests.push(JSON.parse(options.body)); return new Response("{}");
    },
  });
  assert.deepEqual(requests.pop(), { shop: "original.myshopify.com", task: "billing" });
  assert.deepEqual(requests, [{ shop: "uninstalled.myshopify.com", task: "campaign-stops" }, { shop: "rollback.myshopify.com", task: "campaign-stops" }, { shop: "fixture.myshopify.com", task: "forecasts" }, { shop: "original.myshopify.com", task: "marketing-emails" }, { shop: "loyal.myshopify.com", task: "loyalty-expiry" }, { shop: "half-made.myshopify.com", task: "loyalty-expiry" }]); assert.ok(disconnected && purged);
});
