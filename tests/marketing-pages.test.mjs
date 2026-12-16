import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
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

const KEY = "xkeysib-fixture-secret";
const vault = { credentialVaultReady: () => true, sealCredential: (value, shop, purpose) => `v1.${shop}.${purpose}.${[...value].reverse().join("")}`,
  openCredential: (value, shop, purpose) => { const prefix = `v1.${shop}.${purpose}.`; if (!value.startsWith(prefix)) throw new Error("unavailable"); return [...value.slice(prefix.length)].reverse().join(""); } };
const CONNECTED = { shop: SHOP, brevoApiKey: vault.sealCredential(KEY, SHOP, "brevo"), emailSender: "hello@store.test" };

// A stand-in for Brevo: its answer to "which senders does this key have?".
function brevoApi(reply = { senders: [{ email: "hello@store.test", name: "Store", active: true }, { email: "news@store.test", active: true }, { email: "pending@store.test", active: false }] }, status = 200) {
  const keys = [];
  return { keys, fetch: async (url, options) => { assert.equal(url, "https://api.brevo.com/v3/senders"); keys.push(options.headers["api-key"]); return Response.json(reply, { status }); } };
}

function marketingMocks({ settings = null, paid = true, updates = [], writes = [], released = [], problem = null, vaultReady = true } = {}) {
  const write = async input => { assert.equal(input.where.shop, SHOP); writes.push(input.update || input.data); return { count: 1 }; };
  return {
    ...shopify,
    [path.join(root, "app/db.server.js")]: { default: {
      settings: { findUnique: async ({ where }) => { assert.equal(where.shop, SHOP); return settings; }, upsert: write, update: write, updateMany: write },
      emailAutomation: { updateMany: async input => { updates.push(input); return { count: 1 }; } },
      customerList: { findMany: async () => [{ id: "l1", name: "VIP" }] },
    } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => paid },
    [path.join(root, "app/utils/credential-vault.server.js")]: { ...vault, credentialVaultReady: () => vaultReady },
    [path.join(root, "app/utils/marketing-emails.server.js")]: {
      ensureAutomations: async () => automationRows(),
      marketingActivity: async () => Object.fromEntries(EMAIL_KINDS.map(kind => [kind, { emails: 2, pending: 1, skipped: 3, failed: 0 }])),
      sendingStatus: value => ({ connected: Boolean(value?.brevoApiKey), ready: Boolean(value?.brevoApiKey && value?.emailSender) }),
      sendingProblem: async () => problem, releaseWaitingEmails: async (client, shop) => { released.push(shop); },
    },
    "react-router": { useLoaderData() {}, useActionData() {}, useNavigation() {}, useFetcher() {}, Form() {}, Link() {} },
    "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: {} },
    "@shopify/shopify-app-react-router/server": { boundary: {} },
  };
}
const jsxFiles = { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText : source };
const marketing = (options, brevo = brevoApi()) => load("app/routes/app.marketing.jsx", marketingMocks(options), { fetch: brevo.fetch }, jsxFiles);
const loadPage = (api, query = "") => api.loader({ request: new Request(`https://app.test/app/marketing${query}`) });

