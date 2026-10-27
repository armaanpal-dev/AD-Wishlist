import db from "../db.server";
import { unauthenticated } from "../shopify.server";
import { hasIntegrationAccess } from "./planLimit.server";
import { trackKlaviyoEvent } from "./klaviyo.server";
import { randomBytes } from "node:crypto";
import { recoveryEmail, sendBrevoEmail } from "./email.server";
import { resolveEmailSettings } from "./brevo-config.server";
import { RECOVERY_HOURS } from "./recovery-schedule";
import { triggerShopifyFlowEvent } from "./flow.server";

export async function runRecovery(shop, now = new Date()) {
  const settings = resolveEmailSettings(await db.settings.findUnique({ where: { shop } }), shop);
  const provider = settings.recoveryProvider || (settings.klaviyoPrivateKey ? "klaviyo" : "shopify");
  const direct = provider === "brevo";
  const configured = provider === "shopify" ? settings.shopifyFlowEnabled : direct ? settings.brevoApiKey && settings.emailSender : provider === "klaviyo" && settings.klaviyoPrivateKey;
  if (!settings.recoveryEnabled || !configured || !(await hasIntegrationAccess(shop))) return { sent: 0, skipped: 0, failed: 0, disabled: true };
  // A crash during the final send must not leave the job permanently "sending".
  await db.recoveryJob.updateMany({ where: { shop, status: "sending", attempts: { gte: 5 }, lockedUntil: { lte: now } }, data: { status: "failed", lockedUntil: null } });
  const eligible = { shop, dueAt: { lte: now }, attempts: { lt: 5 }, OR: [{ status: "pending" }, { status: "sending", lockedUntil: { lte: now } }] };
  const jobs = await db.recoveryJob.findMany({ where: eligible, orderBy: { dueAt: "asc" }, take: 50 });
  const result = { sent: 0, skipped: 0, failed: 0 };
  const { admin } = await unauthenticated.admin(shop);
  for (const job of jobs) {
    const claimed = await db.recoveryJob.updateMany({ where: { ...eligible, id: job.id }, data: { status: "sending", lockedUntil: new Date(now.getTime() + 300000), attempts: { increment: 1 } } });
    if (!claimed.count) continue;
    try {
      // A paused worker must not send all overdue stages to the same shopper at once.
      const ageHours = (now.getTime() - new Date(job.createdAt).getTime()) / 3600000;
      if (RECOVERY_HOURS.some(hours => hours > job.hours && hours <= ageHours)) {
        await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue;
      }
      const item = await db.wishlistItem.findFirst({ where: { id: job.itemId, wishlist: { shop } }, include: { wishlist: true } });
      const owner = item?.wishlist;
      const purchased = owner ? await db.analytics.findFirst({ where: { shop, wishlistId: owner.id, variantId: item.variantId, eventType: "PURCHASE", createdAt: { gte: job.createdAt } } }) : null;
      if (!owner?.customerId || purchased) {
        await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue;
      }
      const response = await admin.graphql(`query RecoveryCustomer($id: ID!) { customer(id: $id) { email emailMarketingConsent { marketingState } } }`, { variables: { id: `gid://shopify/Customer/${owner.customerId}` } });
      const json = await response.json();
      if (json.errors) throw new Error("Unable to check marketing consent");
      const customer = json.data?.customer;
      if (!customer?.email || customer.emailMarketingConsent?.marketingState !== "SUBSCRIBED") {
        await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue;
      }
      const metric = job.hours === 168 ? "Abandoned Wishlist Alert" : "Wishlist Reminder";
      let success;
      if (direct) {
        const preference = await db.emailPreference.upsert({ where: { wishlistId: owner.id }, update: {}, create: { wishlistId: owner.id, unsubscribeToken: randomBytes(24).toString("hex") } });
        if (!preference.subscribed) {
          await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue;
        }
        success = await sendBrevoEmail(settings, { to: customer.email, ...recoveryEmail({ shop, item, hours: job.hours, unsubscribeToken: preference.unsubscribeToken }), uniqueId: `wishlist-recovery-${job.id}` });
      } else if (provider === "shopify") {
        if (![owner.customerId, item.productId].every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0)) throw new Error("Invalid Flow entity reference");
        success = await triggerShopifyFlowEvent(admin, "wishlist-reminder-ready", {
          customer_id: Number(owner.customerId), product_id: Number(item.productId),
          variantId: item.variantId, productTitle: item.variantItem?.product_title || "",
          variantTitle: item.variantItem?.variant_title || "", recoveryHours: String(job.hours), jobId: job.id,
          productUrl: `https://${shop}/products/${encodeURIComponent(item.variantItem?.product_handle || "")}?variant=${item.variantId}`,
        });
      } else {
        success = await trackKlaviyoEvent(settings.klaviyoPrivateKey, customer.email, metric, { shop, productId: item.productId, variantId: item.variantId, title: item.variantItem?.product_title, recoveryHours: job.hours, url: `https://${shop}/products/${encodeURIComponent(item.variantItem?.product_handle || "")}?variant=${item.variantId}` }, `wishlist-recovery-${job.id}`);
      }
      if (!success) throw new Error("Recovery provider rejected event");
      await db.recoveryJob.update({ where: { id: job.id }, data: { status: "sent", lockedUntil: null } }); result.sent++;
    } catch {
      await db.recoveryJob.update({ where: { id: job.id }, data: { status: job.attempts + 1 >= 5 ? "failed" : "pending", dueAt: new Date(now.getTime() + 3600000), lockedUntil: null } }); result.failed++;
    }
  }
  return result;
}
