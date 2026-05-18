import "@shopify/shopify-app-react-router/adapters/node";
import {
  ApiVersion,
  AppDistribution,
  shopifyApp,
  BillingInterval
} from "@shopify/shopify-app-react-router/server";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import prisma from "./db.server";

import { STARTER_MONTHLY, STARTER_ANNUAL, PRO_MONTHLY, PRO_ANNUAL } from "./billingPlanText/planNames";
export { STARTER_MONTHLY, STARTER_ANNUAL, PRO_MONTHLY, PRO_ANNUAL };

const shopify = shopifyApp({
  apiKey: process.env.SHOPIFY_API_KEY,
  apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
  apiVersion: ApiVersion.October24,
  scopes: process.env.SCOPES?.split(","),
  appUrl: process.env.SHOPIFY_APP_URL || "",
  authPathPrefix: "/auth",
  sessionStorage: new PrismaSessionStorage(prisma),
  distribution: AppDistribution.AppStore,
  billing: {
    [STARTER_MONTHLY]: {
      lineItems: [
        {
          amount: 15.00,
          currencyCode: 'USD',
          interval: BillingInterval.Every30Days,
        },
      ],
      trialDays: 7,
    },
    [STARTER_ANNUAL]: {
      lineItems: [
        {
          amount: 150.00,
          currencyCode: 'USD',
          interval: BillingInterval.Annual,
        },
      ],
      trialDays: 7,
    },
    [PRO_MONTHLY]: {
      lineItems: [
        {
          amount: 39.00,
          currencyCode: 'USD',
          interval: BillingInterval.Every30Days,
        },
      ],
      trialDays: 7,
    },
    [PRO_ANNUAL]: {
      lineItems: [
        {
          amount: 390.00,
          currencyCode: 'USD',
          interval: BillingInterval.Annual,
        },
      ],
      trialDays: 7,
    },
  },
  // webhooks: {
  //   CUSTOMERS_DATA_REQUEST: {
  //     deliveryMethod: "http",
  //     callbackUrl: "/webhooks/compliance",
  //   },
  //   CUSTOMERS_REDACT: {
  //     deliveryMethod: "http",
  //     callbackUrl: "/webhooks/compliance",
  //   },
  //   SHOP_REDACT: {
  //     deliveryMethod: "http",
  //     callbackUrl: "/webhooks/compliance",
  //   },
  // },
  future: {
    expiringOfflineAccessTokens: true,
  },
  ...(process.env.SHOP_CUSTOM_DOMAIN
    ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
    : {}),
});

export default shopify;
export const apiVersion = ApiVersion.October24;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const authenticate = shopify.authenticate;
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStorage = shopify.sessionStorage;
