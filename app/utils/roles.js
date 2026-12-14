export const TEAM_ROLES = ["owner", "admin", "marketing", "analyst", "support"];
const permissions = {
  marketing: ["reports.read", "marketing.manage"],
  analyst: ["reports.read", "audit.read"],
  support: ["customers.read"],
};
export function canRole(role, permission) {
  if (role === "owner" || role === "admin") return true;
  if (role === "legacy") return permission !== "team.manage";
  return Object.hasOwn(permissions, role) && permissions[role].includes(permission);
}
export function permissionForPath(path, method = "GET") {
  // Every staff member can open Home and view pricing; dashboard reports are filtered
  // separately by reports.read. Plan changes still require billing.manage.
  if (path === "/app" || path === "/app/" || /^\/app\/pricing\/?$/.test(path)) return method === "GET" ? "pricing.read" : "billing.manage";
  if (/^\/app\/ad-campaigns(\/|$)/.test(path)) return method === "GET" ? "reports.read" : "marketing.manage";
  if (/^\/app\/campaigns(\/|$)/.test(path)) return method === "GET" ? "reports.read" : "marketing.manage";
  if (/^\/app\/campaign-profit(\/|$)/.test(path)) return method === "GET" ? "reports.read" : "marketing.manage";
  if (/^\/app\/advertising(\/|$)/.test(path)) return method === "GET" ? "reports.read" : "marketing.manage";
  if (/^\/app\/agency(\/|$)/.test(path)) return method === "GET" ? "reports.read" : "marketing.manage";
  if (/^\/app\/creators(\/|$)/.test(path)) return method === "GET" ? "reports.read" : "marketing.manage";
  if (/^\/app\/organization(\/|$)/.test(path)) return method === "GET" ? "reports.read" : "marketing.manage";
  if (/^\/app\/(analytics|reports|collection-reports|customer-value|insights|forecasts|organization|segments)(\/|$)/.test(path)) return "reports.read";
  // Importing wishlists and adding customers to lists change data, so they need marketing access.
  if (/^\/app\/customers\/?$/.test(path) && method !== "GET") return "marketing.manage";
  if (/^\/app\/(customers|data-requests)(\/|$)/.test(path)) return "customers.read";
  if (/^\/app\/(settings|settings-transfer|customization|experience|recovery|offers|template_customize|report-schedules|marketing|email-editor|customer-lists|loyalty)(\/|$)/.test(path)) return "marketing.manage";
  if (/^\/app\/team(\/|$)/.test(path)) return "team.manage";
  if (/^\/app\/security(\/|$)/.test(path)) return "security.manage";
  if (/^\/app\/connections(\/|$)/.test(path)) return "security.manage";
  if (/^\/app\/branding(\/|$)/.test(path)) return "security.manage";
  if (/^\/app\/audit(\/|$)/.test(path)) return "audit.read";
  if (/^\/app\/cancel(\/|$)/.test(path)) return "billing.manage";
  return "app.manage";
}
