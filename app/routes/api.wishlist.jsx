import { data } from "react-router";
import { unauthenticated } from "../shopify.server";
import db from "../db.server";
import { GET_CUSTOMER_EMAIL } from "../graphQl/query";
import { trackKlaviyoEvent } from "../utils/klaviyo.server";
import { triggerShopifyFlowEvent } from "../utils/flow.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { checkPlanLimit, hasIntegrationAccess } from "../utils/planLimit.server";
import { validateWishlistInput } from "../utils/wishlist-rules";
import { findOrMergeWishlist, withWishlistLock } from "../utils/wishlist-store.server";
import { recoverySchedule } from "../utils/recovery-schedule";
import { roadmapFeaturesEnabled } from "../utils/launch-mode";
async function handleKlaviyoTracking(shop, customerId, eventName, properties) {
  if (!customerId) return;
  try {
    if (!(await hasIntegrationAccess(shop))) return;
    const settings = await db.settings.findUnique({ where: { shop } });
    if (settings?.klaviyoPrivateKey) {
      const { admin } = await unauthenticated.admin(shop);
      const response = await admin.graphql(GET_CUSTOMER_EMAIL, { variables: { id: `gid://shopify/Customer/${customerId}` } });
      const json = await response.json();
      const email = json.data?.customer?.email;

      if (email) {
        await trackKlaviyoEvent(settings.klaviyoPrivateKey, email, eventName, properties);
      }
    }
  } catch (e) {
    console.error("Klaviyo Tracking Error:", e);
  }
}

async function handleShopifyFlowTracking(shop, customerId, handle, payload) {
  if (!customerId) return;
  try {
    if (!(await hasIntegrationAccess(shop))) return;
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

async function fetchVariants(admin, inputs) {
  if (!inputs.length) return [];
  const response = await admin.graphql(`query WishlistVariants($ids: [ID!]!) {
    nodes(ids: $ids) { ... on ProductVariant {
      id title price inventoryQuantity inventoryPolicy inventoryItem { tracked }
      image { url }
      selectedOptions { name value }
      product { id title handle tags featuredImage { url } }
    } }
  }`, { variables: { ids: inputs.map(item => `gid://shopify/ProductVariant/${item.variantId}`) } });
  const json = await response.json();
  if (json.errors || !json.data?.nodes) throw new Error("Unable to load product variants");
  return inputs.map((input, i) => {
    const variant = json.data.nodes[i];
    if (!variant || variant.product.id.split("/").pop() !== input.productId) throw new Error("Product variant not found");
    return {
      ...input, lastPrice: Number(variant.price), lastInventoryCount: variant.inventoryQuantity,
      variantItem: {
        product_title: variant.product.title, product_handle: variant.product.handle,
        product_image: variant.image?.url || variant.product.featuredImage?.url || "",
        variant_title: variant.title, title: variant.title, tags: variant.product.tags,
        options: variant.selectedOptions || [],
        price: Math.round(Number(variant.price) * 100),
        available: !variant.inventoryItem.tracked || variant.inventoryPolicy === "CONTINUE" || variant.inventoryQuantity > 0,
      },
    };
  });
}

export async function action({ request }) {
  const { shop, customerId, admin } = await authenticateStorefront(request);
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) return new Response("JSON required", { status: 415 });
  let body, inputs;
  try {
    body = await request.json();
    inputs = validateWishlistInput(body);
  } catch (error) {
    return data({ error: error.message }, { status: 400, headers: privateHeaders });
  }
  try {
    const adding = body.status === "added" || body.status === "bulk_add";
    const variants = adding ? await fetchVariants(admin, inputs) : [];
    const result = await withWishlistLock(shop, async tx => {
      const wishlist = await findOrMergeWishlist(tx, shop, customerId, body.sessionId, adding);
      const added = [];
      const removed = [];
      if (!wishlist) return { wishlist: { id: null, items: [] }, added, removed };
      if (adding) {
        const existing = new Set(wishlist.items.map(item => item.variantId));
        const pending = variants.filter(item => !existing.has(item.variantId));
        const limit = await checkPlanLimit(shop, tx);
        const recovery = roadmapFeaturesEnabled && customerId && pending.length ? await tx.settings.findUnique({ where: { shop } }) : null;
        if (pending.length > limit.remaining) throw new Response("Wishlist plan limit reached", { status: 403 });
        for (const item of pending) {
          const saved = await tx.wishlistItem.create({ data: { ...item, wishlistId: wishlist.id, status: "added" } });
          if (recovery?.recoveryEnabled) await tx.recoveryJob.createMany({ data: recoverySchedule(shop, saved.id), skipDuplicates: true });
          await tx.analytics.create({ data: { shop, wishlistId: wishlist.id, eventType: "ADD", productId: item.productId, variantId: item.variantId } });
          added.push(item);
        }
      } else {
        const item = wishlist.items.find(item => item.variantId === inputs[0].variantId);
        if (item) {
          if (body.status === "remove") {
            await tx.wishlistItem.delete({ where: { id: item.id } });
            removed.push(item);
          }
          await tx.analytics.create({ data: { shop, wishlistId: wishlist.id, eventType: body.status === "remove" ? "REMOVE" : "ADD_TO_CART", productId: item.productId, variantId: item.variantId } });
        }
      }
      await tx.wishlist.update({ where: { id: wishlist.id }, data: { updatedAt: new Date() } });
      const updated = await tx.wishlist.findUnique({ where: { id: wishlist.id }, include: { items: true } });
      return { wishlist: updated, added, removed };
    });
    await syncCustomerWishlistMetafield(shop, customerId);
    for (const item of result.removed) {
      await handleKlaviyoTracking(shop, customerId, "Removed from Wishlist", { productId: item.productId, variantId: item.variantId, title: item.variantItem?.product_title || "" });
    }
    for (const item of result.added) {
      await handleKlaviyoTracking(shop, customerId, "Added to Wishlist", { productId: item.productId, variantId: item.variantId, title: item.variantItem.product_title });
      await handleShopifyFlowTracking(shop, customerId, "added-to-wishlist", {
        customer_id: Number(customerId), product_id: Number(item.productId),
        productId: item.productId, variantId: item.variantId,
        productTitle: item.variantItem.product_title, variantTitle: item.variantItem.variant_title,
      });
    }
    if (body.status === "cart_add" && result.wishlist.items.some(item => item.variantId === inputs[0].variantId)) {
      await handleKlaviyoTracking(shop, customerId, "Wishlist Item to Cart", { variantId: inputs[0].variantId, shop });
      await handleShopifyFlowTracking(shop, customerId, "wishlist-item-to-cart", { customer_id: Number(customerId), variantId: inputs[0].variantId });
    }
    return data({ success: true, status: body.status, items: result.wishlist.items, wishlistId: result.wishlist.id }, { headers: privateHeaders });
  } catch (error) {
    if (error instanceof Response) return data({ error: await error.text() }, { status: error.status, headers: privateHeaders });
    console.error("Wishlist action failed", error);
    return data({ error: "Unable to update wishlist" }, { status: 500, headers: privateHeaders });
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
