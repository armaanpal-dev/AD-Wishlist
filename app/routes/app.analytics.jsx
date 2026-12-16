import { checkPlanLimit } from "../utils/planLimit.server";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { useLoaderData, Link, useRevalidator } from "react-router";
import db from "../db.server";
import { GET_VARIANT_DETAILS } from "../graphQl/query";
import styles from "../styles/analytics.css?url";
import { revenueSummary } from "../utils/revenue.server";
import { roadmapForShop } from "../utils/rollout.server";
import { formatMoney } from "../utils/customer-format";
import { useEffect, useState } from "react";

const EVENT_LABELS = { ADD: "saved", REMOVE: "removed", PURCHASE: "purchased", ADD_TO_CART: "added to cart" };

export const links = () => [
  { rel: "stylesheet", href: styles },
];

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;

  // 1. Fetch High-Level Stats
  const [totalWishlists, totalItems, guestSessions, totalPurchases, totalAdds] = await Promise.all([
    db.wishlist.count({ where: { shop } }),
    db.wishlistItem.count({ where: { wishlist: { shop } } }),
    db.wishlist.count({ where: { shop, customerId: null } }),
    db.analytics.count({ where: { shop, eventType: 'PURCHASE' } }),
    db.analytics.count({ where: { shop, eventType: 'ADD' } }),
  ]);

  // 2. Fetch Top Products by Variant ID from Analytics
  const topAnalytics = await db.analytics.groupBy({
    by: ['variantId'],
    where: { shop, eventType: 'ADD' },
    _count: { variantId: true },
    orderBy: { _count: { variantId: 'desc' } },
    take: 5
  });

  // 3. Fetch Recent Activity
  const recentActivity = await db.analytics.findMany({
    where: { shop },
    orderBy: { createdAt: 'desc' },
    take: 5,
  });

  // 4. Enrich Variant Data with Shopify Admin API
  const enrichedVariants = await Promise.all(topAnalytics.map(async (item) => {
    try {
      const gid = item.variantId.startsWith('gid://') ? item.variantId : `gid://shopify/ProductVariant/${item.variantId}`;
      const response = await admin.graphql(GET_VARIANT_DETAILS, { variables: { id: gid } });
      const { data: { productVariant: variant } } = await response.json();

      if (!variant) throw new Error("Variant not found");

      return {
        id: item.variantId,
        title: `${variant.product.title} ${variant.title !== 'Default Title' ? `- ${variant.title}` : ''}`,
        image: variant.image?.url || variant.product.featuredImage?.url || "https://cdn.shopify.com/s/assets/no-image-2048-5e88c1b20e087fb7bbe9a3771824e743c244f437e4f8ba93bbf7b11b53f7824c_thumb.gif",
        price: variant.price,
        count: item._count.variantId
      };
    } catch (e) {
      console.error(`Error fetching variant ${item.variantId}:`, e);
      return { id: item.variantId, title: "Deleted or Missing Variant", count: item._count.variantId, price: null };
    }
  }));

  let currency = null;
  try { currency = (await (await admin.graphql(`query AnalyticsShopCurrency { shop { currencyCode } }`)).json()).data?.shop?.currencyCode || null; }
  catch { /* Prices are shown without a currency. */ }

  // 5. Check Limit Status
  const limitStatus = await checkPlanLimit(shop);
  const roadmapFeaturesEnabled = roadmapForShop(shop);
  const revenue = roadmapFeaturesEnabled ? await revenueSummary(db, shop) : null;

  return {
    stats: {
      totalWishlists,
      totalItems,
      guestSessions,
      totalAdds,
      totalPurchases,
      conversion: totalAdds > 0 ? Math.round((totalPurchases / totalAdds) * 100) : 0
    },
    topProducts: enrichedVariants,
    currency,
    recentActivity,
    revenue,
    roadmapFeaturesEnabled,
    limitStatus
  };
};

