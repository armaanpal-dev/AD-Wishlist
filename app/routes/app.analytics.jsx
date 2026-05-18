import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { useLoaderData } from "react-router";
import db from "../db.server";
import { GET_VARIANT_DETAILS } from "../graphQl/query";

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
      return { id: item.variantId, title: "Deleted or Missing Variant", count: item._count.variantId, price: "0.00" };
    }
  }));

  // 5. Check Limit Status
  const { checkPlanLimit } = await import("../utils/planLimit.server");
  const limitStatus = await checkPlanLimit(shop);

  return {
    stats: {
      totalWishlists,
      totalItems,
      guestSessions,
      conversion: totalAdds > 0 ? Math.round((totalPurchases / totalAdds) * 100) : 0 
    },
    topProducts: enrichedVariants,
    recentActivity,
    limitStatus
  };
};

export default function Analytics() {
  const { stats, topProducts, recentActivity, limitStatus } = useLoaderData();
  const shopify = useAppBridge();

  console.log(limitStatus,"limitStatuslimitStatus")

  const statCards = [
    { label: "Total Wishlists", value: stats.totalWishlists },
    { label: "Lifetime Actions", value: `${limitStatus.used} / ${limitStatus.type === 'lifetime' ? limitStatus.limit : 'Monthly'}` },
    { label: "Guest Sessions", value: stats.guestSessions },
    { label: "Conversions", value: `${stats.conversion}%` },
  ];

  return (
    <s-page heading="Wishlist Analytics">
      <s-button slot="primary-action" onClick={() => shopify.toast.show("Data is live!")}>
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
                You've reached the lifetime limit of <b>5</b> wishlist actions for the Free plan. 
                Wishlist additions on your store are currently paused.
              </s-text>
            ) : (
              <s-text>
                You've reached your monthly limit of <b>{limitStatus.limit}</b> wishlist actions on the <b>{limitStatus.planName}</b> plan.
                Wishlist additions are paused until your cycle resets on <b>{new Date(limitStatus.resetDate).toLocaleDateString()}</b>.
              </s-text>
            )}
            
            <s-button
              slot="secondary-actions"
              variant="secondary"
              onClick={() => window.location.href = "/app"}
            >
              Upgrade Plan
            </s-button>
          </s-banner>
        </s-section>
      )}

      {/* Stats Grid */}
      <s-section>
        <s-stack direction="inline" gap="base" wrap="true">
          {statCards.map((stat, index) => (
            <s-box
              key={index}
              padding="base"
              borderWidth="base"
              borderRadius="base"
              background="surface"
              style={{ minWidth: "200px", flex: "1" }}
            >
              <s-stack direction="block" gap="extra-tight">
                <s-text variant="body-sm" color="subdued">{stat.label}</s-text>
                <s-stack direction="inline" align="center" gap="tight">
                  <s-heading variant="heading-lg">{stat.value}</s-heading>
                </s-stack>
              </s-stack>
            </s-box>
          ))}
        </s-stack>
      </s-section>

      {/* Top Products Table */}
      <s-section heading="Top Wishlisted Products">
        <s-box padding="none" borderWidth="base" borderRadius="base" background="surface">
          {topProducts.length > 0 ? (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #e1e3e5" }}>
                  <th style={{ padding: "12px 16px" }}>Product</th>
                  <th style={{ padding: "12px 16px" }}>Price</th>
                  <th style={{ padding: "12px 16px", textAlign: "right" }}>Wishlist Count</th>
                </tr>
              </thead>
              <tbody>
                {topProducts.map((product) => (
                  <tr key={product.id} style={{ borderBottom: "1px solid #e1e3e5" }}>
                    <td style={{ padding: "12px 16px" }}>
                      <s-stack direction="inline" gap="tight" align="center">
                        <img src={product.image} alt={product.title} style={{ width: "40px", height: "40px", borderRadius: "4px", objectFit: "cover" }} />
                        <s-text weight="bold">{product.title}</s-text>
                      </s-stack>
                    </td>
                    <td style={{ padding: "12px 16px" }}>${product.price}</td>
                    <td style={{ padding: "12px 16px", textAlign: "right" }}>
                      <s-text weight="bold">{product.count}</s-text>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <s-box padding="base" textAlign="center">
              <s-text color="subdued">No products wishlisted yet.</s-text>
            </s-box>
          )}
        </s-box>
      </s-section>

      {/* Recent Activity Sidebar */}
      <s-section slot="aside" heading="Recent Activity">
        <s-stack direction="block" gap="base">
          {recentActivity.length > 0 ? recentActivity.map((activity) => (
            <s-box key={activity.id} padding="tight" borderWidth="none" background="subdued" borderRadius="base">
              <s-stack direction="block" gap="extra-tight">
                <s-text variant="body-sm">
                   Product <b>#{activity.productId.slice(-4)}</b> was <b>{activity.eventType.toLowerCase()}ed</b>.
                </s-text>
                <s-text variant="body-xs" color="subdued">
                  {new Date(activity.createdAt).toLocaleTimeString()}
                </s-text>
              </s-stack>
            </s-box>
          )) : (
            <s-text variant="body-sm" color="subdued">No recent activity.</s-text>
          )}
        </s-stack>
      </s-section>

      <s-section slot="aside" heading="Quick Links">
        <s-unordered-list>
          <s-list-item>
            <s-link href="/app/settings">App Settings</s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="https://shopify.dev" target="_blank">Documentation</s-link>
          </s-list-item>
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
