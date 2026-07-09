import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }) => {
  const { shop, session, topic, payload } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  // Webhook requests can trigger multiple times and after an app has already been uninstalled.
  // If this webhook already ran, the session may have been deleted previously.
  if (session) {
    const lineItems = payload.line_items || [];
    
    for (const item of lineItems) {
      const properties = item.properties || [];
      const hasPurchaseEvent = properties.some(p => p.name === "_eventType" && p.value === "PURCHASE");
      
      if (hasPurchaseEvent) {
        const orderId = String(payload.id);
        const variantId = String(item.variant_id);
        const wishlistIdProp = properties.find(p => p.name === "_wishlistId");
        const wishlistId = wishlistIdProp ? wishlistIdProp.value : null;
        
        const existing = await db.analytics.findFirst({
          where: { shop, orderId, variantId, eventType: "PURCHASE" }
        });

        if (!existing) {
          await db.analytics.create({
            data: {
              shop,
              eventType: "PURCHASE",
              productId: String(item.product_id),
              variantId,
              orderId,
              ...(wishlistId && { wishlistId })
            }
          });
          console.log(`[Order Create] Recorded PURCHASE event for order ${orderId}, variant ${variantId}, wishlist ${wishlistId || 'N/A'}`);
        }
      }
    }
  }

  return new Response();
};
