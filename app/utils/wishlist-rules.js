export function normalizeId(value) {
  const id = String(value ?? "").split("/").pop();
  if (!/^\d+$/.test(id)) throw new Error("Invalid product or variant ID");
  return id;
}

export function validateWishlistInput(body) {
  if (!body || typeof body !== "object") throw new Error("Invalid request");
  if (!["added", "remove", "cart_add", "bulk_add"].includes(body.status)) throw new Error("Invalid wishlist action");
  if (typeof body.sessionId !== "string" || !/^[\w-]{20,128}$/.test(body.sessionId)) throw new Error("Invalid guest session");
  if (body.status === "bulk_add") {
    if (!Array.isArray(body.items) || body.items.length > 100) throw new Error("Provide at most 100 items");
    return [...new Map(body.items.map(item => {
      const variantId = normalizeId(item.variantId);
      return [variantId, { productId: normalizeId(item.productId), variantId }];
    })).values()];
  }
  return [{ variantId: normalizeId(body.variantId), ...(body.status === "added" ? { productId: normalizeId(body.productId) } : {}) }];
}

export function stockTransitions(previous, current) {
  if (!Number.isFinite(previous) || !Number.isFinite(current)) return [];
  const events = [];
  if (previous > 0 && current <= 0) events.push("out_of_stock");
  if (previous <= 0 && current > 0) events.push("back_in_stock");
  if (previous > 5 && current > 0 && current <= 5) events.push("low_stock");
  return events;
}
