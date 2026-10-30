// Keep roadmap work in the codebase while the original wishlist experience is polished.
export const roadmapFeaturesEnabled = false;

const originalAdminPaths = new Set([
  "/app", "/app/analytics", "/app/customers", "/app/settings",
  "/app/customization", "/app/template_customize", "/app/data-requests",
  "/app/cancel",
]);

export function isOriginalAdminPath(pathname) {
  const path = pathname.replace(/\/+$/, "") || "/";
  return originalAdminPaths.has(path);
}
