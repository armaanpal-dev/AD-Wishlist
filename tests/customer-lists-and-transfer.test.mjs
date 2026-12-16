import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./helpers/modules.mjs";

const SHOP = "fixture.myshopify.com";
const NOW = new Date("2026-12-13T12:00:00Z");
const plain = value => JSON.parse(JSON.stringify(value));
const stat = (id, values = {}) => [id, { customerId: id, savedNow: 0, everSaved: 0, purchaseEvents: 0, lastSavedAt: null, productIds: [], ...values }];

test("list rules are validated and every filled rule must match", async () => {
  const lists = await load("app/utils/customer-lists.server.js");
  const rules = lists.normalizeRules({ minSavedNow: "2", minEverSaved: "-1", bought: "maybe", savedWithinDays: "30", notSavedWithinDays: "", productIds: [{ id: "gid://shopify/Product/5", title: "Dress" }, { id: "bad" }] });
  assert.deepEqual(plain(rules), { minSavedNow: 2, minEverSaved: null, bought: "any", savedWithinDays: 30, notSavedWithinDays: null, productIds: [{ id: "5", title: "Dress" }] });
  assert.equal(lists.describeRules(rules), "2+ items saved now, saved in the last 30 days, has saved Dress");
  const recent = new Date(NOW.getTime() - 5 * 86400000);
  assert.equal(lists.matchesRules({ savedNow: 3, everSaved: 3, purchaseEvents: 0, lastSavedAt: recent, productIds: ["5"] }, rules, NOW), true);
  assert.equal(lists.matchesRules({ savedNow: 1, everSaved: 3, purchaseEvents: 0, lastSavedAt: recent, productIds: ["5"] }, rules, NOW), false, "too few saved");
  assert.equal(lists.matchesRules({ savedNow: 3, everSaved: 3, purchaseEvents: 0, lastSavedAt: recent, productIds: ["6"] }, rules, NOW), false, "other product");
  assert.equal(lists.matchesRules({ savedNow: 3, purchaseEvents: 1 }, { bought: "no" }, NOW), false);
  assert.equal(lists.hasAnyRule({}), false);
});

test("list members combine rule matches and hand-picked customers, minus exclusions", async () => {
  const lists = await load("app/utils/customer-lists.server.js");
  const stats = new Map([stat("1", { savedNow: 5 }), stat("2", { savedNow: 1 }), stat("3", { savedNow: 4 }), stat("4", { savedNow: 0 })]);
  const list = { useRules: true, rules: { minSavedNow: 3 }, members: [{ customerId: "2", mode: "include" }, { customerId: "3", mode: "exclude" }, { customerId: "99", mode: "include" }] };
  assert.deepEqual([...lists.resolveMembers(list, stats, NOW)].sort(), ["1", "2", "99"], "99 was added by hand before saving anything");
  assert.deepEqual([...lists.resolveMembers({ ...list, useRules: false }, stats, NOW)], ["2", "99"]);
});

test("removing a rule match records an exclusion; removing a hand-picked customer deletes the row", async () => {
  const calls = [];
  const db = {
    customerList: { findFirst: async ({ where }) => where.shop === SHOP ? { id: where.id, useRules: true, rules: { minSavedNow: 1 } } : null },
    wishlist: { findMany: async ({ where }) => where.customerId.in.includes("7") ? [{ id: "w7", customerId: "7", items: [{ productId: "1", variantId: "1", lastPrice: 1, createdAt: NOW }] }] : [] },
    analytics: { groupBy: async () => [], findMany: async () => [] },
    customerListMember: { upsert: async input => calls.push(["upsert", input]), deleteMany: async input => calls.push(["delete", input]) },
  };
  const lists = await load("app/utils/customer-lists.server.js");
  assert.equal(await lists.removeCustomerFromList(db, SHOP, "l1", "7"), "excluded");
  assert.equal(calls[0][1].create.mode, "exclude"); assert.equal(calls[0][1].create.shop, SHOP);
  assert.equal(await lists.removeCustomerFromList(db, SHOP, "l1", "8"), "removed");
  assert.equal(calls[1][0], "delete"); assert.equal(calls[1][1].where.shop, SHOP);
  await assert.rejects(lists.removeCustomerFromList(db, "other.myshopify.com", "l1", "7"), response => response.status === 404);
  await assert.rejects(lists.removeCustomerFromList(db, SHOP, "l1", "gid://x"), response => response.status === 400);
});

