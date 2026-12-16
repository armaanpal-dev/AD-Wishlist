import db from "../db.server";
import { PLAN_LIMITS } from "../billingPlanText/planLimits";

export async function hasIntegrationAccess(shop) {
  const status = await checkPlanLimit(shop);
  return status.planName !== "Free" && !status.isExceeded;
}

export async function requireIntegrationAccess(shop) {
  if (!(await hasIntegrationAccess(shop))) throw new Response("An active paid plan with remaining usage is required", { status: 403 });
}

// Stores that get free Pro access without a billing subscription. Empty by default;
// add exact "store.myshopify.com" domains here only for stores AD Wishlist chooses to
// grant complimentary access.
const FULL_ACCESS_STORES = [];

/**
 * Calculates the current wishlist usage for a shop based on its plan.
 * @param {string} shop - The shop domain
 */
export async function checkPlanLimit(shop, client = db, fullAccessStores = FULL_ACCESS_STORES, now = new Date()) {
  // Check if shop is in full access override list
  const isFullAccessStore = fullAccessStores.some(
    (domain) => domain.toLowerCase() === shop?.toLowerCase()
  );

  if (isFullAccessStore) {
    return {
      planName: "Pro Monthly",
      limit: 9999999,
      used: 0,
      remaining: 9999999,
      isExceeded: false,
      type: "monthly",
      resetDate: null,
      isVip: true,
    };
  }

  // 1. Get shop's current plan from DB
  const plan = await client.plan.findUnique({ where: { shop } });
  
  const planName = plan?.status === "ACTIVE" && Object.hasOwn(PLAN_LIMITS, plan.planName) ? plan.planName : "Free";
  const limitConfig = PLAN_LIMITS[planName] || PLAN_LIMITS["Free"];
  
  let usageCount = 0;
  let lastResetDate = null;
  let nextResetDate = null;

  if (limitConfig.type === "lifetime") {
    // Lifetime limit: count all ADD events ever
    usageCount = await client.analytics.count({
      where: { 
        shop, 
        eventType: "ADD" 
      }
    });
  } else {
    // Monthly limit: count ADD events in the current cycle. Paid monthly plans use
    // Shopify's billing cycle. Free (including a store whose paid plan was cancelled)
    // and annual plans use the calendar month in UTC, so an old subscription date
    // can never keep a store locked.
    if (plan?.currentPeriodEnd && planName !== "Free" && !planName.includes("Annual")) {
      // Shopify's currentPeriodEnd is the NEXT billing date, and monthly subscriptions
      // use Shopify's 30-day interval. Shopify sends no webhook when a subscription simply
      // renews, so a stored date that has passed is moved on by whole billing periods.
      const period = 30 * 86400000;
      const stored = new Date(plan.currentPeriodEnd).getTime();
      const end = stored > now.getTime() ? stored : stored + (Math.floor((now.getTime() - stored) / period) + 1) * period;
      lastResetDate = new Date(end - period);
      nextResetDate = new Date(end);
    } else {
      lastResetDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      nextResetDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    }

    usageCount = await client.analytics.count({
      where: {
        shop,
        eventType: "ADD",
        createdAt: { gte: lastResetDate }
      }
    });
  }

  const isExceeded = usageCount >= limitConfig.limit;

  return {
    planName,
    limit: limitConfig.limit,
    used: usageCount,
    remaining: Math.max(0, limitConfig.limit - usageCount),
    isExceeded,
    type: limitConfig.type,
    resetDate: nextResetDate,
  };
}

