import { authenticate } from "../shopify.server";
import db from "../db.server";
import { GET_ACTIVE_SUBSCRIPTIONS } from "../graphQl/query";

export async function action({ request }) {
  const { shop, admin } = await authenticate.webhook(request);
  if (!admin) return new Response(null, { status: 200 });
  // Query current state so an older cancellation cannot overwrite a newer plan.
  const result = await (await admin.graphql(GET_ACTIVE_SUBSCRIPTIONS)).json();
  if (result.errors || !result.data?.currentAppInstallation) throw new Response("Unable to verify subscriptions", { status: 503 });
  const active = result.data.currentAppInstallation.activeSubscriptions[0];
  const plan = active ? {
    planName: active.name, subscriptionId: active.id, status: "ACTIVE",
    currentPeriodEnd: active.currentPeriodEnd ? new Date(active.currentPeriodEnd) : null,
  } : { planName: "Free", status: "ACTIVE", subscriptionId: null, currentPeriodEnd: null };
  if (active) await db.plan.upsert({ where: { shop }, update: plan, create: { shop, ...plan } });
  else await db.plan.updateMany({ where: { shop, planName: { notIn: ["Free", "Custom Free"] } }, data: plan });
  return new Response(null, { status: 200 });
}
