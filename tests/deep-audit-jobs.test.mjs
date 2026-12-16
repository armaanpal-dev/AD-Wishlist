import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { forecastFixture } from "./helpers/forecast-job-fixture.mjs";
import { fixture, load, root } from "./helpers/modules.mjs";

// Regressions found by the full-project test on 2026-12-15: saves, orders, privacy and jobs.
const SHOP = "a.myshopify.com";
const file = relative => path.join(root, relative);
const plain = value => JSON.parse(JSON.stringify(value));
const variantNode = id => ({ id: `gid://shopify/ProductVariant/${id}`, title: "M", price: "20", inventoryQuantity: 5, inventoryPolicy: "DENY", inventoryItem: { tracked: true }, image: null,
  product: { id: "gid://shopify/Product/11", title: "Dress", handle: "dress", featuredImage: null } });

function savesFixture({ missing = [], flow = false, klaviyo = false } = {}) {
  const f = fixture(); const calls = { statements: 0, metafields: [], lookups: 0, events: 0 };
  for (const table of Object.values(f.tx)) if (typeof table === "object") for (const [name, method] of Object.entries(table)) table[name] = (...args) => { calls.statements++; return method(...args); };
  f.admin.graphql = async (query, options = {}) => {
    if (query.includes("metafieldsSet") || query.includes("metafieldsDelete")) { calls.metafields.push([query.includes("metafieldsDelete") ? "delete" : "set", options.variables.metafields]); return { json: async () => ({ data: {} }) }; }
    if (query.includes("getCustomer")) { calls.lookups++; return { json: async () => ({ data: { customer: { email: "test@example.test" } } }) }; }
    return { json: async () => ({ data: { nodes: options.variables.ids.map(id => missing.includes(id.split("/").pop()) ? null : variantNode(id.split("/").pop())) } }) };
  };
  if (flow || klaviyo) { f.db.plan.findUnique = async () => ({ planName: "Starter Monthly", status: "ACTIVE" }); f.db.settings.findUnique = async () => ({ klaviyoPrivateKey: klaviyo ? "test-only" : "", shopifyFlowEnabled: flow }); }
  f.mocks[file("app/utils/klaviyo.server.js")] = { trackKlaviyoEvent: async () => { calls.events++; return true; } };
  f.mocks[file("app/utils/flow.server.js")] = { triggerShopifyFlowEvent: async () => { calls.events++; return true; } };
  return { f, calls };
}
const bulk = ids => ({ status: "bulk_add", items: ids.map(id => ({ productId: "11", variantId: String(id), handle: "dress" })) });

test("adding a shared list skips products that were deleted and saves the rest", async () => {
  const { f } = savesFixture({ missing: ["202"] });
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  const response = await api.action({ request: f.request(bulk([201, 202, 203])) });
  assert.equal(response.data.success, true);
  assert.deepEqual(f.state.items.map(item => item.variantId), ["201", "203"]);
  const gone = savesFixture({ missing: ["201"] });
  const failed = await (await load("app/routes/api.wishlist.jsx", gone.f.mocks)).action({ request: gone.f.request(bulk([201])) });
  assert.notEqual(failed.data?.success, true);
  assert.equal(gone.f.state.items.length, 0);
});

test("a 100-item list is saved in a handful of statements and one email lookup", async () => {
  const { f, calls } = savesFixture({ flow: true, klaviyo: true });
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  const response = await api.action({ request: f.request(bulk(Array.from({ length: 100 }, (_, index) => 300 + index))) });
  assert.equal(response.data.success, true);
  assert.equal(f.state.items.length, 100);
  assert.equal(f.state.analytics.length, 100);
  // The transaction has 15 seconds and a production query takes about 140 ms.
  assert.ok(calls.statements < 25, `${calls.statements} statements inside the store lock`);
  assert.equal(calls.lookups, 1);
  assert.equal(calls.events, 200);
});

test("emptying a wishlist clears the customer's metafield", async () => {
  const { f, calls } = savesFixture();
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  await api.action({ request: f.request({}) });
  assert.equal(calls.metafields.at(-1)[0], "set");
  await api.action({ request: f.request({ status: "remove" }) });
  assert.equal(f.state.items.length, 0);
  assert.equal(calls.metafields.at(-1)[0], "delete", "Shopify has a \"blank\" error for empty metafield values");
  assert.equal(calls.metafields.at(-1)[1][0].key, "variant_ids");
});

