import { data } from "react-router";
import { unauthenticated } from "../shopify.server";
import { authenticateHeadless } from "../utils/headless-auth.server";
import { findOrMergeWishlist, withWishlistLock } from "../utils/wishlist-store.server";
import { privateHeaders } from "../utils/storefront.server";
import { wishlistAction } from "../utils/wishlist-actions.server";
export async function action({ request }) {
  const raw = await request.text(); if (raw.length > 65000) throw new Response("Request too large", { status: 413 });
  const shop = await authenticateHeadless(request, raw);
  let body; try { body = JSON.parse(raw); } catch { throw new Response("Invalid JSON", { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Response("Invalid request", { status: 400 });
  const customerId = body?.customerId == null ? null : String(body.customerId).replace(/^gid:\/\/shopify\/Customer\//, "");
  if (customerId !== null && !/^[1-9]\d{0,31}$/.test(customerId) || typeof body.sessionId !== "string" || !/^[\w-]{20,128}$/.test(body.sessionId)) throw new Response("Invalid customer/session", { status: 400 });
  if (body.intent === "read") {
    const wishlist = await withWishlistLock(shop, tx => findOrMergeWishlist(tx, shop, customerId, body.sessionId));
    return data({ items: wishlist?.items || [], wishlistId: wishlist?.id || null }, { headers: privateHeaders });
  }
  if (body.intent !== "write") throw new Response("Invalid headless action", { status: 400 });
  const { admin } = await unauthenticated.admin(shop);
  // Signed server envelope owns identity; input cannot replace the envelope session.
  return wishlistAction(new Request(request.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body.input, sessionId: body.sessionId }) }), { shop, customerId, admin });
}
export function loader() { return new Response("Use a signed server POST", { status: 405, headers: privateHeaders }); }
