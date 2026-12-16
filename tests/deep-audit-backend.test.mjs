import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { load, root } from "./helpers/modules.mjs";
import { buildSettingsExport, importSettings, parseSettingsImport } from "../app/utils/settings-transfer.server.js";

// Regressions found by the full-project test on 2026-12-15.
const SHOP = "a.myshopify.com";
const file = relative => path.join(root, relative);
const DAY = 86400000;

test("database accepts every scheduled report the form offers, large order amounts and fast wishlist cleanup", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const row of (await readdir(file("prisma/migrations"), { withFileTypes: true })).filter(row => row.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    await db.exec(await readFile(file(`prisma/migrations/${row.name}/migration.sql`), "utf8"));
  }
  const validator = await readFile(file("app/utils/report-schedules.server.js"), "utf8");
  const reports = JSON.parse(/if \(!(\[[^\]]+\])\.includes\(report\)/.exec(validator)[1]);
  assert.ok(reports.includes("cohorts"));
  for (const [index, report] of reports.entries()) await db.query(`INSERT INTO "ReportSchedule" ("id","shop","report","nextRunAt") VALUES ($1,$2,$3,NOW())`, [`report-${index}`, SHOP, report]);
  await assert.rejects(db.query(`INSERT INTO "ReportSchedule" ("id","shop","report","nextRunAt") VALUES ('bad',$1,'not_a_report',NOW())`, [SHOP]), /check/);
  // A 25,000,000 VND order is 2,500,000,000 in hundredths, more than INTEGER holds.
  await db.query(`INSERT INTO "LoyaltyTransaction" ("id","shop","customerId","kind","sourceId","points","amountCents","availableAt","updatedAt") VALUES ('big',$1,'42','order','1',5,2500000000,NOW(),NOW())`, [SHOP]);
  const indexes = (await db.query(`SELECT tablename, indexdef FROM pg_indexes WHERE schemaname = 'public'`)).rows;
  for (const table of ["Analytics", "CampaignTouch", "GuestEmailProof"]) assert.ok(indexes.some(row => row.tablename === table && /\("wishlistId"\)/.test(row.indexdef)), `${table} needs an index that starts with wishlistId`);
});

async function planApi() {
  return load("app/utils/planLimit.server.js", { [file("app/db.server.js")]: { default: {} } });
}
const planClient = (plan, adds) => ({ plan: { findUnique: async () => ({ status: "ACTIVE", ...plan }) },
  analytics: { count: async ({ where }) => adds.filter(at => at >= where.createdAt.gte).length } });

test("a paid month rolls over on its own when the stored billing date has passed", async () => {
  const api = await planApi();
  const now = new Date("2026-12-15T12:00:00Z");
  // Nobody opened the app since the renewal on 25 November: 1,000 saves before it, 600 after.
  const adds = [...Array(1000).fill(new Date("2026-11-10T00:00:00Z")), ...Array(600).fill(new Date("2026-12-01T00:00:00Z"))];
  const status = await api.checkPlanLimit(SHOP, planClient({ planName: "Starter Monthly", currentPeriodEnd: "2026-11-25T12:00:00Z" }, adds), [], now);
  assert.equal(status.used, 600);
  assert.equal(status.isExceeded, false);
  assert.equal(new Date(status.resetDate).toISOString(), "2026-12-25T12:00:00.000Z");
  const longAway = await api.checkPlanLimit(SHOP, planClient({ planName: "Starter Monthly", currentPeriodEnd: "2026-06-03T00:00:00Z" }, adds), [], now);
  assert.ok(new Date(longAway.resetDate) > now && new Date(longAway.resetDate) - now <= 30 * DAY);
  // A billing date that is still ahead is used exactly as Shopify gave it.
  const current = await api.checkPlanLimit(SHOP, planClient({ planName: "Starter Monthly", currentPeriodEnd: "2026-12-25T12:00:00Z" }, adds), [], now);
  assert.equal(current.used, 600);
  assert.equal(new Date(current.resetDate).toISOString(), "2026-12-25T12:00:00.000Z");
});

