import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";

test("prices, the 3-day trial and the Free limit match on the pricing page", async () => {
  const details = await load("app/billingPlanText/planDetails.js");
  const text = await load("app/billingPlanText/text.js");
  const limits = await load("app/billingPlanText/planLimits.js");
  assert.deepEqual({ ...details.PLAN_PRICES }, { "Starter Monthly": 21, "Starter Annual": 217, "Pro Monthly": 49, "Pro Annual": 506 });
  assert.equal(details.ANNUAL_DISCOUNT_PERCENT, 14);
  for (const tier of ["Starter", "Pro"]) {
    const annualCents = Math.round(details.PLAN_PRICES[`${tier} Annual`] * 100);
    const discountedCents = Math.round(details.PLAN_PRICES[`${tier} Monthly`] * 12 * (100 - details.ANNUAL_DISCOUNT_PERCENT));
    assert.equal(annualCents, Math.round(discountedCents / 100) * 100, `${tier} annual price must be rounded to the nearest dollar after the advertised discount`);
  }
  assert.equal(details.TRIAL_DAYS, 3);
  const [free, starter, pro] = text.planData;
  assert.deepEqual([starter.price, starter.annualPrice, pro.price, pro.annualPrice], ["21", "217", "49", "506"]);
  assert.deepEqual([starter.trialDays, pro.trialDays], ["3-day free trial", "3-day free trial"]);
  assert.equal(free.price, "0");
  assert.equal(free.limit, "49 wishlist actions per month");
  assert.deepEqual({ ...limits.PLAN_LIMITS.Free }, { limit: 49, type: "monthly" });
});

test("plan features name only what each plan really includes", async () => {
  const text = await load("app/billingPlanText/text.js");
  const [free, starter, pro] = text.planData;
  const all = [...free.features, ...starter.features, ...pro.features].join(" | ");
  for (const feature of ["Wishlist reminder emails", "Price drop, low stock and back in stock emails", "Emails from your own address, through your Brevo account", "Loyalty points and reward codes"]) assert.ok(starter.features.includes(feature), feature);
  assert.equal(pro.features[0], "Everything in Starter");
  // Vague or unbuilt claims stay out of the plan cards (App Store requirement 4.3: accurate listing).
  assert.doesNotMatch(all, /\badvanced\b|highly configurable|\bbest\b|#1|\bAI\b|\bSMS\b|\bPOS\b/i);
  assert.doesNotMatch(free.features.join(" "), /email|loyalty|klaviyo/i, "paid features are not shown on Free");
});

test("Shopify App Pricing: the app defines no Billing API config", async () => {
  let config;
  await load("app/shopify.server.js", {
    "@shopify/shopify-app-react-router/adapters/node": {},
    "@shopify/shopify-app-react-router/server": {
      ApiVersion: { April26: "2026-04" }, AppDistribution: { AppStore: "app_store" },
      shopifyApp: value => { config = value; return { authenticate: {} }; },
    },
    "@shopify/shopify-app-session-storage-prisma": { PrismaSessionStorage: class {} },
    [path.join(root, "app/db.server.js")]: { default: {} },
    [path.join(root, "app/utils/access.server.js")]: { authorizeAdminContext() {} },
  }, { process: { env: {} } });
  assert.equal(Object.hasOwn(config, "billing"), false);
});

test("no file creates or cancels charges or hardcodes a price or trial", async () => {
  for (const file of ["app/shopify.server.js", "app/routes/app._index.jsx", "app/routes/app.pricing.jsx", "app/routes/webhooks.app.subscriptions_update.jsx", "app/utils/app-pricing.server.js"]) {
    const source = await readFile(path.join(root, file), "utf8");
    assert.doesNotMatch(source, /appSubscriptionCreate|appSubscriptionCancel|billing\.(request|require|check|cancel)|BillingInterval/, `${file} must not use the Billing API`);
    assert.doesNotMatch(source, /trialDays:\s*\d/, `${file} must not set a trial`);
    assert.doesNotMatch(source, /amount:\s*\d/, `${file} must not set a price`);
  }
});
