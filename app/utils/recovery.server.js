import db from "../db.server";
import { unauthenticated } from "../shopify.server";
import { hasIntegrationAccess } from "./planLimit.server";
import { trackKlaviyoEvent } from "./klaviyo.server";
import { randomBytes, createHash } from "node:crypto";
import { recoveryEmail, sendBrevoEmail } from "./email.server";
import { resolveEmailSettings } from "./brevo-config.server";
import { RECOVERY_HOURS } from "./recovery-schedule";
import { triggerShopifyFlowEvent } from "./flow.server";
import { mailchimpConfigured, omnisendConfigured, sendRecoveryEvent } from "./recovery-providers.server";
import { recoveryOffer } from "./recovery-offers.server";
import { smsConfigured, validSmsPhone, recoverySms, sendRecoverySms } from "./sms.server";
import { pushKeys, deliverPush } from "./push.server";
import { reserveChannelDispatch } from "./channel-dispatch.server";

export async function runRecovery(shop, now = new Date()) {
  const settings = resolveEmailSettings(await db.settings.findUnique({ where: { shop } }), shop);
  const provider = settings.recoveryProvider || (settings.klaviyoPrivateKey ? "klaviyo" : "shopify");
  const direct = provider === "brevo";
  const configured = provider === "push" ? Boolean(pushKeys()) : provider === "twilio" ? smsConfigured(settings) : provider === "shopify" ? settings.shopifyFlowEnabled : direct ? settings.brevoApiKey && settings.emailSender : provider === "mailchimp" ? mailchimpConfigured(settings.mailchimpApiKey, settings.mailchimpAudienceId) : provider === "omnisend" ? omnisendConfigured(settings.omnisendApiKey) : provider === "klaviyo" && settings.klaviyoPrivateKey;
  if (!settings.recoveryEnabled || !configured || !(await hasIntegrationAccess(shop))) return { sent: 0, skipped: 0, failed: 0, disabled: true };
  // A crash during the final send must not leave the job permanently "sending".
  await db.recoveryJob.updateMany({ where: { shop, status: "sending", attempts: { gte: 5 }, lockedUntil: { lte: now } }, data: { status: "failed", lockedUntil: null } });
  const eligible = { shop, dueAt: { lte: now }, attempts: { lt: 5 }, OR: [{ status: "pending" }, { status: "sending", lockedUntil: { lte: now } }] };
  const jobs = await db.recoveryJob.findMany({ where: eligible, orderBy: { dueAt: "asc" }, take: 50 });
  const result = { sent: 0, skipped: 0, failed: 0 };
  const deadline = Date.now() + 60000;
  const { admin } = await unauthenticated.admin(shop);
  for (const job of jobs) {
    if (Date.now() >= deadline) break;
    const claimed = await db.recoveryJob.updateMany({ where: { ...eligible, id: job.id }, data: { status: "sending", lockedUntil: new Date(now.getTime() + 300000), attempts: { increment: 1 } } });
    if (!claimed.count) continue;
    let smsAttempted = false;
    try {
      // A paused worker must not send all overdue stages to the same shopper at once.
      const ageHours = (now.getTime() - new Date(job.createdAt).getTime()) / 3600000;
      if (RECOVERY_HOURS.some(hours => hours > job.hours && hours <= ageHours)) {
        await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue;
      }
      const item = await db.wishlistItem.findFirst({ where: { id: job.itemId, wishlist: { shop } }, include: { wishlist: { include: { guestRecovery: true } } } });
      const owner = item?.wishlist;
      const guest = !owner?.customerId && settings.guestRecoveryEnabled && !["twilio", "push"].includes(provider) && owner?.guestRecovery?.shop === shop && new Date(owner.guestRecovery.expiresAt) > now ? owner.guestRecovery : null;
      const recipientId = owner?.customerId || guest?.customerId;
      const purchased = owner ? await db.analytics.findFirst({ where: { shop, wishlistId: owner.id, variantId: item.variantId, eventType: "PURCHASE", createdAt: { gte: job.createdAt } } }) : null;
      if (!recipientId || purchased) {
        await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue;
      }
      if (!["twilio", "push"].includes(provider) && (await db.emailPreference.findUnique({ where: { wishlistId: owner.id } }))?.subscribed === false) {
        await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue;
      }
      if (provider === "push") {
        if (!await reserveChannelDispatch(shop, job, owner.customerId, provider, now)) {
          await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue;
        }
        smsAttempted = true;
        await db.recoveryJob.update({ where: { id: job.id }, data: { status: "failed", lockedUntil: null } });
        const outcome = await deliverPush(db, shop, owner.customerId, item, now);
        const status = outcome === "accepted" ? "sent" : outcome === "skipped" ? "skipped" : "failed";
        await db.recoveryJob.update({ where: { id: job.id }, data: { status, lockedUntil: null } });
        result[status === "sent" ? "sent" : status === "skipped" ? "skipped" : "failed"]++; continue;
      }
      const fields = provider === "twilio" ? "phone smsMarketingConsent { marketingState }" : "email emailMarketingConsent { marketingState }";
      const response = await admin.graphql(`query RecoveryCustomer($id: ID!) { customer(id: $id) { ${fields} } }`, { variables: { id: `gid://shopify/Customer/${recipientId}` } });
      const json = await response.json();
      if (json.errors) throw new Error("Unable to check marketing consent");
      const customer = json.data?.customer;
      if (provider === "twilio") {
        if (!validSmsPhone(customer?.phone) || customer.smsMarketingConsent?.marketingState !== "SUBSCRIBED") {
          await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue;
        }
        const body = recoverySms(shop, item);
        if (!await reserveChannelDispatch(shop, job, owner.customerId, provider, now)) {
          await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue;
        }
        // Terminal marker before the paid request: a crashed worker must not resend.
        smsAttempted = true;
        await db.recoveryJob.update({ where: { id: job.id }, data: { status: "failed", lockedUntil: null } });
        const outcome = await sendRecoverySms(settings, shop, customer.phone, body);
        const status = outcome === "accepted" ? "sent" : outcome === "skipped" ? "skipped" : "failed";
        await db.recoveryJob.update({ where: { id: job.id }, data: { status, lockedUntil: null } });
        result[status === "sent" ? "sent" : status === "skipped" ? "skipped" : "failed"]++; continue;
      }
      if (!customer?.email || customer.emailMarketingConsent?.marketingState !== "SUBSCRIBED" || guest && createHash("sha256").update(customer.email.trim().toLowerCase()).digest("hex") !== guest.emailHash) {
        await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue;
      }
      const metric = job.hours === 168 ? "Abandoned Wishlist Alert" : "Wishlist Reminder";
      let offer;
      const offerValues = async () => { if (offer === undefined) offer = owner.customerId && settings.recoveryOfferEnabled ? await recoveryOffer(db, admin, shop, job, item, now) : null; return offer || {}; };
      let success;
      if (direct) {
        const preference = await db.emailPreference.upsert({ where: { wishlistId: owner.id }, update: {}, create: { wishlistId: owner.id, unsubscribeToken: randomBytes(24).toString("hex") } });
        if (!preference.subscribed) {
          await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue;
        }
        success = await sendBrevoEmail(settings, { to: customer.email, ...recoveryEmail({ shop, item, hours: job.hours, unsubscribeToken: preference.unsubscribeToken, ...await offerValues() }), uniqueId: `wishlist-recovery-${job.id}` });
      } else if (provider === "shopify") {
        if (![recipientId, item.productId].every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0)) throw new Error("Invalid Flow entity reference");
        success = await triggerShopifyFlowEvent(admin, "wishlist-reminder-ready", {
          customer_id: Number(recipientId), product_id: Number(item.productId),
          variantId: item.variantId, productTitle: item.variantItem?.product_title || "",
          variantTitle: item.variantItem?.variant_title || "", recoveryHours: String(job.hours), jobId: job.id,
          productUrl: `https://${shop}/products/${encodeURIComponent(item.variantItem?.product_handle || "")}?variant=${item.variantId}`,
          discountCode: "", discountPercent: "", discountExpiresAt: "", discountUrl: "", ...await offerValues(),
        });
      } else if (["mailchimp", "omnisend"].includes(provider)) {
        const preference = await db.emailPreference.findUnique({ where: { wishlistId: owner.id } });
        if (preference?.subscribed === false) { await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue; }
        const delivery = await sendRecoveryEvent(settings, provider, { email: customer.email, properties: async () => ({ shop, productId: item.productId, variantId: item.variantId, productTitle: item.variantItem?.product_title || "", recoveryHours: String(job.hours), productUrl: `https://${shop}/products/${encodeURIComponent(item.variantItem?.product_handle || "")}?variant=${item.variantId}`, ...await offerValues() }), jobId: `wishlist-recovery-${job.id}`, now: new Date(new Date(job.createdAt).getTime() + job.hours * 3600000) });
        if (delivery === "skipped") { await db.recoveryJob.update({ where: { id: job.id }, data: { status: "skipped", lockedUntil: null } }); result.skipped++; continue; }
        success = delivery === "accepted";
      } else {
        success = await trackKlaviyoEvent(settings.klaviyoPrivateKey, customer.email, metric, { shop, productId: item.productId, variantId: item.variantId, title: item.variantItem?.product_title, recoveryHours: job.hours, url: `https://${shop}/products/${encodeURIComponent(item.variantItem?.product_handle || "")}?variant=${item.variantId}`, ...await offerValues() }, `wishlist-recovery-${job.id}`);
      }
      if (!success) throw new Error("Recovery provider rejected event");
      await db.recoveryJob.update({ where: { id: job.id }, data: { status: "sent", lockedUntil: null } }); result.sent++;
    } catch {
      await db.recoveryJob.update({ where: { id: job.id }, data: { status: smsAttempted || job.attempts + 1 >= 5 ? "failed" : "pending", dueAt: new Date(now.getTime() + 3600000), lockedUntil: null } }); result.failed++;
    }
  }
  return result;
}
