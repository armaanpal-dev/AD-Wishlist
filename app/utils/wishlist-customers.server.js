import { GET_CUSTOMERS_BY_IDS, SEARCH_CUSTOMERS } from "../graphQl/query.js";
import { customerStats, emptyStats, purchaseValue, rawCustomerId } from "./customer-insights.server.js";

const rawVariantId = value => String(value || "").replace(/^gid:\/\/shopify\/ProductVariant\//, "");
export const PAGE_SIZE = 10;

const VARIANT_DETAILS = `#graphql
  query WishlistCustomerVariants($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant { id title price image { url } product { id title handle featuredImage { url } } }
    }
  }`;

// Current Shopify details for variants. Missing entries mean deleted or unavailable.
export async function variantDetails(admin, variantIds) {
  const ids = [...new Set(variantIds.map(rawVariantId))].filter(id => /^\d+$/.test(id));
  const details = new Map();
  for (let start = 0; start < ids.length; start += 100) {
    try {
      const response = await admin.graphql(VARIANT_DETAILS, { variables: { ids: ids.slice(start, start + 100).map(id => `gid://shopify/ProductVariant/${id}`) } });
      const json = await response.json();
      for (const node of json.data?.nodes || []) {
        if (!node?.id) continue;
        details.set(rawVariantId(node.id), {
          // Single-variant products are named "Default Title" in Shopify; show no variant for them.
          productTitle: node.product?.title || "", variantTitle: node.title === "Default Title" ? "" : node.title || "", price: node.price ?? null,
          imageUrl: node.image?.url || node.product?.featuredImage?.url || "", handle: node.product?.handle || "",
        });
      }
    } catch { /* Shown as unavailable instead of inventing product details. */ }
  }
  return details;
}

function customerRow(node, stats) {
  const name = `${node.firstName || ""} ${node.lastName || ""}`.trim() || "Unnamed customer";
  const email = node.defaultEmailAddress?.emailAddress || "";
  return {
    id: rawCustomerId(node.id), name, email,
    marketing: node.defaultEmailAddress?.marketingState || (email ? "UNKNOWN" : "NO_EMAIL"),
    savedNow: stats.savedNow, everSaved: stats.everSaved, boughtItems: stats.boughtItems, purchaseEvents: stats.purchaseEvents,
    bought: stats.bought, savedValue: stats.savedValue, lastSavedAt: stats.lastSavedAt?.toISOString?.() || null,
    items: [], purchases: [],
  };
}

// Begin with this store's wishlist owners, never the general customer directory. The
// "points" view begins with this store's loyalty members instead; they may have no wishlist.
// Shopify nodes also verifies that a customer still exists in the current store.
// "only" narrows by wishlist activity, "subscribed" by email consent; "details: false" skips
// saved items and purchases for pages that only need names.
export async function wishlistCustomers({ db, admin, shop, search = "", page = 1, pageSize = PAGE_SIZE, stats: knownStats, loyalty = null, view = "wishlist", only = null, subscribed = false, details = true }) {
  const owners = knownStats || await customerStats(db, shop);
  const byPoints = view === "points";
  const pointsOf = id => loyalty?.get(id)?.points || 0;
  const stats = byPoints ? new Map([...(loyalty?.keys() || [])].filter(id => pointsOf(id) > 0).map(id => [id, owners.get(id) || emptyStats(id)])) : owners;
  const countSearch = /^\d+$/.test(search);
  const allowed = id => stats.has(id) && (!only || only(stats.get(id)));
  const ids = [...stats.keys()].filter(id => allowed(id) && (!countSearch ||
    (byPoints ? [pointsOf(id)] : [stats.get(id).savedNow, stats.get(id).everSaved, stats.get(id).boughtItems]).includes(Number(search)))
  ).sort((a, b) => (byPoints ? pointsOf(b) - pointsOf(a) : 0) || stats.get(b).savedNow - stats.get(a).savedNow || stats.get(b).everSaved - stats.get(a).everSaved || a.localeCompare(b));
  const offset = (page - 1) * pageSize;
  const found = [];
  const foundIds = new Set();
  const needle = search.toLocaleLowerCase();
  const addCustomer = node => {
    const id = rawCustomerId(node?.id);
    if (!allowed(id) || foundIds.has(id)) return;
    // null: points could not be read, which must not look like zero points.
    const row = { ...customerRow(node, stats.get(id)), hasWishlist: owners.has(id), loyalty: loyalty ? loyalty.get(id) || { points: 0, pending: 0 } : null };
    if (search && !countSearch && !`${row.name} ${row.email}`.toLocaleLowerCase().includes(needle)) return;
    if (subscribed && row.marketing !== "SUBSCRIBED") return;
    foundIds.add(id);
    found.push(row);
  };
  if (search && !countSearch && ids.length) {
    // Let Shopify narrow contact searches; never render a match without a shop-owned
    // wishlist. Quote the literal phrase so search operators cannot broaden it.
    let after = null;
    const seenCursors = new Set();
    while (found.length <= offset + pageSize) {
      const response = await admin.graphql(SEARCH_CUSTOMERS, { variables: { first: 100, after, query: JSON.stringify(search) } });
      const json = await response.json();
      const connection = json.data?.customers;
      if (json.errors?.length || !Array.isArray(connection?.edges) || !connection.pageInfo) throw new Error("Customer search unavailable");
      for (const edge of connection.edges) if (edge.node) addCustomer(edge.node);
      if (!connection.pageInfo.hasNextPage) break;
      const next = connection.pageInfo.endCursor;
      if (!next || seenCursors.has(next)) throw new Error("Customer search unavailable");
      seenCursors.add(next);
      after = next;
    }
  } else for (let start = 0; start < ids.length && found.length <= offset + pageSize; start += 100) {
    const batch = ids.slice(start, start + 100);
    const response = await admin.graphql(GET_CUSTOMERS_BY_IDS, { variables: { ids: batch.map(id => `gid://shopify/Customer/${id}`) } });
    const json = await response.json();
    if (json.errors?.length || !Array.isArray(json.data?.nodes)) throw new Error("Customer lookup unavailable");
    const nodes = new Map(json.data.nodes.filter(node => node?.id).map(node => [rawCustomerId(node.id), node]));
    for (const id of batch) if (nodes.get(id)) addCustomer(nodes.get(id));
  }
  const customers = found.slice(offset, offset + pageSize);
  if (details && customers.length) await attachCustomerItems({ db, admin, shop, customers });
  return { customers, pageInfo: {
    hasPreviousPage: page > 1, hasNextPage: found.length > offset + pageSize,
    startCursor: String(Math.max(1, page - 1)), endCursor: String(page + 1),
  } };
}

// Saved items and wishlist purchases for the shown customers. Purchases get their
// product details from Shopify by variant, so they still show after the item has
// been removed from the wishlist or the wishlist was cleared.
export async function attachCustomerItems({ db, admin, shop, customers }) {
  const customerIds = customers.flatMap(customer => [customer.id, `gid://shopify/Customer/${customer.id}`]);
  const details = await db.wishlist.findMany({
    where: { shop, customerId: { in: customerIds } },
    include: { items: true, analytics: { where: { shop, eventType: "PURCHASE" }, orderBy: { createdAt: "desc" } } },
  });
  const byId = new Map(customers.map(customer => [customer.id, customer]));
  for (const wishlist of details) {
    const customer = byId.get(rawCustomerId(wishlist.customerId));
    if (!customer) continue;
    for (const item of wishlist.items) customer.items.push({
      variantId: rawVariantId(item.variantId), productId: item.productId, savedAt: item.createdAt, lastPrice: item.lastPrice ?? null, variantItem: item.variantItem || {},
    });
    for (const event of wishlist.analytics) customer.purchases.push({
      variantId: rawVariantId(event.variantId), productId: event.productId, orderId: event.orderId || null, purchasedAt: event.createdAt,
      quantity: event.quantity ?? null, currency: event.currency || null, paid: purchaseValue(event) == null ? null : String(purchaseValue(event)),
      refunded: event.refundedRevenue != null && Number(event.refundedRevenue) > 0 ? String(event.refundedRevenue) : null, financialStatus: event.financialStatus || null,
    });
  }
  const shopify = await variantDetails(admin, customers.flatMap(customer => [...customer.items, ...customer.purchases].map(item => item.variantId)));
  for (const customer of customers) {
    customer.items = customer.items.map(item => {
      const live = shopify.get(item.variantId), saved = typeof item.variantItem === "object" && item.variantItem ? item.variantItem : {};
      return { variantId: item.variantId, productId: item.productId, savedAt: item.savedAt,
        productTitle: live?.productTitle || saved.product_title || saved.title || "Product no longer available",
        variantTitle: live?.variantTitle || saved.variant_title || "", imageUrl: live?.imageUrl || saved.product_image || saved.featured_image || saved.image || "",
        currentPrice: live?.price ?? null, available: Boolean(live) };
    });
    customer.purchases = customer.purchases.map(item => {
      const live = shopify.get(item.variantId), saved = customer.items.find(entry => entry.variantId === item.variantId);
      return { ...item, productTitle: live?.productTitle || saved?.productTitle || "Product no longer available", variantTitle: live?.variantTitle || saved?.variantTitle || "",
        imageUrl: live?.imageUrl || saved?.imageUrl || "", available: Boolean(live) };
    });
  }
  return customers;
}
