import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";
import * as loyalty from "../app/utils/loyalty.server.js";

const SHOP = "fixture.myshopify.com";
const plain = value => JSON.parse(JSON.stringify(value));
const routeOnly = name => ({ transform: (source, filename) => filename.endsWith(`${name}.jsx`) ? source.slice(0, source.indexOf("export default function")) : source });
const post = (api, fields) => api.action({ request: new Request("https://app.test/app/loyalty", { method: "POST", body: new URLSearchParams(fields) }) });
const SUMMARY = { memberCount: 2, pointsEarned: 900, pointsSpent: 500, activeRewards: 1, members: [{ customerId: "42", points: 700, lastActivity: "2026-12-14T12:00:00.000Z" }], recent: [{ customerId: "42", kind: "order", points: 200, note: "Order #1001", at: "2026-12-14T12:00:00.000Z" }] };

function adminRoute({ program = null, paid = true, granted = ["write_customers", "read_discounts", "write_discounts"], customers = { "a@example.test": "gid://shopify/Customer/42" },
  pages = {}, existingHandle = null, createErrors = [] } = {}) {
  const calls = { upserts: [], adjustments: [], queries: [] };
  const admin = { graphql: async (query, options = {}) => {
    calls.queries.push({ query, variables: options.variables });
    const reply = data => ({ json: async () => ({ data }) });
    if (query.includes("LoyaltyAdmin")) return reply({ shop: { currencyCode: "EUR" }, nodes: options.variables.ids.map(id => ({ id, displayName: `Customer ${id.split("/").pop()}` })) });
    if (query.includes("LoyaltyShopCurrency")) return reply({ shop: { currencyCode: "EUR" } });
    if (query.includes("LoyaltyRewardsPageByHandle")) return reply({ pages: { nodes: existingHandle ? [{ id: "gid://shopify/Page/5", handle: existingHandle, title: "Rewards" }] : [] } });
    if (query.includes("LoyaltyRewardsPageCreate")) return reply({ pageCreate: { page: createErrors.length ? null : { id: "gid://shopify/Page/9", handle: "rewards", title: options.variables.page.title }, userErrors: createErrors } });
    if (query.includes("LoyaltyRewardsPage")) return reply({ page: pages[options.variables.id] || null });
    if (query.includes("LoyaltyCustomerByEmail")) { const email = /email:"([^"]+)"/.exec(options.variables.query)?.[1]; return reply({ customers: { nodes: customers[email] ? [{ id: customers[email], displayName: "Ana" }] : [] } }); }
    throw new Error(`Unexpected query ${query.slice(0, 40)}`);
  } };
  return load("app/routes/app.loyalty.jsx", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ admin, session: { shop: SHOP, scope: "" }, scopes: { query: async () => ({ granted }) } }) } },
    [path.join(root, "app/db.server.js")]: { default: { loyaltyProgram: {
      findUnique: async ({ where }) => { assert.equal(where.shop, SHOP); return program; },
      upsert: async input => { calls.upserts.push(input); return input.create; },
    } } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => paid },
    [path.join(root, "app/utils/loyalty.server.js")]: {
      ...loyalty,
      loyaltySummary: async (client, shop) => { assert.equal(shop, SHOP); return SUMMARY; },
      adjustPoints: async (client, shop, input) => { calls.adjustments.push({ shop, ...input }); return { success: "Added 150 points." }; },
    },
    "react-router": { useLoaderData() {}, useActionData() {}, useNavigation() {}, useRevalidator() {}, Form() {}, Link() {} },
    "@shopify/app-bridge-react": { useAppBridge() {} },
    "@shopify/shopify-app-react-router/server": { boundary: {} },
  }, {}, routeOnly("app.loyalty")).then(api => ({ api, calls }));
}