test("email marketing page never returns the Brevo key and only turns emails on once an account is connected", async () => {
  const updates = [];
  const notReady = await marketing({ updates });
  assert.match((await post(notReady, { intent: "toggle", kind: "first_reminder", active: "true" })).error, /Connect your email account/);
  assert.equal(updates.length, 0);
  assert.match((await post(notReady, { intent: "toggle", kind: "first_reminder", active: "false" })).success, /off/, "turning off always works");

  const brevo = brevoApi();
  const ready = await marketing({ settings: CONNECTED, updates, problem: "no_credits" }, brevo);
  const data = await loadPage(ready);
  assert.equal(brevo.keys.length, 0, "opening the page does not wait for Brevo");
  assert.equal(data.sending.senderEmail, "hello@store.test"); assert.match(data.sending.problem, /no email credits/);
  assert.deepEqual(plain(data.automations.map(row => row.kind)), EMAIL_KINDS);
  const list = await loadPage(ready, "?senders=1");
  assert.deepEqual(plain(list), { senders: [{ email: "hello@store.test", name: "Store" }, { email: "news@store.test", name: "" }], problem: "" }, "only verified addresses");
  assert.deepEqual(brevo.keys, [KEY]);
  for (const value of [data, list]) assert.doesNotMatch(JSON.stringify(value), /fixture-secret|terces|"v1\./, "neither the key nor its stored form reaches the browser");

  assert.match((await post(ready, { intent: "toggle", kind: "back_in_stock", active: "true" })).success, /Back in stock is on\. It covers changes from now on/);
  assert.match((await post(ready, { intent: "toggle", kind: "second_reminder", active: "true" })).success, /items customers save from now on, not earlier ones/);
  await post(ready, { intent: "toggle", kind: "back_in_stock", active: "true" });
  const box = [], asks = await marketing({ writes: box });
  assert.match((await post(asks, { intent: "ask", active: "false" })).success, /sign-up box is off/); assert.match((await post(asks, { intent: "ask", active: "true" })).success, /sign-up box is on/);
  assert.deepEqual(plain(box), [{ marketingAskShoppers: false }, { marketingAskShoppers: true }]);
  assert.equal((await loadPage(asks)).askShoppers, true, "on unless the store switches it off"); assert.equal((await loadPage(await marketing({ settings: { marketingAskShoppers: false } }))).askShoppers, false);
  const activation = updates.at(-1);
  assert.equal(activation.where.shop, SHOP); assert.equal(activation.data.active, true); assert.ok(activation.data.activatedAt, "starts from now");
  assert.equal(activation.where.active, false, "an email that is already on keeps its start time");
  assert.match((await post(ready, { intent: "toggle", kind: "anything", active: "true" })).error, /Choose an email/);
  assert.match((await post(await marketing({ settings: CONNECTED, paid: false }), { intent: "toggle", kind: "first_reminder", active: "true" })).error, /paid plan/);
});

test("connecting checks the key with Brevo, stores it encrypted and picks a verified sender", async () => {
  const writes = [], released = [];
  const result = await post(await marketing({ writes, released }), { intent: "connect", brevoApiKey: ` ${KEY} ` });
  assert.match(result.success, /Emails will come from hello@store\.test/);
  assert.deepEqual(plain(writes), [{ brevoApiKey: CONNECTED.brevoApiKey, emailSender: "hello@store.test" }]);
  assert.doesNotMatch(JSON.stringify([result, writes]), new RegExp(KEY));
  assert.deepEqual(released, [SHOP], "emails held up by the old account go out");

  const kept = [];
  await post(await marketing({ settings: { ...CONNECTED, emailSender: "news@store.test" }, writes: kept }), { intent: "connect", brevoApiKey: KEY });
  assert.equal(kept[0].emailSender, "news@store.test", "a new key for the same account keeps the chosen sender");
  const noSender = [];
  assert.match((await post(await marketing({ writes: noSender }, brevoApi({ senders: [] })), { intent: "connect", brevoApiKey: KEY })).success, /add and verify a sender/);
  assert.equal(noSender[0].emailSender, "");

  const refused = [];
  for (const [key, brevo, options, message] of [["", brevoApi(), {}, /Paste your Brevo API key/], ["xsmtpsib-something", brevoApi(), {}, /SMTP key/], ["xkeysib-\u00e9\u00e9\u00e9\u00e9", brevoApi(), {}, /doesn’t look like/],
    [KEY, brevoApi({ code: "unauthorized", message: "Key not found" }, 401), {}, /doesn’t recognize that key/], [KEY, brevoApi({ code: "unauthorized", message: "Unrecognised IP address" }, 401), {}, /Authorized IPs/],
    [KEY, brevoApi({}, 500), {}, /didn’t answer/], [KEY, { fetch: async () => { throw new Error("offline"); } }, {}, /didn’t answer/], [KEY, brevoApi(), { vaultReady: false }, /stored safely/]]) {
    assert.match((await post(await marketing({ writes: refused, ...options }, brevo), { intent: "connect", brevoApiKey: key })).error, message);
  }
  assert.equal(refused.length, 0, "a key that fails the check is never saved");
});

test("sender details accept only verified addresses, and disconnecting turns every email off", async () => {
  const writes = [], updates = [];
  const api = await marketing({ settings: CONNECTED, writes, updates });
  const details = { intent: "sending", senderName: 'Shop "<x>"', replyTo: "help@example.test" };
  assert.match((await post(api, { ...details, replyTo: "not-an-email", senderEmail: "hello@store.test" })).error, /reply-to/);
  assert.match((await post(api, { ...details, senderEmail: "someone@else.test" })).error, /isn’t verified/);
  assert.match((await post(api, { ...details, senderEmail: "pending@store.test" })).error, /isn’t verified/);
  assert.match((await post(api, { ...details, senderEmail: "" })).error, /Choose the address/);
  assert.equal(writes.length, 0);
  assert.match((await post(api, { ...details, senderEmail: "news@store.test", brevoApiKey: "xkeysib-other" })).success, /saved/);
  assert.deepEqual(plain(writes[0]), { marketingSenderName: "Shop x", marketingReplyTo: "help@example.test", emailSender: "news@store.test" });
  assert.match((await post(await marketing({}), { ...details, senderEmail: "news@store.test" })).error, /Connect your email account/);

  assert.match((await post(api, { intent: "disconnect" })).success, /All wishlist emails are off/);
  assert.deepEqual(plain(writes[1]), { brevoApiKey: null, emailSender: "" });
  assert.deepEqual(plain(updates.at(-1)), { where: { shop: SHOP, active: true }, data: { active: false } });
  await post(await marketing({ settings: { ...CONNECTED, recoveryProvider: "brevo" }, writes }), { intent: "disconnect" });
  assert.equal(writes[2].recoveryEnabled, false, "older recovery emails used the same account");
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
  assert.match(result.warning, /stays off until you connect your email account/);
  assert.equal(updates.at(-1).data.active, false);
});

test("marketing pages render their main controls", async () => {
  const automations = EMAIL_KINDS.map(kind => ({ kind, active: kind === "first_reminder", delay: "1 hour", grouping: "customer", audience: "All subscribed wishlist customers", subject: "Hello <there>", activity: { emails: 1, pending: 0, skipped: 2, failed: 0, reasons: kind === "second_reminder" ? [{ text: "the customer is not subscribed to email marketing in Shopify", count: 2 }] : [] } }));
  const render = sending => renderAdmin("app.marketing", { automations, paid: true, recoveryEnabled: false, sending: { senderEmail: "", senderName: "", replyTo: "", problem: "", ...sending } });
  const marketing = await render({ connected: false, ready: false });
  for (const text of ["Wishlist emails", "First reminder", "Second reminder", "Back in stock", "Turn on", "Turn off", "Connect your email account", "Generate a new API key", 'name="brevoApiKey"']) assert.ok(marketing.includes(text), text);
  assert.ok(marketing.indexOf("Connect your email account</h2>") < marketing.indexOf("Automatic emails</h2>"), "setting up comes first");
  const connected = await render({ connected: true, ready: true, senderEmail: "hello@store.test", problem: "No credits left." });
  for (const text of ["Your email account", "Send from", "hello@store.test", "Your emails are waiting", "No credits left.", "Use a different key", "Disconnect"]) assert.ok(connected.includes(text), text);
  assert.doesNotMatch(connected, /name="brevoApiKey"/); assert.ok(connected.indexOf("Your email account") > connected.indexOf("Automatic emails</h2>"));
  assert.match(marketing, /href="\/app\/email-editor\?kind=back_in_stock"/);
  assert.match(marketing, /aria-label="Turn off the sign-up box"/); assert.match(marketing, /Shoppers see it once your email account is connected/); assert.doesNotMatch(connected, /Shoppers see it once/);
  assert.match(marketing, /Hello &lt;there&gt;/);
  assert.equal(marketing.split("Why not sent:").length, 2, "only an email with unsent items explains itself");
  assert.match(marketing, /2 × the customer is not subscribed to email marketing in Shopify/);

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
  for (const text of ["Customer lists", "Big savers", "Rules: 3+ items saved now", "1 added by hand", "First reminder", "Customers in Big savers", "Ana Test", "Matches rules", "Add customers</button>"]) assert.ok(lists.includes(text), text);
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
    [path.join(root, "app/components/CustomerListForm.jsx")]: { CustomerListForm() {} }, [path.join(root, "app/components/CustomerPicker.jsx")]: { CustomerPicker() {} },
    "react-router": { redirect: location => ({ location }), useLoaderData() {}, useActionData() {}, useNavigation() {}, Form() {}, Link() {} }, "@shopify/shopify-app-react-router/server": { boundary: {} } }, {}, routeOnly("app.customer-lists"));
  assert.match((await post(api, { intent: "delete", listId: "used" })).error, /used by Back in stock/);
  assert.equal(deleted.length, 0);
  assert.match((await post(api, { intent: "delete", listId: "free" })).success, /Deleted Spare/);
  assert.deepEqual(plain(deleted[0].where), { id: "free", shop: SHOP });
  assert.match((await post(api, { intent: "remove", listId: "someone-elses", customerId: "1" })).error, /no longer exists/);
  assert.match((await post(api, { intent: "create", name: " Big savers ", useRules: "on", minSavedNow: "3", products: '[{"id":"gid://shopify/Product/5","title":"Dress"}]' })).location, /list=new&created=1$/);
  assert.equal(created[0].name, "Big savers");
  assert.equal(created[0].shop, SHOP); assert.equal(created[0].useRules, true);
  assert.deepEqual(plain(created[0].rules), { minSavedNow: 3, minEverSaved: null, bought: "any", savedWithinDays: null, notSavedWithinDays: null, productIds: [{ id: "5", title: "Dress" }] });
  assert.match((await post(api, { intent: "create", name: "  " })).error, /name/);
});
