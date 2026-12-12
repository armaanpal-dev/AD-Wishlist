import { Link, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { syncShopPlan } from "../utils/app-pricing.server";
import { ensurePlanRecord } from "../utils/plan-record.server";
import { checkPlanLimit } from "../utils/planLimit.server";
import { canRole } from "../utils/roles";
import { adminNavigation } from "../utils/admin-navigation";
import { roadmapForShop } from "../utils/rollout.server";
import styles from "../styles/dashboard.css?url";

export const links = () => [{ rel: "stylesheet", href: styles }];

export const loader = async ({ request }) => {
  const { admin, session, access } = await authenticate.admin(request);
  const shop = session.shop;
  // Shopify can return a merchant to Home after plan approval. Refresh entitlements
  // here as well as on pricing, retaining the saved plan if verification fails.
  let subscriptionVerified = true;
  try {
    await syncShopPlan({ admin, shop });
  } catch (error) {
    subscriptionVerified = false;
    console.error("[Dashboard] Subscription check failed:", error);
  }
  await ensurePlanRecord(shop);
  const limitStatus = await checkPlanLimit(shop);
  const navigation = adminNavigation({ access, hasPlan: true, roadmapFeaturesEnabled: roadmapForShop(shop) });
  const canReadReports = canRole(access?.role || "legacy", "reports.read");
  const stats = canReadReports ? await Promise.all([
    db.wishlist.count({ where: { shop } }),
    db.wishlistItem.count({ where: { wishlist: { shop } } }),
    db.wishlist.count({ where: { shop, customerId: null } }),
    db.analytics.count({ where: { shop, eventType: "ADD" } }),
    db.analytics.count({ where: { shop, eventType: "PURCHASE" } }),
  ]).then(([wishlists, items, guests, saves, purchases]) => ({ wishlists, items, guests, saves, purchases })) : null;
  return { shop, currentPlan: limitStatus.planName, limitStatus, stats, subscriptionVerified,
    pages: navigation.flatMap(group => group.pages) };
};

export default function Dashboard() {
  const { shop, currentPlan, limitStatus, stats, subscriptionVerified, pages } = useLoaderData();
  const available = new Set(pages.map(page => page.href));
  const unlimited = limitStatus.limit >= 9999999;
  const usagePercent = unlimited ? 0 : Math.min(100, Math.max(0, Math.round(limitStatus.used / limitStatus.limit * 100)));
  const tasks = [
    { href: "/app/customization", title: "Make the wishlist your own", text: "Customize your wishlist buttons, colors and layout to match your store.", action: "Customize appearance" },
    { href: "/app/settings", title: "Set up your integrations", text: "Connect the services you use and configure your wishlist settings.", action: "Open settings" },
    { href: "/app/analytics", title: "See what shoppers save", text: "Explore popular products, recent activity and wishlist performance.", action: "View analytics" },
    { href: "/app/customers", title: "Explore your wishlist customers", text: "View signed-in customers with wishlist activity in your store.", action: "View customers" },
  ].filter(task => available.has(task.href));

  return <s-page heading="Dashboard">
    <s-button slot="primary-action" href="/app/pricing">Plans &amp; billing</s-button>
    <div className="wishlist-dashboard">
      <section className="dashboard-welcome">
        <p className="dashboard-eyebrow">AD WISHLIST</p>
        <h1>Your wishlist at a glance</h1>
        <p>Help shoppers save their favorites and come back when they are ready to buy.</p>
        <p className="dashboard-shop">{shop}</p>
      </section>
      {!subscriptionVerified && <s-banner tone="warning" heading="Plan status could not be refreshed">Your saved plan is shown. Open Plans &amp; billing to retry checking Shopify.</s-banner>}
      {limitStatus.isExceeded && <s-banner tone="warning" heading="Wishlist action limit reached">New wishlist saves are paused until your usage resets or you upgrade. <Link to="/app/pricing">View plans</Link></s-banner>}
      {stats && <section className="dashboard-stats" aria-label="Wishlist overview">
        {[["Total wishlists", stats.wishlists], ["Saved items", stats.items], ["Guest wishlists", stats.guests]].map(([label, value]) =>
          <article className="dashboard-card" key={label}><h2>{label}</h2><p className="dashboard-value">{value}</p></article>)}
      </section>}
      {stats && available.has("/app/analytics") && <section className="dashboard-card" aria-label="Wishlist analytics summary">
        <h2>Wishlist analytics</h2>
        <p>All-time activity for this store: <strong>{stats.saves ?? 0}</strong> product saves and <strong>{stats.purchases ?? 0}</strong> recorded wishlist purchase events.</p>
        <p className="dashboard-muted">Events count activity, not unique shoppers or orders. Purchase events do not establish paid revenue or sales caused by the app.</p>
        <Link className="dashboard-link" to="/app/analytics">View full analytics</Link>
      </section>}
      <section className="dashboard-card dashboard-plan" aria-label="Plan and usage">
        <div><p className="dashboard-eyebrow">CURRENT PLAN</p><h2>{limitStatus.isVip ? "Complimentary Pro access" : currentPlan}</h2>
          <p>{limitStatus.used} wishlist actions used{unlimited ? " · Unlimited actions" : ` of ${limitStatus.limit} available this cycle`}.</p>
          {!unlimited && <progress aria-label="Wishlist actions used this cycle" value={usagePercent} max="100">{usagePercent}%</progress>}
          <p className="dashboard-muted">An action is a product saved to a wishlist.</p>
        </div>
        <Link className="dashboard-link" to="/app/pricing">Manage plan</Link>
      </section>
      {tasks.length > 0 && <section aria-label="Manage your wishlist"><h2 className="dashboard-section-title">Manage your wishlist</h2>
        <div className="dashboard-tasks">{tasks.map(task => <article className="dashboard-card" key={task.href}>
          <h3>{task.title}</h3><p>{task.text}</p><Link className="dashboard-link" to={task.href}>{task.action} <span aria-hidden="true">→</span></Link>
        </article>)}</div>
      </section>}
      {stats?.items === 0 && <s-banner tone="info" heading="Your wishlist activity will appear here">Enable AD Wishlist in your theme editor, add the wishlist blocks to your store, then save a product on the storefront to see your first activity.</s-banner>}
    </div>
  </s-page>;
}
