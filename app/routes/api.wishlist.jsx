import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { findOrMergeWishlist, withWishlistLock } from "../utils/wishlist-store.server";
import { wishlistAction, syncCustomerWishlistMetafield } from "../utils/wishlist-actions.server";

export async function action({ request }) {
  return wishlistAction(request, await authenticateStorefront(request));
}

export async function loader({ request }) {
  const { shop, customerId } = await authenticateStorefront(request);
  const params = new URL(request.url).searchParams;
  const sharedId = params.get("sharedId");
  if (sharedId) {
    const wishlist = await db.wishlist.findFirst({ where: { shop, id: sharedId }, include: { items: true } });
    return data({ items: wishlist?.items || [], wishlistId: wishlist?.id || null }, { headers: privateHeaders });
  }
  const sessionId = params.get("sessionId");
  if (!sessionId || !/^[\w-]{20,128}$/.test(sessionId)) throw new Response("Invalid session", { status: 400 });
  const wishlist = await withWishlistLock(shop, tx => findOrMergeWishlist(tx, shop, customerId, sessionId));
  if (customerId) await syncCustomerWishlistMetafield(shop, customerId);
  return data({ items: wishlist?.items || [], wishlistId: wishlist?.id || null }, { headers: privateHeaders });
}
