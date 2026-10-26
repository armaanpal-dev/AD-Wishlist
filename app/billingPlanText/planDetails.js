import { STARTER_MONTHLY, STARTER_ANNUAL, PRO_MONTHLY, PRO_ANNUAL } from "./planNames";

/**
 * Maps a plan name to its Shopify recurring pricing details.
 * Used when calling the AppSubscriptionCreate GraphQL mutation.
 */
export function getPlanDetails(planName) {
  const plans = {
    [STARTER_MONTHLY]: { price: { amount: 15.00, currencyCode: "USD" }, interval: "EVERY_30_DAYS" },
    [STARTER_ANNUAL]:  { price: { amount: 150.00, currencyCode: "USD" }, interval: "ANNUAL" },
    [PRO_MONTHLY]:     { price: { amount: 39.00, currencyCode: "USD" }, interval: "EVERY_30_DAYS" },
    [PRO_ANNUAL]:      { price: { amount: 390.00, currencyCode: "USD" }, interval: "ANNUAL" },
  };
  if (!Object.hasOwn(plans, planName)) throw new Error("Unknown subscription plan");
  return plans[planName];
}

/**
 * Builds the returnUrl for post-billing redirect.
 * Format: https://admin.shopify.com/store/{store-name}/apps/{app-handle}
 * (back to the app home/pricing page)
 */
export function getBillingReturnUrl(shop) {
  // Extract store name from myshopify domain: "my-store.myshopify.com" -> "my-store"
  const storeName = shop.replace(".myshopify.com", "");
  return `https://admin.shopify.com/store/${storeName}/apps/wishlist-growth-new/app`;
}
