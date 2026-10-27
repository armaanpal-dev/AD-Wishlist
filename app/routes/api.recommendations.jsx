import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { findOrMergeWishlist, withWishlistLock } from "../utils/wishlist-store.server";
import { rankRecommendations } from "../utils/recommendations";

export async function loader({ request }) {
  const { shop, customerId } = await authenticateStorefront(request);
  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (!/^[\w-]{20,128}$/.test(sessionId || "")) throw new Response("Invalid session", { status: 400 });
  const settings = await db.customization.findUnique({ where: { shop }, select: { recommendationsEnabled: true } });
  if (!settings?.recommendationsEnabled) return data({ recommendations: [], enabled: false }, { headers: privateHeaders });
  const owner = await withWishlistLock(shop, tx => findOrMergeWishlist(tx, shop, customerId, sessionId));
  const items = owner?.items || [];
  // Bounded sample; consumers are told these are suggestions, not purchase predictions.
  const peers = await db.wishlist.findMany({ where: { shop, ...(owner ? { id: { not: owner.id } } : {}), items: { some: {} } }, orderBy: { updatedAt: "desc" }, take: 500, select: { items: { take: 100, select: { productId: true, variantId: true, variantItem: true } } } });
  return data({ enabled: true, recommendations: rankRecommendations(items, peers), sourceProductId: items[0]?.productId || null }, { headers: privateHeaders });
}
