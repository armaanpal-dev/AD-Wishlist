import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";

const SHOP = "fixture.myshopify.com";
const savedAt = new Date("2026-12-01T10:00:00Z");
// Values built inside the module sandbox belong to another realm; compare plain copies.
const plain = value => JSON.parse(JSON.stringify(value));

// Customer 1 has a current wishlist (variant 100) and a legacy GID wishlist that was
// cleared after buying variant 200. Customer 3 no longer exists in Shopify.
async function fixture({ unavailable = false, count = 24 } = {}) {
  const calls = [];
  const owners = Array.from({ length: count }, (_, i) => ({ id: `w${i + 1}`, customerId: String(i + 1),
    items: [{ productId: "10", variantId: "100", lastPrice: "12.50", createdAt: savedAt }] }));
  if (count) owners.push({ id: "w-legacy", customerId: "gid://shopify/Customer/1", items: [] });
  const db = {
    wishlist: { findMany: async query => {
      calls.push(query);
      const wanted = query.where.customerId.in;
      const rows = owners.filter(owner => !wanted || wanted.includes(owner.customerId));
      if (query.select) return rows;
      return rows.map(owner => ({ ...owner,
        items: owner.items.map(item => ({ ...item, variantItem: { product_title: "Stored title" } })),
        analytics: owner.id === "w-legacy" ? [{ variantId: "200", productId: "20", orderId: "5001", createdAt: savedAt, quantity: 2, currency: "CAD", revenue: "30.00", netRevenue: "25.00", refundedRevenue: "5.00" }] : [] }));
    } },
    analytics: {
      groupBy: async query => { calls.push(query); return count ? [{ wishlistId: "w-legacy", variantId: "200" }] : []; },
      findMany: async query => { calls.push(query); return count ? [{ wishlistId: "w-legacy", quantity: 2, currency: "CAD", revenue: "30.00", netRevenue: "25.00" }] : []; },
    },
  };
  const admin = { graphql: async (query, { variables }) => {
    calls.push(variables);
    if (query.includes("WishlistCustomerVariants")) return { json: async () => ({ data: { nodes: variables.ids.map(id => ({ id, title: "Blue / M", price: "14.00", image: { url: `https://cdn.example.test/${id.split("/").pop()}.jpg` },
      product: { id: "gid://shopify/Product/1", title: id.endsWith("/200") ? "Bought dress" : "Saved dress", handle: "dress" } })) } }) };
    if (unavailable) return { json: async () => ({ errors: [{ message: "Private provider error" }] }) };
    if (query.includes("query searchCustomers")) {
      assert.equal(variables.first, 100);
      const needle = JSON.parse(variables.query).toLowerCase();
      const nodes = owners.filter(owner => /^\d+$/.test(owner.customerId)).map(owner => ({
        id: `gid://shopify/Customer/${owner.customerId}`, firstName: owner.customerId === "1" ? "Fixture & Alpha" : "Fixture",
        lastName: owner.customerId, defaultEmailAddress: { emailAddress: "fixture@example.test", marketingState: "SUBSCRIBED" },
      })).filter(node => `${node.firstName} ${node.lastName} ${node.defaultEmailAddress.emailAddress}`.toLowerCase().includes(needle));
      return { json: async () => ({ data: { customers: {
        edges: nodes.map(node => ({ node })).concat({ node: { id: "gid://shopify/Customer/999", firstName: "Unrequested" } }),
        pageInfo: { hasNextPage: false, endCursor: null },
      } } }) };
    }
    return { json: async () => ({ data: { nodes: variables.ids.map(id => id.endsWith("/3") ? null : ({
      id, firstName: id.endsWith("/1") ? "Fixture & Alpha" : "Fixture", lastName: id.split("/").pop(),
      defaultEmailAddress: { emailAddress: "fixture@example.test", marketingState: id.endsWith("/1") ? "SUBSCRIBED" : "NOT_SUBSCRIBED" },
    })).concat({ id: "gid://shopify/Customer/999", firstName: "Unrequested", defaultEmailAddress: { emailAddress: "unrequested@example.test" } }) } }) };
  } };
  const api = await load("app/utils/wishlist-customers.server.js");
  return { calls, run: (options = {}) => api.wishlistCustomers({ db, admin, shop: SHOP, ...options }) };
}

