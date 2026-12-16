import db from "../db.server";
import * as shopify from "../shopify.server";
import { withWishlistLock } from "./wishlist-store.server";
import { hasIntegrationAccess } from "./planLimit.server";
import { alertThresholds, payloadAvailability, priceDropReached, stockTransitions, tracksStock } from "./wishlist-rules";
import { reserveChannelDispatch } from "./channel-dispatch.server";
import { smsConfigured, validSmsPhone, recoverySms, sendRecoverySms } from "./sms.server";
import { pushKeys, deliverPush } from "./push.server";

const channels = ["twilio", "push"], DAY = 86400000;
// live is Shopify's own answer for the variant ({ available, tracked }), when it could be read.
export function alertKinds(item, variant, settings, live) {
  const { priceDropMinPercent, lowStockThreshold } = alertThresholds(settings);
  const price = Number(variant.price), inventory = variant.inventory_quantity;
  const kinds = [];
  if (settings.priceDropAlerts && typeof item.lastPrice === "number" && priceDropReached(item.lastPrice, price, priceDropMinPercent)) kinds.push("price_drop");
  if (settings.restockAlerts && (live ? live.tracked : tracksStock(variant)) && Number.isInteger(inventory)) {
    const transitions = stockTransitions(item.lastInventoryCount, inventory, lowStockThreshold);
    for (const kind of ["back_in_stock", "low_stock"]) if (transitions.includes(kind)) kinds.push(kind);
  }
  return kinds;
}
export async function queueProductAlerts(shop, product, now = new Date(), liveStock = new Map()) {
  const sourceAt = new Date(product.updated_at);
  if (!Number.isFinite(sourceAt.getTime()) || sourceAt > new Date(now.getTime() + 300000)) return { queued: 0, invalidSource: true };
  let queued = 0;
  for (const variant of product.variants || []) {
    if (!/^\d+$/.test(String(variant.id)) || !Number.isFinite(Number(variant.price)) || Number(variant.price) < 0) continue;
    const live = liveStock.get(String(variant.id));
    let after = "", more = true;
    while (more) {
      const page = await withWishlistLock(shop, async tx => {
        const settings = await tx.settings.findUnique({ where: { shop } });
        if (!settings?.recoveryEnabled || !channels.includes(settings.recoveryProvider)) return { last: "", count: 0, queued: 0 };
        const items = await tx.wishlistItem.findMany({ where: { variantId: String(variant.id), wishlist: { shop }, ...(after ? { id: { gt: after } } : {}) }, orderBy: { id: "asc" }, take: 100, include: { wishlist: true } });
        let added = 0;
        for (const item of items) {
          if (item.alertSourceAt && sourceAt <= new Date(item.alertSourceAt)) continue;
          const kinds = item.wishlist.customerId && sourceAt >= new Date(now.getTime() - DAY) ? alertKinds(item, variant, settings, live) : [];
          if (kinds.length) {
            const result = await tx.productAlertJob.createMany({ data: kinds.map(kind => ({ shop, itemId: item.id, kind, sourceAt, oldPrice: item.lastPrice, newPrice: Number(variant.price), expiresAt: new Date(sourceAt.getTime() + DAY) })), skipDuplicates: true });
            added += result.count;
          }
          const inventory = Number.isInteger(variant.inventory_quantity) ? variant.inventory_quantity : null;
          await tx.wishlistItem.update({ where: { id: item.id }, data: { alertSourceAt: sourceAt, lastPrice: Number(variant.price), lastInventoryCount: inventory,
            variantItem: { ...(item.variantItem || {}), product_handle: String(product.handle || ""), price: Math.round(Number(variant.price) * 100), available: live ? live.available : payloadAvailability(variant, item.variantItem?.available, inventory) } } });
        }
        return { last: items.at(-1)?.id || "", count: items.length, queued: added };
      });
      queued += page.queued; after = page.last; more = page.count === 100;
    }
  }
  return { queued };
}
export function currentAlertValid(job, variant, lowStockThreshold = 5) {
  if (!variant || variant.product?.status !== "ACTIVE") return false;
  if (job.kind === "price_drop") return Number.isFinite(Number(variant.price)) && Number(variant.price) >= 0 && Number(variant.price) < job.oldPrice && Number(variant.price) <= job.newPrice;
  if (!variant.inventoryItem?.tracked || !Number.isInteger(variant.inventoryQuantity)) return false;
  return job.kind === "back_in_stock" ? variant.inventoryQuantity > 0 : job.kind === "low_stock" && variant.inventoryQuantity > 0 && variant.inventoryQuantity <= lowStockThreshold;
}
export async function runProductAlerts(shop, now = new Date()) {
  const settings = await db.settings.findUnique({ where: { shop } }), provider = settings?.recoveryProvider;
  if (!settings?.recoveryEnabled || !channels.includes(provider) || !(await hasIntegrationAccess(shop)) || (provider === "twilio" ? !smsConfigured(settings) : !pushKeys())) return { disabled: true, sent: 0, skipped: 0, failed: 0 };
  await db.productAlertJob.updateMany({ where: { shop, status: "sending", attempts: { gte: 3 }, lockedUntil: { lte: now } }, data: { status: "failed", lockedUntil: null } });
  const eligible = { shop, nextAttemptAt: { lte: now }, attempts: { lt: 3 }, OR: [{ status: "pending" }, { status: "sending", lockedUntil: { lte: now } }] };
  const jobs = await db.productAlertJob.findMany({ where: eligible, orderBy: { createdAt: "asc" }, take: 25 });
  const result = { sent: 0, skipped: 0, failed: 0 }, deadline = Date.now() + 60000;
  const { admin } = await shopify.unauthenticated.admin(shop);
  for (const job of jobs) {
    if (Date.now() >= deadline) break;
    if (!(await db.productAlertJob.updateMany({ where: { ...eligible, id: job.id }, data: { status: "sending", attempts: { increment: 1 }, lockedUntil: new Date(now.getTime() + 300000) } })).count) continue;
    let reserved = false;
    const finish = async status => { await db.productAlertJob.update({ where: { id: job.id }, data: { status, lockedUntil: null } }); result[status === "sent" ? "sent" : status === "skipped" ? "skipped" : "failed"]++; };
    try {
      const item = await db.wishlistItem.findFirst({ where: { id: job.itemId, wishlist: { shop } }, include: { wishlist: true } });
      const customerId = item?.wishlist.customerId;
      if (!customerId || new Date(job.expiresAt) <= now || (job.kind === "price_drop" ? !settings.priceDropAlerts : !settings.restockAlerts) || await db.analytics.findFirst({ where: { shop, wishlistId: item.wishlist.id, variantId: item.variantId, eventType: "PURCHASE", createdAt: { gte: item.createdAt } } })) { await finish("skipped"); continue; }
      const response = await admin.graphql(`query ProductChannelAlert($variant: ID!, $customer: ID!, $sms: Boolean!) { productVariant(id: $variant) { id price inventoryQuantity inventoryItem { tracked } product { status } } customer(id: $customer) @include(if: $sms) { phone smsMarketingConsent { marketingState } } }`, { variables: { variant: `gid://shopify/ProductVariant/${item.variantId}`, customer: `gid://shopify/Customer/${customerId}`, sms: provider === "twilio" } });
      const json = await response.json(); if (json.errors || !json.data) throw new Error("Live product verification unavailable");
      if (!currentAlertValid(job, json.data.productVariant, alertThresholds(settings).lowStockThreshold) || provider === "twilio" && (!validSmsPhone(json.data.customer?.phone) || json.data.customer?.smsMarketingConsent?.marketingState !== "SUBSCRIBED")) { await finish("skipped"); continue; }
      if (!await reserveChannelDispatch(shop, job, customerId, provider, now)) { await finish("skipped"); continue; }
      reserved = true;
      const messageItem = { ...item, notificationKind: job.kind };
      const outcome = provider === "twilio" ? await sendRecoverySms(settings, shop, json.data.customer.phone, recoverySms(shop, messageItem)) : await deliverPush(db, shop, customerId, messageItem, now);
      await finish(outcome === "accepted" ? "sent" : outcome === "skipped" ? "skipped" : "failed");
    } catch {
      await db.productAlertJob.update({ where: { id: job.id }, data: { status: reserved || job.attempts + 1 >= 3 ? "failed" : "pending", lockedUntil: null, nextAttemptAt: new Date(now.getTime() + 3600000) } }); result.failed++;
    }
  }
  return result;
}
