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
  assert.deepEqual([...lists.resolveMembers(list, stats, NOW)].sort(), ["1", "2"], "99 has no wishlist activity, so it is never a member");
  assert.deepEqual([...lists.resolveMembers({ ...list, useRules: false }, stats, NOW)], ["2"]);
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
  assert.deepEqual(plain(parsed.map(row => [row.line, row.customerId, row.email, row.variantId])), [[3, "1", "", "100"], [5, "", "shopper@example.test", "101"]]);
  assert.deepEqual(plain(skipped), [{ line: 6, reason: "Missing customer ID or valid email" }, { line: 7, reason: "Missing or invalid Variant ID" }]);
  assert.throws(() => transfer.importRows([["Name", "Email"]]), response => response.status === 400);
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
  assert.deepEqual(plain(result.skipped.map(row => [row.line, row.reason])), [[4, "Duplicate of an earlier row"], [6, "Customer not found in this store"], [7, "Customer not found in this store"],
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
