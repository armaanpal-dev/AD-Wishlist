import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { root } from "./helpers/modules.mjs";
import { loadAdminRoute, renderAdmin } from "./helpers/render-admin.mjs";
import { LIST_STARTS, MAX_PICKED, PICK_GROUPS, RULES, activeRules, ruleProblem, suggestedName, uniqueName } from "../app/utils/list-rules.js";
import { DEFAULT_RULES, matchesRules, normalizeRules } from "../app/utils/customer-lists.server.js";

const SHOP = "fixture.myshopify.com";
const file = name => path.join(root, name);
const plain = value => JSON.parse(JSON.stringify(value));
const day = 86400000;
const person = (over = {}) => ({ savedNow: 0, everSaved: 0, purchaseEvents: 0, lastSavedAt: new Date(Date.now() - 10 * day), productIds: [], ...over });
const pageData = over => ({ lists: [], openId: null, created: false, members: null, memberError: null, memberPageSize: 25, maxLists: 50, wishlistCustomers: 9, ...over });

test("every form rule and starting point is one the server understands", () => {
  assert.deepEqual(Object.keys(RULES).sort(), Object.keys(DEFAULT_RULES).sort());
  for (const option of LIST_STARTS) if (option.rules) {
    const rules = option.id === "product" ? { productIds: [{ id: "5", title: "Dress" }] } : option.rules;
    assert.equal(ruleProblem(rules), "", option.id);
    assert.deepEqual(Object.keys(activeRules(normalizeRules(rules))).sort(), Object.keys(rules).sort(), `${option.id} survives the server`);
  }
  assert.deepEqual(LIST_STARTS.filter(option => !option.rules).map(option => option.id), ["manual"]);
});

test("starting points pick the customers their titles promise", () => {
  const rules = id => LIST_STARTS.find(option => option.id === id).rules;
  assert.equal(matchesRules(person({ savedNow: 3 }), rules("savers")), true);
  assert.equal(matchesRules(person({ savedNow: 2 }), rules("savers")), false);
  assert.equal(matchesRules(person({ savedNow: 1 }), rules("undecided")), true);
  assert.equal(matchesRules(person({ savedNow: 1, purchaseEvents: 1 }), rules("undecided")), false);
  assert.equal(matchesRules(person({ savedNow: 0 }), rules("undecided")), false, "nothing saved any more");
  assert.equal(matchesRules(person(), rules("recent")), true);
  assert.equal(matchesRules(person(), rules("quiet")), false);
  assert.equal(matchesRules(person({ lastSavedAt: new Date(Date.now() - 90 * day) }), rules("quiet")), true);
  assert.equal(matchesRules(person({ purchaseEvents: 1 }), rules("buyers")), true);
});

test("an unfinished rule is explained instead of silently including everyone", () => {
  assert.match(ruleProblem({ productIds: [] }), /Choose at least one product/);
  for (const value of ["", "2.5", "-1", "10001", null]) assert.match(ruleProblem({ minSavedNow: value }), /whole number from 0 to 10,000/, String(value));
  assert.match(ruleProblem({ savedWithinDays: "4000" }), /3,650/);
  assert.equal(ruleProblem({ minSavedNow: "3", bought: "no" }), "");
  assert.equal(ruleProblem({}), "", "no rules is allowed and means everyone");
});

test("only the rules in use are shown when editing", () => {
  assert.deepEqual(activeRules({ ...DEFAULT_RULES, minSavedNow: 0, bought: "no" }), { minSavedNow: 0, bought: "no" });
  assert.deepEqual(activeRules(DEFAULT_RULES), {}); assert.deepEqual(activeRules(undefined), {});
});

