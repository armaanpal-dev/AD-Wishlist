// Aggregate intent signals; never return another shopper's identity or raw wishlist.
export function rankRecommendations(savedItems, peers, limit = 6) {
  const own = new Set(savedItems.map(item => item.productId));
  const ownTags = new Set(savedItems.flatMap(item => item.variantItem?.tags || []).map(tag => String(tag).toLowerCase()));
  const candidates = new Map();
  for (const peer of peers) {
    const seen = new Set();
    const related = peer.items.some(item => own.has(item.productId));
    for (const item of peer.items) {
      if (own.has(item.productId) || seen.has(item.productId) || item.variantItem?.available === false) continue;
      if (!/^\d+$/.test(String(item.productId)) || !/^\d+$/.test(String(item.variantId)) || typeof item.variantItem?.product_handle !== "string") continue;
      seen.add(item.productId);
      const row = candidates.get(item.productId) || { productId: item.productId, variantId: item.variantId, handle: item.variantItem.product_handle, title: item.variantItem.product_title || "View product", count: 0, together: 0, similarity: 0 };
      row.count++; if (related) row.together++;
      row.similarity = (Array.isArray(item.variantItem.tags) ? item.variantItem.tags : []).filter(tag => ownTags.has(String(tag).toLowerCase())).length;
      candidates.set(item.productId, row);
    }
  }
  // Suppress individual-level signals and expose product metadata only.
  return [...candidates.values()].filter(row => row.count >= 3).sort((a, b) => (b.together >= 3 ? b.together : 0) - (a.together >= 3 ? a.together : 0) || b.similarity - a.similarity || b.count - a.count || a.productId.localeCompare(b.productId)).slice(0, Math.max(1, Math.min(10, limit))).map(row => ({ productId: row.productId, variantId: row.variantId, handle: row.handle, title: row.title, reason: row.together >= 3 ? "Frequently saved together" : row.similarity ? "Similar styles" : "Popular saved products" }));
}
