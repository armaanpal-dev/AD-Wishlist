import { authenticate } from "../[shopify.server](http://shopify.server)";

export const action = async ({ request }) => {
  try {
    const { topic, shop, payload } = await authenticate.webhook(request);

    console.log(`✅ Webhook verified: ${topic} for ${shop}`);
    console.log("Payload:", payload);

    switch (topic) {
      case "CUSTOMERS_DATA_REQUEST":
      case "CUSTOMERS_REDACT":
      case "SHOP_REDACT":
        return new Response(null, { status: 200 });

      default:
        return new Response("Unhandled webhook topic", { status: 404 });
    }
  } catch (error) {
    console.error("❌ Webhook verification failed:", error);
    console.error("❌ Error message:", error?.message);
    return new Response("Unauthorized", { status: 401 });
  }
};