test("names are filled in from the rules and never repeat", () => {
  assert.equal(suggestedName({ minSavedNow: 3 }), "Saved 3+ items");
  assert.equal(suggestedName({ minSavedNow: "5" }), "Saved 5+ items");
  assert.equal(suggestedName({ minSavedNow: 1, bought: "no" }), "Has saved items, never bought");
  assert.equal(suggestedName({ bought: "yes", savedWithinDays: 30 }), "Wishlist buyers, saved in the last 30 days");
  assert.equal(suggestedName({ productIds: [{ id: "5", title: "Dress" }, { id: "6", title: "Coat" }] }), "Saved Dress or 1 more");
  assert.equal(suggestedName({ productIds: [] }), "Saved certain products");
  assert.equal(suggestedName({}), "All wishlist customers"); assert.equal(suggestedName(null), "Hand-picked customers");
  assert.equal(suggestedName({ productIds: [{ id: "5", title: "x".repeat(200) }] }).length, 80);
  assert.equal(uniqueName("VIP", ["Other"]), "VIP");
  assert.equal(uniqueName("VIP", ["vip", "VIP (2)"]), "VIP (3)");
  const long = "x".repeat(80), second = uniqueName(long, [long]);
  assert.equal(second.length, 80); assert.match(second, / \(2\)$/);
});

function route(db = {}, stats = new Map(), admin = {}) {
  return loadAdminRoute("app.customer-lists", { mocks: {
    "react-router": { redirect: location => new Response(null, { status: 302, headers: { Location: location } }), useLoaderData() {}, useActionData() {}, useNavigation() {}, useFetcher() {}, Form() {}, Link() {} },
    [file("app/shopify.server.js")]: { authenticate: { admin: async () => ({ admin, session: { shop: SHOP } }) } },
    [file("app/utils/customer-insights.server.js")]: { customerStats: async (_db, shop, { customerIds } = {}) => { assert.equal(shop, SHOP); if (stats instanceof Error) throw stats; return customerIds ? new Map([...stats].filter(([id]) => customerIds.includes(id))) : stats; }, emptyStats() {}, purchaseValue() {}, rawCustomerId: value => String(value || "").split("/").pop(), storeTotals() {} },
    [file("app/db.server.js")]: { default: db },
  } });
}
const preview = async (api, input) => plain(await api.loader({ request: new Request(`https://app.test/app/customer-lists?${new URLSearchParams({ preview: typeof input === "string" ? input : JSON.stringify(input) })}`) })).preview;

test("the live count uses the same rules, hand-picked people and exclusions as the saved list", async () => {
  const stats = new Map([["1", person({ savedNow: 3 })], ["2", person({ savedNow: 4 })], ["3", person({ savedNow: 1 })]]);
  const db = { customerList: { findFirst: async ({ where }) => {
    assert.equal(where.shop, SHOP);
    return where.id === "l1" ? { members: [{ customerId: "3", mode: "include" }, { customerId: "1", mode: "exclude" }] } : null;
  } } };
  const api = await route(db, stats);
  const input = { listId: "", rules: { minSavedNow: 4 } };
  assert.deepEqual(await preview(api, input), { key: JSON.stringify(input), count: 1 });
  assert.equal((await preview(api, { listId: "", rules: { minSavedNow: 3 } })).count, 2);
  assert.equal((await preview(api, { listId: "l1", rules: { minSavedNow: 3 } })).count, 2, "customer 2 by rule, 3 by hand, 1 excluded");
  assert.equal((await preview(api, { listId: "someone-elses", rules: { minSavedNow: 3 } })).count, 2, "another store's list adds nobody");
  assert.equal((await preview(api, { listId: "", rules: {} })).count, 3);
});

test("a count that fails never breaks the form", async () => {
  assert.deepEqual(await preview(await route({}, new Error("database down")), { rules: {} }), { key: '{"rules":{}}', count: null });
  for (const bad of ["not json", "null", "7"]) assert.deepEqual(await preview(await route({}, new Map()), bad), { key: bad, count: bad === "7" ? 0 : null }, bad);
});

test("creating a list opens it", async () => {
  const created = [];
  const api = await route({ customerList: { count: async () => 0, create: async ({ data }) => { created.push(data); return { id: "new1" }; } } });
  const form = new FormData();
  for (const [key, value] of Object.entries({ intent: "create", name: "Has saved items, never bought", useRules: "on", minSavedNow: "1", bought: "no", products: "[]" })) form.set(key, value);
  const response = await api.action({ request: new Request("https://app.test/app/customer-lists", { method: "POST", body: form }) });
  assert.equal(response.status, 302); assert.equal(response.headers.get("Location"), "/app/customer-lists?list=new1&created=1");
  assert.deepEqual(plain(created), [{ shop: SHOP, name: "Has saved items, never bought", useRules: true, rules: { ...DEFAULT_RULES, minSavedNow: 1, bought: "no" } }]);
});

