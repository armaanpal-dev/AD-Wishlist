/* global BigInt */
import { decimal } from "./revenue.server.js";

function scaled(value) {
  const text = String(value ?? "");
  if (!/^\d{1,40}(\.\d{1,6})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"));
}
const customerId = value => /^(?:gid:\/\/shopify\/Customer\/)?([1-9]\d{0,31})$/.exec(String(value || ""))?.[1] || null;

export function summarizeCustomerValue(owners, nodes, attributed) {
  const groups = new Map();
  for (const owner of owners) {
    const id = customerId(owner.customerId), key = id || `unavailable:${owner.id}`;
    const row = groups.get(key) || { customerId: id || "Unavailable", wishlistIds: [], saved: 0, paid: new Map(), unpriced: 0 };
    row.wishlistIds.push(owner.id); row.saved += owner._count.items; groups.set(key, row);
  }
  const nodesById = new Map(nodes.filter(Boolean).map(node => [customerId(node.id), node]));
  const spendTotals = new Map(); let available = 0, purchasers = 0, repeat = 0;
  const rows = [...groups.values()].map(row => {
    for (const event of attributed.filter(event => row.wishlistIds.includes(event.wishlistId))) {
      row.unpriced += event._count._all - (event.currency ? event._count.netRevenue : 0);
      const value = scaled(event._sum.netRevenue);
      if (event.currency && value !== null) row.paid.set(event.currency, (row.paid.get(event.currency) || 0n) + value);
    }
    const node = nodesById.get(row.customerId), spend = scaled(node?.amountSpent?.amount);
    const ordersText = String(node?.numberOfOrders ?? ""), currency = node?.amountSpent?.currencyCode;
    const count = /^\d{1,20}$/.test(ordersText) ? BigInt(ordersText) : null;
    const known = spend !== null && /^[A-Z]{3}$/.test(currency || "") && count !== null && count <= 18446744073709551615n && !(count === 0n && spend > 0n);
    let orders = null, average = null;
    if (known) {
      orders = count; available++;
      if (orders > 0n) { purchasers++; average = decimal((spend + orders / 2n) / orders); }
      if (orders > 1n) repeat++;
      spendTotals.set(currency, (spendTotals.get(currency) || 0n) + spend);
    }
    return { customerId: row.customerId, wishlistIds: row.wishlistIds, saved: row.saved, available: known, currency: known ? currency : null, lifetimeSpend: known ? decimal(spend) : null, lifetimeOrders: known ? orders.toString() : null, meanSpendPerOrder: average, attributedPaid: [...row.paid].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amount]) => ({ currency, amount: decimal(amount) })), unreconciled: row.unpriced };
  });
  return { rows, available, unavailable: rows.length - available, purchasers, repeatPurchasers: repeat, repeatPurchaserShare: purchasers ? Math.round(repeat / purchasers * 10000) / 100 : null, spendTotals: [...spendTotals].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amount]) => ({ currency, amount: decimal(amount) })) };
}

export async function loadCustomerValue(db, admin, shop, params) {
  const after = params.get("after") || "";
  if (after && !/^[\w-]{1,128}$/.test(after)) throw new Response("Invalid page", { status: 400 });
  if (after && !await db.wishlist.findFirst({ where: { shop, id: after, customerId: { not: null } }, select: { id: true } })) throw new Response("Page cursor not found", { status: 404 });
  const owners = await db.wishlist.findMany({ where: { shop, customerId: { not: null }, ...(after ? { id: { gt: after } } : {}) }, orderBy: { id: "asc" }, take: 51, select: { id: true, customerId: true, _count: { select: { items: true } } } });
  const page = owners.slice(0, 50), ids = [...new Set(page.map(row => customerId(row.customerId)).filter(Boolean))];
  let nodes = [], incomplete = false;
  if (ids.length) try {
    const response = await admin.graphql(`query WishlistCustomerValues($ids: [ID!]!) { nodes(ids: $ids) { ... on Customer { id amountSpent { amount currencyCode } numberOfOrders } } }`, { variables: { ids: ids.map(id => `gid://shopify/Customer/${id}`) } });
    const json = await response.json();
    if (json.errors || !Array.isArray(json.data?.nodes) || json.data.nodes.length !== ids.length || json.data.nodes.some((node, i) => node && node.id !== `gid://shopify/Customer/${ids[i]}`)) throw new Error("Incomplete customer values");
    nodes = json.data.nodes;
  } catch { incomplete = true; }
  const attributed = page.length ? await db.analytics.groupBy({ by: ["wishlistId", "currency"], where: { shop, wishlistId: { in: page.map(row => row.id) }, eventType: "PURCHASE" }, _count: { _all: true, netRevenue: true }, _sum: { netRevenue: true } }) : [];
  return { ...summarizeCustomerValue(page, nodes, attributed), incomplete, after, hasNext: owners.length > 50, next: owners.length > 50 ? page.at(-1).id : null };
}

export function customerValueRows(report) {
  return [["Shopify customer ID", "Wishlist IDs", "Saved variants", "Shopify value available", "Currency", "Lifetime Shopify spend", "Lifetime Shopify orders", "Mean spend per order", "Observed wishlist paid values", "Unreconciled purchase events"], ...report.rows.map(row => [row.customerId, row.wishlistIds.join("; "), row.saved, row.available, row.currency || "", row.lifetimeSpend ?? "", row.lifetimeOrders ?? "", row.meanSpendPerOrder ?? "", row.attributedPaid.map(total => `${total.currency} ${total.amount}`).join("; "), row.unreconciled])];
}
