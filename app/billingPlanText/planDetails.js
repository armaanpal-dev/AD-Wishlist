import { STARTER_MONTHLY, STARTER_ANNUAL, PRO_MONTHLY, PRO_ANNUAL } from "./planNames";

// AD Wishlist prices (USD) and the free-trial length, as shown on the in-app pricing page
// (text.js). Charges come from Shopify App Pricing, so the plans in the Partner Dashboard
// must be set to these same values; this file does not change what merchants pay.
export const PLAN_PRICES = Object.freeze({
  [STARTER_MONTHLY]: 21,
  [STARTER_ANNUAL]: 217,
  [PRO_MONTHLY]: 49,
  [PRO_ANNUAL]: 506,
});
export const ANNUAL_DISCOUNT_PERCENT = 14;
export const TRIAL_DAYS = 3;