test("the create form starts from a ready-made choice and shows only the rule in use", async () => {
  const api = await loadAdminRoute("../components/CustomerListForm");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const render = props => renderToStaticMarkup(createElement(api.CustomerListForm, { names: [], busy: false, onCancel() {}, ...props }));
  const fresh = render({ list: null, names: ["Saved 3+ items"] });
  for (const option of LIST_STARTS) assert.ok(fresh.includes(option.title), option.title);
  assert.match(fresh, /name="minSavedNow"[^>]*value="3"/); assert.match(fresh, /value="Saved 3\+ items \(2\)"/);
  for (const key of ["minEverSaved", "savedWithinDays", "notSavedWithinDays"]) assert.ok(!fresh.includes(`name="${key}"`), `${key} stays out of the way`);
  assert.match(fresh, /Create list/); assert.match(fresh, /name="useRules" value="on"/);

  const saved = { id: "l1", name: "VIP", useRules: true, rules: { ...DEFAULT_RULES, bought: "no", notSavedWithinDays: 45, productIds: [{ id: "5", title: "Dress" }] } };
  const edit = render({ list: saved });
  for (const text of ['value="VIP"', 'name="notSavedWithinDays"', 'value="45"', 'name="bought"', "Dress", "Save list", 'name="listId" value="l1"']) assert.ok(edit.includes(text), text);
  assert.ok(!edit.includes("Pick customers myself"), "editing never replaces the saved rules with a starting point");

  const off = render({ list: { ...saved, useRules: false } });
  assert.match(off, /type="hidden" name="notSavedWithinDays" value="45"/, "rules are kept while switched off");
  assert.ok(!off.includes('name="useRules" value="on"'));
});

test("a new list says what to do next, and an empty page offers the first step", async () => {
  const list = { id: "l1", name: "Friends", useRules: false, rules: DEFAULT_RULES, summary: "", count: 0, included: 0, excluded: 0, usedBy: [] };
  const data = pageData({ lists: [list], openId: "l1", created: true, members: { page: 1, total: 0, rows: [] } });
  assert.match(await renderAdmin("app.customer-lists", data), /Created “Friends”\. Now select its customers below\./);
  assert.match(await renderAdmin("app.customer-lists", { ...data, lists: [{ ...list, useRules: true, count: 4 }] }), /Created “Friends”\. 4 customers are in it now/);
  assert.match(await renderAdmin("app.customer-lists", { ...data, lists: [{ ...list, count: 2 }] }), /2 customers are in it now\. To email them, edit an email and choose this list/);
  const replaced = await renderAdmin("app.customer-lists", data, { success: "Added 1 customer to Friends." });
  assert.match(replaced, /Added 1 customer/); assert.doesNotMatch(replaced, /Created “Friends”/);
  assert.match(await renderAdmin("app.customer-lists", pageData()), /Create your first list/);
});

// Twenty customers with wishlists; every third one is not subscribed. Shopify also knows customer 900, who has no wishlist; customer 999 belongs to another store.
const shoppers = () => new Map(Array.from({ length: 20 }, (_, i) => [String(101 + i), { ...person({ savedNow: 20 - i }), everSaved: 20 - i, boughtItems: i % 2, purchaseEvents: i % 2, bought: [], savedValue: 0 }]));
const shopifyCustomer = id => ({ id: `gid://shopify/Customer/${id}`, firstName: "Person", lastName: id, defaultEmailAddress: { emailAddress: `p${id}@example.test`, marketingState: Number(id) % 3 ? "SUBSCRIBED" : "NOT_SUBSCRIBED" } });
const shopify = () => ({ graphql: async (_query, { variables }) => ({ json: async () => ({ data: variables.ids ? { nodes: variables.ids.map(id => id.endsWith("/999") ? null : shopifyCustomer(id.split("/").pop())) }
  : { customers: { edges: ["119", "900"].map(id => ({ node: shopifyCustomer(id) })), pageInfo: { hasNextPage: false } } } }) }) });
