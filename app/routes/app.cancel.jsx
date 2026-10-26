import { isTestBilling } from "../utils/billing.server";
import { redirect } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

// Cancellation changes billing and must be explicitly submitted.
export const loader = async ({ request }) => {
  await authenticate.admin(request);
  return new Response("Use POST to cancel", { status: 405, headers: { Allow: "POST" } });
};

export const action = async ({ request }) => {
  return cancelSubscription(request);
};

async function cancelSubscription(request) {
  const { billing, session } = await authenticate.admin(request);
  const shop = session.shop;

  const billingCheck = await billing.check();
  const subscription = billingCheck.appSubscriptions[0];

  if (!subscription) {
    console.warn("[Billing] No active subscription to cancel.");
    return redirect("/app");
  }

  console.log("[Billing] Cancelling subscription:", subscription.id);

  await billing.cancel({
    subscriptionId: subscription.id,
    isTest: isTestBilling(),
    prorate: true,
  });

  // Reset plan in DB to Free after cancellation
  await db.plan.upsert({
    where: { shop },
    update: { planName: "Free", status: "ACTIVE", subscriptionId: null, currentPeriodEnd: null },
    create: { shop, planName: "Free", status: "ACTIVE" },
  });

  console.log("[Billing] Subscription cancelled. Plan reset to Free for:", shop);
  return redirect("/app");
}
