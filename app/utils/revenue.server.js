/* global BigInt */
// Keep money arithmetic exact to six decimal places; never mix currencies.
const SCALE = 1000000n;

export function money(value) {
  const text = String(value ?? "");
  if (!/^\d{1,14}(\.\d{1,6})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(6, "0"));
}

export function decimal(value) {
  return `${value / SCALE}.${String(value % SCALE).padStart(6, "0")}`;
}

// One purchase event per order/variant, including separate lines for that variant.
export function attributedPurchases(payload) {
  const groups = new Map();
  for (const item of payload.line_items || []) {
    if (!item.product_id || !item.variant_id || !Array.isArray(item.properties) ||
        !item.properties.some(p => p.name === "_eventType" && p.value === "PURCHASE")) continue;
    const variantId = String(item.variant_id);
    const group = groups.get(variantId) || { variantId, productId: String(item.product_id), wishlistIds: new Set(), quantity: 0, amount: 0n, currency: null, valid: true };
    const wishlistId = item.properties.find(p => p.name === "_wishlistId")?.value;
    if (typeof wishlistId === "string" && wishlistId) group.wishlistIds.add(wishlistId);
    const shopMoney = item.price_set?.shop_money;
    const currency = shopMoney?.currency_code || payload.currency;
    const unitPrice = money(shopMoney ? shopMoney.amount : item.price);
    const quantity = item.quantity;
    let discount = 0n;
    let valid = Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 2147483647 && unitPrice !== null && /^[A-Z]{3}$/.test(currency || "");
    if (Array.isArray(item.discount_allocations)) {
      for (const allocation of item.discount_allocations) {
        const allocationMoney = allocation.amount_set?.shop_money;
        const amount = money(allocationMoney ? allocationMoney.amount : allocation.amount);
        if (amount === null || (allocationMoney && allocationMoney.currency_code !== currency)) valid = false;
        else discount += amount;
      }
    } else if (item.discount_allocations == null) {
      const amount = money(item.total_discount ?? "0");
      if (amount === null) valid = false;
      else discount = amount;
    } else valid = false;
    if (group.currency && group.currency !== currency) valid = false;
    group.currency = currency;
    if (valid) {
      const gross = unitPrice * BigInt(quantity);
      if (discount > gross) valid = false;
      else group.amount += gross - discount;
      group.quantity += quantity;
    }
    group.valid &&= valid;
    if (group.quantity > 2147483647) group.valid = false;
    groups.set(variantId, group);
  }
  return [...groups.values()].map(group => ({
    productId: group.productId, variantId: group.variantId, wishlistIds: [...group.wishlistIds],
    quantity: group.valid ? group.quantity : null,
    currency: group.valid ? group.currency : null,
    revenue: group.valid && group.amount < 10n ** 20n ? decimal(group.amount) : null,
  }));
}

export async function revenueSummary(db, shop) {
  const where = { shop, eventType: "PURCHASE" };
  const [totals, unpricedPurchases, reconciled, unreconciledPurchases] = await Promise.all([
    db.analytics.groupBy({ by: ["currency"], where: { ...where, revenue: { not: null }, currency: { not: null } }, _sum: { revenue: true } }),
    db.analytics.count({ where: { ...where, OR: [{ revenue: null }, { currency: null }] } }),
    db.analytics.groupBy({ by: ["currency"], where: { ...where, netRevenue: { not: null }, currency: { not: null } }, _sum: { netRevenue: true, refundedRevenue: true } }),
    db.analytics.count({ where: { ...where, OR: [{ netRevenue: null }, { currency: null }] } }),
  ]);
  return {
    totals: totals.map(row => ({ currency: row.currency, amount: String(row._sum.revenue) })).sort((a, b) => a.currency.localeCompare(b.currency)),
    unpricedPurchases,
    reconciled: reconciled.map(row => ({ currency: row.currency, amount: String(row._sum.netRevenue), refunded: row._sum.refundedRevenue == null ? null : String(row._sum.refundedRevenue) })).sort((a, b) => a.currency.localeCompare(b.currency)),
    unreconciledPurchases,
  };
}