const pick = async (api, params = {}) => plain(await api.loader({ request: new Request(`https://app.test/app/customer-lists?${new URLSearchParams({ pick: "1", ...params })}`) })).pick;

test("the picker shows every wishlist customer by page, with search and filters", async () => {
  const api = await route({ customerList: { findFirst: async ({ where }) => { assert.equal(where.shop, SHOP); return where.id === "l1" ? { useRules: false, rules: {}, members: [{ customerId: "102", mode: "include" }] } : null; } } }, shoppers(), shopify());
  const first = await pick(api), second = await pick(api, { page: "2" });
  assert.equal(first.customers.length, 15); assert.equal(first.hasNext, true); assert.equal(second.customers.length, 5); assert.equal(second.hasNext, false);
  assert.equal(new Set([...first.customers, ...second.customers].map(row => row.id)).size, 20, "everyone is listed once");
  assert.deepEqual(first.customers[0], { id: "101", name: "Person 101", email: "p101@example.test", marketing: "SUBSCRIBED", savedNow: 20, boughtItems: 0, inList: false });

  assert.deepEqual((await pick(api, { search: "person" })).customers.map(row => row.id), ["119"], "the table holds wishlist customers only");
  const subscribed = await pick(api, { subscribed: "1" });
  assert.ok(subscribed.customers.length === 13 && subscribed.customers.every(row => row.marketing === "SUBSCRIBED"), String(subscribed.customers.length));
  for (const group of PICK_GROUPS) {
    const expected = [...shoppers()].filter(([, row]) => matchesRules(row, group.rules)).length;
    assert.equal((await pick(api, { group: group.id })).customers.length, Math.min(15, expected), group.id);
  }
  assert.ok((await pick(api, { group: "undecided", subscribed: "1" })).customers.every(row => row.marketing === "SUBSCRIBED" && row.boughtItems === 0), "filters work together");
  assert.deepEqual((await pick(api, { listId: "l1" })).customers.filter(row => row.inList).map(row => row.id), ["102"]);
  assert.ok((await pick(api, { listId: "someone-elses" })).customers.every(row => !row.inList));
  assert.equal((await pick(await route({}, new Error("database down")))).failed, true);
});

const send = (api, fields) => { const form = new FormData(); for (const [key, value] of Object.entries(fields)) form.set(key, value); return api.action({ request: new Request("https://app.test/app/customer-lists", { method: "POST", body: form }) }); };

test("selected customers join a new or existing list, and only this store's customers count", async () => {
  const created = [], added = [];
  const db = { customerList: { count: async () => 0, create: async ({ data }) => { created.push(data); return { id: "new1" }; }, findFirst: async ({ where }) => { assert.equal(where.shop, SHOP); return where.id === "l1" ? { id: "l1", name: "Friends", automations: [] } : null; } },
    customerListMember: { upsert: async ({ create }) => { added.push(create); } } };
  const api = await route(db, shoppers(), shopify());
  assert.equal((await send(api, { intent: "create", name: "Friends", products: "[]", customerIds: "101,103,103,900,999,x" })).status, 302);
  assert.deepEqual(plain(created[0].members), { create: ["101", "103", "900"].map(customerId => ({ shop: SHOP, customerId, mode: "include" })) }, "900 has no wishlist yet, 999 is not this store's");
  assert.equal(created[0].useRules, false);
  await send(api, { intent: "create", name: "Empty for now", products: "[]", customerIds: "" });
  assert.equal(created[1].members, undefined);

  assert.match((await send(api, { intent: "addCustomers", listId: "l1", customerIds: "101,104,999" })).success, /Added 2 customers to Friends/);
  assert.deepEqual(plain(added), ["101", "104"].map(customerId => ({ listId: "l1", shop: SHOP, customerId, mode: "include" })));
  assert.match((await send(api, { intent: "addCustomers", listId: "l1", customerIds: "999" })).error, /Select at least one/);
  assert.match((await send(api, { intent: "addCustomers", listId: "someone-elses", customerIds: "101" })).error, /no longer exists/);
  assert.match((await send(await route(db, shoppers(), { graphql: async () => { throw new Error("offline"); } }), { intent: "addCustomers", listId: "l1", customerIds: "900" })).error, /could not be checked/);
  const many = Array.from({ length: MAX_PICKED + 1 }, (_, i) => i + 1).join(",");
  assert.match((await send(api, { intent: "create", name: "Too many", products: "[]", customerIds: many })).error, /up to 500/);
  assert.equal(created.length, 2, "nothing is created when too many are selected"); assert.equal(added.length, 2);
});

