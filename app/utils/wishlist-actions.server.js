import { data } from "react-router";
import { unauthenticated } from "../shopify.server";
import db from "../db.server";
import { GET_CUSTOMER_EMAIL } from "../graphQl/query";
import { DELETE_CUSTOMER_METAFIELDS } from "../graphQl/mutations";
import { trackKlaviyoEvent } from "./klaviyo.server";
import { triggerShopifyFlowEvent } from "./flow.server";
import { privateHeaders } from "./storefront.server";
import { checkPlanLimit, hasIntegrationAccess } from "./planLimit.server";
import { validateWishlistInput } from "./wishlist-rules";
import { findOrMergeWishlist, withWishlistLock } from "./wishlist-store.server";
import { recoverySchedule } from "./recovery-schedule";
import { roadmapForShop } from "./rollout.server.js";
// Plan, settings and customer email are looked up once per request, not once per item.
async function customerEvents(shop, customerId) {
  if (!customerId) return null;
  try {
    if (!(await hasIntegrationAccess(shop))) return null;
    const settings = await db.settings.findUnique({ where: { shop } });
    if (!settings?.klaviyoPrivateKey && !settings?.shopifyFlowEnabled) return null;
    const { admin } = await unauthenticated.admin(shop);
    const response = await admin.graphql(GET_CUSTOMER_EMAIL, { variables: { id: `gid://shopify/Customer/${customerId}` } });
    const email = (await response.json()).data?.customer?.email;
    if (!email) return null;
    return {
      klaviyo: async (name, properties) => {
        if (!settings.klaviyoPrivateKey) return;
        try { await trackKlaviyoEvent(settings.klaviyoPrivateKey, email, name, properties); }
        catch (e) { console.error("Klaviyo Tracking Error:", e); }
      },
      flow: async (handle, payload) => {
        if (!settings.shopifyFlowEnabled) return;
        try { await triggerShopifyFlowEvent(admin, handle, { ...payload, customerEmail: email }); }
        catch (e) { console.error("Shopify Flow Tracking Error:", e); }
      },
    };
  } catch (e) {
    console.error("Wishlist event lookup failed:", e);
    return null;
  }
}

// skipMissing: a shared or imported list keeps its other items when one product was deleted.
async function fetchVariants(admin, inputs, skipMissing = false) {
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
  return inputs.flatMap((input, i) => {
    const variant = json.data.nodes[i];
    if (!variant?.product || variant.product.id.split("/").pop() !== input.productId) {
      if (skipMissing) return [];
      throw new Error("Product variant not found");
    }
    return [{
      ...input, lastPrice: Number(variant.price), lastInventoryCount: variant.inventoryQuantity,
      variantItem: {
        product_title: variant.product.title, product_handle: variant.product.handle,
        product_image: variant.image?.url || variant.product.featuredImage?.url || "",
        variant_title: variant.title, title: variant.title, tags: variant.product.tags,
        options: variant.selectedOptions || [],
        price: Math.round(Number(variant.price) * 100),
        available: !variant.inventoryItem.tracked || variant.inventoryPolicy === "CONTINUE" || variant.inventoryQuantity > 0,
      },
    }];
  });
}

