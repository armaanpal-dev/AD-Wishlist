import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { findOrMergeWishlist, withWishlistLock } from "../utils/wishlist-store.server";
import { updateSavedList } from "../utils/saved-lists.server";
import { giftProgress } from "../utils/gifts.server";
const creatorSelect = { publicName: true, active: true, campaign: { select: { active: true, linkToken: true } } };
const publicCreator = value => value?.active && value.campaign?.active ? { name: value.publicName, linkToken: value.campaign.linkToken } : null;

export async function loader({ request }) {
  const { shop, customerId } = await authenticateStorefront(request);
  const params = new URL(request.url).searchParams;
  const token = params.get("token");
  if (token) {
    if (!/^[a-f0-9]{48}$/.test(token)) throw new Response("Not found", { status: 404 });
    const list = await db.savedList.findFirst({ where: { shareToken: token, visibility: "public", wishlist: { shop } }, select: { name: true, kind: true, creator: { select: creatorSelect }, entries: { select: { id: true, desired: true, giftPurchases: { where: { order: { shop } }, select: { quantity: true } }, item: { select: { productId: true, variantId: true, variantItem: true } } } } } });
    if (!list) throw new Response("Not found", { status: 404 });
    return data({ shared: { ...list, creator: list.kind === "favorites" ? publicCreator(list.creator) : null, entries: list.entries.map(giftProgress) } }, { headers: privateHeaders });
  }
  const sessionId = params.get("sessionId");
  if (!/^[\w-]{20,128}$/.test(sessionId || "")) throw new Response("Invalid session", { status: 400 });
  const wishlist = await withWishlistLock(shop, tx => findOrMergeWishlist(tx, shop, customerId, sessionId));
  const lists = wishlist ? await db.savedList.findMany({ where: { wishlistId: wishlist.id }, orderBy: { createdAt: "asc" }, include: { creator: { select: creatorSelect }, entries: { include: { giftPurchases: { where: { order: { shop } }, select: { quantity: true } } } } } }) : [];
  return data({ lists: lists.map(list => ({ ...list, creator: publicCreator(list.creator), entries: list.entries.map(giftProgress) })), items: wishlist?.items || [] }, { headers: privateHeaders });
}

export async function action({ request }) {
  const { shop, customerId } = await authenticateStorefront(request);
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) return new Response("JSON required", { status: 415 });
  try {
    let body;
    try { body = await request.json(); } catch { throw new Response("Invalid JSON", { status: 400 }); }
    await updateSavedList(shop, customerId, body);
    return data({ success: true }, { headers: privateHeaders });
  } catch (error) {
    if (error instanceof Response) return data({ error: await error.text() }, { status: error.status, headers: privateHeaders });
    throw error;
  }
}
