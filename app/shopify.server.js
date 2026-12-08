import "@shopify/shopify-app-react-router/adapters/node";
import {
  ApiVersion,
  AppDistribution,
  BillingInterval,
  shopifyApp,
} from "@shopify/shopify-app-react-router/server";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import prisma from "./db.server";
import { authorizeAdminContext } from "./utils/access.server";

import { STARTER_MONTHLY, STARTER_ANNUAL, PRO_MONTHLY, PRO_ANNUAL } from "./billingPlanText/planNames";
import { PLAN_PRICES, TRIAL_DAYS } from "./billingPlanText/planDetails";
export { STARTER_MONTHLY, STARTER_ANNUAL, PRO_MONTHLY, PRO_ANNUAL };

const shopify = shopifyApp({
  apiKey: process.env.SHOPIFY_API_KEY,
  apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
  apiVersion: ApiVersion.April26,
  scopes: process.env.SCOPES?.split(","),
  appUrl: process.env.SHOPIFY_APP_URL || "",
  authPathPrefix: "/auth",
  sessionStorage: new PrismaSessionStorage(prisma),
  distribution: AppDistribution.AppStore,

   billing: {
    [STARTER_MONTHLY]: {
      lineItems: [
        {
          amount: PLAN_PRICES[STARTER_MONTHLY],
          currencyCode: 'USD',
          interval: BillingInterval.Every30Days,
        },
      ],
      trialDays: TRIAL_DAYS,
    },
    [STARTER_ANNUAL]: {
      lineItems: [
        {
          amount: PLAN_PRICES[STARTER_ANNUAL],
          currencyCode: 'USD',
          interval: BillingInterval.Annual,
        },
      ],
      trialDays: TRIAL_DAYS,
    },
    [PRO_MONTHLY]: {
      lineItems: [
        {
          amount: PLAN_PRICES[PRO_MONTHLY],
          currencyCode: 'USD',
          interval: BillingInterval.Every30Days,
        },
      ],
      trialDays: TRIAL_DAYS,
    },
    [PRO_ANNUAL]: {
      lineItems: [
        {
          amount: PLAN_PRICES[PRO_ANNUAL],
          currencyCode: 'USD',
          interval: BillingInterval.Annual,
        },
      ],
      trialDays: TRIAL_DAYS,
    },
  },

  future: {
    expiringOfflineAccessTokens: true,
  },
  ...(process.env.SHOP_CUSTOM_DOMAIN
    ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
    : {}),
});

export default shopify;
export const apiVersion = ApiVersion.April26;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const authenticate = {
  ...shopify.authenticate,
  admin: async request => authorizeAdminContext(await shopify.authenticate.admin(request), request),
};
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStorage = shopify.sessionStorage;
