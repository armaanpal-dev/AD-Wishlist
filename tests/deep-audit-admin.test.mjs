import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { root } from "./helpers/modules.mjs";
import { loadAdminRoute, renderAdmin } from "./helpers/render-admin.mjs";

// Regressions found by the full-project test on 2026-12-15: admin screens.
const SHOP = "a.myshopify.com";
const file = relative => path.join(root, relative);
const plain = value => JSON.parse(JSON.stringify(value));
const shopify = admin => ({ [file("app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: SHOP }, admin }) }, unauthenticated: {} } });
const post = fields => new Request("https://app.test/app/page", { method: "POST", body: new URLSearchParams(fields) });

test("a refused page says why and links back, and Shopify's own sign-in HTML is untouched", async () => {
  const denied = await renderAdmin("app", {}, null, { part: "ErrorBoundary", error: { status: 403, data: "An active paid plan with remaining usage is required" } });
  assert.match(denied, /An active paid plan with remaining usage is required\./);
  assert.match(denied, /href="\/app"/);
  const crashed = await renderAdmin("app", {}, null, { part: "ErrorBoundary", error: new Error("connect ECONNREFUSED 10.0.0.1 secret") });
  assert.match(crashed, /Something went wrong/); assert.doesNotMatch(crashed, /ECONNREFUSED/);
  assert.doesNotMatch(await renderAdmin("app", {}, null, { part: "ErrorBoundary", error: { status: 500, data: "stack trace" } }), /stack trace/);
  assert.match(await renderAdmin("app", {}, null, { part: "ErrorBoundary", error: { status: 401, data: "" } }), /Reconnect to Shopify/);
  assert.match(await renderAdmin("app", {}, null, { part: "ErrorBoundary", error: { status: 200, data: "<script>window.top.location</script>" } }), /<script>window\.top\.location/);
});

async function customization({ saved = null, themes } = {}) {
  const writes = [];
  const admin = { graphql: async () => { if (themes === "down") throw new Error("Throttled"); return { json: async () => ({ data: themes }) }; } };
  const route = await loadAdminRoute("app.customization", { mocks: { ...shopify(admin),
    [file("app/db.server.js")]: { default: { customization: { findUnique: async () => saved, upsert: async input => { writes.push(input); return input.update; } } } } } });
  return { writes, load: async () => route.loader({ request: new Request("https://app.test/app/customization") }), save: fields => route.action({ request: post(fields) }) };
}

test("a store's first Publish keeps what its shoppers already see", async () => {
  const f = await customization({ themes: { themes: { edges: [{ node: { id: "gid://shopify/OnlineStoreTheme/5" } }] } } });
  const { customization: start } = await f.load();
  // Every one of these used to be missing or different from the storefront's own look.
  for (const name of ["pdpBtnIconColor", "shareIconStyle", "fixedShareIconColor", "showToast", "toastSavedText", "toastRemovedText", "toastBgColor", "toastTextColor"]) assert.notEqual(start[name], undefined, name);
  assert.equal(start.headerIconColor, "#000000", "white would disappear on a white header");
  assert.equal(start.productCardGridGap, 16);
});

test("the theme editor links work when the theme cannot be read", async () => {
  for (const themes of ["down", undefined, { themes: { edges: [] } }]) {
    const f = await customization({ themes });
    assert.equal((await f.load()).editThemeUrl, "https://admin.shopify.com/store/a/themes/current/editor");
  }
});

test("saving keeps the choices the form is hiding, and an offset of 0", async () => {
  const f = await customization();
  await f.save({ storeType: "retail", shareBtnOffsetX: "0", shareBtnOffsetY: "99999999999", headerCountOffsetY: "0", cardIconColor: "#12ab34", headerIconColor: "not-a-color" });
  const { update } = f.writes[0];
  assert.equal(update.showToast, false);
  for (const name of ["toastSavedText", "toastRemovedText", "toastBgColor", "toastTextColor", "allowCustomer", "hidePriceGuest", "fixedShareIconColor"]) assert.equal(update[name], undefined, `${name} keeps its saved value`);
  assert.equal(update.shareBtnOffsetX, 0); assert.equal(update.headerCountOffsetY, 0);
  assert.ok(update.shareBtnOffsetY <= 1000, "a number the database cannot hold is capped");
  assert.equal(update.cardIconColor, "#12ab34"); assert.equal(update.headerIconColor, "#000000");
  await f.save({ storeType: "wholesale", allowCustomer: '["vip"]', hidePriceGuest: "on", showToast: "on", toastSavedText: "Saved!" });
  assert.deepEqual([f.writes[1].update.allowCustomer, f.writes[1].update.hidePriceGuest, f.writes[1].update.toastSavedText], ['["vip"]', true, "Saved!"]);
});

test("refused custom CSS is explained on the page, with the same rule on both pages", async () => {
  const f = await customization();
  const result = await f.save({ customCss: "a { background: url(https://x.test/a.png) }" });
  assert.match(result.error, /cannot use @import/); assert.equal(f.writes.length, 0);
  const { customization: start } = await f.load();
  assert.match(await renderAdmin("app.customization", { customization: start, editThemeUrl: "https://admin.shopify.com" }, { error: result.error }), /role="alert"[^>]*>Custom CSS is limited/);
  const experience = await loadAdminRoute("app.experience", { mocks: { ...shopify(), [file("app/db.server.js")]: { default: { customization: { upsert: () => assert.fail("must not save") } } } } });
  assert.match((await experience.action({ request: post({ customCss: "@import 'https://x.test/a.css';" }) })).error, /cannot use @import/);
});

test("the wholesale hint matches the storefront: no tags means nobody can add to cart", async () => {
  const f = await customization(); const { customization: start } = await f.load();
  const html = await renderAdmin("app.customization", { customization: { ...start, storeType: "wholesale" }, editThemeUrl: "x" });
  assert.match(html, /nobody can add to cart/); assert.doesNotMatch(html, /Anyone can add to cart/);
});

test("integration settings are refused with a message when the plan limit is reached", async () => {
  const route = await loadAdminRoute("app.settings", { mocks: { ...shopify(),
    [file("app/utils/planLimit.server.js")]: { checkPlanLimit() {}, hasIntegrationAccess: async () => false, requireIntegrationAccess: async () => { throw new Response("", { status: 403 }); } },
    [file("app/utils/marketing-emails.server.js")]: { ensureAutomations: async () => [], sendingStatus: () => ({ ready: true }) },
    [file("app/db.server.js")]: { default: { settings: { upsert: () => assert.fail("must not save") } } } } });
  assert.match((await route.action({ request: post({ klaviyoPublicId: "AB12" }) })).error, /Nothing was saved/);
});

test("analytics shows the store's currency, plain activity words and an unlimited plan", async () => {
  const html = await renderAdmin("app.analytics", { stats: { totalWishlists: 3, totalItems: 5, guestSessions: 1, totalAdds: 5, totalPurchases: 1, conversion: 20 }, currency: "INR",
    topProducts: [{ id: "1", title: "Dress", price: "1500.00", count: 3 }, { id: "2", title: "Deleted or Missing Variant", price: null, count: 1 }],
    recentActivity: ["PURCHASE", "REMOVE", "ADD", "ADD_TO_CART"].map((eventType, index) => ({ id: String(index), eventType, productId: "123456", createdAt: "2026-12-15T10:00:00Z" })),
    limitStatus: { used: 5, limit: 9999999, type: "monthly", planName: "Pro Monthly" }, revenue: null, roadmapFeaturesEnabled: false });
  assert.match(html, /₹1,500\.00/); assert.doesNotMatch(html, /\$1500/);
  assert.match(html, />purchased</); assert.match(html, />removed</); assert.match(html, />added to cart</); assert.doesNotMatch(html, /purchaseed|removeed|carted/);
  assert.match(html, /5 \/ Unlimited/); assert.doesNotMatch(html, /9999999/);
});

test("pricing dates read the same on the server and in every browser", async () => {
  const html = await renderAdmin("app.pricing", { currentPlan: "Free", limitStatus: { planName: "Free", isExceeded: true, used: 100, limit: 100, resetDate: "2027-01-01T00:00:00.000Z" }, canManageBilling: true, planPageUrl: "https://admin.shopify.com", subscriptionVerified: true });
  assert.match(html, /Jan 1, 2027/);
});

test("removing the last person on a list page falls back to a page that exists", async () => {
  const list = { id: "l1", name: "VIP", useRules: false, rules: {}, summary: "", count: 25, included: 25, excluded: 0, usedBy: [], memberIds: Array.from({ length: 25 }, (_, index) => String(index + 1)) };
  const admin = { graphql: async (_query, { variables }) => ({ json: async () => ({ data: { nodes: variables.ids.map(id => ({ id, firstName: "A", lastName: "B" })) } }) }) };
  const route = await loadAdminRoute("app.customer-lists", { mocks: { ...shopify(admin),
    [file("app/utils/customer-insights.server.js")]: { customerStats: async () => new Map(), emptyStats() {}, purchaseValue() {}, rawCustomerId: String, storeTotals() {} },
    [file("app/utils/customer-lists.server.js")]: { listsWithCounts: async () => [list], MAX_LISTS: 50, normalizeRules: value => value, matchesRules() {}, resolveMembers() {}, addCustomersToList() {}, removeCustomerFromList() {} },
    [file("app/db.server.js")]: { default: { customerListMember: { findMany: async () => [] } } } } });
  const result = plain(await route.loader({ request: new Request("https://app.test/app/customer-lists?list=l1&page=2") }));
  assert.equal(result.members.page, 1); assert.equal(result.members.rows.length, 25);
});
