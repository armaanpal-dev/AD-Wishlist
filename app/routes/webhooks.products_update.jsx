import { authenticate } from "../shopify.server";
import db from "../db.server";
import { hasIntegrationAccess } from "../utils/planLimit.server";
import { alertThresholds, stockTransitions, tracksStock } from "../utils/wishlist-rules";
import { trackKlaviyoEvent } from "../utils/klaviyo.server";
import { triggerShopifyFlowEvent } from "../utils/flow.server";
import { GET_CUSTOMER_EMAIL } from "../graphQl/query";
import { SET_CUSTOMER_METAFIELDS } from "../graphQl/mutations";
import { queueProductAlerts } from "../utils/product-alerts.server";
import { queueBackInStockEmails, queueWishlistAlertEmails } from "../utils/marketing-queue.server";

// Helper function to handle the entire event flow
async function handleWishlistEvent({
  admin, db, shop, customerId, customerEmail, product, variant,
  eventType, oldPrice, newPrice, newInventory, flowTriggerHandle
}) {
  const productIdStr = typeof product.id === "string" ? product.id.split("/").pop() : String(product.id);
  const variantIdStr = typeof variant.id === "string" ? variant.id.split("/").pop() : String(variant.id);

  // 1. Create WishlistEvent in DB
  const wishlistEvent = await db.wishlistEvent.create({
    data: {
      shop,
      eventType,
      productId: productIdStr,
      variantId: variantIdStr,
      oldPrice,
      newPrice,
      inventory: newInventory
    }
  });

  const eventId = wishlistEvent.id;

  // 2. Fetch Settings from Database
  let appSettings = await db.settings.findUnique({ where: { shop } });
  if (!appSettings) {
    appSettings = {
      emailLogoUrl: "",
      emailSocialFacebook: "",
      emailSocialInstagram: "",
      emailSocialTwitter: "",
      emailSocialPinterest: "",
      emailSocialYoutube: "",
      headerNav1Label: "NEW ARRIVALS",
      headerNav1Url: "/collections/new-arrivals",
      headerNav2Label: "DRESSES",
      headerNav2Url: "/collections/dresses",
      headerNav3Label: "ACCESSORIES",
      headerNav3Url: "/collections/accessories",
      headerNav4Label: "SALE",
      headerNav4Url: "/collections/sale",
      footerNav1Label: "Contact Us",
      footerNav1Url: "/pages/contact",
      footerNav2Label: "Privacy Policy",
      footerNav2Url: "/policies/privacy-policy",
      footerNav3Label: "Unsubscribe",
      footerNav3Url: "#",
    };
  }
  // 3. Set Unified Customer Metafields
  let metafieldsStatus = "failed";
  try {
    const allMetafields = [
          {
            key: "product_reference",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "product_reference",
            value: `gid://shopify/Product/${productIdStr}`
          },
          {
            namespace: "wishlist",
            key: "product_title",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: String(product.title)
          },
          {
            namespace: "wishlist",
            key: "product_url",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "url",
            value: `https://${shop}/products/${product.handle}?variant=${variantIdStr}`
          },
          {
            namespace: "wishlist",
            key: "product_image",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "url",
            value: product.image?.src || "https://cdn.shopify.com/s/assets/no-image-2048-5e88c1b20e087fb7bbe9a3771824e743c244f437e4f8ba93bbf7b11b53f7824c_600x600.gif"
          },
          {
            namespace: "wishlist",
            key: "shop_logo",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "url",
            value: appSettings.emailLogoUrl || "https://cdn.shopify.com/s/assets/no-image.gif"
          },
          {
            namespace: "wishlist",
            key: "social_facebook",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "url",
            value: appSettings.emailSocialFacebook || "https://hidden.com"
          },
          {
            namespace: "wishlist",
            key: "social_instagram",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "url",
            value: appSettings.emailSocialInstagram || "https://hidden.com"
          },
          {
            namespace: "wishlist",
            key: "social_twitter",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "url",
            value: appSettings.emailSocialTwitter || "https://hidden.com"
          },
          {
            namespace: "wishlist",
            key: "social_pinterest",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "url",
            value: appSettings.emailSocialPinterest || "https://hidden.com"
          },
          {
            namespace: "wishlist",
            key: "social_youtube",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "url",
            value: appSettings.emailSocialYoutube || "https://hidden.com"
          },
          {
            namespace: "wishlist",
            key: "hnav1_l",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.headerNav1Label || "NEW ARRIVALS"
          },
          {
            namespace: "wishlist",
            key: "hnav1_u",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.headerNav1Url || "/collections/new-arrivals"
          },
          {
            namespace: "wishlist",
            key: "hnav2_l",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.headerNav2Label || "DRESSES"
          },
          {
            namespace: "wishlist",
            key: "hnav2_u",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.headerNav2Url || "/collections/dresses"
          },
          {
            namespace: "wishlist",
            key: "hnav3_l",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.headerNav3Label || "ACCESSORIES"
          },
          {
            namespace: "wishlist",
            key: "hnav3_u",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.headerNav3Url || "/collections/accessories"
          },
          {
            namespace: "wishlist",
            key: "hnav4_l",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.headerNav4Label || "SALE"
          },
          {
            namespace: "wishlist",
            key: "hnav4_u",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.headerNav4Url || "/collections/sale"
          },
          {
            namespace: "wishlist",
            key: "fnav1_l",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.footerNav1Label || "Contact Us"
          },
          {
            namespace: "wishlist",
            key: "fnav1_u",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.footerNav1Url || "/pages/contact"
          },
          {
            namespace: "wishlist",
            key: "fnav2_l",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.footerNav2Label || "Privacy Policy"
          },
          {
            namespace: "wishlist",
            key: "fnav2_u",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.footerNav2Url || "/policies/privacy-policy"
          },
          {
            namespace: "wishlist",
            key: "fnav3_l",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.footerNav3Label || "Unsubscribe"
          },
          {
            namespace: "wishlist",
            key: "fnav3_u",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: appSettings.footerNav3Url || "#"
          },
          {
            key: "variant_reference",
            namespace: "wishlist",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "variant_reference",
            value: `gid://shopify/ProductVariant/${variantIdStr}`
          },
          {
            key: "event_type",
            namespace: "wishlist",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: eventType
          },
          {
            key: "event_id",
            namespace: "wishlist",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: eventId
          },
          {
            key: "old_price",
            namespace: "wishlist",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: String(oldPrice?.toFixed(2) || "0.00")
          },
          {
            key: "new_price",
            namespace: "wishlist",
            ownerId: `gid://shopify/Customer/${customerId}`,
            type: "single_line_text_field",
            value: String(newPrice?.toFixed(2) || "0.00")
          }
    ];

    // Shopify limits metafieldsSet to 25 items per mutation
    const chunkSize = 25;
    let hasError = false;

    for (let i = 0; i < allMetafields.length; i += chunkSize) {
      const chunk = allMetafields.slice(i, i + chunkSize);
      const mfResponse = await admin.graphql(SET_CUSTOMER_METAFIELDS, {
        variables: {
          metafields: chunk
        }
      });
      const mfJson = await mfResponse.json();
      if (mfJson.errors?.length || !mfJson.data?.metafieldsSet) {
        console.error(`Metafield update failed (${eventType})`);
        hasError = true;
      }
      if (mfJson.data?.metafieldsSet?.userErrors?.length > 0) {
        console.error(`Metafield Set Errors (${eventType}) Chunk ${Math.floor(i/chunkSize) + 1}:`, JSON.stringify(mfJson.data.metafieldsSet.userErrors));
        hasError = true;
      }
    }

    if (!hasError) {
      metafieldsStatus = "success";
      console.log(`Successfully set V1 architecture customer metafields for ${eventType}.`);
    }
  } catch (e) {
    console.error(`Error setting customer metafields for ${eventType}:`, e);
  }

  // 3. Trigger Shopify Flow
  let flowStatus = "failed";
  if (metafieldsStatus === "success") {
    const success = await triggerShopifyFlowEvent(admin, flowTriggerHandle, {
      customer_id: Number(customerId),
      customerEmail,
      product_id: Number(productIdStr),
      productTitle: product.title,
      variantTitle: variant.title,
      productUrl: `https://${shop}/products/${product.handle}?variant=${variantIdStr}`,
      event_id: eventId,
      event_type: eventType,
      oldPrice: oldPrice?.toFixed(2) || "0.00",
      newPrice: newPrice?.toFixed(2) || "0.00",
      inventory: String(newInventory)
    });
    if (success) {
      flowStatus = "sent";
    }
  }

  // 4. Log Notification History
  await db.notificationHistory.create({
    data: {
      eventId,
      customerId: String(customerId),
      channel: "shopify_email",
      status: flowStatus
    }
  });
}

