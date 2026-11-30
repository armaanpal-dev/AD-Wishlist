import { authenticate } from "../shopify.server";
import db from "../db.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import { attributedPurchases } from "../utils/revenue.server";
import { reconcileOrder } from "../utils/order-reconciliation.server";
import { reconcileGiftOrder } from "../utils/gifts.server";
import { purchaseCampaign } from "../utils/campaigns.server";
import { reconcileAffiliateOrder } from "../utils/affiliates.server";

export const action = async ({ request }) => {
  const { shop, session, topic, payload } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  // Webhook requests can trigger multiple times and after an app has already been uninstalled.
  // If this webhook already ran, the session may have been deleted previously.
  if (session) {
    const lineItems = attributedPurchases(payload);
    
    for (const item of lineItems) {
      const orderId = String(payload.id);
      const variantId = item.variantId;
      const claimedWishlistId = item.wishlistIds.length === 1 ? item.wishlistIds[0] : null;
      const wishlist = claimedWishlistId ? await db.wishlist.findFirst({ where: { shop, id: claimedWishlistId } }) : null;
      const wishlistId = wishlist?.id || null;
        
      await withWishlistLock(shop, async tx => {
        const existing = await tx.analytics.findFirst({
          where: { shop, orderId, variantId, eventType: "PURCHASE" }
        });

        if (!existing) {
          const campaignId = await purchaseCampaign(tx, shop, payload, variantId, wishlistId);
          await tx.analytics.create({
            data: {
              shop,
              eventType: "PURCHASE",
              productId: item.productId,
              variantId,
              orderId,
              quantity: item.quantity,
              currency: item.currency,
              revenue: item.revenue,
              ...(campaignId && { campaignId }),
              ...(wishlistId && { wishlistId })
            }
          });
          console.log(`[Order Create] Recorded PURCHASE event for order ${orderId}, variant ${variantId}, wishlist ${wishlistId || 'N/A'}`);
        }
      });
    }
    if (payload.updated_at) await withWishlistLock(shop, async tx => { await reconcileOrder(tx, shop, payload); await reconcileGiftOrder(tx, shop, payload); await reconcileAffiliateOrder(tx, shop, payload); });
  }

  return new Response();
};
