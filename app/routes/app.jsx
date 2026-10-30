import { checkPlanLimit } from "../utils/planLimit.server";
import { Outlet, useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { authenticate } from "../shopify.server";
import { redirect } from "react-router";
import db from "../db.server";
import { GET_ACTIVE_SUBSCRIPTIONS } from "../graphQl/query";
import { canRole } from "../utils/roles";
import { roadmapFeaturesEnabled } from "../utils/launch-mode";

export const loader = async ({ request }) => {
  const { admin, session, access } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);

  // Pricing/home page is always accessible — it's how user selects a plan
  const isPricingPage = url.pathname === "/app" || url.pathname === "/app/";

  // ── Step 1: Check live subscriptions from Shopify via GraphQL ─────────────
  let activeShopifyPlan = null;
  let subscriptionCheckSucceeded = false;
  try {
    const response = await admin.graphql(GET_ACTIVE_SUBSCRIPTIONS);
    
    if (response.ok) {
      const { data } = await response.json();
      if (data?.currentAppInstallation) subscriptionCheckSucceeded = true;
      const activeSubscriptions = data?.currentAppInstallation?.activeSubscriptions || [];

      if (activeSubscriptions.length > 0) {
        activeShopifyPlan = activeSubscriptions[0]; // use the first active subscription
      }
    } else {
      console.warn("[Layout] Subscription check returned non-OK response. Skipping sync.");
    }
  } catch (e) {
    if (e instanceof Response) throw e;
    console.error("[Layout] GraphQL subscription check failed:", e);
  }

  // ── Step 2: If Shopify shows an active paid plan, sync it to DB ───────────
  if (activeShopifyPlan) {
    await db.plan.upsert({
      where: { shop },
      update: {
        planName: activeShopifyPlan.name,
        status: "ACTIVE",
        subscriptionId: activeShopifyPlan.id,
        currentPeriodEnd: activeShopifyPlan.currentPeriodEnd ? new Date(activeShopifyPlan.currentPeriodEnd) : null,
      },
      create: {
        shop,
        planName: activeShopifyPlan.name,
        status: "ACTIVE",
        subscriptionId: activeShopifyPlan.id,
        currentPeriodEnd: activeShopifyPlan.currentPeriodEnd ? new Date(activeShopifyPlan.currentPeriodEnd) : null,
      },
    });
  }

  // ── Step 3: Read DB plan (source of truth — includes Free plan selections) ─
  if (subscriptionCheckSucceeded && !activeShopifyPlan) {
    await db.plan.updateMany({ where: { shop, planName: { notIn: ["Free", "Custom Free"] } }, data: { planName: "Free", status: "ACTIVE", subscriptionId: null, currentPeriodEnd: null } });
  }
  let dbPlan = await db.plan.findUnique({ where: { shop } });
  if (!dbPlan) {
    dbPlan = await db.plan.create({
      data: {
        shop,
        planName: "Free",
        status: "ACTIVE",
      }
    });
  }
  const hasPlan = !!dbPlan;

  // ── Step 4: Calculate Limit Status ───────────────────────────────────────
  let limitStatus = null;
  if (hasPlan) {
    limitStatus = await checkPlanLimit(shop);
  }

  // ── Step 5: Guard non-pricing routes ─────────────────────────────────────
  if (!isPricingPage && !hasPlan) {
    throw redirect("/app");
  }

  return {
    // eslint-disable-next-line no-undef
    apiKey: process.env.SHOPIFY_API_KEY || "",
    access,
    hasPlan,
    currentPlan: dbPlan?.planName || null,
    limitStatus,
  };
};

export default function App() {
  const { apiKey, hasPlan, access } = useLoaderData();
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
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/insights">Intent insights</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/segments">Audience segments</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("reports.read") && <s-link href="/app/organization">Multi-store workspace</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("marketing.manage") && <s-link href="/app/experience">Storefront experience</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("marketing.manage") && <s-link href="/app/recovery">Recovery</s-link>}
        {roadmapFeaturesEnabled && hasPlan && allowed("marketing.manage") && <s-link href="/app/report-schedules">Scheduled reports</s-link>}
        {hasPlan && allowed("marketing.manage") && <s-link href="/app/settings">Settings</s-link>}
        {hasPlan && allowed("customers.read") && <s-link href="/app/customers">Customers Growth</s-link>}
        {hasPlan && allowed("marketing.manage") && <s-link href="/app/customization">Customization</s-link>}
        {hasPlan && allowed("marketing.manage") && <s-link href="/app/template_customize">Template</s-link>}
        {roadmapFeaturesEnabled && (access?.configured ? allowed("team.manage") : true) && <s-link href="/app/team">Team</s-link>}
        {roadmapFeaturesEnabled && allowed("security.manage") && <s-link href="/app/security">Data retention</s-link>}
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
