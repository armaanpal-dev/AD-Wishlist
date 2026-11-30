/* global BigInt */
import { summarizeCohorts, cohortRows } from "./cohorts.js";
export function reportWindow(params, now = new Date()) {
  const raw = params.get("days") || "30";
  if (!/^(7|30|90|365)$/.test(raw)) throw new Response("Choose 7, 30, 90 or 365 days", { status: 400 });
  const asOf = params.get("asOf");
  const end = asOf ? new Date(asOf) : now;
  if (!Number.isFinite(end.getTime()) || end > now || end.getTime() < now.getTime() - 366 * 86400000) throw new Response("Invalid reporting end date.", { status: 400 });
  return { days: Number(raw), from: new Date(end.getTime() - Number(raw) * 86400000), to: end };
}

export function csv(rows) {
  return "\uFEFF" + rows.map(row => row.map(value => {
    const text = String(value ?? "");
    // Prevent spreadsheet formula execution, including whitespace-prefixed formulas.
    const safe = /^[\s]*[=+\-@]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n");
}

function amount(value) {
  const [whole, fraction = ""] = String(value ?? "0").split(".");
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0").slice(0, 6));
}
function decimal(value) { return `${value / 1000000n}.${String(value % 1000000n).padStart(6, "0")}`; }
function rate(n, d) { return d ? Math.round(n / d * 10000) / 100 : 0; }

export function summarizeReports(events, stock, days) {
  const totals = { VIEW: 0, ADD: 0, REMOVE: 0, ADD_TO_CART: 0, PURCHASE: 0 };
  const products = new Map();
  const customers = new Map();
  const optionDemand = new Map();
  let unclassifiedDemand = 0;
  for (const row of stock) {
    const options = Array.isArray(row.options) ? row.options.filter(option => typeof option.name === "string" && typeof option.value === "string" && !(option.name === "Title" && option.value === "Default Title")) : [];
    if (!options.length) unclassifiedDemand += row.count;
    const distinct = new Set();
    for (const option of options) {
      const key = JSON.stringify([option.name, option.value]);
      if (distinct.has(key)) continue;
      distinct.add(key);
      const demand = optionDemand.get(key) || { option: option.name, value: option.value, saved: 0, outOfStock: 0, variants: new Set() };
      demand.saved += row.count; if (row.inventory !== null && row.inventory <= 0) demand.outOfStock += row.count; demand.variants.add(row.variantId);
      optionDemand.set(key, demand);
    }
  }
  for (const event of events) {
    const count = event._count._all;
    if (Object.hasOwn(totals, event.eventType)) totals[event.eventType] += count;
    const key = event.variantId;
    const product = products.get(key) || { productId: event.productId, variantId: key, views: 0, adds: 0, carts: 0, purchases: 0, unreconciled: 0, revenue: new Map(), netRevenue: new Map(), refunds: new Map() };
    const field = { VIEW: "views", ADD: "adds", ADD_TO_CART: "carts", PURCHASE: "purchases" }[event.eventType];
    if (field) product[field] += count;
    const unknown = event.eventType === "PURCHASE" ? count - (event.currency ? event._count.netRevenue || 0 : 0) : 0;
    product.unreconciled += unknown;
    if (event.eventType === "PURCHASE" && event.currency && event._sum.revenue != null) product.revenue.set(event.currency, (product.revenue.get(event.currency) || 0n) + amount(event._sum.revenue));
    for (const [source, target] of [["netRevenue", "netRevenue"], ["refundedRevenue", "refunds"]]) if (event.eventType === "PURCHASE" && event.currency && event._sum[source] != null) product[target].set(event.currency, (product[target].get(event.currency) || 0n) + amount(event._sum[source]));
    products.set(key, product);
    if (event.wishlistId) {
      const customer = customers.get(event.wishlistId) || { wishlistId: event.wishlistId, adds: 0, purchases: 0, carts: 0, unreconciled: 0, revenue: new Map(), netRevenue: new Map(), refunds: new Map() };
      customer.unreconciled += unknown;
      if (field && field !== "views") customer[field] += count;
      if (event.eventType === "PURCHASE" && event.currency && event._sum.revenue != null) customer.revenue.set(event.currency, (customer.revenue.get(event.currency) || 0n) + amount(event._sum.revenue));
      for (const [source, target] of [["netRevenue", "netRevenue"], ["refundedRevenue", "refunds"]]) if (event.eventType === "PURCHASE" && event.currency && event._sum[source] != null) customer[target].set(event.currency, (customer[target].get(event.currency) || 0n) + amount(event._sum[source]));
      customers.set(event.wishlistId, customer);
    }
  }
  const serialize = row => {
    const totals = key => [...row[key]].sort(([a], [b]) => a.localeCompare(b)).map(([currency, value]) => ({ currency, amount: decimal(value) }));
    return { ...row, conversion: rate(row.purchases, row.adds), revenue: totals("revenue"), netRevenue: totals("netRevenue"), refunds: totals("refunds") };
  };
  return {
    totals,
    optionDemand: [...optionDemand.values()].map(row => ({ ...row, variants: row.variants.size })).sort((a, b) => a.option.localeCompare(b.option) || b.saved - a.saved || a.value.localeCompare(b.value)),
    unclassifiedDemand,
    funnel: { viewToSave: rate(totals.ADD, totals.VIEW), saveToCart: rate(totals.ADD_TO_CART, totals.ADD), saveToPurchase: rate(totals.PURCHASE, totals.ADD) },
    products: [...products.values()].map(serialize).sort((a, b) => b.adds - a.adds || a.variantId.localeCompare(b.variantId)),
    customers: [...customers.values()].map(serialize).map(row => ({ ...row, segment: row.purchases ? "Purchaser" : row.carts ? "High intent" : row.adds >= 3 ? "Multiple saved products" : "Wishlist without purchase" })).sort((a, b) => b.adds - a.adds || a.wishlistId.localeCompare(b.wishlistId)),
    inventory: stock.map(row => ({ variantId: row.variantId, productId: row.productId, title: row.title, demand: row.count, inventory: row.inventory, outOfStock: row.inventory !== null && row.inventory <= 0, dailySaveRate: Math.round((products.get(row.variantId)?.adds || 0) / days * 100) / 100, savedCoverageGap: Number.isFinite(row.inventory) ? Math.max(0, row.count - Math.max(0, row.inventory)) : null, restockReview: !Number.isFinite(row.inventory) ? "Check inventory" : row.count > 0 && row.inventory <= 0 ? "Review restocking" : row.count > row.inventory ? "Review saved demand" : "Monitor" })),
  };
}

export async function loadReports(db, shop, window) {
  const where = { shop, createdAt: { gte: window.from, lte: window.to } };
  const [events, stockGroups, snapshots, cohortEvents] = await Promise.all([
    db.analytics.groupBy({ by: ["eventType", "productId", "variantId", "wishlistId", "currency"], where, _count: { _all: true, netRevenue: true }, _sum: { revenue: true, netRevenue: true, refundedRevenue: true } }),
    db.wishlistItem.groupBy({ by: ["productId", "variantId"], where: { wishlist: { shop } }, _count: { _all: true } }),
    db.wishlistItem.findMany({ where: { wishlist: { shop } }, distinct: ["variantId"], orderBy: { createdAt: "desc" }, select: { variantId: true, variantItem: true, lastInventoryCount: true } }),
    db.analytics.findMany({ where, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 20001, select: { wishlistId: true, variantId: true, eventType: true, createdAt: true, netRevenue: true } }),
  ]);
  // Aggregate inventory across holders rather than loading every customer's saved item.
  const snapshotByVariant = new Map(snapshots.map(row => [row.variantId, row]));
  const stock = stockGroups.map(row => {
    const item = snapshotByVariant.get(row.variantId);
    return { ...row, count: row._count._all, title: item?.variantItem?.product_title || row.productId, inventory: item?.lastInventoryCount ?? null, options: item?.variantItem?.options || [] };
  });
  return { ...summarizeReports(events, stock, window.days), days: window.days, asOf: window.to.toISOString(), cohorts: summarizeCohorts(cohortEvents.slice(0, 20000), window, cohortEvents.length > 20000) };
}

export function reportRows(report, type) {
  if (type === "cohorts") return cohortRows(report.cohorts);
  const currencies = row => [...new Set([...(row.revenue || []), ...(row.netRevenue || []), ...(row.refunds || [])].map(total => total.currency))];
  const totals = row => (currencies(row).length ? currencies(row) : [""]).map(currency => [currency, row.revenue?.find(total => total.currency === currency)?.amount ?? "", row.netRevenue?.find(total => total.currency === currency)?.amount ?? "", row.refunds?.find(total => total.currency === currency)?.amount ?? ""]);
  if (type === "products") return [["Product ID", "Variant ID", "Views", "Wishlist adds", "Cart events", "Purchase events", "Purchase/add %", "Currency", "Captured order value", "Paid value after refunds", "Recorded item refunds", "Unreconciled purchase events"], ...report.products.flatMap(row => totals(row).map(total => [row.productId, row.variantId, row.views, row.adds, row.carts, row.purchases, row.conversion, ...total, row.unreconciled]))];
  if (type === "customers") return [["Wishlist ID", "Adds", "Cart events", "Purchase events", "Segment", "Currency", "Captured order value", "Paid value after refunds", "Recorded item refunds", "Unreconciled purchase events"], ...report.customers.flatMap(row => totals(row).map(total => [row.wishlistId, row.adds, row.carts, row.purchases, row.segment, ...total, row.unreconciled]))];
  if (type === "inventory") return [["Product ID", "Variant ID", "Title", "Current saved demand", "Last known inventory", "Out of stock", "Daily wishlist adds", "Saved-demand coverage gap", "Restock review"], ...report.inventory.map(row => [row.productId, row.variantId, row.title, row.demand, row.inventory, row.outOfStock, row.dailySaveRate, row.savedCoverageGap, row.restockReview])];
  if (type === "options") return [["Option", "Value", "Current saved demand", "Out-of-stock saved demand", "Variants"], ...(report.optionDemand || []).map(row => [row.option, row.value, row.saved, row.outOfStock, row.variants])];
  if (type === "collections") return [["Collection ID", "Collection", "Products with activity", "Views", "Wishlist adds", "Cart events", "Purchase events", "Purchase/add %", "Currency", "Captured order value", "Paid value after refunds", "Recorded item refunds", "Unreconciled purchase events"], ...(report.collections || []).flatMap(row => totals(row).map(total => [row.collectionId, row.title, row.products, row.views, row.adds, row.carts, row.purchases, row.conversion, ...total, row.unreconciled]))];
  if (type === "campaigns") return [["Campaign", "Source label", "Visits", "Purchase events", "Currency", "Captured order value", "Paid value after refunds", "Recorded item refunds", "Unreconciled purchase events"], ...(report.campaigns || []).flatMap(row => totals(row).map(total => [row.name, row.provider, row.visits, row.purchases, ...total, row.unreconciled]))];
  throw new Response("Unknown report", { status: 400 });
}
