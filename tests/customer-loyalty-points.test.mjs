import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load, root } from "./helpers/modules.mjs";
import { loadAdminRoute, renderAdmin } from "./helpers/render-admin.mjs";
import { loyaltyBalance, loyaltyBalances } from "../app/utils/loyalty.server.js";
import { adminNavigation } from "../app/utils/admin-navigation.js";
import { isOriginalAdminPath } from "../app/utils/launch-mode.js";

const SHOP = "fixture.myshopify.com";
const NOW = new Date("2026-12-16T00:00:00Z");
const day = 86400000;
const file = name => path.join(root, name);
const plain = value => JSON.parse(JSON.stringify(value));
const entry = (customerId, points, days = -1, shop = SHOP) => ({ shop, customerId, points, availableAt: new Date(NOW.getTime() + days * day) });
// Customer 1: 180 to spend and 120 waiting. 2: spent everything. 7: points but no wishlist.
const LEDGER = [entry("1", 300), entry("1", -120), entry("1", 120, 5), entry("2", 100), entry("2", -100), entry("7", 50), entry("9", 999, -1, "other.myshopify.com")];
const ledger = rows => ({ loyaltyTransaction: {
  findMany: async ({ where }) => rows.filter(row => row.shop === where.shop && row.customerId === where.customerId),
  groupBy: async ({ where }) => {
    const sums = new Map();
    for (const row of rows) if (row.shop === where.shop && (!where.points || row.points > where.points.gt) && (!where.availableAt || row.availableAt > where.availableAt.gt)) sums.set(row.customerId, (sums.get(row.customerId) || 0) + row.points);
    return [...sums].map(([customerId, points]) => ({ customerId, _sum: { points } }));
  },
} });

test("points per customer match what each shopper sees, for this store only", async () => {
  const client = ledger(LEDGER), balances = await loyaltyBalances(client, SHOP, NOW);
  assert.deepEqual([...balances], [["1", { points: 300, pending: 120 }], ["2", { points: 0, pending: 0 }], ["7", { points: 50, pending: 0 }]]);
  for (const [id, { points, pending }] of balances) assert.deepEqual(await loyaltyBalance(client, SHOP, id, NOW), { available: points - pending, pending }, id);
});

const stats = over => ({ savedNow: 1, everSaved: 1, boughtItems: 0, purchaseEvents: 0, bought: [], savedValue: 0, lastSavedAt: null, ...over });
async function list(options = {}) {
  const api = await load("app/utils/wishlist-customers.server.js");
  const node = id => ({ id: `gid://shopify/Customer/${id}`, firstName: "Person", lastName: id, defaultEmailAddress: { emailAddress: `p${id}@example.test`, marketingState: "SUBSCRIBED" } });
  const admin = { graphql: async (query, { variables }) => ({ json: async () => ({ data: query.includes("searchCustomers") ? { customers: { edges: ["1", "2", "7", "8", "999"].map(id => ({ node: node(id) })), pageInfo: { hasNextPage: false } } } : { nodes: variables.ids.map(id => node(id.split("/").pop())) } }) }) };
  const result = await api.wishlistCustomers({ db: { wishlist: { findMany: async () => [] } }, admin, shop: SHOP, stats: new Map([["1", stats()], ["2", stats({ savedNow: 5 })], ["8", stats({ savedNow: 300 })]]),
    loyalty: await loyaltyBalances(ledger(LEDGER), SHOP, NOW), ...options });
  return plain(result.customers).map(row => [row.id, row.loyalty]);
}

test("wishlist customers show their points and the points tab adds people without a wishlist", async () => {
  assert.deepEqual(await list(), [["8", { points: 0, pending: 0 }], ["2", { points: 0, pending: 0 }], ["1", { points: 300, pending: 120 }]]);
  assert.deepEqual(await list({ view: "points" }), [["1", { points: 300, pending: 120 }], ["7", { points: 50, pending: 0 }]], "most points first, nobody with zero");
  assert.deepEqual((await list({ view: "points", search: "person" })).map(row => row[0]).sort(), ["1", "7"], "a search never adds people without points");
  assert.deepEqual((await list({ view: "points", search: "300" })).map(row => row[0]), ["1"], "numbers search points here, not saved items");
  assert.deepEqual((await list({ search: "300" })).map(row => row[0]), ["8"]);
  assert.deepEqual((await list({ loyalty: null })).map(row => row[1]), [null, null, null], "points that could not be read are never shown as zero");
});

