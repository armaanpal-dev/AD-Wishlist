import { alertThresholds, priceDropReached, stockTransitions, tracksStock } from "./wishlist-rules";

export const ALERT_COOLDOWN_MS = 7 * 86400000;
// Items that already had, or are waiting for, an alert of these kinds in the last week. An
// alert that was skipped (sold out again before it went out, say) reached nobody.
async function recentAlerts(client, shop, kinds, items, now) {
  if (!items.length) return new Set();
  return new Set((await client.marketingEmailJob.findMany({ where: { shop, kind: { in: kinds }, status: { in: ["pending", "sending", "sent"] }, itemId: { in: items.map(item => item.id) }, baseAt: { gte: new Date(now.getTime() - ALERT_COOLDOWN_MS) } },
    select: { kind: true, itemId: true } })).map(row => `${row.kind}:${row.itemId}`));
}

// Explicitly untracked variants, and variants that keep selling at zero, never run low or out.
const stockCounts = variant => tracksStock(variant) && variant.inventory_policy !== "continue";
export const productEmailsActive = async (client, shop) => Boolean(await client.emailAutomation.findFirst({ where: { shop, kind: { in: ["back_in_stock", "price_drop", "low_stock"] }, active: true }, select: { id: true } }));

// Kept apart from the sender so the product webhook loads no email or Shopify client code.
// Called from the product webhook before stored inventory baselines are updated.
export async function queueBackInStockEmails(client, shop, product, now = new Date()) {
  const automation = await client.emailAutomation.findFirst({ where: { shop, kind: "back_in_stock", active: true }, select: { id: true } });
  if (!automation || !Array.isArray(product?.variants)) return 0;
  // A Shopify retry carries the same updated_at, so it cannot queue a second email.
  const triggerKey = `restock:${String(product.updated_at || now.toISOString()).slice(0, 40)}`;
  // Current webhook payloads (2026-07) no longer include inventory_management; only an
  // explicit "not tracked" value rules a variant out. Variants that keep selling when out
  // of stock were never unavailable. The sender re-checks availability with Shopify.
  const variants = new Map(product.variants.filter(variant => stockCounts(variant) && Number.isFinite(Number(variant.inventory_quantity))).map(variant => [String(variant.id).split("/").pop(), variant]));
  if (!variants.size) return 0;
  // Imported items never trigger emails, as the import page promises.
  const items = await client.wishlistItem.findMany({ where: { status: "added", variantId: { in: [...variants.keys()] }, wishlist: { shop, customerId: { not: null } } }, select: { id: true, wishlistId: true, productId: true, variantId: true, lastInventoryCount: true } });
  const restocked = items.filter(item => {
    const variant = variants.get(String(item.variantId));
    const previous = item.lastInventoryCount ?? variant.old_inventory_quantity ?? variant.inventory_quantity;
    return stockTransitions(previous, Number(variant.inventory_quantity)).includes("back_in_stock");
  });
  // Stock that flickers between none and some sends one email a week, not one per flicker.
  const recent = await recentAlerts(client, shop, ["back_in_stock"], restocked, now);
  const fresh = restocked.filter(item => !recent.has(`back_in_stock:${item.id}`));
  if (!fresh.length) return 0;
  return (await client.marketingEmailJob.createMany({ data: fresh.map(item => ({ shop, kind: "back_in_stock", wishlistId: item.wishlistId, itemId: item.id,
    productId: item.productId, variantId: item.variantId, triggerKey, baseAt: now, nextAttemptAt: now })), skipDuplicates: true })).count;
}

export { alertThresholds } from "./wishlist-rules";
const cents = value => Math.round(Number(value) * 100);
const priceText = value => String(cents(value) / 100);

// Price-drop and low-stock emails, called from the product webhook before stored baselines change.
// Price drops compare with the price when the item was saved, or the price in the last alert
// that was sent, so a slow run of small cuts still adds up, each alert needs a further drop,
// and an alert that could not be sent does not use up the drop.
// Each saved item gets at most one email of each kind a week.
export async function queueWishlistAlertEmails(client, shop, product, settings, now = new Date()) {
  if (!Array.isArray(product?.variants) || !product.variants.length) return 0;
  const active = new Set((await client.emailAutomation.findMany({ where: { shop, kind: { in: ["price_drop", "low_stock"] }, active: true }, select: { kind: true } })).map(row => row.kind));
  if (!active.size) return 0;
  const { priceDropMinPercent, lowStockThreshold } = alertThresholds(settings);
  const variants = new Map(product.variants.filter(variant => variant && /^\d+$/.test(String(variant.id).split("/").pop())).map(variant => [String(variant.id).split("/").pop(), variant]));
  // Imported items and guests never get emails.
  const items = await client.wishlistItem.findMany({ where: { status: "added", variantId: { in: [...variants.keys()] }, wishlist: { shop, customerId: { not: null } } },
    select: { id: true, wishlistId: true, productId: true, variantId: true, lastPrice: true, alertPrice: true, lastInventoryCount: true } });
  if (!items.length) return 0;
  const recent = await recentAlerts(client, shop, [...active], items, now);
  const stockKey = `low:${String(product.updated_at || now.toISOString()).slice(0, 40)}`;
  const jobs = [], references = new Map();
  for (const item of items) {
    const variant = variants.get(String(item.variantId));
    const job = (kind, triggerKey) => ({ shop, kind, wishlistId: item.wishlistId, itemId: item.id, productId: item.productId, variantId: item.variantId, triggerKey, baseAt: now, nextAttemptAt: now });
    const price = Number(variant.price);
    const reference = Number.isFinite(item.alertPrice) ? item.alertPrice : item.lastPrice;
    if (active.has("price_drop") && Number.isFinite(price) && price >= 0 && Number.isFinite(reference) && reference > 0) {
      if (priceDropReached(reference, price, priceDropMinPercent) && !recent.has(`price_drop:${item.id}`)) {
        jobs.push(job("price_drop", `price:${priceText(reference)}>${priceText(price)}`));
      }
      // The stored price is about to move, so keep the saved price as the reference.
      if (item.alertPrice == null && cents(price) !== cents(reference)) references.set(reference, [...(references.get(reference) || []), item.id]);
    }
    const inventory = Number(variant.inventory_quantity);
    if (active.has("low_stock") && stockCounts(variant) && Number.isFinite(inventory) && !recent.has(`low_stock:${item.id}`)) {
      const previous = item.lastInventoryCount ?? variant.old_inventory_quantity ?? inventory;
      if (stockTransitions(previous, inventory, lowStockThreshold).includes("low_stock")) jobs.push(job("low_stock", stockKey));
    }
  }
  for (const [alertPrice, ids] of references) await client.wishlistItem.updateMany({ where: { id: { in: ids } }, data: { alertPrice } });
  if (!jobs.length) return 0;
  return (await client.marketingEmailJob.createMany({ data: jobs, skipDuplicates: true })).count;
}
