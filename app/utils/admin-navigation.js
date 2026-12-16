import { canRole, permissionForPath } from "./roles.js";

const page = (href, label, options = {}) => ({ href, label, plan: true, roadmap: false, ...options });
const groups = [
  { id: "overview", label: "Analytics", pages: [
    page("/app/analytics", "Analytics"),
    page("/app/insights", "Intent insights", { roadmap: true }),
    page("/app/forecasts", "Sales forecasts", { roadmap: true }),
  ] },
  { id: "reports", label: "Reports", pages: [
    page("/app/reports", "Wishlist reports", { roadmap: true }),
    page("/app/collection-reports", "Collections", { roadmap: true }),
    page("/app/campaigns", "Campaign attribution", { roadmap: true }),
    page("/app/campaign-profit", "Profit & ROI", { roadmap: true }),
    page("/app/customer-value", "Customer value", { roadmap: true }),
    page("/app/report-schedules", "Scheduled reports", { roadmap: true }),
  ] },
  { id: "customers", label: "Customers", pages: [
    page("/app/customers", "Customers"),
    page("/app/creators", "Creator collections", { roadmap: true }),
    // Shopify requires apps to hand this file to the store, so the page stays but only shows when needed.
    page("/app/data-requests", "Data requests", { plan: false, onlyWithRequests: true }),
  ] },
  { id: "marketing", label: "Marketing", pages: [
    page("/app/marketing", "Email marketing", { also: ["/app/email-editor"] }),
    page("/app/customer-lists", "Customer lists"),
    page("/app/recovery", "Recovery", { roadmap: true }),
    page("/app/offers", "Recovery offers", { roadmap: true }),
    page("/app/segments", "Segments", { roadmap: true }),
    page("/app/advertising", "Ad audiences", { roadmap: true }),
    page("/app/ad-campaigns", "Ad campaigns", { roadmap: true }),
    page("/app/template_customize", "Shopify Flow templates"),
  ] },
  { id: "loyalty", label: "Loyalty", pages: [
    page("/app/loyalty", "Loyalty program"),
  ] },
  { id: "storefront", label: "Storefront", pages: [
    page("/app/customization", "Appearance"),
    page("/app/experience", "Experience", { roadmap: true }),
    page("/app/branding", "Branding", { roadmap: true, plan: false }),
  ] },
  { id: "workspace", label: "Workspace", pages: [
    page("/app/organization", "Stores", { roadmap: true }),
    page("/app/agency", "Agency", { roadmap: true }),
    page("/app/team", "Team", { roadmap: true, plan: false, unconfigured: true }),
  ] },
  { id: "settings", label: "Settings", pages: [
    page("/app/settings", "Alerts & integrations"),
    page("/app/connections", "Hydrogen", { roadmap: true, plan: false }),
    page("/app/security", "Data retention", { roadmap: true, plan: false }),
    page("/app/audit", "Audit history", { roadmap: true, plan: false }),
  ] },
  // Plans have their own sidebar destination so merchants find billing without opening Settings.
  { id: "plans", label: "Plans", pages: [
    page("/app/pricing", "Plans & billing", { plan: false }),
  ] },
];

export function adminNavigation({ access, hasPlan, roadmapFeaturesEnabled, hasDataRequests = false }) {
  const role = access?.role || "legacy";
  return groups.map(group => ({ ...group, pages: group.pages.filter(item =>
    (!item.plan || hasPlan) && (!item.roadmap || roadmapFeaturesEnabled) && (!item.onlyWithRequests || hasDataRequests) &&
    (permissionForPath(item.href) === "pricing.read" || canRole(role, permissionForPath(item.href)) || item.unconfigured && !access?.configured)
  ).map(({ href, label, also }) => ({ href, label, ...(also ? { also } : {}) })) })).filter(group => group.pages.length);
}

export function activeAdminGroup(navigation, pathname) {
  const path = pathname.replace(/\/+$/, "") || "/";
  return navigation.find(group => group.pages.some(item => item.href === path || item.also?.includes(path))) || null;
}

export function adminGroupHref(group, pathname) {
  const path = pathname.replace(/\/+$/, "") || "/";
  return group.pages.find(item => item.href === path || item.also?.includes(path))?.href || group.pages[0].href;
}
