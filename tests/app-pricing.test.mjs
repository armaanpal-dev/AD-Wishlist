import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";

const dbPath = path.join(root, "app/db.server.js");
const env = {
  SHOPIFY_PARTNER_ID: "1234567",
  SHOPIFY_PARTNER_API_ACCESS_TOKEN: "fixture-partner-token",
  SHOPIFY_PARTNER_APP_ID: "7654321",
  SHOPIFY_APP_HANDLE: "ad-wishlist",
};
const pricing = (mocks = {}) => load("app/utils/app-pricing.server.js", { [dbPath]: { default: {} }, ...mocks });
const subscription = (handle, billingPeriod = "EVERY_30_DAYS", extra = {}) => ({
  billingPeriod, trialEndsAt: null, legacySubscriptionId: "gid://shopify/AppSubscription/9",
  currentBillingCycle: { startTime: "2026-12-01T00:00:00Z", endTime: "2026-12-31T00:00:00Z" },
  items: [{ handle, description: `${handle} description` }], ...extra,
});

test("plan selection URL uses the store handle and the app handle", async () => {
  const api = await pricing();
  assert.equal(api.planSelectionUrl("cool-shop.myshopify.com", "ad-wishlist"), "https://admin.shopify.com/store/cool-shop/charges/ad-wishlist/pricing_plans");
  assert.throws(() => api.planSelectionUrl("https://evil.example", "ad-wishlist"), /shop/i);
  assert.throws(() => api.planSelectionUrl("cool-shop.myshopify.com", ""), /app handle/);
  assert.throws(() => api.planSelectionUrl("cool-shop.myshopify.com", "../x"), /app handle/);
});

function installation(result) {
  const queries = [];
  return { queries, admin: { graphql: async query => { queries.push(query); return { json: async () => result }; } } };
}
const recurring = interval => ({ plan: { pricingDetails: { __typename: "AppRecurringPricing", interval } } });
const adminSubscription = (name, status = "ACTIVE", interval = "EVERY_30_DAYS") => ({
  id: "gid://shopify/AppSubscription/9", name, status, currentPeriodEnd: "2026-12-31T00:00:00Z", lineItems: [recurring(interval)],
});

test("plan page link uses Shopify's installation handle even when the configured handle is stale", async () => {
  const api = await pricing();
  const { queries, admin } = installation({ data: { currentAppInstallation: { app: { handle: "ad-wishlist" }, activeSubscriptions: [] } } });
  assert.equal(await api.planSelectionPageUrl({ admin, shop: "cool-shop.myshopify.com", env: { SHOPIFY_APP_HANDLE: "old-listing-handle" } }), "https://admin.shopify.com/store/cool-shop/charges/ad-wishlist/pricing_plans");
  assert.equal(queries.length, 1);
});

