import assert from "node:assert/strict";
import test from "node:test";
import { collectionMembership, summarizeCollections } from "../app/utils/collection-reports.server.js";
import { reportRows } from "../app/utils/reports.js";
const collection = { id: "gid://shopify/Collection/10", title: "=Summer" };
const page = (nodes, hasNextPage = false, endCursor = "next") => ({ nodes, pageInfo: { hasNextPage, endCursor } });
test("collection mapping paginates memberships and distinguishes deleted/uncollected products", async () => {
  const calls = []; const admin = { graphql: async (query, { variables }) => {
    calls.push({ query, variables });
    return { json: async () => query.includes("MoreReportCollections") ? { data: { product: { id: variables.id, collections: page([collection, { id: "gid://shopify/Collection/20", title: "Party" }], false, "final") } } } : { data: { nodes: [
      { id: "gid://shopify/Product/1", collections: page([collection], true) }, null,
      { id: "gid://shopify/Product/3", collections: page([]) },
    ] } } };
  } };
  const result = await collectionMembership(admin, ["1", "2", "3", "1"]);
  assert.equal(result.incomplete, false); assert.equal(result.productsMapped, 3); assert.equal(calls.length, 2);
  assert.equal(result.membership.get("1").length, 2); assert.equal(result.membership.get("2")[0].id, "unavailable"); assert.equal(result.membership.get("3")[0].id, "uncollected");
});
test("collection errors, missing cursors and sample limits are explicitly incomplete", async () => {
  const failed = await collectionMembership({ graphql: async () => { throw new Error("Throttled"); } }, ["1"]);
  assert.equal(failed.incomplete, true); assert.equal(failed.productsMapped, 0);
  const limited = await collectionMembership({ graphql: async (_query, { variables }) => ({ json: async () => ({ data: { nodes: variables.ids.map(id => ({ id, collections: page([collection], true, null) })) } }) }) }, Array.from({ length: 201 }, (_, i) => String(i + 1)));
  assert.equal(limited.incomplete, true); assert.equal(limited.productsMapped, 200);
});
test("collection rollups preserve large exact amounts, currencies and overlapping membership", () => {
  const products = [{ productId: "1", views: 10, adds: 2, purchases: 1, unreconciled: 1, revenue: [{ currency: "USD", amount: "100000000000000.100001" }], netRevenue: [{ currency: "EUR", amount: "0.200002" }], refunds: [] }, { productId: "1", adds: 1, purchases: 1, revenue: [{ currency: "USD", amount: "0.200002" }], netRevenue: [], refunds: [] }];
  const mapping = new Map([["1", [collection, { id: "20", title: "Party" }]]]);
  const rows = summarizeCollections(products, mapping);
  assert.equal(rows.length, 2); assert.equal(rows[0].products, 1); assert.equal(rows[0].adds, 3); assert.equal(rows[0].conversion, 66.67);
  assert.equal(rows[0].revenue[0].amount, "100000000000000.300003"); assert.equal(rows[0].netRevenue[0].currency, "EUR");
  assert.equal(reportRows({ collections: rows }, "collections").length, 5);
});