test("CSV parsing handles quotes, BOM, line breaks and restores formula-guarded values", async () => {
  const transfer = await load("app/utils/customer-transfer.server.js");
  const rows = transfer.parseCsv('﻿Row type,Product,Note\r\nSaved item,"Dress, ""Blue""",\'=1+1\r\n\r\nSaved item,"Two\nlines",x\n');
  assert.deepEqual(plain(rows), [["Row type", "Product", "Note"], ["Saved item", 'Dress, "Blue"', "=1+1"], ["Saved item", "Two\nlines", "x"]]);
  assert.throws(() => transfer.parseCsv('a,"open'), response => response.status === 400);
});

test("import reads saved-item rows only and explains every skipped row", async () => {
  const transfer = await load("app/utils/customer-transfer.server.js");
  const { parsed, skipped, ignored } = transfer.importRows([
    ["Row Type", "Customer ID", "E-mail", "Variant ID", "Product ID", "Date"],
    ["Customer", "1", "", "", "", ""],
    ["Saved item", "gid://shopify/Customer/1", "", "gid://shopify/ProductVariant/100", "10", "2026-12-01T00:00:00Z"],
    ["Purchase", "1", "", "100", "10", ""],
    ["Saved item", "", "Shopper@Example.test", "101", "", ""],
    ["Saved item", "", "", "102", "", ""],
    ["Saved item", "2", "", "abc", "", ""],
  ]);
  assert.equal(ignored, 2);
  assert.deepEqual(plain(parsed.map(row => [row.line, row.customerId, row.email, row.refs])), [[3, "1", "", [{ variantId: "100", productId: "10" }]], [5, "", "shopper@example.test", [{ variantId: "101", productId: "" }]]]);
  assert.deepEqual(plain(skipped), [{ line: 6, reason: "Missing customer ID or valid email" }, { line: 7, reason: "No product (variant ID, product ID, handle or product name)" }]);
  assert.throws(() => transfer.importRows([["Name", "Email"]]), response => response.status === 400);
  assert.throws(() => transfer.importRows([["Name", "Products"]]), response => response.status === 400);
  const other = transfer.importRows([
    ["Name", "Email", "Wishlist items", "Last wishlisted", "Captured on", "Wishlisted products", "Shopify customer ID"],
    ["A", "a@example.test", "2", "2026-11-21", "2026-11-01", "KASH;  Gul   rukh ;", "31"],
    ["B", "b@example.test", "0", "", "", "", ""],
  ]);
  assert.deepEqual(plain(other.parsed), [{ line: 2, refs: [{ title: "KASH" }, { title: "Gul rukh" }], customerId: "31", email: "a@example.test", savedAt: "2026-11-21T00:00:00.000Z" }],
    "another app's export: products listed by name, the last-saved date preferred, the item count column not mistaken for products");
  assert.deepEqual(plain(other.skipped), [], "a customer row with an empty wishlist is not an error");
  assert.equal(other.empty, 1);
});