// Shopify's own answer for saved variants. availableForSale already covers untracked stock
// and "keep selling when out of stock"; 2026-07 payloads no longer say whether stock is tracked.
const VARIANT_STOCK = `#graphql
  query WishlistVariantStock($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id availableForSale inventoryItem { tracked } } } }`;
async function savedVariantStock(admin, shop, variants) {
  const stock = new Map();
  const ids = variants.map(variant => String(variant?.id ?? "").split("/").pop()).filter(id => /^\d+$/.test(id));
  if (!admin || !ids.length) return stock;
  const saved = await db.wishlistItem.findMany({ where: { variantId: { in: ids }, wishlist: { shop } }, select: { variantId: true }, distinct: ["variantId"] });
  const savedIds = [...new Set(saved.map(row => String(row.variantId)))];
  for (let start = 0; start < savedIds.length; start += 250) {
    try {
      const json = await (await admin.graphql(VARIANT_STOCK, { variables: { ids: savedIds.slice(start, start + 250).map(id => `gid://shopify/ProductVariant/${id}`) } })).json();
      for (const node of json.data?.nodes || []) {
        if (node?.id) stock.set(node.id.split("/").pop(), { available: node.availableForSale === true, tracked: node.inventoryItem?.tracked !== false });
      }
    } catch { console.error("Saved variant stock lookup failed; using the webhook payload"); }
  }
  return stock;
}
// Without Shopify's answer: trust an explicit inventory_management; otherwise keep what was
// saved, because an untracked variant can show 0 or less and still be for sale.
function payloadAvailability(variant, previous, inventory) {
  if ("inventory_management" in variant) return !variant.inventory_management || variant.inventory_policy === "continue" || inventory > 0;
  if (typeof previous === "boolean") return previous;
  return variant.inventory_policy === "continue" || inventory > 0;
}

