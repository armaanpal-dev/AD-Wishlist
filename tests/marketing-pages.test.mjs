import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";
import { defaultDesign, EMAIL_KINDS } from "../app/utils/marketing-email.js";

const SHOP = "fixture.myshopify.com";
const plain = value => JSON.parse(JSON.stringify(value));
const routeOnly = name => ({ transform: (source, filename) => filename.endsWith(`${name}.jsx`) ? source.slice(0, source.indexOf("export default function")) : source });
const post = (api, fields) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return api.action({ request: new Request("https://app.test/app/x", { method: "POST", body: form }) });
};
const shopify = { [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ admin: {}, session: { shop: SHOP } }) } } };
const automationRows = () => EMAIL_KINDS.map(kind => ({ kind, active: false, delayMinutes: 60, grouping: "customer", listId: null, design: defaultDesign(kind) }));

function marketingMocks({ settings = null, paid = true, updates = [], upserts = [] } = {}) {
  return {
    ...shopify,
    [path.join(root, "app/db.server.js")]: { default: {
      settings: { findUnique: async ({ where }) => { assert.equal(where.shop, SHOP); return settings; }, upsert: async input => { upserts.push(input); return {}; } },
      emailAutomation: { updateMany: async input => { updates.push(input); return { count: 1 }; } },
      customerList: { findMany: async () => [{ id: "l1", name: "VIP" }] },
    } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => paid },
    [path.join(root, "app/utils/marketing-emails.server.js")]: {
      ensureAutomations: async () => automationRows(),
      marketingActivity: async () => Object.fromEntries(EMAIL_KINDS.map(kind => [kind, { emails: 2, pending: 1, skipped: 3, failed: 0 }])),
      sendingStatus: value => ({ shared: false, own: Boolean(value?.brevoApiKey && value?.emailSender), usingOwn: Boolean(value?.marketingUseOwnBrevo), ready: Boolean(value?.marketingUseOwnBrevo && value?.brevoApiKey && value?.emailSender) }),
    },
    "react-router": { useLoaderData() {}, useActionData() {}, useNavigation() {}, Form() {}, Link() {} },
    "@shopify/shopify-app-react-router/server": { boundary: {} },
  };
}

test("email marketing page never returns the Brevo key and only turns emails on when sending works", async () => {
  const secret = "xkeysib-fixture-secret";
  const updates = [], upserts = [];
  const notReady = await load("app/routes/app.marketing.jsx", marketingMocks({ settings: { brevoApiKey: secret, marketingUseOwnBrevo: true }, updates }), {}, routeOnly("app.marketing"));
  const data = await notReady.loader({ request: new Request("https://app.test/app/marketing") });
  assert.doesNotMatch(JSON.stringify(data), new RegExp(secret));
  assert.equal(data.sending.ownKeySaved, true);
  assert.deepEqual(plain(data.automations.map(row => row.kind)), EMAIL_KINDS);
  assert.match((await post(notReady, { intent: "toggle", kind: "first_reminder", active: "true" })).error, /Set up email sending/);
  assert.equal(updates.length, 0);
  assert.match((await post(notReady, { intent: "toggle", kind: "first_reminder", active: "false" })).success, /off/, "turning off always works");

  const ready = await load("app/routes/app.marketing.jsx", marketingMocks({ settings: { brevoApiKey: secret, emailSender: "s@example.test", marketingUseOwnBrevo: true }, updates, upserts }), {}, routeOnly("app.marketing"));
  assert.match((await post(ready, { intent: "toggle", kind: "back_in_stock", active: "true" })).success, /Back in stock is on/);
  const activation = updates.at(-1);
  assert.equal(activation.where.shop, SHOP); assert.equal(activation.data.active, true); assert.ok(activation.data.activatedAt, "starts from now");
  assert.equal(activation.where.active, false, "an email that is already on keeps its start time");
  assert.match((await post(ready, { intent: "toggle", kind: "anything", active: "true" })).error, /Choose an email/);

  assert.match((await post(ready, { intent: "sending", replyTo: "not-an-email" })).error, /reply-to/);
  assert.match((await post(ready, { intent: "sending", useOwnBrevo: "on", emailSender: "bad" })).error, /verified/);
  assert.match((await post(ready, { intent: "sending", senderName: 'Shop "<x>"', replyTo: "help@example.test", useOwnBrevo: "on", emailSender: "s@example.test" })).success, /saved/);
  const saved = upserts.at(-1);
  assert.equal(saved.where.shop, SHOP); assert.equal(saved.update.marketingSenderName, "Shop x");
  assert.equal(saved.update.brevoApiKey, undefined, "an empty key field keeps the saved key");

  const free = await load("app/routes/app.marketing.jsx", marketingMocks({ settings: { brevoApiKey: secret, emailSender: "s@example.test", marketingUseOwnBrevo: true }, paid: false }), {}, routeOnly("app.marketing"));
  assert.match((await post(free, { intent: "toggle", kind: "first_reminder", active: "true" })).error, /paid plan/);
});

