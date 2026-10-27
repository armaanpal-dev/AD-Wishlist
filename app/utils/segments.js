export const SEGMENTS = ["wishlist", "high-intent", "multiple", "without-purchase", "recent", "vip", "repeat"];
export function segmentWishlists(wishlists, events, now = new Date()) {
  const byOwner = new Map(wishlists.map(row => [row.id, { wishlistId: row.id, customerId: row.customerId || "", saved: row._count.items, carts: 0, purchases: 0, days: new Set(), recent: false }]));
  for (const event of events) {
    const row = byOwner.get(event.wishlistId), time = new Date(event.createdAt);
    if (!row || time > now || !Number.isFinite(time.getTime())) continue;
    row.days.add(time.toISOString().slice(0, 10));
    if (time.getTime() >= now.getTime() - 7 * 86400000) row.recent = true;
    if (event.eventType === "ADD_TO_CART") row.carts++;
    if (event.eventType === "PURCHASE" && event.netRevenue != null && Number(event.netRevenue) > 0) row.purchases++;
  }
  return [...byOwner.values()].map(row => {
    const segments = [];
    if (row.saved) segments.push("wishlist");
    if (row.saved >= 3 || (row.saved && row.carts)) segments.push("high-intent");
    if (row.saved >= 2) segments.push("multiple");
    if (row.saved && !row.purchases) segments.push("without-purchase");
    if (row.recent) segments.push("recent");
    if (row.purchases >= 3) segments.push("vip");
    if (row.days.size >= 2) segments.push("repeat");
    return { wishlistId: row.wishlistId, customerId: row.customerId, saved: row.saved, carts: row.carts, paidEvents: row.purchases, activeDays: row.days.size, segments };
  });
}
