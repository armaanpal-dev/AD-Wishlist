import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";

async function fixture({ unavailable = false, count = 24 } = {}) {
  const calls = [];
  const owners = Array.from({ length: count }, (_, i) => ({ customerId: String(i + 1), _count: { items: 1, analytics: 0 } }));
  if (count) owners.push({ customerId: "gid://shopify/Customer/1", _count: { items: 1, analytics: 1 } });
  const db = { wishlist: { findMany: async query => {
    calls.push(query);
    if (query.select) return owners;
    return query.where.customerId.in.filter(id => /^\d+$/.test(id)).map(id => ({ customerId: id,
      items: [{ variantId: "100", variantItem: { product_title: "Fixture product" } }], analytics: [],
    }));
  } } };
  const admin = { graphql: async (query, { variables }) => {
    calls.push(variables);
    if (query.includes("WishlistCustomerPrices")) return { json: async () => ({ data: { nodes: [{ id: "gid://shopify/ProductVariant/100", price: "0.00" }] } }) };
    if (unavailable) return { json: async () => ({ errors: [{ message: "Private provider error" }] }) };
    if (query.includes("query searchCustomers")) {
      assert.equal(variables.first, 100);
      const needle = JSON.parse(variables.query).toLowerCase();
      const nodes = owners.filter(owner => /^\d+$/.test(owner.customerId)).map(owner => ({
        id: `gid://shopify/Customer/${owner.customerId}`, firstName: owner.customerId === "1" ? "Fixture & Alpha" : "Fixture",
        lastName: owner.customerId, defaultEmailAddress: { emailAddress: "fixture@example.test" },
      })).filter(node => `${node.firstName} ${node.lastName} ${node.defaultEmailAddress.emailAddress}`.toLowerCase().includes(needle));
      return { json: async () => ({ data: { customers: {
        edges: nodes.map(node => ({ node })).concat({ node: { id: "gid://shopify/Customer/999", firstName: "Unrequested" } }),
        pageInfo: { hasNextPage: false, endCursor: null },
      } } }) };
    }
    return { json: async () => ({ data: { nodes: variables.ids.map(id => id.endsWith("/3") ? null : ({
      id, firstName: id.endsWith("/1") ? "Fixture & Alpha" : "Fixture", lastName: id.split("/").pop(),
      defaultEmailAddress: { emailAddress: "fixture@example.test" },
    })).concat({ id: "gid://shopify/Customer/999", firstName: "Unrequested", defaultEmailAddress: { emailAddress: "unrequested@example.test" } }) } }) };
  } };
  const api = await load("app/utils/wishlist-customers.server.js");
  return { calls, run: (options = {}) => api.wishlistCustomers({ db, admin, shop: "fixture.myshopify.com", ...options }) };
}

test("wishlist customers originate in the authenticated store, exclude unknown nodes and merge legacy IDs", async () => {
  const f = await fixture();
  const result = await f.run();
  assert.equal(result.customers.length, 10);
  assert.equal(result.customers[0].id, "1");
  assert.equal(result.customers[0].wishlistCount, 2);
  assert.equal(result.customers[0].purchased, 1);
  assert.equal(result.customers[0].items[0].realPrice, "0.00");
  assert.ok(!result.customers.some(customer => ["3", "999"].includes(customer.id)));
  assert.equal(result.pageInfo.hasNextPage, true);
  assert.equal(result.pageInfo.hasPreviousPage, false);
  for (const query of f.calls.filter(call => call.where)) assert.equal(query.where.shop, "fixture.myshopify.com");
  assert.equal(f.calls[0].where.OR[1].analytics.some.shop, "fixture.myshopify.com");
  const detail = f.calls.find(query => query.include);
  assert.equal(detail.where.customerId.in.length, 20);
  assert.equal(detail.include.analytics.where.shop, "fixture.myshopify.com");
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
  assert.equal(counts.customers.length, 1);
  assert.equal(counts.customers[0].wishlistCount, 2);
});

test("no-match searches cannot render customers without a shop-owned wishlist", async () => {
  const f = await fixture({ count: 0 });
  const result = await f.run({ search: "no matching customer" });
  assert.equal(result.customers.length, 0);
  assert.equal(f.calls.length, 1);
});

test("failed customer access is explicit and does not return fabricated rows", async () => {
  const f = await fixture({ unavailable: true });
  await assert.rejects(f.run(), /Customer lookup unavailable/);
  await assert.rejects(f.run({ search: "Fixture" }), /Customer search unavailable/);
});

test("customer route derives shop from authentication and hides raw provider errors", async () => {
  let input;
  const api = await load("app/routes/app.customers.jsx", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ admin: { graphql: async () => { throw new Error("private"); } }, session: { shop: "fixture.myshopify.com" } }) } },
    [path.join(root, "app/db.server.js")]: { default: {} },
    [path.join(root, "app/utils/wishlist-customers.server.js")]: { wishlistCustomers: async query => { input = query; throw new Error("private provider details"); } },
    "react-router": { useLoaderData() {}, useNavigate() {}, useSubmit() {}, useNavigation() {} },
    "@shopify/shopify-app-react-router/server": { boundary: {} },
  }, {}, { transform: (source, filename) => filename.endsWith("app.customers.jsx") ? source.slice(0, source.indexOf("export default function")).replace(/import styles from [^\n]*\n/, 'const styles = "";\n') : source });
  const data = await api.loader({ request: new Request("https://app.test/app/customers?shop=foreign.myshopify.com&cursor=-5") });
  assert.equal(input.shop, "fixture.myshopify.com");
  assert.equal(input.page, 1);
  assert.equal(data.customers.length, 0);
  assert.equal(data.shopCurrency, null);
  assert.doesNotMatch(JSON.stringify(data), /private provider details|dbCustomerStats/);
  assert.match(data.customerError, /could not be loaded/);
});

test("customer page identifies the store, explains guests and distinguishes unavailable data from an empty list", async () => {
  const data = { shop: "fixture.myshopify.com", totalWishlists: 0, purchasedFromWishlist: 0,
    customers: [], pageInfo: { hasNextPage: false, hasPreviousPage: false }, searchQuery: "", shopCurrency: null, customerError: null };
  const empty = await renderAdmin("app.customers", data);
  assert.match(empty, /fixture.myshopify.com/);
  assert.match(empty, /Guests appear in aggregate analytics/);
  assert.match(empty, /No signed-in customers with wishlist activity yet/);
  assert.match(empty, /aria-label="Search wishlist customers/);
  const failed = await renderAdmin("app.customers", { ...data, totalWishlists: null, purchasedFromWishlist: null, customerError: "Customer details could not be loaded." });
  assert.match(failed, /role="alert"/);
  assert.match(failed, /Unavailable/);
  assert.doesNotMatch(failed, /No signed-in customers with wishlist activity yet/);
});
