import { money, decimal } from "./revenue.server.js";
import { UNPAID_STATUSES } from "./customer-format.js";

// Wishlist-app facts about signed-in customers. Everything here comes from this
// store's own wishlist records; nothing reads the customer's full Shopify order history.
export const rawCustomerId = value => String(value || "").replace(/^gid:\/\/shopify\/Customer\//, "");
const customerKeys = ids => ids.flatMap(id => [String(id), `gid://shopify/Customer/${id}`]);

// Value of one wishlist purchase. Orders not paid yet (for example cash on delivery)
// count at their order value: revenue reports keep them at zero until payment, but here
// the question is what the customer bought. Cancelled and refunded orders count as zero,
// and partial refunds are taken off once Shopify reports them.
export function purchaseValue(event) {
  if (UNPAID_STATUSES.includes(event?.financialStatus) && event?.revenue != null) return event.revenue;
  return event?.netRevenue != null ? event.netRevenue : event?.revenue;
}

function addMoney(totals, currency, value) {
  const amount = money(value == null ? "" : String(value));
  if (amount == null || !currency) return false;
  totals.set(currency, (totals.get(currency) || 0n) + amount);
  return true;
}
// Six-decimal totals shown with at least two decimals: 25.000000 becomes 25.00.
const shortDecimal = amount => decimal(amount).replace(/(\.\d{2}\d*?)0+$/, "$1");
const moneyList = totals => [...totals].map(([currency, amount]) => ({ currency, amount: shortDecimal(amount) })).sort((a, b) => a.currency.localeCompare(b.currency));
const roundPrice = value => Math.round(value * 100) / 100;

export function emptyStats(customerId) {
  return { customerId, wishlistIds: [], savedNow: 0, everSaved: 0, boughtItems: 0, purchaseEvents: 0, bought: [], unpricedPurchases: 0,
    savedValue: 0, unpricedItems: 0, lastSavedAt: null, firstSavedAt: null, productIds: [], variantIds: [] };
}

// Returns Map(rawCustomerId -> stats). Pass customerIds to limit the work to a few customers.
export async function customerStats(db, shop, { customerIds } = {}) {
  const where = { shop, customerId: customerIds ? { in: customerKeys(customerIds) } : { not: null } };
  const wishlists = await db.wishlist.findMany({ where, select: { id: true, customerId: true, items: { select: { productId: true, variantId: true, lastPrice: true, createdAt: true } } } });
  const owners = wishlists.filter(row => /^\d+$/.test(rawCustomerId(row.customerId)));
  if (!owners.length) return new Map();
  const ownerIds = owners.map(row => row.id);
  const scope = customerIds ? { wishlistId: { in: ownerIds } } : { wishlist: { shop, customerId: { not: null } } };
  const [adds, purchases] = await Promise.all([
    db.analytics.groupBy({ by: ["wishlistId", "variantId"], where: { shop, eventType: "ADD", ...scope } }),
    db.analytics.findMany({ where: { shop, eventType: "PURCHASE", ...scope }, select: { wishlistId: true, quantity: true, currency: true, revenue: true, netRevenue: true, financialStatus: true } }),
  ]);
  const byWishlist = new Map();
  const stats = new Map();
  const variants = new Map();
  const spent = new Map();
  for (const owner of owners) {
    const id = rawCustomerId(owner.customerId);
    const row = stats.get(id) || emptyStats(id);
    row.wishlistIds.push(owner.id);
    const seen = variants.get(id) || new Set();
    const products = new Set(row.productIds);
    for (const item of owner.items) {
      row.savedNow++;
      seen.add(item.variantId);
      products.add(item.productId);
      row.variantIds.push(item.variantId);
      if (item.lastPrice == null || !Number.isFinite(Number(item.lastPrice))) row.unpricedItems++;
      else row.savedValue = roundPrice(row.savedValue + Number(item.lastPrice));
      const at = new Date(item.createdAt);
      if (Number.isFinite(at.getTime())) {
        if (!row.lastSavedAt || at > row.lastSavedAt) row.lastSavedAt = at;
        if (!row.firstSavedAt || at < row.firstSavedAt) row.firstSavedAt = at;
      }
    }
    row.productIds = [...products];
    variants.set(id, seen);
    stats.set(id, row);
    byWishlist.set(owner.id, id);
  }
  for (const add of adds) {
    const id = byWishlist.get(add.wishlistId);
    if (id) variants.get(id).add(add.variantId);
  }
  for (const event of purchases) {
    const id = byWishlist.get(event.wishlistId);
    if (!id) continue;
    const row = stats.get(id);
    row.purchaseEvents++;
    row.boughtItems += Number.isSafeInteger(event.quantity) && event.quantity > 0 ? event.quantity : 1;
    const totals = spent.get(id) || new Map();
    if (!addMoney(totals, event.currency, purchaseValue(event))) row.unpricedPurchases++;
    spent.set(id, totals);
  }
  for (const [id, row] of stats) {
    row.everSaved = variants.get(id).size;
    row.bought = moneyList(spent.get(id) || new Map());
  }
  return stats;
}

// Store-wide totals for the Customers page. Saved value uses the last price the app
// recorded for each item (kept current by product webhooks), in the store currency.
export async function storeTotals(db, shop, stats) {
  const [items, unpricedItems, guests, purchases] = await Promise.all([
    db.wishlistItem.aggregate({ where: { wishlist: { shop } }, _count: { _all: true }, _sum: { lastPrice: true } }),
    db.wishlistItem.count({ where: { wishlist: { shop }, lastPrice: null } }),
    db.wishlist.count({ where: { shop, customerId: null, items: { some: {} } } }),
    db.analytics.findMany({ where: { shop, eventType: "PURCHASE" }, select: { quantity: true, currency: true, revenue: true, netRevenue: true, financialStatus: true } }),
  ]);
  const totals = new Map();
  let boughtItems = 0, unpricedPurchases = 0, unpaidPurchases = 0;
  for (const event of purchases) {
    boughtItems += Number.isSafeInteger(event.quantity) && event.quantity > 0 ? event.quantity : 1;
    if (UNPAID_STATUSES.includes(event.financialStatus)) unpaidPurchases++;
    if (!addMoney(totals, event.currency, purchaseValue(event))) unpricedPurchases++;
  }
  return {
    customers: stats.size,
    customersWithItems: [...stats.values()].filter(row => row.savedNow > 0).length,
    guests,
    savedItems: items._count?._all ?? 0,
    savedValue: roundPrice(Number(items._sum?.lastPrice ?? 0)),
    unpricedItems,
    boughtItems,
    purchaseEvents: purchases.length,
    bought: moneyList(totals),
    unpricedPurchases,
    unpaidPurchases,
  };
}

export { formatMoney, formatMoneyList } from "./customer-format.js";
