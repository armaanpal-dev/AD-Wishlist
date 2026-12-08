import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";

const expected = { "Starter Monthly": 21, "Starter Annual": 210, "Pro Monthly": 49, "Pro Annual": 490 };

test("prices and the 3-day trial match on the pricing page, Shopify billing config and subscription request", async () => {
  const details = await load("app/billingPlanText/planDetails.js");
  const text = await load("app/billingPlanText/text.js");
  const limits = await load("app/billingPlanText/planLimits.js");
  let config;
  await load("app/shopify.server.js", {
    "@shopify/shopify-app-react-router/adapters/node": {},
    "@shopify/shopify-app-react-router/server": {
      ApiVersion: { April26: "2026-04" }, AppDistribution: { AppStore: "app_store" },
      BillingInterval: { Every30Days: "EVERY_30_DAYS", Annual: "ANNUAL" },
      shopifyApp: value => { config = value; return { authenticate: {} }; },
    },
    "@shopify/shopify-app-session-storage-prisma": { PrismaSessionStorage: class {} },
    [path.join(root, "app/db.server.js")]: { default: {} },
    [path.join(root, "app/utils/access.server.js")]: { authorizeAdminContext() {} },
  }, { process: { env: {} } });
  for (const [name, amount] of Object.entries(expected)) {
    assert.equal(details.getPlanDetails(name).price.amount, amount, `${name} subscription request`);
    assert.equal(details.getPlanDetails(name).price.currencyCode, "USD");
    assert.equal(config.billing[name].lineItems[0].amount, amount, `${name} billing config`);
    assert.equal(config.billing[name].lineItems[0].currencyCode, "USD");
    assert.equal(config.billing[name].trialDays, 3, `${name} trial`);
  }
  assert.equal(details.TRIAL_DAYS, 3);
  const [free, starter, pro] = text.planData;
  assert.deepEqual([starter.price, starter.annualPrice, pro.price, pro.annualPrice], ["21", "210", "49", "490"]);
  assert.deepEqual([starter.trialDays, pro.trialDays], ["3-day free trial", "3-day free trial"]);
  assert.equal(free.price, "0");
  assert.equal(free.limit, "49 wishlist actions per month");
  assert.deepEqual({ ...limits.PLAN_LIMITS.Free }, { limit: 49, type: "monthly" });
});

test("no file hardcodes its own trial length or price", async () => {
  for (const file of ["app/shopify.server.js", "app/routes/app._index.jsx"]) {
    const source = await readFile(path.join(root, file), "utf8");
    assert.doesNotMatch(source, /trialDays:\s*\d/, `${file} must use TRIAL_DAYS`);
    assert.doesNotMatch(source, /amount:\s*\d/, `${file} must use PLAN_PRICES`);
  }
});
