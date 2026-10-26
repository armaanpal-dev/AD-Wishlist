export function isTestBilling() {
  return process.env.SHOPIFY_BILLING_TEST === "true";
}