test("import from another wishlist app matches products by exact name and customers by ID, then email", async () => {
  const products = [["1", "KASH", "ACTIVE", "501"], ["2", "Kash Silk Saree", "ACTIVE", "509"], ["3", "Gul Rukh", "ACTIVE", "502"], ["4", "Twin", "ACTIVE", "503"],
    ["5", "twin", "ACTIVE", "505"], ["6", "Rose", "ACTIVE", "504"], ["7", "Rose", "ARCHIVED", "506"]]
    .map(([id, title, status, variant]) => ({ id: `gid://shopify/Product/${id}`, title, handle: title.toLowerCase().replace(/\s+/g, "-"), status, variants: { nodes: [{ id: `gid://shopify/ProductVariant/${variant}` }] } }));
  const emailQueries = [], items = [], created = [];
  const reply = data => ({ json: async () => ({ data }) });
  const admin = { graphql: async (query, { variables }) => {
    if (query.includes("WishlistImportProducts(")) {
      const words = [...variables.query.matchAll(/title:"((?:[^"\\]|\\.)*)"/g)].map(match => JSON.parse(`"${match[1]}"`).toLowerCase().split(" ")[0]);
      return reply({ products: { nodes: products.filter(product => words.some(word => product.title.toLowerCase().includes(word))), pageInfo: { hasNextPage: false, endCursor: null } } });
    }
    if (query.includes("WishlistImportVariants")) return reply({ nodes: variables.ids.map(id => {
      const product = products.find(row => row.variants.nodes[0].id === id);
      return product ? { id, title: "Default Title", price: "50.00", inventoryQuantity: 1, inventoryPolicy: "DENY", inventoryItem: { tracked: true }, image: null, selectedOptions: [], product: { id: product.id, title: product.title, handle: product.handle, tags: [], featuredImage: null } } : null;
    }) });
    if (query.includes("WishlistImportCustomers")) {
      emailQueries.push(variables.query);
      return reply({ customers: { nodes: [["32", "b@example.test"], ["33", "old@example.test"]].filter(([, email]) => variables.query.includes(email)).map(([id, email]) => ({ id: `gid://shopify/Customer/${id}`, defaultEmailAddress: { emailAddress: email } })) } });
    }
    if (query.includes("getCustomersByIds")) return reply({ nodes: variables.ids.map(id => id.endsWith("/31") ? { id } : null) });
    throw new Error(`unexpected query ${query.slice(0, 60)}`);
  } };
  const db = {
    wishlist: { findFirst: async ({ where }) => { assert.equal(where.shop, SHOP); return null; }, create: async ({ data }) => { created.push(data); return { id: `w-${data.customerId}` }; } },
    wishlistItem: { createMany: async ({ data }) => { items.push(...data); return { count: data.length }; } },
  };
  const transfer = await load("app/utils/customer-transfer.server.js", {}, { TextEncoder });
  const text = ["Name,Email,Phone,Marketing consent,Wishlist items,Wishlist value (minor units),Last wishlisted,Captured on,Wishlisted products,Shopify customer ID",
    'A,a@example.test,,no,3,100,2026-11-21,2026-11-01,"KASH; Gul rukh; Missing Dress",31',
    "B,b@example.test,,yes,2,100,,2026-10-01,Twin; Rose,",
    "C,guest@example.test,,no,1,100,2026-10-01,,KASH,",
    "D,old@example.test,,no,2,100,2026-09-01,,KASH; kash,99"].join("\n");
  const result = await transfer.importCustomerWishlists({ db, admin, shop: SHOP, text, now: NOW });
  assert.equal(result.imported, 4); assert.equal(result.customers, 3); assert.equal(result.byProduct, 4);
  assert.deepEqual(plain(result.skipped.map(row => [row.line, row.reason])), [
    [2, "\"Missing Dress\": no such product in this store"], [3, "More than one active product is named \"Twin\""],
    [4, "Customer not found in this store (by customer ID or email)"], [5, "\"kash\" is listed twice for this customer"]]);
  assert.deepEqual(plain(items.map(row => [row.wishlistId, row.variantId, row.productId, row.status])), [
    ["w-31", "501", "1", "imported"], ["w-31", "502", "3", "imported"], ["w-32", "504", "6", "imported"], ["w-33", "501", "1", "imported"]],
    "exact names only (not Kash Silk Saree), the active Rose rather than the archived one, the first variant of each");
  assert.equal(items[0].createdAt.toISOString(), "2026-11-21T00:00:00.000Z");
  assert.deepEqual(plain(created.map(row => row.customerId)), ["31", "32", "33"], "customer 99 no longer exists, so the row's email found customer 33");
  assert.ok(emailQueries.every(query => !query.includes("a@example.test")), "a customer found by ID is not looked up by email");
});