test("an order placed after signing in is credited to the account that took over the guest list", async () => {
  const { orderWishlist } = await load("app/utils/order-reconciliation.server.js");
  const rows = [{ id: "account", shop: SHOP, customerId: "42" }, { id: "other", shop: "b.myshopify.com", customerId: "42" }];
  const client = { wishlist: { findFirst: async ({ where }) => rows.find(row => Object.entries(where).every(([key, value]) => row[key] === value)) || null } };
  assert.equal((await orderWishlist(client, SHOP, "merged-guest-list", 42)).id, "account");
  assert.equal((await orderWishlist(client, SHOP, "merged-guest-list", "gid://shopify/Customer/42")).id, "account");
  assert.equal((await orderWishlist(client, SHOP, "account", 7)).id, "account", "a list that still exists keeps the purchase");
  assert.equal(await orderWishlist(client, SHOP, "other", 7), null, "another store's list is never used");
  assert.equal(await orderWishlist(client, SHOP, null, 42), null, "an order without a wishlist marker stays unlinked");
});

test("a cancelled cash-on-delivery order stops counting as a purchase", async () => {
  const { reconcileAmounts } = await load("app/utils/order-reconciliation.server.js");
  const { purchaseValue } = await load("app/utils/customer-insights.server.js");
  const order = { id: 1, currency: "INR", financial_status: "pending", refunds: [], line_items: [{ id: 5, product_id: 11, variant_id: 22, quantity: 1, price: "500.00", total_discount: "0.00",
    properties: [{ name: "_eventType", value: "PURCHASE" }, { name: "_wishlistId", value: "w1" }] }] };
  const [waiting] = reconcileAmounts(order);
  assert.equal(Number(purchaseValue(waiting)), 500, "awaiting payment still counts");
  const [cancelled] = reconcileAmounts({ ...order, cancelled_at: "2026-12-15T10:00:00Z" });
  assert.equal(Number(purchaseValue(cancelled)), 0);
});

test("privacy erasure works for customers with more alert events than one query accepts", async () => {
  const deleted = [], removed = [];
  const events = Array.from({ length: 70_000 }, (_, index) => ({ id: `event-${index}` }));
  const table = name => new Proxy({}, { get: (_target, method) => async input => {
    if (name === "wishlistEvent" && method === "findMany") return events;
    if (name === "notificationHistory" && method === "deleteMany") { deleted.push(input.where.eventId.in.length); return { count: 0 }; }
    if (method === "deleteMany") { removed.push([name, input?.where]); return { count: 0 }; }
    if (method === "findMany") return [];
    return method === "findUnique" || method === "findFirst" ? null : { count: 0 };
  } });
  const tx = new Proxy({}, { get: (_target, name) => typeof name === "string" && name.startsWith("$") ? async () => [] : name === "then" ? undefined : table(name) });
  const db = new Proxy({}, { get: (_target, name) => name === "$transaction" ? operation => operation(tx) : table(name) });
  const api = await load("app/utils/privacy.server.js", { [file("app/db.server.js")]: { default: db }, [file("app/utils/wishlist-store.server.js")]: { withWishlistLock: async (_shop, operation) => operation(tx) } });
  await api.redactCustomer(SHOP, "42", [9001]);
  assert.equal(deleted.reduce((sum, count) => sum + count, 0), 70_000);
  assert.ok(Math.max(...deleted) <= 32_767, "Postgres refuses more values than this");
  // Purchases that were never linked to a wishlist are found through the order.
  for (const name of ["analytics", "orderReconciliation"]) assert.ok(removed.some(([table, where]) => table === name && where?.orderId?.in?.includes("9001")), name);
  deleted.length = 0;
  await api.redactShop(SHOP);
  assert.ok(deleted.length && Math.max(...deleted) <= 32_767);
});

test("Klaviyo requests give up instead of holding the webhook open", async () => {
  let options;
  const api = await load("app/utils/klaviyo.server.js", {}, { fetch: async (_url, input) => { options = input; return new Response("{}", { status: 202 }); } });
  await api.trackKlaviyoEvent("pk_test", "a@example.test", "Added to Wishlist", {});
  assert.ok(options.signal, "a timeout signal is required");
});