// Internal service entry for the separately authenticated headless route.
// HTTP storefront requests still always pass through the signed proxy above.
export async function wishlistAction(request, { shop, customerId, admin }) {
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
    const variants = adding ? await fetchVariants(admin, inputs, body.status === "bulk_add") : [];
    if (inputs.length && adding && !variants.length) throw new Response("These products are no longer available", { status: 404 });
    const result = await withWishlistLock(shop, async tx => {
      const wishlist = await findOrMergeWishlist(tx, shop, customerId, body.sessionId, adding);
      const added = [];
      const removed = [];
      if (!wishlist) return { wishlist: { id: null, items: [] }, added, removed };
      if (adding) {
        const existing = new Set(wishlist.items.map(item => item.variantId));
        const pending = variants.filter(item => !existing.has(item.variantId));
        const limit = await checkPlanLimit(shop, tx);
        const verifiedGuest = roadmapForShop(shop) && wishlist.guestRecovery && new Date(wishlist.guestRecovery.expiresAt) > new Date();
        const recovery = roadmapForShop(shop) && (customerId || verifiedGuest) && pending.length ? await tx.settings.findUnique({ where: { shop } }) : null;
        if (pending.length > limit.remaining) throw new Response("Wishlist plan limit reached", { status: 403 });
        // One statement per table however many items there are: the store lock's transaction
        // has 15 seconds, and a query to the production database takes about 140 ms.
        if (pending.length) {
          const saved = await tx.wishlistItem.createManyAndReturn({ data: pending.map(item => ({ ...item, wishlistId: wishlist.id, status: "added" })), select: { id: true } });
          if (recovery?.recoveryEnabled && (customerId || recovery.guestRecoveryEnabled && !["twilio", "push"].includes(recovery.recoveryProvider))) await tx.recoveryJob.createMany({ data: saved.flatMap(row => recoverySchedule(shop, row.id)), skipDuplicates: true });
          await tx.analytics.createMany({ data: pending.map(item => ({ shop, wishlistId: wishlist.id, eventType: "ADD", productId: item.productId, variantId: item.variantId })) });
          added.push(...pending);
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
    const carted = body.status === "cart_add" && result.wishlist.items.some(item => item.variantId === inputs[0].variantId);
    const events = result.removed.length || result.added.length || carted ? await customerEvents(shop, customerId) : null;
    if (events) {
      for (const item of result.removed) {
        await events.klaviyo("Removed from Wishlist", { productId: item.productId, variantId: item.variantId, title: item.variantItem?.product_title || "" });
      }
      for (let start = 0; start < result.added.length; start += 10) {
        await Promise.all(result.added.slice(start, start + 10).map(async item => {
          await events.klaviyo("Added to Wishlist", { productId: item.productId, variantId: item.variantId, title: item.variantItem.product_title });
          await events.flow("added-to-wishlist", {
            customer_id: Number(customerId), product_id: Number(item.productId),
            productId: item.productId, variantId: item.variantId,
            productTitle: item.variantItem.product_title, variantTitle: item.variantItem.variant_title,
          });
        }));
      }
      if (carted) {
        await events.klaviyo("Wishlist Item to Cart", { variantId: inputs[0].variantId, shop });
        await events.flow("wishlist-item-to-cart", { customer_id: Number(customerId), variantId: inputs[0].variantId });
      }
    }
    return data({ success: true, status: body.status, items: result.wishlist.items, wishlistId: result.wishlist.id }, { headers: privateHeaders });
  } catch (error) {
    if (error instanceof Response) return data({ error: await error.text() }, { status: error.status, headers: privateHeaders });
    console.error("Wishlist action failed", error);
    return data({ error: "Unable to update wishlist" }, { status: 500, headers: privateHeaders });
  }
}

export async function syncCustomerWishlistMetafield(shop, customerId) {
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

    // Shopify has a "blank" error for metafield values, so an emptied wishlist removes the field.
    const field = { ownerId: `gid://shopify/Customer/${customerId}`, namespace: "wishlist", key: "variant_ids" };
    const response = variantIds
      ? await admin.graphql(METAFIELD_SET_MUTATION, { variables: { metafields: [{ ...field, type: "single_line_text_field", value: variantIds }] } })
      : await admin.graphql(DELETE_CUSTOMER_METAFIELDS, { variables: { metafields: [field] } });
    const json = await response.json();
    const errors = (json.data?.metafieldsSet || json.data?.metafieldsDelete)?.userErrors;
    if (json.errors?.length || errors?.length) console.error("Customer wishlist metafield was not updated", errors?.[0]?.message || "");
  } catch (e) {
    console.error("Error syncing customer wishlist metafield:", e);
  }
}
