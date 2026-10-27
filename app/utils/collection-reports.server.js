/* global BigInt */
import { decimal } from "./revenue.server.js";
function aggregateMoney(value) {
  const text = String(value);
  if (!/^\d+(\.\d{1,6})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"));
}

// Membership is current Shopify data, never reconstructed historical membership.
export async function collectionMembership(admin, productIds) {
  const ids = [...new Set(productIds.map(String))].sort();
  const membership = new Map(); let incomplete = ids.length > 200, followups = 0;
  for (let offset = 0; offset < Math.min(ids.length, 200); offset += 10) {
    const batch = ids.slice(offset, Math.min(offset + 10, 200));
    try {
      const response = await admin.graphql(`query ReportCollections($ids: [ID!]!) { nodes(ids: $ids) { ... on Product { id collections(first: 50) { nodes { id title } pageInfo { hasNextPage endCursor } } } } }`, { variables: { ids: batch.map(id => `gid://shopify/Product/${id}`) } });
      const json = await response.json();
      if (json.errors || !Array.isArray(json.data?.nodes) || json.data.nodes.length !== batch.length) throw new Error("Incomplete collection response");
      for (let index = 0; index < batch.length; index++) {
        const node = json.data.nodes[index];
        if (!node) { membership.set(batch[index], [{ id: "unavailable", title: "Deleted or unavailable product" }]); continue; }
        if (node.id !== `gid://shopify/Product/${batch[index]}` || !Array.isArray(node.collections?.nodes)) throw new Error("Mismatched product");
        const collections = [...node.collections.nodes]; let page = node.collections.pageInfo, pages = 1;
        while (page?.hasNextPage) {
          if (!page.endCursor || pages >= 5 || followups >= 20) { incomplete = true; break; }
          followups++; pages++;
          const next = await admin.graphql(`query MoreReportCollections($id: ID!, $after: String!) { product(id: $id) { id collections(first: 50, after: $after) { nodes { id title } pageInfo { hasNextPage endCursor } } } }`, { variables: { id: node.id, after: page.endCursor } });
          const data = await next.json(); const more = data.data?.product;
          if (data.errors || more?.id !== node.id || !Array.isArray(more.collections?.nodes) || more.collections.pageInfo?.endCursor === page.endCursor) throw new Error("Incomplete collection page");
          collections.push(...more.collections.nodes); page = more.collections.pageInfo;
        }
        if (!page || collections.some(row => !/^gid:\/\/shopify\/Collection\/\d+$/.test(row.id) || typeof row.title !== "string")) throw new Error("Invalid collection data");
        membership.set(batch[index], collections.length ? [...new Map(collections.map(row => [row.id, row])).values()] : [{ id: "uncollected", title: "No current collection" }]);
      }
    } catch { incomplete = true; }
  }
  return { membership, incomplete, productsRequested: ids.length, productsMapped: membership.size };
}

export function summarizeCollections(products, membership) {
  const groups = new Map();
  for (const product of products) for (const collection of membership.get(product.productId) || []) {
    let row = groups.get(collection.id);
    if (!row) { row = { collectionId: collection.id, title: collection.title, products: new Set(), views: 0, adds: 0, carts: 0, purchases: 0, unreconciled: 0, revenue: new Map(), netRevenue: new Map(), refunds: new Map() }; groups.set(collection.id, row); }
    row.products.add(product.productId);
    for (const key of ["views", "adds", "carts", "purchases", "unreconciled"]) row[key] += product[key] || 0;
    for (const key of ["revenue", "netRevenue", "refunds"]) for (const total of product[key] || []) {
      const value = aggregateMoney(total.amount); if (value !== null) row[key].set(total.currency, (row[key].get(total.currency) || 0n) + value);
    }
  }
  return [...groups.values()].map(row => ({ ...row, products: row.products.size, conversion: row.adds ? Math.round(row.purchases / row.adds * 10000) / 100 : 0, ...Object.fromEntries(["revenue", "netRevenue", "refunds"].map(key => [key, [...row[key]].sort(([a], [b]) => a.localeCompare(b)).map(([currency, value]) => ({ currency, amount: decimal(value) }))])) })).sort((a, b) => b.adds - a.adds || a.collectionId.localeCompare(b.collectionId));
}
