import { Link, useLoaderData } from "react-router";
import PropTypes from "prop-types";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { syncShopPlan } from "../utils/app-pricing.server";
import { ensurePlanRecord } from "../utils/plan-record.server";
import { checkPlanLimit } from "../utils/planLimit.server";
import { canRole } from "../utils/roles";
import { adminNavigation } from "../utils/admin-navigation";
import { roadmapForShop } from "../utils/rollout.server";
import { AdwIcon } from "../components/AdwIcon";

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
    { href: "/app/customization", icon: "edit", title: "Make the wishlist your own", text: "Match wishlist buttons, icons and colors to your store.", action: "Customize appearance" },
    { href: "/app/settings", icon: "bell", title: "Turn on wishlist alerts", text: "Email shoppers when a saved item drops in price, runs low or is back in stock.", action: "Set up alerts" },
    { href: "/app/loyalty", icon: "gift", title: "Reward loyal shoppers", text: "Give points for orders and wishlist sharing that shoppers turn into discounts.", action: "Open loyalty program" },
    { href: "/app/marketing", icon: "mail", title: "Bring shoppers back", text: "Send reminder emails about the products customers saved.", action: "Open email marketing" },
    { href: "/app/analytics", icon: "chart", title: "See what shoppers save", text: "Explore popular products, recent activity and wishlist performance.", action: "View analytics" },
    { href: "/app/customers", icon: "users", title: "Explore your wishlist customers", text: "View signed-in customers with wishlist activity in your store.", action: "View customers" },
  ].filter(task => available.has(task.href));

  return <s-page heading="Dashboard">
    <div className="adw-page">
      <header className="adw-header">
        <div>
          <p className="adw-header__eyebrow">AD Wishlist</p>
          <h1>Your wishlist at a glance</h1>
          <p className="adw-header__subtitle">Help shoppers save their favorites and come back when they are ready to buy. <span className="adw-muted">{shop}</span></p>
        </div>
        <div className="adw-header__actions"><Link className="adw-btn" to="/app/pricing"><AdwIcon name="tag" />Plans &amp; billing</Link></div>
      </header>

      <div className="adw-banners">
        {!subscriptionVerified && <div className="adw-banner adw-banner--warning" role="status"><span><strong>Plan status could not be refreshed.</strong> Your saved plan is shown. Open Plans &amp; billing to retry checking Shopify.</span></div>}
        {limitStatus.isExceeded && <div className="adw-banner adw-banner--warning" role="status"><span><strong>Wishlist save limit reached.</strong> New wishlist saves are paused until your usage resets or you upgrade. <Link to="/app/pricing">View plans</Link></span></div>}
        {stats?.items === 0 && <div className="adw-banner" role="status"><span><strong>Your wishlist activity will appear here.</strong> Enable AD Wishlist in your theme editor, add the wishlist blocks to your store, then save a product on the storefront to see your first activity.</span></div>}
      </div>

      {stats && <section className="adw-stats" aria-label="Wishlist overview">
        <Stat icon="heart" label="Total wishlists" value={stats.wishlists} hint="Signed-in and guest wishlists" />
        <Stat icon="box" tone="blue" label="Saved items" value={stats.items} hint="Items in wishlists right now" />
        <Stat icon="users" tone="amber" label="Guest wishlists" value={stats.guests} hint="Saved without a customer account" />
        <Stat icon="bag" tone="green" label="Purchase events" value={stats.purchases ?? 0} hint="Recorded from wishlist items" />
      </section>}

      <div className="adw-grid-2">
        {stats && available.has("/app/analytics") && <section className="adw-card" aria-label="Wishlist analytics summary">
          <div className="adw-card__header"><div><h2 className="adw-card__title">Wishlist analytics</h2><p className="adw-card__subtitle">All-time store activity</p></div>
            <Link className="adw-btn adw-btn--plain" to="/app/analytics">View analytics</Link></div>
          <div className="adw-table-wrap">
            <table className="adw-table">
              <thead><tr><th scope="col">Metric</th><th scope="col" className="adw-num">All time</th></tr></thead>
              <tbody>
                <tr><th scope="row">Product saves</th><td className="adw-num">{(stats.saves ?? 0).toLocaleString()}</td></tr>
                <tr><th scope="row">Recorded wishlist purchase events</th><td className="adw-num">{(stats.purchases ?? 0).toLocaleString()}</td></tr>
              </tbody>
            </table>
          </div>
          <div className="adw-card__footer"><span className="adw-help">Events count activity, not unique shoppers or orders. Purchase events do not establish paid revenue or sales caused by the app.</span></div>
        </section>}
        <section className="adw-card" aria-label="Plan and usage">
          <div className="adw-card__header"><div><h2 className="adw-card__title">{limitStatus.isVip ? "Complimentary Pro access" : currentPlan}</h2><p className="adw-card__subtitle">Current plan</p></div>
            <Link className="adw-btn adw-btn--plain" to="/app/pricing">Manage plan</Link></div>
          <div className="adw-card__body adw-stack">
            <p><span className="adw-strong">{limitStatus.used.toLocaleString()}</span> wishlist saves used{unlimited ? " · Unlimited saves" : ` of ${limitStatus.limit.toLocaleString()} available this cycle`}.</p>
            {!unlimited && <progress className="adw-progress" aria-label="Wishlist saves used this cycle" value={usagePercent} max="100">{usagePercent}%</progress>}
            <p className="adw-help">A save is a product added to a wishlist.</p>
          </div>
        </section>
      </div>

      {tasks.length > 0 && <section className="adw-group" aria-label="Manage your wishlist">
        <h2 className="adw-group__title">Manage your wishlist</h2>
        <div className="adw-grid-3">{tasks.map(task => <Link className="adw-card adw-task" to={task.href} key={task.href}>
          <span className="adw-stat__icon"><AdwIcon name={task.icon} /></span>
          <span className="adw-task__body"><span className="adw-task__title">{task.title}</span><span className="adw-task__text">{task.text}</span><span className="adw-task__action">{task.action} <span aria-hidden="true">→</span></span></span>
        </Link>)}</div>
      </section>}
    </div>
  </s-page>;
}

function Stat({ icon, tone = "", label, value, hint }) {
  return (
    <div className="adw-stat">
      <p className="adw-stat__label"><span className={`adw-stat__icon${tone ? ` adw-stat__icon--${tone}` : ""}`}><AdwIcon name={icon} /></span>{label}</p>
      <p className="adw-stat__value">{Number(value || 0).toLocaleString()}</p>
      <p className="adw-stat__hint">{hint}</p>
    </div>
  );
}

Stat.propTypes = { icon: PropTypes.string.isRequired, tone: PropTypes.string, label: PropTypes.string.isRequired, value: PropTypes.number, hint: PropTypes.string };