test("annual plans, and plans without a billing date, show the monthly reset they really use", async () => {
  const api = await planApi();
  const now = new Date("2026-12-15T12:00:00Z");
  for (const plan of [{ planName: "Starter Annual", currentPeriodEnd: "2027-10-11T00:00:00Z" }, { planName: "Starter Monthly", currentPeriodEnd: null }]) {
    const status = await api.checkPlanLimit(SHOP, planClient(plan, []), [], now);
    assert.equal(new Date(status.resetDate).toISOString(), "2027-01-01T00:00:00.000Z", plan.planName);
  }
});

test("settings import enforces the recovery offer limits and hides database errors", async () => {
  const value = (settings, customization = {}) => ({ format: "ad-wishlist-settings", version: 1, settings, customization: { pdpBtnLabel: "SAVE", ...customization } });
  for (const [key, max] of [["recoveryOfferPercent", 30], ["recoveryOfferLifetimeHours", 72], ["recoveryOfferDailyCap", 100]]) {
    for (const good of [1, max]) assert.equal(parseSettingsImport(value({ [key]: good })).settings[key], good);
    for (const bad of [0, -5, max + 1]) assert.throws(() => parseSettingsImport(value({ [key]: bad })), new RegExp(`${key} must be between 1 and ${max}`));
  }
  const db = { $transaction: async () => { throw Object.assign(new Error('Invalid `prisma.settings.upsert()` invocation: code: "23514" Failing row contains (secret)'), { code: "P2010" }); } };
  await assert.rejects(importSettings({ db, shop: SHOP, value: value({ recoveryOfferPercent: 10 }) }), error => /could not be imported/i.test(error.message) && !/prisma|23514|secret/i.test(error.message));
});

test("a file exported by the app can always be imported again", async () => {
  const page = await readFile(file("app/routes/app.customization.jsx"), "utf8");
  const fonts = [.../name="wishlistPageFont"[\s\S]*?options=\{\[([\s\S]*?)\]\}/.exec(page)[1].matchAll(/value: '([^']+)'/g)].map(match => match[1]);
  assert.ok(fonts.length >= 7);
  for (const wishlistPageFont of fonts) assert.doesNotThrow(() => parseSettingsImport(buildSettingsExport({ settings: { recoveryOfferPercent: 10 }, customization: { wishlistPageFont } })), wishlistPageFont);
});

test("ad sign-in works behind a proxy that forwards plain http to the app", async () => {
  const began = [];
  const mocks = {
    [file("app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: SHOP } }) } },
    [file("app/utils/access.server.js")]: { authorizeAdminContext: async context => context },
    [file("app/utils/ad-oauth.server.js")]: { adOAuthConfig: () => ({ origin: "https://app.test" }), adOAuthConnectionInput: () => ({}), beginAdOAuth: async provider => { began.push(provider); return { url: "https://provider.test/auth", cookie: "x=1" }; }, oauthHeaders: {} },
    [file("app/utils/oauth-response.server.js")]: { oauthFailureResponse: error => error instanceof Response ? error : new Response(null, { status: 500 }) },
  };
  const api = await load("app/utils/ad-oauth-launch.server.js", mocks);
  const send = origin => api.launchAdOAuth("google", new Request("http://app.test/oauth/advertising/google/start", { method: "POST", headers: { Origin: origin, "Content-Type": "application/x-www-form-urlencoded" }, body: "sessionToken=a.b.c" }));
  assert.equal((await send("https://app.test")).status, 302);
  assert.equal((await send("https://attacker.test")).status, 403);
  assert.deepEqual(began, ["google"]);
});

test("a branding domain used by another store is refused with a message", async () => {
  const mocks = {
    [file("app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: SHOP } }) } },
    [file("app/db.server.js")]: { default: {} },
    [file("app/utils/branding.server.js")]: { validateBranding: () => ({ name: "Brand", domain: "wishlist.brand.test", enabled: true }), verifyPortalDomain: async () => false, cnameTarget: () => null },
    [file("app/utils/wishlist-store.server.js")]: { withWishlistLock: async () => { throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" }); } },
    "react-router": { Form: null, useActionData() {}, useLoaderData() {} }, "../styles/settings.css?url": { default: "" }, "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: null },
  };
  const ts = (await import("typescript")).default;
  const api = await load("app/routes/app.branding.jsx", mocks, {}, { transform: (source, name) => name.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText : source });
  const result = await api.action({ request: new Request("https://app.test/app/branding", { method: "POST", body: new URLSearchParams({ intent: "save", name: "Brand" }) }) });
  assert.match(result.error, /another store/i);
});
