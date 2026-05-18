import { authenticate } from "../shopify.server";

export const action = async ({ request }) => {
  try {
    const { topic, shop, payload } = await authenticate.webhook(request);

    console.log(`✅ Webhook verified: ${topic} for ${shop}`);
    console.log("Payload:", payload);

    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("❌ Webhook verification failed:", error);
    console.error("❌ Error message:", error?.message);
    console.error("❌ Error stack:", error?.stack);

    return new Response("Unauthorized", { status: 401 });
  }
};
