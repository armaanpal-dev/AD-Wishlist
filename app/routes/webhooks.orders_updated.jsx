import { authenticate } from "../shopify.server";
import db from "../db.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import { reconcileOrder } from "../utils/order-reconciliation.server";
import { reconcileGiftOrder } from "../utils/gifts.server";
import { reconcileAffiliateOrder } from "../utils/affiliates.server";
import { hasIntegrationAccess } from "../utils/planLimit.server";
import { loyaltyProgram, markRewardsUsed, reconcileLoyaltyOrder } from "../utils/loyalty.server";

export async function action({ request }) {
  const { shop, session, topic, payload } = await authenticate.webhook(request);
  if (!session || !["ORDERS_UPDATED", "ORDERS_PAID", "ORDERS_CANCELLED"].includes(topic)) return new Response();
  await withWishlistLock(shop, async tx => { await reconcileOrder(tx, shop, payload); await reconcileGiftOrder(tx, shop, payload); await reconcileAffiliateOrder(tx, shop, payload); });
  // Loyalty points run in their own transaction so a loyalty problem never undoes or
  // blocks purchase tracking. The order's points follow its latest state, so the next
  // update for the same order settles anything missed here.
  try {
    const program = loyaltyProgram(await db.loyaltyProgram.findUnique({ where: { shop } }));
    // A paused program or unpaid plan earns nothing new, but refunds still take points back.
    const canEarn = program.enabled && await hasIntegrationAccess(shop);
    await withWishlistLock(shop, async tx => { await markRewardsUsed(tx, shop, payload); await reconcileLoyaltyOrder(tx, shop, payload, { program, canEarn }); });
  } catch (error) {
    console.error("Loyalty points could not be updated for an order", error?.code || error?.name || "Error");
  }
  return new Response();
}
