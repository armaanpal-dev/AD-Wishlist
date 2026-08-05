import db from "../db.server";
import { PLAN_LIMITS } from "../billingPlanText/planLimits";

// List of stores that get auto full access without requiring billing subscription
const FULL_ACCESS_STORES = [
  "thedressoutletuk.myshopify.com",
  "thedressoutlet.myshopify.com",
];

/**
 * Calculates the current wishlist usage for a shop based on its plan.
 * @param {string} shop - The shop domain
 */
export async function checkPlanLimit(shop) {
  // Check if shop is in full access override list
  const isFullAccessStore = FULL_ACCESS_STORES.some(
    (domain) => domain.toLowerCase() === shop?.toLowerCase()
  );

  if (isFullAccessStore) {
    return {
      planName: "VIP Unlimited",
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
  const plan = await db.plan.findUnique({ where: { shop } });
  
  const planName = plan?.planName || "Free";
  const limitConfig = PLAN_LIMITS[planName] || PLAN_LIMITS["Free"];
  
  let usageCount = 0;
  let lastResetDate = null;

  if (limitConfig.type === "lifetime") {
    // Free Plan: Count all ADD events ever
    usageCount = await db.analytics.count({
      where: { 
        shop, 
        eventType: "ADD" 
      }
    });
  } else {
    // Paid Plans: Count ADD events in current billing cycle
    // If we don't have a currentPeriodEnd, fallback to start of current month
    if (plan?.currentPeriodEnd) {
      // Shopify's currentPeriodEnd is the NEXT billing date.
      // We want to count from 1 month BEFORE that.
      const resetDate = new Date(plan.currentPeriodEnd);
      resetDate.setMonth(resetDate.getMonth() - 1);
      lastResetDate = resetDate;
    } else {
      const fallbackDate = new Date();
      fallbackDate.setDate(1);
      fallbackDate.setHours(0, 0, 0, 0);
      lastResetDate = fallbackDate;
    }

    usageCount = await db.analytics.count({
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