test("the loyalty page loads the program, totals, member names and whether discount codes are allowed", async () => {
  const { api } = await adminRoute({ program: { enabled: true, pointsPerUnit: 2, rewardPoints: 400, rewardValue: 10, pendingDays: 0, wishlistBonus: 20, rewardExpiryDays: 30, currency: "EUR" } });
  const data = plain(await api.loader({ request: new Request("https://app.test/app/loyalty") }));
  assert.equal(data.program.enabled, true); assert.equal(data.program.pointsPerUnit, 2);
  assert.equal(data.currency, "EUR"); assert.equal(data.discountsAllowed, true); assert.equal(data.paid, true);
  assert.equal(data.summary.members[0].name, "Customer 42");
  const denied = await adminRoute({ granted: ["write_customers"] });
  assert.equal(plain(await denied.api.loader({ request: new Request("https://app.test/app/loyalty") })).discountsAllowed, false);
});

const settings = fields => ({ intent: "save", pointsPerUnit: "5", rewardPoints: "500", rewardValue: "5", pendingDays: "14", wishlistBonus: "0", rewardExpiryDays: "90", pointsExpiryMonths: "12", ...fields });

test("program settings save for this store with its currency, and turning the program on needs a paid plan", async () => {
  const { api, calls } = await adminRoute();
  assert.match((await post(api, settings({ enabled: "on" }))).success, /saved/i);
  const saved = calls.upserts.at(-1);
  assert.equal(saved.where.shop, SHOP); assert.equal(saved.update.enabled, true); assert.equal(saved.update.currency, "EUR"); assert.equal(saved.create.shop, SHOP);
  assert.equal(saved.update.pointsExpiryMonths, 12);
  assert.equal(saved.update.storefrontDisplay, undefined, "the settings form leaves the display choice alone");
  assert.match((await post(api, settings({ rewardPoints: "2" }))).error, /reward/i);
  assert.equal(calls.upserts.length, 1, "a wrong value saves nothing");

  const free = await adminRoute({ paid: false });
  assert.match((await post(free.api, settings({ enabled: "on" }))).error, /paid plan/);
  assert.match((await post(free.api, settings({}))).success, /saved/i, "turning it off always works");
  assert.equal(free.calls.upserts.at(-1).update.enabled, false);
});

test("points are adjusted for a customer found by email", async () => {
  const { api, calls } = await adminRoute();
  assert.match((await post(api, { intent: "adjust", email: "a@example.test", points: "150", note: "Welcome gift" })).success, /150/);
  assert.deepEqual(calls.adjustments.at(-1), { shop: SHOP, customerId: "gid://shopify/Customer/42", points: "150", note: "Welcome gift" });
  assert.match(calls.queries.at(-1).variables.query, /^email:"a@example\.test"$/);
  assert.match((await post(api, { intent: "adjust", email: "nobody@example.test", points: "150", note: "x" })).error, /No customer/);
  assert.match((await post(api, { intent: "adjust", email: "not an email", points: "150", note: "x" })).error, /email/);
  assert.equal(calls.adjustments.length, 1);
  assert.match((await post(api, { intent: "other" })).error, /Unknown/);
});

test("the loyalty page shows the program rules, members and the discount permission prompt", async () => {
  const data = { program: { enabled: true, pointsPerUnit: 5, rewardPoints: 500, rewardValue: 5, pendingDays: 14, wishlistBonus: 0, rewardExpiryDays: 90 }, currency: "USD", paid: true, discountsAllowed: false,
    summary: { ...SUMMARY, members: [{ ...SUMMARY.members[0], name: "Ana Test" }], recent: [{ ...SUMMARY.recent[0], name: "Ana Test" }] } };
  const html = await renderAdmin("app.loyalty", data);
  assert.match(html, /class="adw-page"/);
  assert.match(html, /Allow discount codes/);
  assert.match(html, /Ana Test/);
  for (const field of ["pointsPerUnit", "rewardPoints", "rewardValue", "pendingDays", "wishlistBonus", "rewardExpiryDays", "pointsExpiryMonths", "enabled"]) assert.match(html, new RegExp(`name="${field}"`), field);
  for (const value of ["widget", "page", "none"]) assert.match(html, new RegExp(`name="storefrontDisplay"[^>]*value="${value}"|value="${value}"[^>]*name="storefrontDisplay"`), value);
  assert.match(html, /Customer accounts/); assert.match(html, /Loyalty points/);
  assert.match(html, /500 points = \$5\.00 off/);
  assert.match(html, /aria-label="Loyalty program on"/);
  const allowed = await renderAdmin("app.loyalty", { ...data, discountsAllowed: true });
  assert.doesNotMatch(allowed, /Allow discount codes/);
  const empty = await renderAdmin("app.loyalty", { ...data, summary: { ...SUMMARY, memberCount: 0, members: [], recent: [] } });
  assert.match(empty, /No members yet/);
});

