import { authenticate } from "../shopify.server";
import { syncShopPlan } from "../utils/app-pricing.server";

// Shopify App Pricing still sends APP_SUBSCRIPTIONS_UPDATE, but only as a signal: the
// plan itself is read again from the Partner API, so an older event cannot overwrite a
// newer plan. Changes made outside this webhook are picked up on the pricing page.
export async function action({ request }) {
  const { shop, admin } = await authenticate.webhook(request);
  if (!admin) return new Response(null, { status: 200 });
  try {
    await syncShopPlan({ admin, shop });
  } catch (error) {
    console.error("[Billing] Subscription webhook could not verify the plan:", error);
    throw new Response("Unable to verify subscriptions", { status: 503 });
  }
  return new Response(null, { status: 200 });
}
