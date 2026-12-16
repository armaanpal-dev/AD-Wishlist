import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { root } from "./helpers/modules.mjs";
import { loadAdminRoute, renderAdmin } from "./helpers/render-admin.mjs";
import { LIST_STARTS, RULES, activeRules, ruleProblem, suggestedName, uniqueName } from "../app/utils/list-rules.js";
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

function route(db = {}, stats = new Map()) {
  return loadAdminRoute("app.customer-lists", { mocks: {
    "react-router": { redirect: location => new Response(null, { status: 302, headers: { Location: location } }), useLoaderData() {}, useActionData() {}, useNavigation() {}, useFetcher() {}, Form() {}, Link() {} },
    [file("app/shopify.server.js")]: { authenticate: { admin: async () => ({ admin: {}, session: { shop: SHOP } }) } },
    [file("app/utils/customer-insights.server.js")]: { customerStats: async (_db, shop) => { assert.equal(shop, SHOP); if (stats instanceof Error) throw stats; return stats; }, emptyStats() {}, purchaseValue() {}, rawCustomerId: String, storeTotals() {} },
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
  assert.match(await renderAdmin("app.customer-lists", data), /Created “Friends”\. Now add customers by email below\./);
  assert.match(await renderAdmin("app.customer-lists", { ...data, lists: [{ ...list, useRules: true, count: 4 }] }), /Created “Friends”\. 4 customers are in it now/);
  const replaced = await renderAdmin("app.customer-lists", data, { success: "Added 1 customer to Friends." });
  assert.match(replaced, /Added 1 customer/); assert.doesNotMatch(replaced, /Created “Friends”/);
  assert.match(await renderAdmin("app.customer-lists", pageData()), /Create your first list/);
});
