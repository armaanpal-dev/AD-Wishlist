import { authenticate } from "../shopify.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import { reconcileOrder } from "../utils/order-reconciliation.server";
import { reconcileGiftOrder } from "../utils/gifts.server";
import { reconcileAffiliateOrder } from "../utils/affiliates.server";

export async function action({ request }) {
  const { shop, session, topic, payload } = await authenticate.webhook(request);
  if (!session || !["ORDERS_UPDATED", "ORDERS_PAID", "ORDERS_CANCELLED"].includes(topic)) return new Response();
  await withWishlistLock(shop, async tx => { await reconcileOrder(tx, shop, payload); await reconcileGiftOrder(tx, shop, payload); await reconcileAffiliateOrder(tx, shop, payload); });
  return new Response();
}
