// Default to the original experience. Only exact operator-configured stores opt in.
export function roadmapShops(environment = {}) {
  const value = environment.APP_ROADMAP_SHOPS;
  if (typeof value !== "string") return [];
  return [...new Set(value.split(",").map(shop => shop.trim().toLowerCase())
    .filter(shop => /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)))];
}

export function roadmapEnabledForShop(shop, environment = {}) {
  return typeof shop === "string" && roadmapShops(environment).includes(shop);
}

const originalAdminPaths = new Set([
  "/app", "/app/pricing", "/app/analytics", "/app/customers", "/app/settings", "/app/settings-transfer",
  "/app/customization", "/app/template_customize", "/app/data-requests", "/app/data-requests/download",
  "/app/customers/download", "/app/customer-lists", "/app/marketing", "/app/email-editor", "/app/loyalty",
]);

export function isOriginalAdminPath(pathname) {
  const path = pathname.replace(/\/+$/, "") || "/";
  return originalAdminPaths.has(path);
}
