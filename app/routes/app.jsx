import { Link, Outlet, useLoaderData, useLocation, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { adminNavigation, activeAdminGroup, adminGroupHref } from "../utils/admin-navigation";
import { roadmapForShop } from "../utils/rollout.server";
import navigationStyles from "../styles/admin-navigation.css?url";

export const links = () => [{ rel: "stylesheet", href: navigationStyles }];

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
  const { pathname } = useLocation();
  const navigation = adminNavigation({ access, hasPlan, roadmapFeaturesEnabled });
  const activeGroup = activeAdminGroup(navigation, pathname);

  return (
    <AppProvider embedded apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app" rel="home">Home</s-link>
        {navigation.map(group => <s-link key={group.id} href={adminGroupHref(group, pathname)}>{group.label}</s-link>)}
      </s-app-nav>
      {access?.configured && access.role === "unassigned" && <s-banner tone="info">Ask the app owner to assign a role to Shopify staff ID {access.staffId || "unavailable"}.</s-banner>}
      {activeGroup && activeGroup.pages.length > 1 && <nav className="admin-category-nav" aria-label={`${activeGroup.label} pages`}>
        <p className="admin-category-nav__label">{activeGroup.label}</p>
        <div className="admin-category-nav__links">{activeGroup.pages.map(item => <Link key={item.href} className="admin-category-nav__link" to={item.href} aria-current={pathname.replace(/\/+$/, "") === item.href || item.href === "/app" && pathname === "/app/cancel" ? "page" : undefined}>{item.label}</Link>)}</div>
      </nav>}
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
