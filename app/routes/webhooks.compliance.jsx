import { authenticate } from "../shopify.server";

export const action = async ({ request }) => {
  try {
    const { topic, shop } = await authenticate.webhook(request);
    console.log(`✅ Webhook verified: ${topic} for ${shop}`);
    return new Response(null, { status: 200 });
  } catch (error) {
    console.error("❌ Webhook verification failed:", error.message);
    return new Response(null, { status: 401 });
  }
};
