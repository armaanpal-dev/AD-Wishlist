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

// lowThreshold: "low stock" means 1..lowThreshold units left, entered from above it.
export function stockTransitions(previous, current, lowThreshold = 5) {
  if (!Number.isFinite(previous) || !Number.isFinite(current)) return [];
  const threshold = Number.isFinite(lowThreshold) && lowThreshold > 0 ? lowThreshold : 5;
  const events = [];
  if (previous > 0 && current <= 0) events.push("out_of_stock");
  if (previous <= 0 && current > 0) events.push("back_in_stock");
  if (previous > threshold && current > 0 && current <= threshold) events.push("low_stock");
  return events;
}

// Wishlist alert thresholds a store can change in Settings, with safe defaults.
export const ALERT_DEFAULTS = { priceDropMinPercent: 10, lowStockThreshold: 5 };
const whole = (value, min, max, fallback) => Number.isInteger(Number(value)) && value !== null && value !== "" && Number(value) >= min && Number(value) <= max ? Number(value) : fallback;
export function alertThresholds(settings) {
  return { priceDropMinPercent: whole(settings?.priceDropMinPercent, 1, 90, ALERT_DEFAULTS.priceDropMinPercent),
    lowStockThreshold: whole(settings?.lowStockThreshold, 1, 100, ALERT_DEFAULTS.lowStockThreshold) };
}
// Payloads from 2026-07 on no longer carry inventory_management, so only an explicit
// "not tracked" value rules stock events out.
export const tracksStock = variant => Boolean(variant) && !("inventory_management" in variant && !variant.inventory_management);
