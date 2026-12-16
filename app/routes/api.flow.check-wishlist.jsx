import { data } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { normalizeId } from "../utils/wishlist-rules";

export async function action({ request }) {
  const { session, payload } = await authenticate.flow(request);
  try {
    // Flow sends its required customer picker as customer_id; customerId is the optional text field.
    const { customer_id: pickedCustomer, customerId: typedCustomer, variantId, productId } = payload.properties || {};
    const customerId = typedCustomer || pickedCustomer;
    if (!customerId) return data({ success: false, is_in_wishlist: false, isInWishlist: false, reason: "Missing customerId" });
    const item = await db.wishlistItem.findFirst({ where: {
      wishlist: { shop: session.shop, customerId: normalizeId(customerId) },
      ...(variantId ? { variantId: normalizeId(variantId) } : productId ? { productId: normalizeId(productId) } : {}),
    } });
    return data({ success: true, is_in_wishlist: !!item, isInWishlist: !!item });
  } catch (error) {
    console.error("Wishlist Flow check failed", error);
    return data({ error: "Unable to check wishlist" }, { status: 500 });
  }
}
export function loader() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
}