test("plan page link asks Shopify for the app handle when none is set", async () => {
  const api = await pricing();
  const { queries, admin } = installation({ data: { currentAppInstallation: { app: { handle: "ad-wishlist" }, activeSubscriptions: [] } } });
  assert.equal(await api.planSelectionPageUrl({ admin, shop: "cool-shop.myshopify.com", env: {} }), "https://admin.shopify.com/store/cool-shop/charges/ad-wishlist/pricing_plans");
  assert.match(queries[0], /currentAppInstallation\s*{\s*app\s*{\s*handle/);
  await assert.rejects(api.planSelectionPageUrl({ admin: installation({ errors: [{ message: "denied" }] }).admin, shop: "cool-shop.myshopify.com", env: {} }));
});

test("the Partner API is used only when a Partner variable is set", async () => {
  const api = await pricing();
  assert.equal(api.usesPartnerApi({}), false);
  assert.equal(api.usesPartnerApi({ SHOPIFY_APP_HANDLE: "ad-wishlist", SHOPIFY_PARTNER_ID: " " }), false);
  assert.equal(api.usesPartnerApi({ SHOPIFY_PARTNER_APP_ID: "7654321" }), true);
  assert.equal(api.usesPartnerApi(env), true);
});

for (const [name, subscriptions, expected] of [
  ["Starter monthly", [adminSubscription("Starter")], "Starter Monthly"],
  ["Pro yearly", [adminSubscription("Pro", "ACTIVE", "ANNUAL")], "Pro Annual"],
  ["Free", [adminSubscription("Free")], "Free"],
  ["frozen Pro", [adminSubscription("Pro", "FROZEN")], "Free"],
  ["no", [], "Free"],
]) {
  test(`Admin API ${name} subscription maps to ${expected}`, async () => {
    const api = await pricing();
    assert.equal(api.planNameForSubscription(api.subscriptionFromInstallation({ activeSubscriptions: subscriptions })), expected);
  });
}

test("without Partner variables the plan is read from the store and saved", async () => {
  const api = await pricing();
  const { calls, client } = planTable();
  const { queries, admin } = installation({ data: { currentAppInstallation: { app: { handle: "ad-wishlist" }, activeSubscriptions: [adminSubscription("Pro")] } } });
  await api.syncShopPlan({ admin, shop: "a.myshopify.com", env: {}, transport: async () => assert.fail("Partner API must not be called"), client });
  assert.match(queries[0], /activeSubscriptions/);
  assert.equal(calls[0][0], "upsert");
  assert.equal(calls[0][1].update.planName, "Pro Monthly");
  assert.equal(calls[0][1].update.subscriptionId, "gid://shopify/AppSubscription/9");
  assert.equal(calls[0][1].update.currentPeriodEnd.toISOString(), "2026-12-31T00:00:00.000Z");
});

for (const [name, result, envValue] of [
  ["a failed store lookup", { errors: [{ message: "Throttled" }] }, {}],
  ["a partial Partner API setup", { data: { shop: { id: "gid://shopify/Shop/5" } } }, { SHOPIFY_PARTNER_ID: "1234567" }],
]) {
  test(`${name} leaves the saved plan unchanged`, async () => {
    const api = await pricing();
    const { calls, client } = planTable();
    await assert.rejects(api.syncShopPlan({ admin: installation(result).admin, shop: "a.myshopify.com", env: envValue, transport: async () => assert.fail("Partner API must not be called"), client }));
    assert.equal(calls.length, 0);
  });
}

test("Partner API settings name every missing or invalid variable", async () => {
  const api = await pricing();
  assert.throws(() => api.partnerApiSettings({}), error => ["SHOPIFY_PARTNER_ID", "SHOPIFY_PARTNER_API_ACCESS_TOKEN", "SHOPIFY_PARTNER_APP_ID"].every(name => error.message.includes(name)));
  assert.throws(() => api.partnerApiSettings({ ...env, SHOPIFY_PARTNER_ID: "12a" }), /SHOPIFY_PARTNER_ID/);
  assert.equal(api.partnerApiSettings(env).appId, "gid://shopify/App/7654321");
  assert.equal(api.partnerApiSettings({ ...env, SHOPIFY_PARTNER_APP_ID: "gid://shopify/App/7654321" }).appId, "gid://shopify/App/7654321");
});

for (const [handle, period, expected] of [
  ["starter", "EVERY_30_DAYS", "Starter Monthly"],
  ["starter_plan", "ANNUAL", "Starter Annual"],
  ["Pro", "EVERY_30_DAYS", "Pro Monthly"],
  ["pro-plan", "ANNUAL", "Pro Annual"],
  ["free", "EVERY_30_DAYS", "Free"],
  ["professional", "EVERY_30_DAYS", "Free"],
  ["test_plan", "EVERY_30_DAYS", "Free"],
]) {
  test(`subscription ${handle} billed ${period} maps to ${expected}`, async () => {
    const api = await pricing();
    assert.equal(api.planNameForSubscription(subscription(handle, period)), expected);
  });
}

test("no subscription maps to Free", async () => {
  const api = await pricing();
  assert.equal(api.planNameForSubscription(null), "Free");
});

test("active subscription query goes to the Partner API with the app and shop IDs", async () => {
  const api = await pricing();
  const calls = [];
  const transport = async (url, init) => { calls.push([url, init]); return { ok: true, json: async () => ({ data: { activeSubscription: subscription("pro") } }) }; };
  const result = await api.fetchActiveSubscription("gid://shopify/Shop/5", { env, transport });
  assert.equal(result.items[0].handle, "pro");
  assert.equal(calls[0][0], `https://partners.shopify.com/1234567/api/${api.PARTNER_API_VERSION}/graphql.json`);
  assert.equal(calls[0][1].method, "POST");
  assert.equal(calls[0][1].headers["X-Shopify-Access-Token"], "fixture-partner-token");
  const body = JSON.parse(calls[0][1].body);
  assert.match(body.query, /activeSubscription\(appId: \$appId, shopId: \$shopId\)/);
  assert.deepEqual(body.variables, { appId: "gid://shopify/App/7654321", shopId: "gid://shopify/Shop/5" });
});

for (const [name, response] of [
  ["HTTP failure", { ok: false, status: 429, json: async () => ({}) }],
  ["GraphQL errors", { ok: true, json: async () => ({ errors: [{ message: "Throttled" }] }) }],
  ["missing data", { ok: true, json: async () => ({}) }],
]) {
  test(`active subscription query throws on ${name} instead of reporting no plan`, async () => {
    const api = await pricing();
    await assert.rejects(api.fetchActiveSubscription("gid://shopify/Shop/5", { env, transport: async () => response }));
  });
}

test("active subscription query returns null only when Shopify reports no subscription", async () => {
  const api = await pricing();
  assert.equal(await api.fetchActiveSubscription("gid://shopify/Shop/5", { env, transport: async () => ({ ok: true, json: async () => ({ data: { activeSubscription: null } }) }) }), null);
});

function admin(result = { data: { shop: { id: "gid://shopify/Shop/5" } } }) {
  return { graphql: async query => { assert.match(query, /shop\s*{\s*id/); return { json: async () => result }; } };
}
function planTable() {
  const calls = [];
  return { calls, client: { plan: { upsert: async input => calls.push(["upsert", input]), updateMany: async input => calls.push(["updateMany", input]) } } };
}

test("a paid subscription is saved with its plan, Admin subscription ID and billing-cycle end", async () => {
  const api = await pricing();
  const { calls, client } = planTable();
  const transport = async () => ({ ok: true, json: async () => ({ data: { activeSubscription: subscription("starter") } }) });
  await api.syncShopPlan({ admin: admin(), shop: "a.myshopify.com", env, transport, client });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "upsert");
  assert.equal(calls[0][1].where.shop, "a.myshopify.com");
  assert.equal(calls[0][1].update.planName, "Starter Monthly");
  assert.equal(calls[0][1].update.status, "ACTIVE");
  assert.equal(calls[0][1].update.subscriptionId, "gid://shopify/AppSubscription/9");
  assert.equal(calls[0][1].update.currentPeriodEnd.toISOString(), "2026-12-31T00:00:00.000Z");
  assert.equal(calls[0][1].create.shop, "a.myshopify.com");
});

test("a subscription in its trial has no billing-cycle end yet", async () => {
  const api = await pricing();
  const { calls, client } = planTable();
  const transport = async () => ({ ok: true, json: async () => ({ data: { activeSubscription: subscription("pro", "ANNUAL", { currentBillingCycle: null, trialEndsAt: "2026-12-12T00:00:00Z" }) } }) });
  await api.syncShopPlan({ admin: admin(), shop: "a.myshopify.com", env, transport, client });
  assert.equal(calls[0][1].update.planName, "Pro Annual");
  assert.equal(calls[0][1].update.currentPeriodEnd, null);
});

for (const [name, active] of [["no subscription", null], ["the Free plan", subscription("free")]]) {
  test(`${name} downgrades paid plans to Free but keeps complimentary access`, async () => {
    const api = await pricing();
    const { calls, client } = planTable();
    const transport = async () => ({ ok: true, json: async () => ({ data: { activeSubscription: active } }) });
    await api.syncShopPlan({ admin: admin(), shop: "a.myshopify.com", env, transport, client });
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], "updateMany");
    assert.equal(calls[0][1].where.shop, "a.myshopify.com");
    assert.deepEqual(Array.from(calls[0][1].where.planName.notIn), ["Free", "Custom Free"]);
    assert.equal(calls[0][1].data.planName, "Free");
    assert.equal(calls[0][1].data.subscriptionId, null);
  });
}

for (const [name, adminResult, transport] of [
  ["shop ID lookup failure", { errors: [{ message: "denied" }] }, async () => assert.fail("Partner API must not be called")],
  ["Partner API failure", undefined, async () => ({ ok: false, status: 500, json: async () => ({}) })],
]) {
  test(`${name} leaves the saved plan unchanged`, async () => {
    const api = await pricing();
    const { calls, client } = planTable();
    await assert.rejects(api.syncShopPlan({ admin: admin(adminResult), shop: "a.myshopify.com", env, transport, client }));
    assert.equal(calls.length, 0);
  });
}
