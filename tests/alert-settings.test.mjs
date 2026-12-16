import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { load, root } from "./helpers/modules.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";
import { alertThresholds } from "../app/utils/wishlist-rules.js";

const SHOP = "fixture.myshopify.com";
const plain = value => JSON.parse(JSON.stringify(value));
const post = (api, fields) => api.action({ request: new Request("https://app.test/app/settings", { method: "POST", body: new URLSearchParams(fields) }) });
const jsxTransform = { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } }).outputText : source };

function settingsRoute({ settings = { shop: SHOP, priceDropMinPercent: 15, lowStockThreshold: 3 }, ready = true, paid = true, active = [] } = {}) {
  const calls = { upserts: [], updates: [] };
  const rows = ["first_reminder", "second_reminder", "back_in_stock", "price_drop", "low_stock"].map(kind => ({ kind, active: active.includes(kind) }));
  return load("app/routes/app.settings.jsx", {
    react: { useState() {}, useEffect() {}, createElement() {} }, "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: Symbol.for("react.fragment") },
    "react-router": { Form() {}, Link() {}, useActionData() {}, useLoaderData() {}, useNavigation() {} }, "@shopify/app-bridge-react": { useAppBridge() {} },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: SHOP } }) } },
    [path.join(root, "app/db.server.js")]: { default: {
      settings: { findUnique: async () => settings, upsert: async input => { calls.upserts.push(input); return { ...settings, ...input.update }; } },
      plan: { findUnique: async () => null },
      emailAutomation: { updateMany: async input => { calls.updates.push(input); return { count: 1 }; } },
    } },
    [path.join(root, "app/utils/planLimit.server.js")]: { requireIntegrationAccess: async () => { if (!paid) throw new Response("Upgrade", { status: 403 }); }, checkPlanLimit() {}, hasIntegrationAccess: async () => paid },
    [path.join(root, "app/utils/marketing-emails.server.js")]: { ensureAutomations: async () => rows, sendingStatus: () => ({ shared: ready, ready }) },
  }, {}, jsxTransform).then(api => ({ api, calls }));
}

test("alert thresholds fall back to safe defaults", () => {
  assert.deepEqual(plain(alertThresholds(null)), { priceDropMinPercent: 10, lowStockThreshold: 5 });
  assert.deepEqual(plain(alertThresholds({ priceDropMinPercent: 25, lowStockThreshold: 12 })), { priceDropMinPercent: 25, lowStockThreshold: 12 });
  for (const bad of [0, 91, 2.5, "abc", "", null, -4]) assert.equal(alertThresholds({ priceDropMinPercent: bad }).priceDropMinPercent, 10, String(bad));
  for (const bad of [0, 101, "x", null]) assert.equal(alertThresholds({ lowStockThreshold: bad }).lowStockThreshold, 5, String(bad));
});

test("settings show price-drop, low-stock and back-in-stock emails as separate switches with their own levels", async () => {
  const { api } = await settingsRoute({ active: ["low_stock"] });
  const data = plain(await api.loader({ request: new Request("https://app.test/app/settings") }));
  assert.deepEqual(data.alerts, {
    price_drop: { active: false }, low_stock: { active: true }, back_in_stock: { active: false },
    priceDropMinPercent: 15, lowStockThreshold: 3, sendingReady: true, paid: true,
  });
});

test("saving alerts turns each email on or off separately and stores the levels", async () => {
  const { api, calls } = await settingsRoute();
  const result = await post(api, { intent: "alerts", price_drop: "on", priceDropMinPercent: "20", lowStockThreshold: "4", back_in_stock: "on" });
  assert.match(result.success, /saved/i);
  const saved = calls.upserts.at(-1);
  assert.equal(saved.where.shop, SHOP);
  assert.deepEqual(plain(saved.update), { priceDropMinPercent: 20, lowStockThreshold: 4 });
  const byKind = Object.fromEntries(calls.updates.map(update => [update.where.kind, update]));
  assert.equal(byKind.price_drop.data.active, true); assert.ok(byKind.price_drop.data.activatedAt, "an email turned on starts from now");
  assert.equal(byKind.price_drop.where.active, false, "an email already on keeps its start time");
  assert.equal(byKind.low_stock.data.active, false); assert.equal(byKind.back_in_stock.data.active, true);
  for (const update of calls.updates) assert.equal(update.where.shop, SHOP);
  assert.equal(calls.updates.some(update => ["first_reminder", "second_reminder"].includes(update.where.kind)), false, "reminders are managed on the Email marketing page");
});

test("alert levels are checked, and emails only turn on when sending works on a paid plan", async () => {
  const { api, calls } = await settingsRoute();
  assert.match((await post(api, { intent: "alerts", priceDropMinPercent: "0", lowStockThreshold: "5" })).error, /price drop/i);
  assert.match((await post(api, { intent: "alerts", priceDropMinPercent: "95", lowStockThreshold: "5" })).error, /price drop/i);
  assert.match((await post(api, { intent: "alerts", priceDropMinPercent: "10", lowStockThreshold: "abc" })).error, /low stock/i);
  assert.equal(calls.upserts.length + calls.updates.length, 0, "nothing is saved when a level is wrong");

  const notReady = await settingsRoute({ ready: false });
  assert.match((await post(notReady.api, { intent: "alerts", low_stock: "on", priceDropMinPercent: "10", lowStockThreshold: "5" })).error, /Connect your email account/);
  assert.match((await post(notReady.api, { intent: "alerts", priceDropMinPercent: "10", lowStockThreshold: "5" })).success, /saved/i, "turning emails off always works");

  const free = await settingsRoute({ paid: false });
  assert.match((await post(free.api, { intent: "alerts", price_drop: "on", priceDropMinPercent: "10", lowStockThreshold: "5" })).error, /paid plan/);
});

test("Klaviyo and Flow settings still save without an intent and keep the private key out of replies", async () => {
  const { api, calls } = await settingsRoute({ settings: { shop: SHOP, klaviyoPrivateKey: "pk_fixture_secret" } });
  const result = await post(api, { klaviyoPublicId: "AB12", priceDropAlerts: "true", restockAlerts: "true" });
  assert.equal(result.success, true);
  assert.doesNotMatch(JSON.stringify(result), /pk_fixture_secret/);
  assert.equal(calls.upserts.at(-1).update.priceDropAlerts, true);
});

test("the settings page renders the alert switches, their levels and the editor links", async () => {
  const html = await renderAdmin("app.settings", { isFreePlan: false, currentPlan: "Starter", limitStatus: null, klaviyoConnected: false,
    alerts: { price_drop: { active: true }, low_stock: { active: false }, back_in_stock: { active: true }, priceDropMinPercent: 10, lowStockThreshold: 5, sendingReady: true, paid: true } });
  assert.match(html, /class="adw-page"/);
  for (const label of ["Price drop emails", "Low stock emails", "Back in stock emails"]) assert.match(html, new RegExp(`aria-label="${label}"`), label);
  assert.match(html, /name="priceDropMinPercent"[^>]*value="10"|value="10"[^>]*name="priceDropMinPercent"/);
  assert.match(html, /name="lowStockThreshold"[^>]*value="5"|value="5"[^>]*name="lowStockThreshold"/);
  for (const kind of ["price_drop", "low_stock", "back_in_stock"]) assert.match(html, new RegExp(`href="/app/email-editor\\?kind=${kind}"`), kind);
});