export default function Analytics() {
  const { stats, topProducts, currency, recentActivity, limitStatus, revenue, roadmapFeaturesEnabled } = useLoaderData();
  const shopify = useAppBridge();
  const revalidator = useRevalidator();
  // The server and the first browser render must agree before React hydrates.
  // Use UTC initially, then show dates in the merchant's browser locale.
  const [localizeDates, setLocalizeDates] = useState(false);
  useEffect(() => setLocalizeDates(true), []);
  const formatDate = (value, dateOnly = false) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "Unavailable";
    if (localizeDates) return dateOnly ? date.toLocaleDateString() : date.toLocaleTimeString();
    return dateOnly ? date.toISOString().slice(0, 10) : `${date.toISOString().slice(11, 19)} UTC`;
  };

  const saveEvents = stats.totalAdds ?? 0;
  const purchaseEvents = stats.totalPurchases ?? 0;
  const maxActivity = Math.max(saveEvents, purchaseEvents, 1);
  const totalWishlists = Math.max(stats.totalWishlists ?? 0, 0);
  const guestWishlists = Math.min(Math.max(stats.guestSessions ?? 0, 0), totalWishlists);
  const registeredWishlists = totalWishlists - guestWishlists;
  const guestShare = totalWishlists > 0 ? guestWishlists / totalWishlists : 0;
  const donutCircumference = 2 * Math.PI * 42;


  const statCards = [
    {
      label: "Total Wishlists",
      value: stats.totalWishlists,
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
        </svg>
      )
    },
    {
      label: limitStatus.type === "lifetime" ? "Lifetime Actions" : "Current-cycle Actions",
      value: limitStatus.limit >= 9999999 ? `${limitStatus.used} / Unlimited` : `${limitStatus.used} / ${limitStatus.limit}`,
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
        </svg>
      )
    },
    {
      label: "Guest Sessions",
      value: stats.guestSessions,
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
          <circle cx="9" cy="7" r="4"></circle>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
          <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
        </svg>
      )
    },
    {
      label: "Purchase-to-save event ratio",
      value: `${stats.conversion}%`,
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10"></circle>
          <polyline points="12 8 8 12 12 16"></polyline>
          <line x1="16" y1="12" x2="8" y2="12"></line>
        </svg>
      )
    },
  ];

  return (
    <s-page heading="Wishlist Analytics">
      <s-button slot="primary-action" onClick={() => {
        revalidator.revalidate();
        shopify.toast.show("Refreshing analytics…");
      }}>
        Refresh Data
      </s-button>

      {/* ── Plan Limit Warnings ── */}
      {limitStatus?.isExceeded && (
        <s-section>
          <s-banner
            heading="Wishlist Actions Paused"
            tone="warning"
          >
            {limitStatus.planName === "Free" ? (
              <s-text>
                You&#39;ve used this month&#39;s Free plan limit of <b>{limitStatus.limit}</b> wishlist actions.
                Wishlist additions on your store are paused until <b>{formatDate(limitStatus.resetDate, true)}</b> or until you upgrade.
              </s-text>
            ) : (
              <s-text>
                You&#39;ve reached your monthly limit of <b>{limitStatus.limit}</b> wishlist actions on the <b>{limitStatus.planName}</b> plan.
                Wishlist additions are paused until your cycle resets on <b>{formatDate(limitStatus.resetDate, true)}</b>.
              </s-text>
            )}

            <Link
              slot="secondary-actions"
              className="quick-link-btn"
              to="/app/pricing"
            >
              Upgrade Plan
            </Link>
          </s-banner>
        </s-section>
      )}

      <div className="analytics-dashboard">
        {roadmapFeaturesEnabled && <section className="table-card" aria-label="Wishlist attributed order value">
          <h2>Wishlist attributed order value</h2>
          {revenue.totals.length ? revenue.totals.map(total => (
            <p key={total.currency}><strong>{total.currency} {total.amount}</strong></p>
          )) : <p>No priced wishlist purchases recorded yet.</p>}
          <p>Value of marked wishlist items when an order is created, after allocated discounts.
            Excludes shipping and added taxes; tax-inclusive prices retain included tax.
            Includes unpaid orders and does not subtract later refunds or cancellations.
            Each currency is shown separately.</p>
          {revenue.unpricedPurchases > 0 && <p>{revenue.unpricedPurchases} purchase events have no recorded amount and are excluded.</p>}
          <h3>Paid item value after recorded refunds</h3>
          {(revenue.reconciled || []).map(total => <p key={total.currency}><strong>{total.currency} {total.amount}</strong></p>)}
          {!revenue.reconciled?.length && <p>No reconciled paid item values yet.</p>}
          <p>Uses the latest observed Shopify payment and refund state. Excludes cancelled and unpaid orders.
            Partial payments, ambiguous edits, and conflicting updates are excluded. This is item attribution, not a cash settlement report.</p>
          {revenue.unreconciledPurchases > 0 && <p>{revenue.unreconciledPurchases} purchase events need reconciliation and are excluded from paid totals.</p>}
        </section>}
        {/* Header Section */}
        <div className="dashboard-header">
          <h1 className="dashboard-title">Performance Insights</h1>
          <p className="dashboard-subtitle">Monitor wishlist activity and popular saved products. The purchase-to-save ratio compares recorded purchase events with save events; it is not a unique-customer conversion rate or proof of additional sales.</p>
        </div>

        {/* Stats Grid */}
        <div className="stats-grid">
          {statCards.map((stat, index) => (
            <div key={index} className="stat-card">
              <div className="stat-icon-wrapper">
                {stat.icon}
              </div>
              <div className="stat-info">
                <span className="stat-label">{stat.label}</span>
                <span className="stat-value">{stat.value}</span>
              </div>
            </div>
          ))}
        </div>

        <section className="analytics-chart-grid" aria-label="Wishlist charts">
          <article className="analytics-chart-card" aria-labelledby="activity-chart-title">
            <div className="analytics-chart-heading">
              <div><p className="analytics-chart-kicker">ALL-TIME EVENTS</p><h2 className="panel-title" id="activity-chart-title">Save and purchase activity</h2></div>
              <span className="analytics-chart-symbol" aria-hidden="true">↗</span>
            </div>
            <p className="analytics-chart-caption">Recorded wishlist events across this store.</p>
            <div className="analytics-bars" role="img" aria-label={`All time: ${saveEvents.toLocaleString()} product saves and ${purchaseEvents.toLocaleString()} recorded wishlist purchase events`}>
              <div className="analytics-bar-row">
                <div className="analytics-bar-label"><span>Product saves</span><strong>{saveEvents.toLocaleString()}</strong></div>
                <div className="analytics-bar-track"><span className="analytics-bar-fill analytics-bar-fill--saves" style={{ width: `${(saveEvents / maxActivity) * 100}%` }} /></div>
              </div>
              <div className="analytics-bar-row">
                <div className="analytics-bar-label"><span>Purchase events</span><strong>{purchaseEvents.toLocaleString()}</strong></div>
                <div className="analytics-bar-track"><span className="analytics-bar-fill analytics-bar-fill--purchases" style={{ width: `${(purchaseEvents / maxActivity) * 100}%` }} /></div>
              </div>
            </div>
            <p className="analytics-chart-note">Purchase events are event counts. They do not confirm payment, unique orders, or sales caused by the app.</p>
          </article>

          <article className="analytics-chart-card analytics-audience-card" aria-labelledby="audience-chart-title">
            <div className="analytics-chart-heading">
              <div><p className="analytics-chart-kicker">WISHLIST MIX</p><h2 className="panel-title" id="audience-chart-title">Guest and registered</h2></div>
              <span className="analytics-chart-symbol analytics-chart-symbol--blue" aria-hidden="true">◉</span>
            </div>
            <p className="analytics-chart-caption">Current wishlist count by owner type.</p>
            <div className="analytics-donut-layout">
              <svg className="analytics-donut" viewBox="0 0 120 120" role="img" aria-label={`${registeredWishlists.toLocaleString()} registered and ${guestWishlists.toLocaleString()} guest wishlists`}>
                <circle className={`analytics-donut-track${totalWishlists === 0 ? " analytics-donut-track--empty" : ""}`} cx="60" cy="60" r="42" />
                <circle className="analytics-donut-guest" cx="60" cy="60" r="42" strokeDasharray={`${guestShare * donutCircumference} ${donutCircumference}`} transform="rotate(-90 60 60)" />
                <text x="60" y="57" textAnchor="middle" className="analytics-donut-total">{totalWishlists.toLocaleString()}</text>
                <text x="60" y="73" textAnchor="middle" className="analytics-donut-label">WISHLISTS</text>
              </svg>
              <div className="analytics-donut-legend">
                <div><span className="analytics-legend-dot analytics-legend-dot--registered" /><span>Registered</span><strong>{registeredWishlists.toLocaleString()}</strong></div>
                <div><span className="analytics-legend-dot analytics-legend-dot--guest" /><span>Guest</span><strong>{guestWishlists.toLocaleString()}</strong></div>
              </div>
            </div>
          </article>
        </section>

        {/* Two-Column Layout */}
        <div className="dashboard-layout">
          {/* Main Content Area */}
          <div className="main-content-panel">
            <div className="table-card">
              <div className="card-title-bar">
                <h2 className="panel-title">Top Wishlisted Products</h2>
                <span className="panel-badge">Popular Items</span>
              </div>
              {topProducts.length > 0 ? (
                <div className="table-responsive">
                  <table className="luxury-table">
                    <thead>
                      <tr>
                        <th style={{ textAlign: "left" }}>Product</th>
                        <th style={{ textAlign: "left" }}>Price</th>
                        <th style={{ textAlign: "right" }}>Wishlist Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {topProducts.map((product) => (
                        <tr key={product.id}>
                          <td>
                            <div className="product-cell">
                              <img src={product.image} alt={product.title} className="product-thumbnail" />
                              <span className="product-title">{product.title}</span>
                            </div>
                          </td>
                          <td className="product-price">{formatMoney(product.price, currency) || product.price || "—"}</td>
                          <td style={{ textAlign: "right" }}>
                            <span className="count-badge">{product.count}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="empty-state">
                  <p>No products wishlisted yet.</p>
                </div>
              )}
            </div>
          </div>

          {/* Sidebar Area */}
          <div className="sidebar-panel">
            <div className="sidebar-card">
              <h2 className="panel-title">Recent Activity</h2>
              <div className="activity-timeline">
                {recentActivity.length > 0 ? recentActivity.map((activity) => (
                  <div key={activity.id} className="timeline-item">
                    <div className="timeline-dot"></div>
                    <div className="timeline-content">
                      <p className="timeline-text">
                        Product <span className="highlight-id">#{activity.productId.slice(-4)}</span> was <span className="highlight-event">{EVENT_LABELS[activity.eventType] || activity.eventType.toLowerCase().replaceAll("_", " ")}</span>.
                      </p>
                      <span className="timeline-time">
                        {formatDate(activity.createdAt)}
                      </span>
                    </div>
                  </div>
                )) : (
                  <p className="empty-timeline">No recent activity.</p>
                )}
              </div>
            </div>

            <div className="sidebar-card quick-links-card">
              <h2 className="panel-title">Quick Links</h2>
              <div className="quick-links-list">
                <Link to="/app/settings" className="quick-link-btn">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="3"></circle>
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
                  </svg>
                  App Settings
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};

