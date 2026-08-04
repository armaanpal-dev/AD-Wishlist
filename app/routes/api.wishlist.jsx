import { data } from "react-router";
import { unauthenticated } from "../shopify.server";
import db from "../db.server";
import { GET_CUSTOMER_EMAIL } from "../graphQl/query";
import { trackKlaviyoEvent } from "../utils/klaviyo.server";
import { triggerShopifyFlowEvent } from "../utils/flow.server";
async function getCorsHeaders(request, shop) {
  const requestOrigin = request.headers.get("Origin");
  const isAllowed = !!shop;

  return {
    "Access-Control-Allow-Origin": isAllowed ? requestOrigin : "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

async function handleKlaviyoTracking(shop, customerId, eventName, properties) {
  if (!customerId) return;
  try {
    const settings = await db.settings.findUnique({ where: { shop } });
    if (settings?.klaviyoPublicId) {
      const { admin } = await unauthenticated.admin(shop);
      const response = await admin.graphql(GET_CUSTOMER_EMAIL, { variables: { id: `gid://shopify/Customer/${customerId}` } });
      const json = await response.json();
      const email = json.data?.customer?.email;

      if (email) {
        await trackKlaviyoEvent(settings.klaviyoPublicId, email, eventName, properties);
      }
    }
  } catch (e) {
    console.error("Klaviyo Tracking Error:", e);
  }
}

async function handleShopifyFlowTracking(shop, customerId, handle, payload) {
  if (!customerId) return;
  try {
    const settings = await db.settings.findUnique({ where: { shop } });
    if (settings?.shopifyFlowEnabled) {
      const { admin } = await unauthenticated.admin(shop);
      const response = await admin.graphql(GET_CUSTOMER_EMAIL, { variables: { id: `gid://shopify/Customer/${customerId}` } });
      const json = await response.json();
      const email = json.data?.customer?.email;

      if (email) {
        await triggerShopifyFlowEvent(admin, handle, { ...payload, customerEmail: email });
      }
    }
  } catch (e) {
    console.error("Shopify Flow Tracking Error:", e);
  }
}

async function syncCustomerWishlistMetafield(shop, customerId) {
  if (!customerId) return;
  try {
    const { admin } = await unauthenticated.admin(shop);
    const wishlist = await db.wishlist.findFirst({
      where: { shop, customerId: String(customerId) },
      include: { items: true },
    });

    const variantIds = (wishlist?.items || []).map((i) => String(i.variantId)).join(",");

    const METAFIELD_SET_MUTATION = `
      mutation metafieldsSet($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          userErrors {
            field
            message
          }
        }
      }
    `;

    await admin.graphql(METAFIELD_SET_MUTATION, {
      variables: {
        metafields: [
          {
            ownerId: `gid://shopify/Customer/${customerId}`,
            namespace: "wishlist",
            key: "variant_ids",
            type: "single_line_text_field",
            value: variantIds,
          },
        ],
      },
    });
  } catch (e) {
    console.error("Error syncing customer wishlist metafield:", e);
  }
}

export async function loader({ request }) {
  const url = new URL(request.url);
  const shop = url.searchParams.get("shop");
  const customerId = url.searchParams.get("customerId");
  const sessionId = url.searchParams.get("sessionId");
  const sharedId = url.searchParams.get("sharedId");

  if (!shop) return data({ error: "Missing shop" }, { status: 400 });

  const headers = await getCorsHeaders(request, shop);
  
  // 2. Verify Session
  const validateSession = await db.session.findFirst({
    where: { shop }
  });

  if (!validateSession) {
    return data({ error: "Shop session not found", shop }, { status: 404, headers });
  }

  // If sharedId is provided, fetch items for that specific wishlist
  if (sharedId) {
    const sharedWishlist = await db.wishlist.findUnique({
      where: { id: sharedId },
      include: { items: true },
    });
    return data({ items: sharedWishlist?.items || [], wishlistId: sharedWishlist?.id }, { headers });
  }

  // Sync/Merge Logic for current user
  let wishlist = await syncWishlists(shop, customerId, sessionId);

  // If no sync happened (e.g. guest request), find by customerId or sessionId
  if (!wishlist) {
    if (customerId) {
      wishlist = await db.wishlist.findFirst({
        where: { shop, customerId },
        include: { items: true },
      });
    } else if (sessionId) {
      wishlist = await db.wishlist.findFirst({
        where: {
          shop,
          sessionId,
          OR: [{ customerId: null }, { customerId: "" }],
        },
        include: { items: true },
      });
    }
  }

  return data({ 
    items: wishlist?.items || [], 
    wishlistId: wishlist?.id || null 
  }, { headers });
}

async function syncWishlists(shop, customerId, sessionId) {
  if (!customerId) return null;

  const customerWishlist = await db.wishlist.findFirst({
    where: { shop, customerId },
    include: { items: true },
  });

  const guestWishlist = sessionId ? await db.wishlist.findFirst({
    where: { 
      shop, 
      sessionId,
      OR: [{ customerId: null }, { customerId: "" }]
    },
    include: { items: true },
  }) : null;

  if (guestWishlist && guestWishlist.items && guestWishlist.items.length > 0) {
    if (!customerWishlist) {
      // Convert guest wishlist to customer wishlist and decouple sessionId
      return await db.wishlist.update({
        where: { id: guestWishlist.id },
        data: { customerId, sessionId: null },
        include: { items: true },
      });
    } else if (customerWishlist.id !== guestWishlist.id) {
      // Merge items from guest to customer
      for (const item of guestWishlist.items) {
        const alreadyInCustomer = customerWishlist.items.some(i => i.variantId === item.variantId);
        if (!alreadyInCustomer) {
          await db.wishlistItem.update({
            where: { id: item.id },
            data: { wishlistId: customerWishlist.id }
          });
        }
      }
      await db.wishlist.delete({ where: { id: guestWishlist.id } });
      return await db.wishlist.findUnique({
        where: { id: customerWishlist.id },
        include: { items: true }
      });
    }
    return guestWishlist;
  }
  return customerWishlist;
}

export async function action({ request }) {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const shop = url.searchParams.get("shop");
  const headers = await getCorsHeaders(request, shop);

  // 2. Verify Session
  const validateSession = await db.session.findFirst({
    where: { shop }
  });

  if (!validateSession) {
    return data({ error: "Shop session not found", shop }, { status: 404, headers });
  }

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  if (method === "POST") {
    try {
      const body = await request.json();
      const { customerId, sessionId, productId, variantId, variantItem, status } = body;

      if (!shop) throw new Error("Missing shop");

      // 1. Try to sync (merges guest into customer if logged in)
      let wishlist = await syncWishlists(shop, customerId, sessionId);

      // 2. If not synced (guest user), try to find an existing wishlist
      if (!wishlist) {
        wishlist = await db.wishlist.findFirst({
          where: {
            shop,
            OR: [
              ...(customerId ? [{ customerId }] : []),
              ...(sessionId ? [{ sessionId }] : []),
            ],
          },
          include: { items: true },
        });
      }

      // 3. If still not found, create a new one
      if (!wishlist) {
        wishlist = await db.wishlist.create({
          data: { 
            shop, 
            customerId: customerId || null, 
            sessionId: sessionId || null 
          },
          include: { items: true },
        });
      }

      if (status === "added") {
        // Prevent duplicate items during direct addition
        const existingItem = await db.wishlistItem.findFirst({
            where: { wishlistId: wishlist.id, variantId: variantId.toString() }
        });

        if (!existingItem) {
            let basePrice = null;
            try {
              const { admin } = await unauthenticated.admin(shop);
              const response = await admin.graphql(`
                query {
                  productVariant(id: "gid://shopify/ProductVariant/${variantId}") {
                    price
                  }
                }
              `);
              const json = await response.json();
              if (json.data?.productVariant?.price) {
                basePrice = parseFloat(json.data.productVariant.price);
              }
            } catch (e) {
              console.error("Error fetching base price:", e);
            }

            await db.wishlistItem.create({
                data: {
                  wishlistId: wishlist.id,
                  productId: productId.toString(),
                  variantId: variantId.toString(),
                  variantItem: variantItem,
                  status: status.toString(),
                  lastPrice: basePrice
                },
            });

            // Log Analytics Event
            await db.analytics.create({
              data: {
                shop,
                wishlistId: wishlist.id,
                eventType: "ADD",
                productId: productId.toString(),
                variantId: variantId.toString(),
              }
            });

            // Klaviyo Integration: Track Wishlist Add
            await handleKlaviyoTracking(shop, customerId, "Added to Wishlist", {
              productId: productId.toString(),
              variantId: variantId.toString(),
              title: variantItem?.product_title || "Product"
            });

            // Shopify Flow Integration
            await handleShopifyFlowTracking(shop, customerId, "added-to-wishlist", {
              customer_id: Number(customerId),
              product_id: typeof productId === "string" ? Number(productId.split("/").pop()) : Number(productId),
              productId: productId.toString(),
              variantId: variantId.toString(),
              productTitle: variantItem?.product_title || "Product",
              variantTitle: variantItem?.variant_title || "Default Title"
            });
        }
      } else if (status === "remove") {
        await db.wishlistItem.deleteMany({
          where: {
            wishlistId: wishlist.id,
            variantId: variantId.toString(),
          },
        });

        // Log Analytics Event
        await db.analytics.create({
          data: {
            shop,
            wishlistId: wishlist.id,
            eventType: "REMOVE",
            productId: productId ? productId.toString() : "",
            variantId: variantId ? variantId.toString() : "",
          }
        });
      } else if (status === "cart_add") {
        // Log Analytics Event for Add to Cart from Wishlist
        await db.analytics.create({
          data: {
            shop,
            wishlistId: wishlist.id,
            eventType: "ADD_TO_CART",
            productId: productId?.toString() || "",
            variantId: variantId.toString(),
          }
        });

        // Klaviyo Integration: Track Wishlist to Cart
        await handleKlaviyoTracking(shop, customerId, "Wishlist Item to Cart", {
          variantId: variantId.toString(),
          shop: shop
        });

        // Shopify Flow Integration
        await handleShopifyFlowTracking(shop, customerId, "wishlist-item-to-cart", {
          customer_id: Number(customerId),
          variantId: variantId.toString()
        });
      } else if (status === "bulk_add") {
        const { items } = body; // Array of items to add
        if (Array.isArray(items)) {
          for (const item of items) {
            const existingItem = await db.wishlistItem.findFirst({
              where: { wishlistId: wishlist.id, variantId: item.variantId.toString() }
            });

            if (!existingItem) {
              let basePrice = null;
              try {
                const { admin } = await unauthenticated.admin(shop);
                const response = await admin.graphql(`
                  query {
                    productVariant(id: "gid://shopify/ProductVariant/${item.variantId}") {
                      price
                    }
                  }
                `);
                const json = await response.json();
                if (json.data?.productVariant?.price) {
                  basePrice = parseFloat(json.data.productVariant.price);
                }
              } catch (e) {
                console.error("Error fetching base price:", e);
              }

              await db.wishlistItem.create({
                data: {
                  wishlistId: wishlist.id,
                  productId: item.productId.toString(),
                  variantId: item.variantId.toString(),
                  variantItem: item.variantItem,
                  status: "added",
                  lastPrice: basePrice
                },
              });

              await db.analytics.create({
                data: {
                  shop,
                  wishlistId: wishlist.id,
                  eventType: "ADD",
                  productId: item.productId.toString(),
                  variantId: item.variantId.toString(),
                }
              });
            }
          }
        }
      }

      await syncCustomerWishlistMetafield(shop, customerId);

      const updatedWishlist = await db.wishlist.findUnique({
        where: { id: wishlist.id },
        include: { items: true },
      });

      return data({ 
        success: true, 
        status, 
        items: updatedWishlist?.items || [], 
        wishlistId: updatedWishlist?.id 
      }, { headers });
    } catch (error) {
      console.error("Wishlist Action Error:", error);
      return data({ error: error.message }, { status: 400, headers });
    }
  }

  return new Response("Method Not Allowed", { status: 405, headers });
}