function editorMocks({ ready = true, updates = [], tests = [] } = {}) {
  return {
    ...shopify,
    [path.join(root, "app/db.server.js")]: { default: {
      settings: { findUnique: async () => ({}) },
      customerList: { findMany: async () => [], findFirst: async ({ where }) => where.shop === SHOP && where.id === "l1" ? { id: "l1" } : null },
      emailAutomation: { updateMany: async input => { updates.push(input); return { count: 1 }; } },
    } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/marketing-emails.server.js")]: {
      ensureAutomations: async () => automationRows(), sampleItems: async () => [], shopProfile: async () => ({ name: "Fixture", url: "https://fixture.example" }),
      sendingStatus: () => ({ ready }), sendTestEmail: async input => { tests.push(input); return { success: "sent" }; },
    },
    "react-router": { useLoaderData() {}, useFetcher() {}, Link() {} },
    "@shopify/shopify-app-react-router/server": { boundary: {} },
  };
}

test("the email editor saves a validated design, checks the list belongs to the store and tests unsaved designs", async () => {
  const updates = [], tests = [];
  const api = await load("app/routes/app.email-editor.jsx", editorMocks({ updates, tests }), {}, routeOnly("app.email-editor"));
  const loaded = await api.loader({ request: new Request("https://app.test/app/email-editor?kind=unknown") });
  assert.equal(loaded.kind, "first_reminder", "unknown kinds fall back to the first email");
  const unsafe = defaultDesign("second_reminder");
  unsafe.blocks.find(block => block.type === "button").url = "javascript:alert(1)";
  const saved = await post(api, { intent: "save", kind: "second_reminder", design: JSON.stringify(unsafe), active: "true", delayAmount: "3", delayUnit: "days", grouping: "item", listId: "l1" });
  assert.match(saved.success, /Second reminder saved/);
  const update = updates.at(-1);
  assert.deepEqual(plain(update.where), { shop: SHOP, kind: "second_reminder" });
  assert.equal(update.data.delayMinutes, 4320); assert.equal(update.data.grouping, "item"); assert.equal(update.data.listId, "l1"); assert.ok(update.data.activatedAt);
  assert.equal(update.data.design.blocks.find(block => block.type === "button").url, "{{shop_url}}");
  assert.match((await post(api, { intent: "save", kind: "first_reminder", design: JSON.stringify(unsafe), listId: "other-store-list" })).error, /no longer exists/);
  assert.match((await post(api, { intent: "save", kind: "first_reminder", design: JSON.stringify(unsafe), delayAmount: "1", delayUnit: "minutes" })).error, /at least 5 minutes/);
  assert.match((await post(api, { intent: "save", kind: "first_reminder", design: "{not json" })).error, /could not be read/);
  await post(api, { intent: "test", kind: "back_in_stock", design: JSON.stringify(defaultDesign("back_in_stock")), to: "me@example.test" });
  assert.equal(tests[0].shop, SHOP); assert.equal(tests[0].to, "me@example.test"); assert.equal(tests[0].kind, "back_in_stock");

  const blocked = await load("app/routes/app.email-editor.jsx", editorMocks({ ready: false, updates }), {}, routeOnly("app.email-editor"));
  const result = await post(blocked, { intent: "save", kind: "first_reminder", design: JSON.stringify(defaultDesign("first_reminder")), active: "true", delayAmount: "1", delayUnit: "hours" });
  assert.match(result.warning, /stays off until sending is set up/);
  assert.equal(updates.at(-1).data.active, false);
});

