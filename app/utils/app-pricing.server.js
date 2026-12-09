import db from "../db.server";
import { STARTER_MONTHLY, STARTER_ANNUAL, PRO_MONTHLY, PRO_ANNUAL } from "../billingPlanText/planNames";

// Shopify App Pricing (formerly "managed pricing"). Plans, prices and trials are set in
// the Partner Dashboard and Shopify hosts the plan selection page, so this app never
// creates or cancels charges itself. Which plan a store is on comes from one of two places:
// - The Partner API's activeSubscription query, when any SHOPIFY_PARTNER_* variable is
//   set. Shopify's docs recommend it: it reports the plan the merchant pays for now.
// - Otherwise the store's own Admin API (currentAppInstallation.activeSubscriptions),
//   which needs no setup. Shopify's docs say it follows the charge rather than the
//   billing: after a downgrade that waits for the end of the billing cycle it already
//   shows the lower plan, and after a scheduled cancellation it shows no plan, so the
//   store loses paid features up to one billing cycle early.
// https://shopify.dev/docs/apps/launch/billing/shopify-app-pricing
export const PARTNER_API_VERSION = "2026-07";

const SHOP_DOMAIN = /^([a-z0-9][a-z0-9-]*)\.myshopify\.com$/;
const APP_HANDLE = /^[a-z0-9][a-z0-9-]{0,99}$/;
const FREE_PLAN_NAMES = ["Free", "Custom Free"];
const PARTNER_VARIABLES = ["SHOPIFY_PARTNER_ID", "SHOPIFY_PARTNER_API_ACCESS_TOKEN", "SHOPIFY_PARTNER_APP_ID"];

const SHOP_ID_QUERY = `#graphql
  query AppPricingShopId { shop { id } }
`;
const INSTALLATION_QUERY = `#graphql
  query AppPricingInstallation {
    currentAppInstallation {
      app { handle }
      activeSubscriptions {
        id
        name
        status
        currentPeriodEnd
        lineItems { plan { pricingDetails { __typename ... on AppRecurringPricing { interval } } } }
      }
    }
  }
`;
const ACTIVE_SUBSCRIPTION_QUERY = `query ActiveSubscription($appId: ID!, $shopId: ID!) {
  activeSubscription(appId: $appId, shopId: $shopId) {
    billingPeriod
    trialEndsAt
    currentBillingCycle { endTime }
    items { handle description }
    legacySubscriptionId
  }
}`;

// The Shopify-hosted page where merchants choose, change or cancel their plan.
export function planSelectionUrl(shop, appHandle) {
  const store = SHOP_DOMAIN.exec(String(shop || "").toLowerCase())?.[1];
  if (!store) throw new Error("A valid myshopify.com shop domain is required for the plan selection page");
  const handle = String(appHandle || "").trim();
  if (!APP_HANDLE.test(handle)) throw new Error("The app handle must be lowercase letters, numbers and hyphens");
  return `https://admin.shopify.com/store/${store}/charges/${handle}/pricing_plans`;
}

// Uses SHOPIFY_APP_HANDLE when it is set, otherwise asks Shopify for the app's handle.
export async function planSelectionPageUrl({ admin, shop, env = process.env }) {
  const configured = String(env.SHOPIFY_APP_HANDLE || "").trim();
  return planSelectionUrl(shop, configured || (await readInstallation(admin)).app?.handle);
}

// True when any Partner API variable is set. A partial set is reported as an error by
// partnerApiSettings rather than silently falling back to the Admin API.
export function usesPartnerApi(env = process.env) {
  return PARTNER_VARIABLES.some(name => String(env[name] || "").trim());
}

async function readInstallation(admin) {
  const result = await (await admin.graphql(INSTALLATION_QUERY)).json();
  const installation = result?.data?.currentAppInstallation;
  if (result?.errors || !installation) throw new Error("Unable to read the app installation from Shopify");
  return installation;
}

// Converts the Admin API's active subscription to the Partner API's shape, so one plan
// mapping and one save path serve both. A frozen subscription counts as no subscription.
export function subscriptionFromInstallation(installation) {
  const active = (installation?.activeSubscriptions || []).find(item => item?.status === "ACTIVE");
  if (!active) return null;
  const annual = (active.lineItems || []).some(item => item?.plan?.pricingDetails?.interval === "ANNUAL");
  return {
    billingPeriod: annual ? "ANNUAL" : "EVERY_30_DAYS",
    currentBillingCycle: active.currentPeriodEnd ? { endTime: active.currentPeriodEnd } : null,
    items: [{ handle: null, description: active.name || "" }],
    legacySubscriptionId: active.id || null,
  };
}