test("import restores saved items for this store's customers without counting as new saves", async () => {
  const created = [], items = [];
  const db = {
    wishlist: { findFirst: async ({ where }) => { assert.equal(where.shop, SHOP); return where.customerId.in.includes("1") ? { id: "w1" } : null; },
      create: async ({ data }) => { created.push(data); return { id: `w-${data.customerId}` }; } },
    wishlistItem: { createMany: async ({ data, skipDuplicates }) => { assert.equal(skipDuplicates, true); items.push(...data); return { count: data.filter(row => row.variantId !== "101" || row.wishlistId !== "w1").length }; } },
    analytics: { create: async () => assert.fail("imports must not record ADD events") },
  };
  const admin = { graphql: async (query, { variables }) => {
    const reply = data => ({ json: async () => ({ data }) });
    if (query.includes("WishlistImportVariants")) return reply({ nodes: variables.ids.filter(id => !id.endsWith("/999")).map(id => ({ id, title: "M", price: "20.00", inventoryQuantity: 2, inventoryPolicy: "DENY", inventoryItem: { tracked: true }, image: null, selectedOptions: [], product: { id: "gid://shopify/Product/10", title: "Dress", handle: "dress", tags: [], featuredImage: null } })) });
    if (variables.query) return reply({ customers: { nodes: [{ id: "gid://shopify/Customer/2", defaultEmailAddress: { emailAddress: "found@example.test" } }] } });
    return reply({ nodes: variables.ids.map(id => id.endsWith("/1") ? { id } : null) });
  } };
  const transfer = await load("app/utils/customer-transfer.server.js", {}, { TextEncoder });
  const text = ["Row type,Customer ID,Email,Variant ID,Product ID,Date",
    "Saved item,1,,100,10,2026-12-01T00:00:00Z", "Saved item,1,,101,10,", "Saved item,1,,100,10,", "Saved item,,found@example.test,100,,2099-01-01T00:00:00Z",
    "Saved item,,missing@example.test,100,,", "Saved item,3,,100,,", "Saved item,1,,999,,", "Saved item,1,,100,77,"].join("\n");
  const result = await transfer.importCustomerWishlists({ db, admin, shop: SHOP, text, now: NOW });
  assert.equal(result.imported, 2); assert.equal(result.alreadySaved, 1); assert.equal(result.customers, 2);
  assert.deepEqual(plain(result.skipped.map(row => [row.line, row.reason])), [[4, "Duplicate of an earlier row"], [6, "Customer not found in this store (by customer ID or email)"], [7, "Customer not found in this store (by customer ID or email)"],
    [8, "Product variant not found in this store"], [9, "Product variant not found in this store"]]);
  assert.deepEqual(plain(created), [{ shop: SHOP, customerId: "2" }], "new wishlists use the raw customer ID");
  assert.ok(items.every(row => row.status === "imported"));
  assert.equal(items.find(row => row.wishlistId === "w1" && row.variantId === "100").createdAt.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(items.find(row => row.wishlistId === "w-2").createdAt.toISOString(), NOW.toISOString(), "future dates are capped at the import time");
  await assert.rejects(transfer.importCustomerWishlists({ db, admin, shop: SHOP, text: "x".repeat(2_000_001), now: NOW }), response => response.status === 400);
});

test("export lists each customer with wishlist-only totals, saved items and wishlist purchases", async () => {
  const db = {
    wishlist: { findMany: async query => {
      assert.equal(query.where.shop, SHOP);
      if (query.select) return [{ id: "w1", customerId: "1", items: [{ productId: "10", variantId: "100", lastPrice: "20.00", createdAt: NOW }] }];
      return [{ id: "w1", customerId: "1", items: [{ productId: "10", variantId: "100", createdAt: NOW, variantItem: {} }],
        analytics: [{ variantId: "200", productId: "20", orderId: "9", createdAt: NOW, quantity: 1, currency: "USD", revenue: "15.00", netRevenue: null }] }];
    } },
    analytics: { groupBy: async () => [{ wishlistId: "w1", variantId: "200" }], findMany: async () => [{ wishlistId: "w1", quantity: 1, currency: "USD", revenue: "15.00", netRevenue: null }] },
  };
  const admin = { graphql: async (query, { variables }) => ({ json: async () => ({ data: { nodes: query.includes("WishlistCustomerVariants")
    ? variables.ids.map(id => ({ id, title: "Default Title", price: "21.00", image: null, product: { id: "gid://shopify/Product/1", title: id.endsWith("/200") ? "=Bought" : "Saved", handle: "x", featuredImage: null } }))
    : [{ id: "gid://shopify/Customer/1", firstName: "Ana", lastName: "Test", defaultEmailAddress: { emailAddress: "ana@example.test", marketingState: "SUBSCRIBED" } }] } }) }) };
  const transfer = await load("app/utils/customer-transfer.server.js");
  const rows = plain(await transfer.buildCustomerExport({ db, admin, shop: SHOP }));
  assert.deepEqual(rows[0], plain(transfer.EXPORT_COLUMNS));
  assert.deepEqual(rows.map(row => row[0]), ["Row type", "Customer", "Saved item", "Purchase"]);
  assert.deepEqual(rows[1].slice(1, 10), ["1", "Ana", "Test", "ana@example.test", "Subscribed", 1, 2, 1, "15.00 USD"]);
  assert.deepEqual(rows[3].slice(10), ["20", "200", "=Bought", "", NOW.toISOString(), "15.00", "USD", "9"]);
  const { csv } = await load("app/utils/reports.js");
  assert.match(csv(rows), /'=Bought/, "spreadsheet formulas are neutralized in the CSV");
});