test("wishlist customers originate in the authenticated store, exclude unknown nodes and merge legacy IDs", async () => {
  const f = await fixture();
  const result = await f.run();
  assert.equal(result.customers.length, 10);
  const [first] = result.customers;
  assert.equal(first.id, "1");
  assert.equal(first.marketing, "SUBSCRIBED");
  assert.equal(first.savedNow, 1, "only items still in a wishlist");
  assert.equal(first.everSaved, 2, "includes the variant removed after purchase");
  assert.equal(first.boughtItems, 2, "purchase quantity, not event count");
  assert.deepEqual(plain(first.bought).map(row => [row.currency, Number(row.amount)]), [["CAD", 25]]);
  assert.equal(first.items[0].currentPrice, "14.00");
  assert.ok(!result.customers.some(customer => ["3", "999"].includes(customer.id)));
  assert.equal(result.pageInfo.hasNextPage, true);
  assert.equal(result.pageInfo.hasPreviousPage, false);
  for (const query of f.calls.filter(call => call?.where)) assert.equal(query.where.shop, SHOP);
});

test("a purchase keeps its product details after the wishlist is cleared", async () => {
  const f = await fixture();
  const [first] = (await f.run()).customers;
  assert.equal(first.purchases.length, 1);
  const [purchase] = first.purchases;
  assert.equal(purchase.productTitle, "Bought dress", "taken from Shopify by variant, not from the removed wishlist item");
  assert.match(purchase.imageUrl, /200\.jpg$/);
  assert.equal(Number(purchase.paid), 25, "net amount after refunds");
  assert.equal(Number(purchase.refunded), 5);
  assert.equal(purchase.quantity, 2);
  assert.equal(purchase.orderId, "5001");
  assert.doesNotMatch(JSON.stringify(first), /Unknown Product/);
});

test("customer search and page navigation operate on wishlist owners, with counts and special characters", async () => {
  const f = await fixture();
  const first = await f.run(), second = await f.run({ page: 2 });
  assert.ok(second.customers.length);
  assert.ok(second.customers.every(customer => !first.customers.some(previous => previous.id === customer.id)));
  const text = await f.run({ search: "& Alpha" });
  assert.equal(text.customers.length, 1);
  assert.equal(text.customers[0].id, "1");
  const counts = await f.run({ search: "2" });
  assert.deepEqual(plain(counts.customers.map(customer => customer.id)), ["1"]);
});

test("no-match searches cannot render customers without a shop-owned wishlist", async () => {
  const f = await fixture({ count: 0 });
  const result = await f.run({ search: "no matching customer" });
  assert.equal(result.customers.length, 0);
  assert.equal(f.calls.filter(call => call?.first || call?.ids).length, 0, "Shopify is not asked about customers");
});

test("failed customer access is explicit and does not return fabricated rows", async () => {
  const f = await fixture({ unavailable: true });
  await assert.rejects(f.run(), /Customer lookup unavailable/);
  await assert.rejects(f.run({ search: "Fixture" }), /Customer search unavailable/);
});

function routeMocks(overrides = {}) {
  return {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ admin: { graphql: async () => { throw new Error("private"); } }, session: { shop: SHOP } }) } },
    [path.join(root, "app/db.server.js")]: { default: {} },
    [path.join(root, "app/utils/customer-insights.server.js")]: { customerStats: async () => new Map(), storeTotals: async () => ({ customers: 0, guests: 0 }) },
    [path.join(root, "app/utils/customer-lists.server.js")]: { listsWithCounts: async () => [{ id: "l1", name: "VIP", count: 3, memberIds: ["1", "2", "3"] }], addCustomersToList: async () => 0, DEFAULT_RULES: {}, MAX_LISTS: 50 },
    [path.join(root, "app/utils/customer-transfer.server.js")]: { buildCustomerExport: async () => [["Row type"], ["Customer"]], importCustomerWishlists: async () => ({}), MAX_IMPORT_BYTES: 2_000_000 },
    "react-router": { useLoaderData() {}, useNavigate() {}, useSubmit() {}, useNavigation() {}, useFetcher() {}, Link() {} },
    "@shopify/shopify-app-react-router/server": { boundary: {} },
    ...overrides,
  };
}
const routeOnly = { transform: (source, filename) => filename.endsWith("app.customers.jsx") ? source.slice(0, source.indexOf("export default function")) : source };

