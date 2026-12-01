import { Outlet, useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { canRole } from "../utils/roles";
import { roadmapForShop } from "../utils/rollout.server";

export const loader = async ({ request }) => {
  const { session, access } = await authenticate.admin(request);
  const shop = session.shop;

  // Subscription webhooks synchronize changes; the pricing route checks Shopify live.
  // Other admin pages can render from the stored plan without an API round trip.
  let dbPlan = await db.plan.findUnique({ where: { shop } });
  if (!dbPlan) {
    dbPlan = await db.plan.upsert({
      where: { shop },
      update: {},
      create: { shop, planName: "Free", status: "ACTIVE" },
    });
  }

  return {
    // eslint-disable-next-line no-undef
    apiKey: process.env.SHOPIFY_API_KEY || "",
    access,
    roadmapFeaturesEnabled: roadmapForShop(shop),
    hasPlan: !!dbPlan,
    currentPlan: dbPlan.planName,
  };
};

export default function App() {
  const { apiKey, hasPlan, access, roadmapFeaturesEnabled } = useLoaderData();
  const allowed = permission => canRole(access?.role || "legacy", permission);

  return (
    <AppProvider embedded apiKey={apiKey}>
      <s-app-nav>
        {/* Pricing always visible */}
        <s-link href="/app">Pricing</s-link>
        {allowed("customers.read") && <s-link href="/app/data-requests">Customer data requests</s-link>}

        {/* Analytics & Settings only visible when user has a plan */}
        {hasPlan && allowed("reports.read") && <s-link href="/app/analytics">Analytics</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/reports">Reports</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/collection-reports">Collection reports</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/campaigns">Campaign attribution</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/campaign-profit">Campaign profit</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/customer-value">Customer value</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/creators">Creator collections</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/insights">Intent insights</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/forecasts">Sales and inventory forecasts</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/segments">Audience segments</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/advertising">Advertising audiences</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/ad-campaigns">Advertising campaigns</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/organization">Multi-store workspace</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/agency">Agency &amp; reseller</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("marketing.manage") && <s-link href="/app/experience">Storefront experience</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("marketing.manage") && <s-link href="/app/recovery">Recovery</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("marketing.manage") && <s-link href="/app/offers">Recovery offers</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("marketing.manage") && <s-link href="/app/report-schedules">Scheduled reports</s-link>}
        {hasPlan && allowed("marketing.manage") && <s-link href="/app/settings">Settings</s-link>}
        {hasPlan && allowed("customers.read") && <s-link href="/app/customers">Customers Growth</s-link>}
        {hasPlan && allowed("marketing.manage") && <s-link href="/app/customization">Customization</s-link>}
        {hasPlan && allowed("marketing.manage") && <s-link href="/app/template_customize">Template</s-link>}
        {roadmapFeaturesEnabled && (access?.configured ? allowed("team.manage") : true) && <s-link href="/app/team">Team</s-link>}
        {roadmapFeaturesEnabled && allowed("security.manage") && <s-link href="/app/security">Data retention</s-link>}
        {roadmapFeaturesEnabled && allowed("security.manage") && <s-link href="/app/connections">POS &amp; Hydrogen</s-link>}
        {roadmapFeaturesEnabled && allowed("security.manage") && <s-link href="/app/branding">White-label branding</s-link>}
        {roadmapFeaturesEnabled && allowed("audit.read") && <s-link href="/app/audit">Audit history</s-link>}
      </s-app-nav>
      {access?.configured && access.role === "unassigned" && <s-banner tone="info">Ask the app owner to assign a role to Shopify staff ID {access.staffId || "unavailable"}.</s-banner>}
      <Outlet />
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
