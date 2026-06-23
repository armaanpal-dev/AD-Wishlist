import { authenticate } from "../shopify.server";
import db from "../db.server";
import { trackKlaviyoEvent } from "../utils/klaviyo.server";
import { triggerShopifyFlowEvent } from "../utils/flow.server";
import { GET_CUSTOMER_EMAIL } from "../graphQl/query";
import { SET_CUSTOMER_METAFIELDS } from "../graphQl/mutations";

export const action = async ({ request }) => {
  const { topic, shop, payload, admin } = await authenticate.webhook(request);

  if (topic !== "PRODUCTS_UPDATE") {
    return new Response();
  }

  console.log(payload, "Received PRODUCTS_UPDATE webhook");

  const product = payload;
  const settings = await db.settings.findUnique({ where: { shop } });

  if (!settings || (!settings.priceDropAlerts && !settings.restockAlerts)) {
    return new Response();
  }

  for (const variant of product.variants) {
    const variantId = variant.id.toString();
    const newPrice = parseFloat(variant.price);
    const newInventory = variant.inventory_quantity;

    // Find all wishlist items for this variant
    const wishlistItems = await db.wishlistItem.findMany({
      where: { 
        variantId: variantId,
        wishlist: { shop: shop }
      },
      include: {
        wishlist: true
      }
    });

    if (wishlistItems.length === 0) continue;

    for (const item of wishlistItems) {
      const savedData = item.variantItem;
      const savedPrice = parseFloat(savedData.price) / 100;
      
      const lastPrice = item.lastPrice !== null ? item.lastPrice : savedPrice;
      const lastInventory = item.lastInventoryCount;

      const customerId = item.wishlist.customerId;
      if (!customerId) continue;

      // Fetch customer email
      let customerEmail = "";
      try {
        const response = await admin.graphql(GET_CUSTOMER_EMAIL, { variables: { id: `gid://shopify/Customer/${customerId}` } });
        const json = await response.json();
        // console.log(JSON.stringify(json), "Customer email response");  
        customerEmail = json.data?.customer?.email;
      } catch (e) {
        console.error("Error fetching customer email:", e);
      }

      if (!customerEmail) continue;

      // 1. Price Drop Logic
      if (settings.priceDropAlerts && newPrice < lastPrice) {
      const checkRe  = await trackKlaviyoEvent(settings.klaviyoPrivateKey, customerEmail, "Wishlist Price Drop", {
          productTitle: product.title,
          variantTitle: variant.title,
          oldPrice: lastPrice.toFixed(2),
          newPrice: newPrice.toFixed(2),
          productUrl: `https://${shop}/products/${product.handle}?variant=${variant.id}`
        });
        console.log(checkRe, "Klaviyo event response");

        if (settings.shopifyFlowEnabled) {
          try {
            const mfResponse = await admin.graphql(SET_CUSTOMER_METAFIELDS, {
              variables: {
                metafields: [
                  {
                    key: "price_drop_product_title",
                    namespace: "wishlist_app",
                    ownerId: `gid://shopify/Customer/${customerId}`,
                    type: "single_line_text_field",
                    value: String(product.title)
                  },
                  {
                    key: "price_drop_new_price",
                    namespace: "wishlist_app",
                    ownerId: `gid://shopify/Customer/${customerId}`,
                    type: "single_line_text_field",
                    value: String(newPrice.toFixed(2))
                  },
                  {
                    key: "price_drop_product_url",
                    namespace: "wishlist_app",
                    ownerId: `gid://shopify/Customer/${customerId}`,
                    type: "single_line_text_field",
                    value: `https://${shop}/products/${product.handle}?variant=${variant.id}`
                  },
                  {
                    key: "price_drop_image_url",
                    namespace: "wishlist_app",
                    ownerId: `gid://shopify/Customer/${customerId}`,
                    type: "single_line_text_field",
                    value: String(product.image?.src || product.images?.[0]?.src || "")
                  }
                ]
              }
            });
            const mfJson = await mfResponse.json();
            if (mfJson.data?.metafieldsSet?.userErrors?.length > 0) {
              console.error("Metafield Set Errors:", JSON.stringify(mfJson.data.metafieldsSet.userErrors));
            } else {
              console.log("Successfully set customer metafields for price drop.");
            }
          } catch (e) {
            console.error("Error setting customer metafields:", e);
          }

          await triggerShopifyFlowEvent(admin, "wishlist-price-drop", {
            customer_id: Number(customerId),
            customerEmail,
            product_id: typeof product.id === "string" ? Number(product.id.split("/").pop()) : Number(product.id),
            productTitle: product.title,
            variantTitle: variant.title,
            oldPrice: lastPrice.toFixed(2),
            newPrice: newPrice.toFixed(2),
            productUrl: `https://${shop}/products/${product.handle}?variant=${variant.id}`
          });
        }
      }

      // 2. Out of Stock Logic
      if (settings.restockAlerts && newInventory <= 0 && (lastInventory === null || lastInventory > 0)) {
        await trackKlaviyoEvent(settings.klaviyoPrivateKey, customerEmail, "Wishlist Out of Stock", {
          productTitle: product.title,
          variantTitle: variant.title,
          productUrl: `https://${shop}/products/${product.handle}?variant=${variant.id}`
        });

        if (settings.shopifyFlowEnabled) {
          await triggerShopifyFlowEvent(admin, "wishlist-out-of-stock", {
            customer_id: Number(customerId),
            customerEmail,
            product_id: typeof product.id === "string" ? Number(product.id.split("/").pop()) : Number(product.id),
            productTitle: product.title,
            variantTitle: variant.title,
            productUrl: `https://${shop}/products/${product.handle}?variant=${variant.id}`
          });
        }
      }

      // 3. Low Stock Logic
      if (settings.restockAlerts && newInventory > 0 && newInventory <= 5 && (lastInventory === null || lastInventory > 5)) {
        await trackKlaviyoEvent(settings.klaviyoPrivateKey, customerEmail, "Wishlist Low Stock", {
          productTitle: product.title,
          variantTitle: variant.title,
          inventory: newInventory,
          productUrl: `https://${shop}/products/${product.handle}?variant=${variant.id}`
        });

        if (settings.shopifyFlowEnabled) {
          await triggerShopifyFlowEvent(admin, "wishlist-low-stock", {
            customer_id: Number(customerId),
            customerEmail,
            product_id: typeof product.id === "string" ? Number(product.id.split("/").pop()) : Number(product.id),
            productTitle: product.title,
            variantTitle: variant.title,
            inventory: String(newInventory),
            productUrl: `https://${shop}/products/${product.handle}?variant=${variant.id}`
          });
        }
      }

      // 4. Back in Stock Logic
      if (settings.restockAlerts && newInventory > 5 && (lastInventory === null || lastInventory <= 5)) {
        await trackKlaviyoEvent(settings.klaviyoPrivateKey, customerEmail, "Wishlist Back in Stock", {
          productTitle: product.title,
          variantTitle: variant.title,
          inventory: newInventory,
          productUrl: `https://${shop}/products/${product.handle}?variant=${variant.id}`
        });

        if (settings.shopifyFlowEnabled) {
          await triggerShopifyFlowEvent(admin, "wishlist-back-in-stock", {
            customer_id: Number(customerId),
            customerEmail,
            product_id: typeof product.id === "string" ? Number(product.id.split("/").pop()) : Number(product.id),
            productTitle: product.title,
            variantTitle: variant.title,
            inventory: String(newInventory),
            productUrl: `https://${shop}/products/${product.handle}?variant=${variant.id}`
          });
        }
      }

      // Compute updated variantItem JSON to keep storefront rendering in sync
      const isAvailable = variant.inventory_management === null || 
                          variant.inventory_management === "" ||
                          variant.inventory_policy === "continue" || 
                          variant.inventory_quantity > 0;

      const updatedVariantItem = {
        ...(item.variantItem || {}),
        price: Math.round(newPrice * 100),
        available: isAvailable
      };

      // Sync the new state to DB to avoid duplicate alerts on the next update
      await db.wishlistItem.update({
        where: { id: item.id },
        data: {
          lastPrice: newPrice,
          lastInventoryCount: newInventory,
          variantItem: updatedVariantItem
        }
      });
    }
  }

  return new Response();
};