test("customer route derives shop from authentication and hides raw provider errors", async () => {
  let input;
  const api = await load("app/routes/app.customers.jsx", routeMocks({
    [path.join(root, "app/utils/wishlist-customers.server.js")]: { wishlistCustomers: async query => { input = query; throw new Error("private provider details"); } },
  }), {}, routeOnly);
  const data = await api.loader({ request: new Request("https://app.test/app/customers?shop=foreign.myshopify.com&cursor=-5") });
  assert.equal(input.shop, SHOP);
  assert.equal(input.page, 1);
  assert.equal(data.customers.length, 0);
  assert.equal(data.shopCurrency, null);
  assert.deepEqual(plain(data.lists), [{ id: "l1", name: "VIP", count: 3 }], "member IDs stay on the server");
  assert.doesNotMatch(JSON.stringify(data), /private provider details/);
  assert.match(data.customerError, /could not be loaded/);
});

test("customer export returns a private attachment in the chosen format", async () => {
  let exported;
  const api = await load("app/routes/app.customers.jsx", routeMocks({
    [path.join(root, "app/utils/wishlist-customers.server.js")]: { wishlistCustomers: async () => assert.fail("the export does not render the page") },
    [path.join(root, "app/utils/customer-transfer.server.js")]: { buildCustomerExport: async input => { exported = input; return [["Row type", "Email"], ["Customer", "=cmd"]]; }, importCustomerWishlists: async () => ({}), MAX_IMPORT_BYTES: 2_000_000 },
  }), {}, routeOnly);
  const response = await api.loader({ request: new Request("https://app.test/app/customers?download=1&format=csv&shop=foreign.myshopify.com") });
  assert.equal(exported.shop, SHOP);
  assert.match(response.headers.get("Content-Disposition"), /^attachment; filename="wishlist-customers-\d{4}-\d{2}-\d{2}\.csv"$/);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.match(await response.text(), /'=cmd/, "formula-looking values are neutralized");
  await assert.rejects(api.loader({ request: new Request("https://app.test/app/customers?download=1&format=exe") }), response => response.status === 400);
});

test("customer actions import files and add selected customers to a shop-owned list", async () => {
  const added = [], created = [];
  let imported;
  const db = { customerList: {
    count: async ({ where }) => { assert.equal(where.shop, SHOP); return 0; },
    create: async ({ data }) => { created.push(data); return { id: "new-list" }; },
    findFirst: async ({ where }) => where.shop === SHOP && where.id === "l1" ? { name: "VIP" } : null,
  } };
  const api = await load("app/routes/app.customers.jsx", routeMocks({
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/utils/wishlist-customers.server.js")]: { wishlistCustomers: async () => ({}) },
    [path.join(root, "app/utils/customer-lists.server.js")]: { listsWithCounts: async () => [], addCustomersToList: async (_db, shop, listId, ids) => { added.push([shop, listId, ids]); return ids.length; }, DEFAULT_RULES: { bought: "any" }, MAX_LISTS: 50 },
    [path.join(root, "app/utils/customer-transfer.server.js")]: { buildCustomerExport: async () => [], importCustomerWishlists: async input => { imported = input; return { imported: 2, alreadySaved: 0, customers: 1, ignored: 0, skipped: [] }; }, MAX_IMPORT_BYTES: 2_000_000 },
  }), {}, routeOnly);
  const post = form => api.action({ request: new Request("https://app.test/app/customers", { method: "POST", body: form }) });
  const file = new FormData(); file.set("intent", "import"); file.set("file", new File(["Row type,Customer ID\n"], "wishlists.csv", { type: "text/csv" }));
  const result = await post(file);
  assert.equal(result.result.imported, 2); assert.equal(imported.shop, SHOP); assert.match(imported.text, /Row type/);
  const missing = new FormData(); missing.set("intent", "import");
  assert.match((await post(missing)).error, /Choose the CSV file/);
  const existing = new FormData(); existing.set("intent", "addToList"); existing.set("listId", "l1"); existing.set("customerIds", "1,2,gid://bad");
  assert.match((await post(existing)).success, /Added 2 customers to VIP/);
  assert.deepEqual(plain(added[0]), [SHOP, "l1", ["1", "2"]]);
  const foreign = new FormData(); foreign.set("intent", "addToList"); foreign.set("listId", "other-shop-list"); foreign.set("customerIds", "1");
  assert.match((await post(foreign)).error, /Choose a list/);
  const fresh = new FormData(); fresh.set("intent", "addToList"); fresh.set("listId", "new"); fresh.set("newListName", "  Restock fans "); fresh.set("customerIds", "7");
  assert.match((await post(fresh)).success, /Restock fans/);
  assert.equal(created[0].shop, SHOP); assert.equal(created[0].name, "Restock fans"); assert.equal(created[0].useRules, false);
});

const pageData = { shop: SHOP, customers: [], pageInfo: { hasNextPage: false, hasPreviousPage: false }, searchQuery: "", shopCurrency: "CAD", customerError: null, lists: [],
  totals: { customers: 4, guests: 2, savedItems: 9, savedValue: 120.5, unpricedItems: 0, boughtItems: 3, purchaseEvents: 2, bought: [{ currency: "CAD", amount: "80.00" }] } };

test("customer page identifies the store, explains guests and distinguishes unavailable data from an empty list", async () => {
  const empty = await renderAdmin("app.customers", pageData);
  assert.match(empty, /fixture.myshopify.com/);
  assert.match(empty, /Guests appear in aggregate analytics/);
  assert.match(empty, /No signed-in customers with wishlist activity yet/);
  assert.match(empty, /aria-label="Search wishlist customers/);
  const failed = await renderAdmin("app.customers", { ...pageData, totals: null, customerError: "Customer details could not be loaded." });
  assert.match(failed, /role="alert"/);
  assert.match(failed, /Unavailable/);
  assert.doesNotMatch(failed, /No signed-in customers with wishlist activity yet/);
});

test("customer page totals show people, saved items, saved value and wishlist purchases", async () => {
  const html = await renderAdmin("app.customers", { ...pageData, customers: [{ id: "1", name: "Fixture Alpha", email: "fixture@example.test", marketing: "SUBSCRIBED",
    savedNow: 1, everSaved: 2, boughtItems: 2, purchaseEvents: 1, bought: [{ currency: "CAD", amount: "25.00" }], savedValue: 12.5, lastSavedAt: savedAt.toISOString(), items: [], purchases: [] }] });
  assert.match(html, /People with wishlists[\s\S]*?>6</, "signed-in customers plus guests");
  assert.match(html, /4 signed in · 2 guests/);
  assert.match(html, /Items in wishlists[\s\S]*?>9</);
  assert.match(html, /\$120\.50/);
  assert.match(html, /\$80\.00/);
  assert.match(html, /3 items in 2 wishlist purchases/);
  assert.match(html, /Subscribed/);
  assert.match(html, /\$25\.00/);
  assert.match(html, /Dec 1, 2026/);
  assert.match(html, /Export CSV/); assert.match(html, /Export Excel/);
});

test("unpaid wishlist orders count at their order value and say payment is pending", async () => {
  const insights = await load("app/utils/customer-insights.server.js");
  assert.equal(insights.purchaseValue({ financialStatus: "pending", revenue: "1500.00", netRevenue: "0.000000" }), "1500.00", "cash on delivery not yet paid");
  assert.equal(insights.purchaseValue({ financialStatus: "paid", revenue: "30.00", netRevenue: "25.00" }), "25.00", "refunds taken off once paid");
  assert.equal(insights.purchaseValue({ financialStatus: "voided", revenue: "30.00", netRevenue: "0.000000" }), "0.000000", "cancelled orders count as zero");
  const events = [{ quantity: 1, currency: "INR", revenue: "1500.00", netRevenue: "0.000000", financialStatus: "pending" }, { quantity: 1, currency: "INR", revenue: "500.00", netRevenue: "0.000000", financialStatus: "voided" }];
  const db = { wishlistItem: { aggregate: async () => ({ _count: { _all: 0 }, _sum: { lastPrice: null } }), count: async () => 0 }, wishlist: { count: async () => 0 },
    analytics: { findMany: async ({ select }) => { assert.equal(select.financialStatus, true); return events; } } };
  const totals = await insights.storeTotals(db, SHOP, new Map());
  assert.deepEqual(plain(totals.bought), [{ currency: "INR", amount: "1500.00" }]);
  assert.equal(totals.unpaidPurchases, 1);
  const format = await load("app/utils/customer-format.js");
  assert.equal(format.paymentLabel("pending", null), "Payment pending");
  assert.equal(format.paymentLabel("voided", null), "Cancelled or refunded");
  assert.equal(format.paymentLabel("partially_refunded", "5.00"), null, "the page shows the refunded amount instead");
  assert.equal(format.paymentLabel("paid", null), "Paid");
  assert.equal(format.plural(1, "item"), "1 item"); assert.equal(format.plural(2, "item"), "2 items");
  const html = await renderAdmin("app.customers", { ...pageData, totals: { ...pageData.totals, boughtItems: 1, purchaseEvents: 1, unpaidPurchases: 1 } });
  assert.match(html, /1 item in 1 wishlist purchase · 1 not paid yet/);
});