export const action = async ({ request }) => {
  const { topic, shop, payload, admin } = await authenticate.webhook(request);

  if (topic !== "PRODUCTS_UPDATE") {
    return new Response();
  }


  const product = payload;
  const settings = await db.settings.findUnique({ where: { shop } }) || {};
  // Queue the app's own alert emails before the price and stock baselines below change.
  try { await queueBackInStockEmails(db, shop, product); }
  catch { console.error("Back-in-stock email queueing failed"); }
  try { await queueWishlistAlertEmails(db, shop, product, settings); }
  catch { console.error("Price-drop and low-stock email queueing failed"); }
  const { lowStockThreshold } = alertThresholds(settings);
  const integrationAccess = await hasIntegrationAccess(shop);

  if (!integrationAccess) { settings.priceDropAlerts = false; settings.restockAlerts = false; }
  if (["twilio", "push"].includes(settings.recoveryProvider) && settings.recoveryEnabled && integrationAccess) {
    await queueProductAlerts(shop, product); return new Response();
  }

  const liveStock = await savedVariantStock(admin, shop, product.variants || []);
  for (const variant of product.variants) {
    const variantId = variant.id.toString();
    const newPrice = parseFloat(variant.price);
    const newInventory = variant.inventory_quantity;
    const live = liveStock.get(variantId.split("/").pop());
    const tracked = live ? live.tracked : tracksStock(variant);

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
      
      const lastPrice = item.lastPrice;
      const lastInventory = item.lastInventoryCount !== null 
        ? item.lastInventoryCount 
        : (variant.old_inventory_quantity !== undefined ? variant.old_inventory_quantity : newInventory);

      const transitions = stockTransitions(lastInventory, newInventory, lowStockThreshold);
      const persistVariant = () => db.wishlistItem.update({ where: { id: item.id }, data: {
        lastPrice: newPrice, lastInventoryCount: newInventory,
        variantItem: { ...(item.variantItem || {}), price: Math.round(newPrice * 100),
          available: live ? live.available : payloadAvailability(variant, item.variantItem?.available, newInventory) },
      } });
      const customerId = item.wishlist.customerId;
      if (!customerId || !admin || (!settings.priceDropAlerts && !settings.restockAlerts) ||
          (!settings.klaviyoPrivateKey && !settings.shopifyFlowEnabled)) {
        await persistVariant();
        continue;
      }

      let customerEmail = "";
      try {
        const response = await admin.graphql(GET_CUSTOMER_EMAIL, { variables: { id: `gid://shopify/Customer/${customerId}` } });
        const json = await response.json();
        customerEmail = json.data?.customer?.email;
      } catch (e) {
        console.error("Error fetching customer email:", e);
      }

      if (!customerEmail) { await persistVariant(); continue; }

      // 1. Price Drop Logic
      if (settings.priceDropAlerts && lastPrice !== null && newPrice < lastPrice) {
        if (settings.klaviyoPrivateKey) await trackKlaviyoEvent(settings.klaviyoPrivateKey, customerEmail, "Wishlist Price Drop", {
          productTitle: product.title,
          variantTitle: variant.title,
          oldPrice: lastPrice.toFixed(2),
          newPrice: newPrice.toFixed(2),
          productUrl: `https://${shop}/products/${product.handle}?variant=${variant.id}`
        });

        if (settings.shopifyFlowEnabled) {
          await handleWishlistEvent({
            admin, db, shop, customerId, customerEmail, product, variant,
            eventType: "price_drop",
            oldPrice: lastPrice,
            newPrice: newPrice,
            newInventory,
            flowTriggerHandle: "wishlist-price-drop"
          });
        }
      }

      // 2. Out of Stock Logic
      if (settings.restockAlerts && tracked && transitions.includes("out_of_stock")) {
        if (settings.klaviyoPrivateKey) await trackKlaviyoEvent(settings.klaviyoPrivateKey, customerEmail, "Wishlist Out of Stock", {
          productTitle: product.title,
          variantTitle: variant.title,
          productUrl: `https://${shop}/products/${product.handle}?variant=${variant.id}`
        });

        if (settings.shopifyFlowEnabled) {
          await handleWishlistEvent({
            admin, db, shop, customerId, customerEmail, product, variant,
            eventType: "out_of_stock",
            oldPrice: lastPrice,
            newPrice: newPrice,
            newInventory,
            flowTriggerHandle: "wishlist-out-of-stock"
          });
        }
      }

      // 3. Low Stock Logic
      if (settings.restockAlerts && tracked && transitions.includes("low_stock")) {
        if (settings.klaviyoPrivateKey) await trackKlaviyoEvent(settings.klaviyoPrivateKey, customerEmail, "Wishlist Low Stock", {
          productTitle: product.title,
          variantTitle: variant.title,
          inventory: newInventory,
          productUrl: `https://${shop}/products/${product.handle}?variant=${variant.id}`
        });

        if (settings.shopifyFlowEnabled) {
          await handleWishlistEvent({
            admin, db, shop, customerId, customerEmail, product, variant,
            eventType: "low_stock",
            oldPrice: lastPrice,
            newPrice: newPrice,
            newInventory,
            flowTriggerHandle: "wishlist-low-stock"
          });
        }
      }

      // 4. Back in Stock Logic
      if (settings.restockAlerts && tracked && transitions.includes("back_in_stock")) {
        if (settings.klaviyoPrivateKey) await trackKlaviyoEvent(settings.klaviyoPrivateKey, customerEmail, "Wishlist Back in Stock", {
          productTitle: product.title,
          variantTitle: variant.title,
          inventory: newInventory,
          productUrl: `https://${shop}/products/${product.handle}?variant=${variant.id}`
        });

        if (settings.shopifyFlowEnabled) {
          await handleWishlistEvent({
            admin, db, shop, customerId, customerEmail, product, variant,
            eventType: "back_in_stock",
            oldPrice: lastPrice,
            newPrice: newPrice,
            newInventory,
            flowTriggerHandle: "wishlist-back-in-stock"
          });
        }
      }

      await persistVariant();
    }
  }

  return new Response();
};