test("one store's dropped job does not stop the other stores' jobs", async () => {
  const handlers = {}, seen = [];
  const rows = { emailAutomation: ["broken.myshopify.com", "healthy.myshopify.com"] };
  const db = new Proxy({}, { get: (_target, table) => table === "then" ? undefined : table === "$disconnect" ? async () => {}
    : { findMany: async () => (rows[table] || []).map(shop => ({ shop })), deleteMany: async () => {} } });
  await load("scripts/scheduled-jobs.mjs", {
    "@prisma/client": { PrismaClient: class { constructor() { return db; } } },
    "node:timers/promises": { setTimeout: async () => handlers.SIGTERM() },
  }, { process: { env: { INTERNAL_APP_URL: "http://127.0.0.1:4181", RECOVERY_CRON_SECRET: "x".repeat(40), APP_ROADMAP_SHOPS: "" }, on: (name, callback) => { handlers[name] = callback; } }, AbortController, AbortSignal,
    fetch: async (url, options) => {
      if (url.pathname === "/auth/login") return new Response("ready");
      const { shop } = JSON.parse(options.body); seen.push(shop);
      if (shop === "broken.myshopify.com") throw new Error("socket hang up");
      return new Response("{}");
    } });
  assert.deepEqual(seen, ["broken.myshopify.com", "healthy.myshopify.com"]);
});

test("an order edited while a forecast is being built does not fail the forecast", async () => {
  const f = await forecastFixture(3);
  await f.api.queueForecast(f.shop, "42", f.now());
  await f.run({ maxSteps: 1 });
  const edited = new Date(Date.parse(f.rows[1].updatedAt || f.now()) + 3600000).toISOString();
  f.rows[1].updatedAt = edited;
  f.rows[1].lines = [{ id: "gid://shopify/LineItem/77", currentQuantity: 3, variant: { id: "gid://shopify/ProductVariant/22" } }];
  await f.finish();
  assert.notEqual(f.state.jobs[0].status, "failed");
  assert.equal(f.state.jobs[0].orders, 3);
});

test("Flow's wishlist check reads the customer picker it marks as required", async () => {
  const asked = [];
  const run = async properties => {
    const api = await load("app/routes/api.flow.check-wishlist.jsx", {
      [file("app/shopify.server.js")]: { authenticate: { flow: async () => ({ payload: { properties }, session: { shop: SHOP }, admin: {} }) } },
      "react-router": { data: value => value },
      [file("app/db.server.js")]: { default: { wishlistItem: { findFirst: async input => { asked.push(plain(input.where)); return { id: "i1" }; } } } },
    });
    return api.action({ request: new Request("https://app.test/api/flow/check-wishlist", { method: "POST" }) });
  };
  assert.equal((await run({ customer_id: "gid://shopify/Customer/42", variantId: "22" })).is_in_wishlist, true);
  assert.equal(asked[0].wishlist.customerId, "42", "the lookup uses the picked customer");
  await run({ customer_id: "42", customerId: "7", variantId: "22" });
  assert.equal(asked[1].wishlist.customerId, "7", "a customer typed into the text field still wins");
});

test("Flow email settings explain a refused save and keep only links that work", async () => {
  const saved = [];
  const route = async (open = true) => load("app/routes/app.template_customize.jsx", {
    [file("app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: SHOP } }) } },
    [file("app/db.server.js")]: { default: { settings: { findUnique: async () => ({ shop: SHOP }), upsert: async input => { saved.push(plain(input.update)); }, update: async input => { saved.push(plain(input.data)); } } } },
    [file("app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => open, requireIntegrationAccess: async () => { if (!open) throw new Response("", { status: 403 }); } },
    [file("app/utils/browser-settings.server.js")]: { browserSettings: row => row },
    [file("app/constants/emailTemplates.js")]: { EMAIL_HTML_TEMPLATES: {} }, "react-router": { useActionData() {}, useLoaderData() {}, useSubmit() {}, useNavigation() {}, Form() {} }, [file("app/styles/settings.css?url.js")]: { default: "" },
  }, {}, { transform: source => source.slice(0, source.indexOf("export default function")) });
  const post = async (fields, open) => (await route(open)).action({ request: new Request("https://app.test", { method: "POST", body: new URLSearchParams(fields) }) });
  assert.match((await post({ emailSocialInstagram: "instagram.com/brand" }, false)).error, /paid plan/);
  assert.equal((await post({ emailSocialInstagram: "instagram.com/brand", headerNav1Url: "/collections/sale", headerNav1Label: "Sale", footerNav3Url: "#", headerNav2Url: "collections/new" })).status, "success");
  assert.equal(saved.at(-1).emailSocialInstagram, "https://instagram.com/brand", "Shopify refuses addresses without https://");
  assert.equal(saved.at(-1).headerNav1Url, "/collections/sale"); assert.equal(saved.at(-1).footerNav3Url, "#"); assert.equal(saved.at(-1).headerNav2Url, "/collections/new");
  const count = saved.length;
  assert.match((await post({ emailLogoUrl: "my logo" })).error, /Logo/);
  assert.match((await post({ headerNav1Url: "https://shop.example/collections/sale" })).error, /Header link 1/);
  assert.equal(saved.length, count, "nothing is saved when a link is wrong");
});
