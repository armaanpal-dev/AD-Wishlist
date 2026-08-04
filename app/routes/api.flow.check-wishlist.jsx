import { data } from "react-router";
import db from "../db.server";

/**
 * Shopify Flow Action Endpoint: Check Item In Wishlist
 * 
 * Invoked by Shopify Flow when the "Check Item In Wishlist" action step executes.
 * Verifies if the specified product variant/product is currently in the customer's wishlist.
 */
export async function action({ request }) {
  if (request.method !== "POST") {
    return data({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const payload = await request.json();
    console.log("Shopify Flow Check Wishlist Action payload received:", JSON.stringify(payload));

    const properties = payload.properties || payload || {};
    let { customerId, variantId, productId } = properties;

    if (!customerId) {
      return data(
        {
          success: false,
          is_in_wishlist: false,
          isInWishlist: false,
          reason: "Missing customerId",
        },
        { status: 200 }
      );
    }

    // Standardize IDs by stripping GID prefixes if present (e.g. gid://shopify/Customer/12345 -> 12345)
    const cleanCustomerId = String(customerId).split("/").pop();
    const cleanVariantId = variantId ? String(variantId).split("/").pop() : null;
    const cleanProductId = productId ? String(productId).split("/").pop() : null;

    // Search for wishlist item in DB
    const whereConditions = [];

    if (cleanVariantId) {
      whereConditions.push({ variantId: cleanVariantId });
    }
    if (cleanProductId) {
      whereConditions.push({ productId: cleanProductId });
    }

    let wishlistItem = null;

    if (whereConditions.length > 0) {
      wishlistItem = await db.wishlistItem.findFirst({
        where: {
          wishlist: {
            customerId: cleanCustomerId,
          },
          OR: whereConditions,
        },
      });
    } else {
      // If neither variantId nor productId provided, check if customer has ANY active wishlist items
      wishlistItem = await db.wishlistItem.findFirst({
        where: {
          wishlist: {
            customerId: cleanCustomerId,
          },
        },
      });
    }

    const isInWishlist = !!wishlistItem;

    console.log(
      `Check Wishlist Result -> Customer: ${cleanCustomerId}, Variant: ${cleanVariantId}, Product: ${cleanProductId}, isInWishlist: ${isInWishlist}`
    );

    return data(
      {
        success: true,
        is_in_wishlist: isInWishlist,
        isInWishlist: isInWishlist,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error in /api/flow/check-wishlist endpoint:", error);
    return data(
      {
        success: false,
        is_in_wishlist: false,
        isInWishlist: false,
        error: error.message,
      },
      { status: 200 }
    );
  }
}

export async function loader() {
  return data({ message: "Shopify Flow Check Wishlist endpoint is operational." });
}
