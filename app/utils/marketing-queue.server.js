import { stockTransitions } from "./wishlist-rules";

// Kept apart from the sender so the product webhook loads no email or Shopify client code.
// Called from the product webhook before stored inventory baselines are updated.
export async function queueBackInStockEmails(client, shop, product, now = new Date()) {
  const automation = await client.emailAutomation.findFirst({ where: { shop, kind: "back_in_stock", active: true }, select: { id: true } });
  if (!automation || !Array.isArray(product?.variants)) return 0;
  // A Shopify retry carries the same updated_at, so it cannot queue a second email.
  const triggerKey = `restock:${String(product.updated_at || now.toISOString()).slice(0, 40)}`;
  let queued = 0;
  for (const variant of product.variants) {
    // Current webhook payloads (2026-07) no longer include inventory_management; only an
    // explicit "not tracked" value rules a variant out. Variants that keep selling when out
    // of stock were never unavailable. The sender re-checks availability with Shopify.
    if (!variant || ("inventory_management" in variant && !variant.inventory_management) || variant.inventory_policy === "continue") continue;
    if (!Number.isFinite(Number(variant.inventory_quantity))) continue;
    // Imported items never trigger emails, as the import page promises.
    const items = await client.wishlistItem.findMany({ where: { status: "added", variantId: String(variant.id).split("/").pop(), wishlist: { shop, customerId: { not: null } } }, select: { id: true, wishlistId: true, productId: true, variantId: true, lastInventoryCount: true } });
    const restocked = items.filter(item => {
      const previous = item.lastInventoryCount ?? variant.old_inventory_quantity ?? variant.inventory_quantity;
      return stockTransitions(previous, Number(variant.inventory_quantity)).includes("back_in_stock");
    });
    if (!restocked.length) continue;
    const result = await client.marketingEmailJob.createMany({ data: restocked.map(item => ({ shop, kind: "back_in_stock", wishlistId: item.wishlistId, itemId: item.id,
      productId: item.productId, variantId: item.variantId, triggerKey, baseAt: now, nextAttemptAt: now })), skipDuplicates: true });
    queued += result.count;
  }
  return queued;
}