export function partnerApiSettings(env = process.env) {
  const partnerId = String(env.SHOPIFY_PARTNER_ID || "").trim();
  const accessToken = String(env.SHOPIFY_PARTNER_API_ACCESS_TOKEN || "").trim();
  const appValue = String(env.SHOPIFY_PARTNER_APP_ID || "").trim();
  const appNumber = /^\d{1,20}$/.test(appValue) ? appValue : /^gid:\/\/shopify\/App\/(\d{1,20})$/.exec(appValue)?.[1];
  const problems = [
    !/^\d{1,20}$/.test(partnerId) && "SHOPIFY_PARTNER_ID (the number in the Partner Dashboard URL)",
    !accessToken && "SHOPIFY_PARTNER_API_ACCESS_TOKEN (a Partner API client token with Manage apps)",
    !appNumber && "SHOPIFY_PARTNER_APP_ID (the app's number in its Partner Dashboard URL)",
  ].filter(Boolean);
  if (problems.length) throw new Error(`Shopify App Pricing is not configured. Set ${problems.join(", ")}.`);
  return { partnerId, accessToken, appId: `gid://shopify/App/${appNumber}` };
}

// Returns the store's active subscription, or null when it has none. Throws when the
// answer is unknown (throttled, network or GraphQL error), so callers keep the saved
// plan instead of downgrading a paying store.
export async function fetchActiveSubscription(shopId, { env = process.env, transport = fetch } = {}) {
  const { partnerId, accessToken, appId } = partnerApiSettings(env);
  const response = await transport(`https://partners.shopify.com/${partnerId}/api/${PARTNER_API_VERSION}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": accessToken },
    body: JSON.stringify({ query: ACTIVE_SUBSCRIPTION_QUERY, variables: { appId, shopId } }),
    redirect: "error",
    ...(typeof AbortSignal !== "undefined" && AbortSignal.timeout ? { signal: AbortSignal.timeout(15000) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || result.errors || !result.data || !Object.hasOwn(result.data, "activeSubscription")) {
    throw new Error(`Partner API activeSubscription failed (${response.status ?? "no status"})`);
  }
  return result.data.activeSubscription;
}

// Maps a Shopify App Pricing subscription to this app's internal plan names, which the
// usage limits and feature checks use. Plans are matched by the words "starter" or "pro"
// in the plan's handle or description (the plan name, on the Admin API), and yearly
// billing selects the Annual variant.
// Anything else (no subscription, the Free plan, the $0 private test plan) is Free.
export function planNameForSubscription(subscription) {
  if (!subscription) return "Free";
  const words = new Set((subscription.items || [])
    .flatMap(item => [item?.handle, item?.description])
    .join(" ").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  const annual = subscription.billingPeriod === "ANNUAL";
  if (words.has("pro")) return annual ? PRO_ANNUAL : PRO_MONTHLY;
  if (words.has("starter")) return annual ? STARTER_ANNUAL : STARTER_MONTHLY;
  return "Free";
}

async function partnerSubscription({ admin, env, transport }) {
  partnerApiSettings(env); // report missing Partner variables before calling Shopify
  const shopResult = await (await admin.graphql(SHOP_ID_QUERY)).json();
  const shopId = shopResult?.data?.shop?.id;
  if (shopResult?.errors || !shopId) throw new Error("Unable to read the shop ID for the subscription check");
  return fetchActiveSubscription(shopId, { env, ...(transport ? { transport } : {}) });
}

// Reads the store's current plan from Shopify and saves it to the Plan table, which the
// storefront limits read. Throws without writing when Shopify's answer is unknown.
export async function syncShopPlan({ admin, shop, env = process.env, transport, client = db }) {
  const subscription = usesPartnerApi(env)
    ? await partnerSubscription({ admin, env, transport })
    : subscriptionFromInstallation(await readInstallation(admin));
  const planName = planNameForSubscription(subscription);
  if (planName === "Free") {
    if (subscription) console.warn("[Billing] Subscription treated as Free:", JSON.stringify(subscription.items || []));
    await client.plan.updateMany({
      where: { shop, planName: { notIn: FREE_PLAN_NAMES } },
      data: { planName: "Free", status: "ACTIVE", subscriptionId: null, currentPeriodEnd: null },
    });
    return { planName, subscription };
  }
  const endTime = subscription.currentBillingCycle?.endTime;
  const plan = {
    planName, status: "ACTIVE",
    subscriptionId: subscription.legacySubscriptionId || null,
    currentPeriodEnd: endTime ? new Date(endTime) : null,
  };
  await client.plan.upsert({ where: { shop }, update: plan, create: { shop, ...plan } });
  return { planName, subscription };
}