test("marketing pages render their main controls", async () => {
  const automations = EMAIL_KINDS.map(kind => ({ kind, active: kind === "first_reminder", delay: "1 hour", grouping: "customer", audience: "All subscribed wishlist customers", subject: "Hello <there>", activity: { emails: 1, pending: 0, skipped: 2, failed: 0 } }));
  const marketing = await renderAdmin("app.marketing", { automations, paid: true, recoveryEnabled: false, sending: { ready: false, shared: false, usingOwn: false, senderName: "", replyTo: "", ownSender: "", ownKeySaved: true } });
  for (const text of ["Wishlist emails", "First reminder", "Second reminder", "Back in stock", "Turn on", "Turn off", "Email sending isn’t set up yet", "Send from my own Brevo account"]) assert.ok(marketing.includes(text), text);
  assert.match(marketing, /href="\/app\/email-editor\?kind=back_in_stock"/);
  assert.match(marketing, /Hello &lt;there&gt;/);

  const kind = "first_reminder";
  const editor = await renderAdmin("app.email-editor", { kind, lists: [{ id: "l1", name: "VIP" }], paid: true, sending: { ready: true }, shop: { name: "Fixture & Co", url: "https://fixture.example" },
    samples: [{ title: "Sample <dress>", variantTitle: "M", imageUrl: "", price: "$5.00", url: "https://fixture.example/products/s" }], defaults: defaultDesign(kind),
    automation: { active: false, delayMinutes: 60, grouping: "customer", listId: "", design: defaultDesign(kind) } });
  for (const text of ["When and to whom", "Subject and preview text", "Colors and fonts", "Sections (", "Send a test email", "One email per item", "VIP", "{{customer_first_name}}"]) assert.ok(editor.includes(text), text);
  assert.match(editor, /<iframe[^>]+title="Email preview"[^>]+srcDoc="[^"]*Sample &amp;lt;dress&amp;gt;/i, "the preview escapes product names");
  assert.match(editor, /sandbox="allow-popups allow-popups-to-escape-sandbox"/);

  const lists = await renderAdmin("app.customer-lists", { lists: [{ id: "l1", name: "Big savers", useRules: true, rules: { minSavedNow: 3 }, summary: "3+ items saved now", count: 4, included: 1, excluded: 0, usedBy: ["first_reminder"] }],
    openId: "l1", members: { page: 1, total: 1, rows: [{ id: "1", name: "Ana Test", email: "ana@example.test", marketing: "SUBSCRIBED", savedNow: 3, everSaved: 4, boughtItems: 1, bought: [], byHand: false }] },
    memberError: null, memberPageSize: 25, maxLists: 50, wishlistCustomers: 9 });
  for (const text of ["Customer lists", "Big savers", "Rules: 3+ items saved now", "1 added by hand", "First reminder", "Customers in Big savers", "Ana Test", "Matches rules", "Add customers by email"]) assert.ok(lists.includes(text), text);
});

test("customer list actions stay inside the store and protect lists used by emails", async () => {
  const created = [], deleted = [];
  const db = {
    customerList: {
      findFirst: async ({ where }) => where.shop !== SHOP ? null : where.id === "used" ? { id: "used", name: "VIP", automations: [{ kind: "back_in_stock" }] } : where.id === "free" ? { id: "free", name: "Spare", automations: [] } : null,
      count: async () => 0, create: async ({ data }) => { created.push(data); return { id: "new" }; }, deleteMany: async input => { deleted.push(input); return { count: 1 }; },
    },
  };
  const api = await load("app/routes/app.customer-lists.jsx", { ...shopify, [path.join(root, "app/db.server.js")]: { default: db },
    "react-router": { useLoaderData() {}, useActionData() {}, useNavigation() {}, Form() {}, Link() {} }, "@shopify/shopify-app-react-router/server": { boundary: {} } }, {}, routeOnly("app.customer-lists"));
  assert.match((await post(api, { intent: "delete", listId: "used" })).error, /used by Back in stock/);
  assert.equal(deleted.length, 0);
  assert.match((await post(api, { intent: "delete", listId: "free" })).success, /Deleted Spare/);
  assert.deepEqual(plain(deleted[0].where), { id: "free", shop: SHOP });
  assert.match((await post(api, { intent: "remove", listId: "someone-elses", customerId: "1" })).error, /no longer exists/);
  assert.match((await post(api, { intent: "create", name: " Big savers ", useRules: "on", minSavedNow: "3", products: '[{"id":"gid://shopify/Product/5","title":"Dress"}]' })).success, /Created Big savers/);
  assert.equal(created[0].shop, SHOP); assert.equal(created[0].useRules, true);
  assert.deepEqual(plain(created[0].rules), { minSavedNow: 3, minEverSaved: null, bought: "any", savedWithinDays: null, notSavedWithinDays: null, productIds: [{ id: "5", title: "Dress" }] });
  assert.match((await post(api, { intent: "create", name: "  " })).error, /name/);
});