test("the loyalty page reports whether the Rewards page still exists", async () => {
  const program = { enabled: true, storefrontDisplay: "page", rewardsPageId: "gid://shopify/Page/9", rewardsPageHandle: "rewards" };
  const live = await adminRoute({ program, pages: { "gid://shopify/Page/9": { id: "gid://shopify/Page/9", handle: "rewards", title: "Rewards" } } });
  assert.deepEqual(plain(await live.api.loader({ request: new Request("https://app.test/app/loyalty") })).rewardsPage, { handle: "rewards", title: "Rewards", missing: false });
  const deleted = await adminRoute({ program });
  assert.equal(plain(await deleted.api.loader({ request: new Request("https://app.test/app/loyalty") })).rewardsPage.missing, true);
  const none = await adminRoute({ program: { enabled: true } });
  assert.equal(plain(await none.api.loader({ request: new Request("https://app.test/app/loyalty") })).rewardsPage, null);
  assert.equal(none.calls.queries.some(entry => entry.query.includes("LoyaltyRewardsPage(")), false);
});

test("merchants choose a floating button, a Rewards page (created for them) or customer accounts only", async () => {
  const { api, calls } = await adminRoute();
  assert.match((await post(api, { intent: "display", storefrontDisplay: "widget", widgetPosition: "right" })).success, /button/i);
  assert.deepEqual(plain(calls.upserts.at(-1).update), { storefrontDisplay: "widget", widgetPosition: "right" });
  assert.match((await post(api, { intent: "display", storefrontDisplay: "none" })).success, /customer accounts/i);
  assert.match((await post(api, { intent: "display", storefrontDisplay: "popup" })).error, /Choose/);
  assert.equal(calls.upserts.length, 2);

  // Choosing the page creates a published "Rewards" page when there is none yet.
  const created = await adminRoute();
  assert.match((await post(created.api, { intent: "display", storefrontDisplay: "page" })).success, /Rewards page/);
  const create = created.calls.queries.find(entry => entry.query.includes("LoyaltyRewardsPageCreate")).variables.page;
  assert.deepEqual([create.title, create.handle, create.isPublished], ["Rewards", "rewards", true]);
  assert.deepEqual(plain(created.calls.upserts.at(-1).update), { storefrontDisplay: "page", widgetPosition: "left", rewardsPageId: "gid://shopify/Page/9", rewardsPageHandle: "rewards" });

  // An existing page with that handle (or the one already saved) is reused, not duplicated.
  const reused = await adminRoute({ existingHandle: "rewards" });
  await post(reused.api, { intent: "display", storefrontDisplay: "page" });
  assert.equal(reused.calls.queries.some(entry => entry.query.includes("LoyaltyRewardsPageCreate")), false);
  assert.equal(reused.calls.upserts.at(-1).update.rewardsPageId, "gid://shopify/Page/5");
  const kept = await adminRoute({ program: { rewardsPageId: "gid://shopify/Page/9" }, pages: { "gid://shopify/Page/9": { id: "gid://shopify/Page/9", handle: "my-rewards", title: "Points" } } });
  await post(kept.api, { intent: "display", storefrontDisplay: "page" });
  assert.equal(kept.calls.upserts.at(-1).update.rewardsPageHandle, "my-rewards", "a page the merchant renamed keeps working");

  const failed = await adminRoute({ createErrors: [{ field: ["handle"], message: "Handle is invalid" }] });
  assert.match((await post(failed.api, { intent: "display", storefrontDisplay: "page" })).error, /Rewards page/);
  assert.equal(failed.calls.upserts.length, 0, "nothing changes when the page can't be made");
});
