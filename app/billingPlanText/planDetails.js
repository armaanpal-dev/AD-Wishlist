import { STARTER_MONTHLY, STARTER_ANNUAL, PRO_MONTHLY, PRO_ANNUAL } from "./planNames";

// The only place AD Wishlist prices (USD) and the free-trial length are set. The pricing
// page (text.js), Shopify's billing config (shopify.server.js) and the subscription
// request below all read these values, so they cannot drift apart.
export const PLAN_PRICES = Object.freeze({
  [STARTER_MONTHLY]: 21,
  [STARTER_ANNUAL]: 210,
  [PRO_MONTHLY]: 49,
  [PRO_ANNUAL]: 490,
});
export const TRIAL_DAYS = 3;

/**
 * Maps a plan name to its Shopify recurring pricing details.
 * Used when calling the AppSubscriptionCreate GraphQL mutation.
 */
export function getPlanDetails(planName) {
  const plans = {
    [STARTER_MONTHLY]: { price: { amount: PLAN_PRICES[STARTER_MONTHLY], currencyCode: "USD" }, interval: "EVERY_30_DAYS" },
    [STARTER_ANNUAL]:  { price: { amount: PLAN_PRICES[STARTER_ANNUAL], currencyCode: "USD" }, interval: "ANNUAL" },
    [PRO_MONTHLY]:     { price: { amount: PLAN_PRICES[PRO_MONTHLY], currencyCode: "USD" }, interval: "EVERY_30_DAYS" },
    [PRO_ANNUAL]:      { price: { amount: PLAN_PRICES[PRO_ANNUAL], currencyCode: "USD" }, interval: "ANNUAL" },
  };
  if (!Object.hasOwn(plans, planName)) throw new Error("Unknown subscription plan");
  return plans[planName];
}

/**
 * Builds the returnUrl for post-billing redirect.
 * Format: https://admin.shopify.com/store/{store-name}/apps/{client-id}/app
 * (back to the app home/pricing page). Shopify Admin accepts the app's client ID
 * (SHOPIFY_API_KEY) in place of its handle, so this follows whichever app is configured.
 */
export function getBillingReturnUrl(shop, apiKey) {
  if (!apiKey) throw new Error("SHOPIFY_API_KEY is required to build the billing return URL");
  // Extract store name from myshopify domain: "my-store.myshopify.com" -> "my-store"
  const storeName = shop.replace(".myshopify.com", "");
  return `https://admin.shopify.com/store/${storeName}/apps/${apiKey}/app`;
}