async function loader(url, { program = null, rows = LEDGER, fail = false } = {}) {
  let input;
  const client = fail ? { loyaltyTransaction: { groupBy: async () => { throw new Error("private"); } } } : ledger(rows);
  const api = await loadAdminRoute("app.customers", { mocks: {
    [file("app/shopify.server.js")]: { authenticate: { admin: async () => ({ admin: { graphql: async () => { throw new Error("private"); } }, session: { shop: SHOP } }) } },
    [file("app/db.server.js")]: { default: { ...client, loyaltyProgram: { findUnique: async ({ where }) => { assert.equal(where.shop, SHOP); return program; } } } },
    [file("app/utils/customer-insights.server.js")]: { customerStats: async () => new Map(), storeTotals: async () => ({ customers: 0, guests: 0 }) },
    [file("app/utils/customer-lists.server.js")]: { listsWithCounts: async () => [], addCustomersToList() {}, DEFAULT_RULES: {}, MAX_LISTS: 50 },
    [file("app/utils/customer-transfer.server.js")]: { buildCustomerExport() {}, importCustomerWishlists() {}, MAX_IMPORT_BYTES: 1 },
    [file("app/utils/wishlist-customers.server.js")]: { wishlistCustomers: async query => { input = query; return { customers: [], pageInfo: {} }; } },
  } });
  return { data: plain(await api.loader({ request: new Request(`https://app.test/app/customers${url}`) })), input };
}

test("points appear once the program is on or someone has points, and never hide the page when they fail", async () => {
  assert.equal((await loader("", { rows: [] })).data.showLoyalty, false, "stores without loyalty keep the old table");
  assert.equal((await loader("", { rows: [], program: { enabled: true } })).data.showLoyalty, true);
  const used = await loader("?view=points");
  assert.equal(used.data.showLoyalty, true); assert.equal(used.data.view, "points"); assert.equal(used.data.pointsCustomers, 2); assert.equal(used.input.view, "points");
  assert.equal((await loader("?view=anything")).data.view, "wishlist");
  const failed = await loader("", { fail: true });
  assert.equal(failed.data.customerError, null); assert.equal(failed.input.loyalty, null); assert.equal(failed.data.showLoyalty, false);
  assert.match((await loader("?view=points", { fail: true })).data.customerError, /could not be loaded/);
});

const page = { shop: SHOP, pageInfo: {}, searchQuery: "", shopCurrency: "USD", customerError: null, lists: [], totals: null, view: "wishlist", showLoyalty: true, pointsCustomers: 2, customers: [
  { id: "1", name: "Ana", email: "a@example.test", marketing: "SUBSCRIBED", savedNow: 1, everSaved: 1, boughtItems: 0, bought: [], lastSavedAt: null, items: [], purchases: [], loyalty: { points: 1300, pending: 120 } },
  { id: "7", name: "Bo", email: "b@example.test", marketing: "SUBSCRIBED", savedNow: 0, everSaved: 0, boughtItems: 0, bought: [], lastSavedAt: null, items: [], purchases: [], loyalty: { points: 50, pending: 0 } }] };

test("the Customers page shows points, waiting points, and anyone can be selected for a list", async () => {
  const html = await renderAdmin("app.customers", page);
  assert.match(html, /<th[^>]*>Loyalty points<\/th>/); assert.match(html, />1,300<[\s\S]*120 still waiting/);
  assert.match(html, /With loyalty points \(2\)/);
  assert.match(html, /<input type="checkbox" aria-label="Select Bo"/);
  assert.doesNotMatch(await renderAdmin("app.customers", { ...page, showLoyalty: false }), /oyalty points/);
  assert.match(await renderAdmin("app.customers", { ...page, view: "points", customers: [] }), /No customers have loyalty points yet/);
});

test("Import / Export settings is gone everywhere", async () => {
  const full = { hasPlan: true, roadmapFeaturesEnabled: true, access: { role: "owner", configured: true } };
  assert.ok(!adminNavigation(full).some(group => group.pages.some(item => item.href === "/app/settings-transfer" || /import/i.test(item.label))));
  assert.equal(isOriginalAdminPath("/app/settings-transfer"), false);
  for (const name of ["app/routes/app.settings-transfer.jsx", "app/utils/settings-transfer.server.js"]) await assert.rejects(access(file(name)), name);
  assert.match(await readFile(file("app/routes/app.customers.jsx"), "utf8"), /Import customer wishlists/, "customer import stays");
});

test("customer details link to Shopify only for someone who has not chosen yet", async () => {
  // The popup opens on a click, so this starts the page with it open.
  const open = async marketing => {
    const customer = { ...page.customers[0], marketing };
    let first = true;
    const react = { ...React, useState: initial => initial === null && first ? (first = false, [customer, () => {}]) : React.useState(initial) };
    const api = await loadAdminRoute("app.customers", { data: page, mocks: { react } });
    return renderToStaticMarkup(React.createElement(api.default));
  };
  const link = `href="https://admin.shopify.com/store/${SHOP.replace(".myshopify.com", "")}/customers/1"`;
  const html = await open("NOT_SUBSCRIBED");
  assert.ok(html.includes(link)); assert.match(html, /Open in Shopify to subscribe/); assert.match(html, /If they agreed to marketing emails/);
  for (const state of ["SUBSCRIBED", "UNSUBSCRIBED", "PENDING", "NO_EMAIL"]) {
    const other = await open(state);
    assert.match(other, /Still in wishlist/); assert.ok(!other.includes("admin.shopify.com"), state);
  }
});
