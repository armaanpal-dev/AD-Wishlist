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
export async function checkPlanLimit(shop, client = db, fullAccessStores = FULL_ACCESS_STORES) {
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

  if (limitConfig.type === "lifetime") {
    // Free Plan: Count all ADD events ever
    usageCount = await client.analytics.count({
      where: { 
        shop, 
        eventType: "ADD" 
      }
    });
  } else {
    // Paid Plans: Count ADD events in current billing cycle
    // If we don't have a currentPeriodEnd, fallback to start of current month
    if (plan?.currentPeriodEnd && !planName.includes("Annual")) {
      // Shopify's currentPeriodEnd is the NEXT billing date.
      // Monthly subscriptions use Shopify's 30-day interval.
      const resetDate = new Date(plan.currentPeriodEnd);
      resetDate.setUTCDate(resetDate.getUTCDate() - 30);
      lastResetDate = resetDate;
    } else {
      const fallbackDate = new Date();
      fallbackDate.setUTCDate(1);
      fallbackDate.setUTCHours(0, 0, 0, 0);
      lastResetDate = fallbackDate;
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
    resetDate: plan?.currentPeriodEnd || null,
  };
}

