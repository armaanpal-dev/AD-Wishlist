import { Link, Outlet, useLoaderData, useLocation, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { ensurePlanRecord } from "../utils/plan-record.server";
import { adminNavigation, activeAdminGroup, adminGroupHref } from "../utils/admin-navigation";
import { roadmapForShop } from "../utils/rollout.server";
import navigationStyles from "../styles/admin-navigation.css?url";
import adminUiStyles from "../styles/admin-ui.css?url";
import { syncShopPlan } from "../utils/app-pricing.server";

export const links = () => [
  { rel: "stylesheet", href: adminUiStyles },
  { rel: "stylesheet", href: navigationStyles },
];

// "Data requests" joins the menu only once a customer has asked for their data. If this
// check fails the page is shown, so a request is never hidden by mistake.
async function storeHasDataRequests(shop) {
  try { return Boolean(await db.dataRequest.findFirst({ where: { shop }, select: { id: true } })); }
  catch { return true; }
}

export const loader = async ({ request }) => {
  const { admin, session, access } = await authenticate.admin(request);
  const shop = session.shop;

  // A store may open a deep link without visiting Home. Refresh periodically there too.
  // The worker covers changes that happen while no merchant has the app open.
  const dbPlan = await ensurePlanRecord(shop);
  if (!dbPlan.updatedAt || Date.now() - new Date(dbPlan.updatedAt).getTime() >= 600000) {
    try { await syncShopPlan({ admin, shop }); }
    catch { console.warn("[Billing] Subscription refresh unavailable; saved plan retained."); }
  }

  return {
    // eslint-disable-next-line no-undef
    apiKey: process.env.SHOPIFY_API_KEY || "",
    access,
    roadmapFeaturesEnabled: roadmapForShop(shop),
    hasPlan: !!dbPlan,
    hasDataRequests: await storeHasDataRequests(shop),
    currentPlan: dbPlan.planName,
  };
};

export default function App() {
  const { apiKey, hasPlan, access, roadmapFeaturesEnabled, hasDataRequests } = useLoaderData();
  const { pathname } = useLocation();
  const navigation = adminNavigation({ access, hasPlan, roadmapFeaturesEnabled, hasDataRequests });
  const activeGroup = activeAdminGroup(navigation, pathname);

  return (
    <AppProvider embedded apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app" rel="home">Dashboard</s-link>
        {navigation.map(group => <s-link key={group.id} href={adminGroupHref(group, pathname)}>{group.label}</s-link>)}
      </s-app-nav>
      {access?.configured && access.role === "unassigned" && <s-banner tone="info">Ask the app owner to assign a role to Shopify staff ID {access.staffId || "unavailable"}.</s-banner>}
      {activeGroup && activeGroup.pages.length > 1 && <nav className="admin-category-nav" aria-label={`${activeGroup.label} pages`}>
        <p className="admin-category-nav__label">{activeGroup.label}</p>
        <div className="admin-category-nav__links">{activeGroup.pages.map(item => <Link key={item.href} className="admin-category-nav__link" to={item.href} aria-current={pathname.replace(/\/+$/, "") === item.href || item.also?.includes(pathname.replace(/\/+$/, "")) ? "page" : undefined}>{item.label}</Link>)}</div>
      </nav>}
      <Outlet />
      <footer style={{ padding: "16px", textAlign: "center", fontSize: "13px" }}>
        <a href="/support" target="_blank" rel="noopener noreferrer">Help &amp; support</a>{" · "}
        <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy policy</a>{" · "}
        <a href="/terms" target="_blank" rel="noopener noreferrer">Terms</a>
      </footer>
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  const error = useRouteError();
  if (error?.status === 401) {
    return <main className="admin-auth-recovery" role="alert">
      <p className="admin-auth-recovery__eyebrow">AD WISHLIST</p>
      <h1>Reconnect to Shopify</h1>
      <p>Your Shopify Admin session needs to be refreshed before this page can load.</p>
      <Link className="admin-auth-recovery__link" to="/auth/login">Reopen AD Wishlist</Link>
    </main>;
  }
  // Shopify's own sign-in pages arrive as HTML and must be rendered as they are.
  if (typeof error?.data === "string" && /^\s*</.test(error.data)) return boundary.error(error);
  const text = typeof error?.data === "string" ? error.data.trim() : "";
  return <main className="admin-auth-recovery" role="alert">
    <p className="admin-auth-recovery__eyebrow">AD WISHLIST</p>
    <h1>{error?.status === 403 ? "This isn’t available" : error?.status === 404 ? "Page not found" : "Something went wrong"}</h1>
    <p>{error?.status && error.status < 500 && text && text.length <= 300 ? `${text.replace(/\.$/, "")}.` : "This page could not be loaded. Nothing you saved earlier has been lost."}</p>
    <Link className="admin-auth-recovery__link" to="/app">Back to the dashboard</Link>
  </main>;
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
