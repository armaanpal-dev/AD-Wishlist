import { GET_CUSTOMERS_BY_IDS, SEARCH_CUSTOMERS } from "../graphQl/query.js";

const rawId = value => String(value || "").replace(/^gid:\/\/shopify\/(Customer|ProductVariant)\//, "");

// Begin with this store's wishlist owners, never the general customer directory.
// Shopify nodes also verifies that a customer still exists in the current store.
export async function wishlistCustomers({ db, admin, shop, search = "", page = 1 }) {
  const where = { shop, customerId: { not: null }, OR: [
    { items: { some: {} } }, { analytics: { some: { shop, eventType: { in: ["ADD", "PURCHASE"] } } } },
  ] };
  const owners = await db.wishlist.findMany({ where, select: {
    customerId: true,
    _count: { select: { items: true, analytics: { where: { shop, eventType: "PURCHASE" } } } },
  } });
  const stats = new Map();
  for (const owner of owners) {
    const id = rawId(owner.customerId);
    if (!/^\d+$/.test(id)) continue;
    const value = stats.get(id) || { wishlistCount: 0, purchased: 0 };
    value.wishlistCount += owner._count.items;
    value.purchased += owner._count.analytics;
    stats.set(id, value);
  }
  const totals = [...stats.values()].reduce((sum, value) => ({
    totalWishlists: sum.totalWishlists + value.wishlistCount,
    purchasedFromWishlist: sum.purchasedFromWishlist + value.purchased,
  }), { totalWishlists: 0, purchasedFromWishlist: 0 });
  const countSearch = /^\d+$/.test(search);
  const ids = [...stats.keys()].filter(id => !countSearch ||
    stats.get(id).wishlistCount === Number(search) || stats.get(id).purchased === Number(search)
  ).sort((a, b) => stats.get(b).wishlistCount - stats.get(a).wishlistCount || a.localeCompare(b));
  const offset = (page - 1) * 10;
  const found = [];
  const foundIds = new Set();
  const needle = search.toLocaleLowerCase();
  const addCustomer = node => {
    const id = rawId(node?.id);
    if (!stats.has(id) || foundIds.has(id)) return;
    const name = `${node.firstName || ""} ${node.lastName || ""}`.trim() || "Unnamed customer";
    const email = node.defaultEmailAddress?.emailAddress || "No email";
    if (search && !countSearch && !`${name} ${email}`.toLocaleLowerCase().includes(needle)) return;
    foundIds.add(id);
    found.push({ id, name, email, ...stats.get(id), items: [], purchases: [] });
  };
  if (search && !countSearch && ids.length) {
    // Let Shopify narrow contact searches; never render a match without a shop-owned
    // wishlist. Quote the literal phrase so search operators cannot broaden it.
    let after = null;
    const seenCursors = new Set();
    while (found.length <= offset + 10) {
      const response = await admin.graphql(SEARCH_CUSTOMERS, {
        variables: { first: 100, after, query: JSON.stringify(search) },
      });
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
  } else for (let start = 0; start < ids.length && found.length <= offset + 10; start += 100) {
    const batch = ids.slice(start, start + 100);
    const response = await admin.graphql(GET_CUSTOMERS_BY_IDS, {
      variables: { ids: batch.map(id => `gid://shopify/Customer/${id}`) },
    });
    const json = await response.json();
    if (json.errors?.length || !Array.isArray(json.data?.nodes)) throw new Error("Customer lookup unavailable");
    const nodes = new Map(json.data.nodes.filter(node => node?.id).map(node => [rawId(node.id), node]));
    for (const id of batch) {
      const node = nodes.get(id);
      if (!node) continue;
      addCustomer(node);
    }
  }
  const customers = found.slice(offset, offset + 10);
  if (customers.length) {
    const customerIds = customers.flatMap(customer => [customer.id, `gid://shopify/Customer/${customer.id}`]);
    const details = await db.wishlist.findMany({
      where: { shop, customerId: { in: customerIds } },
      include: { items: true, analytics: { where: { shop, eventType: "PURCHASE" } } },
    });
    const byId = new Map(customers.map(customer => [customer.id, customer]));
    for (const wishlist of details) {
      const customer = byId.get(rawId(wishlist.customerId));
      if (!customer) continue;
      customer.items.push(...wishlist.items);
      customer.purchases.push(...wishlist.analytics.map(event => ({ ...event,
        variantItem: wishlist.items.find(item => item.variantId === event.variantId)?.variantItem || null,
      })));
    }
    const variantIds = [...new Set(customers.flatMap(customer => customer.items.map(item => rawId(item.variantId))))].filter(id => /^\d+$/.test(id));
    const prices = new Map();
    for (let start = 0; start < variantIds.length; start += 100) {
      try {
        const response = await admin.graphql(`query WishlistCustomerPrices($ids: [ID!]!) {
          nodes(ids: $ids) { ... on ProductVariant { id price } }
        }`, { variables: { ids: variantIds.slice(start, start + 100).map(id => `gid://shopify/ProductVariant/${id}`) } });
        const json = await response.json();
        for (const node of json.data?.nodes || []) if (node?.id) prices.set(rawId(node.id), node.price);
      } catch { /* The UI shows current price unavailable rather than inventing a price/currency. */ }
    }
    for (const customer of customers) for (const item of [...customer.items, ...customer.purchases]) {
      item.realPrice = prices.get(rawId(item.variantId)) ?? null;
    }
  }
  return { ...totals, customers, pageInfo: {
    hasPreviousPage: page > 1, hasNextPage: found.length > offset + 10,
    startCursor: String(Math.max(1, page - 1)), endCursor: String(page + 1),
  } };
}