test("picking customers yourself opens the picker straight away", async () => {
  const page = await renderAdmin("app.customer-lists", pageData({ picking: true }));
  for (const text of ["Create a list", "Search by name or email", "All customers", "Subscribed only", "0 selected", "Saved, never bought", 'name="customerIds"', "Hand-picked customers"]) assert.ok(page.includes(text), text);
  assert.doesNotMatch(page, /name="useRules"/);
  assert.doesNotMatch(await renderAdmin("app.customer-lists", pageData()), /Search by name or email/);
});

// Shopify with one known customer (taken@example.test), recording every customer it is asked to create.
function customerApi({ userErrors = [], fail = false } = {}) {
  const created = [];
  const admin = { graphql: async (query, { variables }) => {
    if (fail) throw new Error("offline");
    const reply = data => ({ json: async () => ({ data }) });
    if (query.includes("customerCreate")) {
      created.push(variables.input);
      return reply({ customerCreate: { userErrors, customer: userErrors.length ? null : { id: "gid://shopify/Customer/555", firstName: variables.input.firstName, lastName: variables.input.lastName, defaultEmailAddress: { emailAddress: variables.input.email, marketingState: variables.input.emailMarketingConsent?.marketingState || "NOT_SUBSCRIBED" } } } });
    }
    if (variables.ids) return reply({ nodes: [{ id: "gid://shopify/Customer/77", firstName: "Known", lastName: "Person", defaultEmailAddress: { emailAddress: "taken@example.test", marketingState: "NOT_SUBSCRIBED" } }] });
    return reply({ customers: { nodes: variables.query.includes("taken@example.test") ? [{ id: "gid://shopify/Customer/77", defaultEmailAddress: { emailAddress: "taken@example.test" } }] : [] } });
  } };
  return { admin, created };
}

test("a new customer is created in Shopify, subscribed only when they agreed", async () => {
  const shop = customerApi(), api = await route({}, new Map(), shop.admin);
  const make = fields => send(api, { intent: "createCustomer", firstName: " Ana ", lastName: "Silva", email: " Ana@Example.test ", subscribed: "true", ...fields });
  assert.deepEqual(plain(await make()), { customer: { id: "555", name: "Ana Silva", email: "ana@example.test", subscribed: true }, existing: false });
  assert.deepEqual(plain(shop.created[0]), { email: "ana@example.test", firstName: "Ana", lastName: "Silva", emailMarketingConsent: { marketingState: "SUBSCRIBED", marketingOptInLevel: "SINGLE_OPT_IN" } });
  assert.equal((await make({ subscribed: "false" })).customer.subscribed, false); assert.equal(shop.created[1].emailMarketingConsent, undefined);

  assert.deepEqual(plain(await make({ email: "TAKEN@example.test" })), { customer: { id: "77", name: "Known Person", email: "taken@example.test", subscribed: false }, existing: true });
  assert.equal(shop.created.length, 2, "an existing customer is selected, never changed or subscribed");
  assert.match((await make({ email: "nope" })).error, /valid email/); assert.equal(shop.created.length, 2);

  const refused = await route({}, new Map(), customerApi({ userErrors: [{ field: ["email"], message: "Email has already been taken" }] }).admin);
  assert.match((await send(refused, { intent: "createCustomer", email: "new@example.test" })).error, /Email has already been taken/);
  assert.match((await send(await route({}, new Map(), customerApi({ fail: true }).admin), { intent: "createCustomer", email: "new@example.test" })).error, /Try again/);
});
