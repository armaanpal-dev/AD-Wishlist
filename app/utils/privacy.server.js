import db from "../db.server";
import { prepareMetaCampaignStops } from "./meta-campaign-stop-records.server";
import { prepareAdErasure } from "./ad-erasure.server";

// Erasure runs dozens of sequential queries in one transaction. Prisma's default 5 s limit
// rolled back an app/uninstalled erasure in production (P2028, 2026-12-10, Railway in
// Singapore and Supabase in Tokyo), and a store with a lot of data takes longer anyway.
export const ERASURE_TRANSACTION = { maxWait: 10_000, timeout: 60_000 };

// Postgres accepts 32,767 values in one query, and a busy store has more alert events than that.
const EVENT_CHUNK = 10_000;
const eventChunks = events => Array.from({ length: Math.ceil(events.length / EVENT_CHUNK) }, (_, index) => events.slice(index * EVENT_CHUNK, (index + 1) * EVENT_CHUNK).map(event => event.id));

export async function redactCustomer(shop, customerId, requestedOrders = []) {
  const customerIds = [String(customerId), `gid://shopify/Customer/${customerId}`];
  return db.$transaction(async tx => {
    await prepareAdErasure(tx, shop, customerIds);
    // Forecast aggregates cannot isolate one customer; discard the whole shop job.
    await tx.forecastJob.deleteMany({ where: { shop } });
    const guestIds = (await tx.guestRecovery.findMany({ where: { shop, customerId: { in: customerIds } }, select: { wishlistId: true } })).map(row => row.wishlistId);
    const ownerScope = guestIds.length ? { OR: [{ customerId: { in: customerIds } }, { id: { in: guestIds } }] } : { customerId: { in: customerIds } };
    await tx.guestEmailProof.deleteMany({ where: { shop, customerId: { in: customerIds } } });
    const giftOrderIds = Array.isArray(requestedOrders) ? requestedOrders.map(String).filter(id => /^\d+$/.test(id)) : [];
    if (giftOrderIds.length) {
      await tx.giftOrder.deleteMany({ where: { shop, orderId: { in: giftOrderIds } } });
      // Purchases that could not be linked to a wishlist are found by the order itself.
      await tx.analytics.deleteMany({ where: { shop, orderId: { in: giftOrderIds } } });
      await tx.orderReconciliation.deleteMany({ where: { shop, orderId: { in: giftOrderIds } } });
    }
    const orders = await tx.analytics.findMany({ where: { shop, wishlist: ownerScope }, select: { orderId: true } });
    await tx.analytics.deleteMany({ where: { shop, wishlist: ownerScope } });
    const orderIds = [...new Set(orders.map(row => row.orderId).filter(Boolean))];
    const affectedOrders = [...new Set([...orderIds, ...giftOrderIds])];
    if (affectedOrders.length) await tx.affiliateEarning.deleteMany({ where: { shop, orderId: { in: affectedOrders } } });
    if (orderIds.length) {
      const remaining = await tx.analytics.findMany({ where: { shop, orderId: { in: orderIds }, eventType: "PURCHASE" }, select: { orderId: true } });
      const retained = new Set(remaining.map(row => row.orderId));
      await tx.orderReconciliation.deleteMany({ where: { shop, orderId: { in: orderIds.filter(id => !retained.has(id)) } } });
    }
    const events = await tx.wishlistEvent.findMany({ where: { shop }, select: { id: true } });
    for (const ids of eventChunks(events)) await tx.notificationHistory.deleteMany({ where: { customerId: { in: customerIds }, eventId: { in: ids } } });
    await tx.dataRequest.deleteMany({ where: { shop, customerId: { in: customerIds } } });
    await tx.recoveryOffer.deleteMany({ where: { shop, customerId: { in: customerIds } } });
    await tx.pushSubscription.deleteMany({ where: { shop, customerId: { in: customerIds } } });
    await tx.channelDispatch.deleteMany({ where: { shop, customerId: { in: customerIds } } });
    await tx.affiliatePayout.updateMany({ where: { shop, creator: { customerId: { in: customerIds } } }, data: { reference: "" } });
    await tx.campaign.deleteMany({ where: { shop, creator: { customerId: { in: customerIds } } } });
    // Marketing email history and hand-picked list membership belong to this customer.
    await tx.marketingEmailJob.deleteMany({ where: { shop, wishlist: ownerScope } });
    await tx.customerListMember.deleteMany({ where: { shop, customerId: { in: customerIds } } });
    await tx.loyaltyTransaction.deleteMany({ where: { shop, customerId: { in: customerIds } } });
    await tx.loyaltyReward.deleteMany({ where: { shop, customerId: { in: customerIds } } });
    await tx.wishlist.deleteMany({ where: { shop, ...ownerScope } });
  }, ERASURE_TRANSACTION);
}

export async function redactShop(shop) {
  return db.$transaction(async tx => {
    await tx.adOAuthAttempt.deleteMany({ where: { shop } });
    await tx.forecastJob.deleteMany({ where: { shop } });
    await prepareMetaCampaignStops(tx, shop);
    await tx.adCampaignDraft.deleteMany({ where: { shop } });
    await prepareAdErasure(tx, shop);
    await tx.guestEmailProof.deleteMany({ where: { shop } });
    const events = await tx.wishlistEvent.findMany({ where: { shop }, select: { id: true } });
    for (const ids of eventChunks(events)) await tx.notificationHistory.deleteMany({ where: { eventId: { in: ids } } });
    await tx.wishlistEvent.deleteMany({ where: { shop } });
    await tx.orderReconciliation.deleteMany({ where: { shop } });
    await tx.teamMember.deleteMany({ where: { shop } });
    await tx.dataPolicy.deleteMany({ where: { shop } });
    await tx.auditEntry.deleteMany({ where: { shop } });
    await tx.reportSchedule.deleteMany({ where: { shop } });
    await tx.giftOrder.deleteMany({ where: { shop } });
    await tx.recoveryOffer.deleteMany({ where: { shop } });
    await tx.pushSubscription.deleteMany({ where: { shop } });
    await tx.channelDispatch.deleteMany({ where: { shop } });
    await tx.headlessNonce.deleteMany({ where: { shop } });
    await tx.brandPortal.deleteMany({ where: { shop } });
    await tx.agencyClient.deleteMany({ where: { OR: [{ shop }, { targetShop: shop }] } });
    await tx.affiliatePayout.deleteMany({ where: { shop } });
    await tx.creator.deleteMany({ where: { shop } });
    await tx.marketingEmailJob.deleteMany({ where: { shop } });
    await tx.emailAutomation.deleteMany({ where: { shop } });
    await tx.customerListMember.deleteMany({ where: { shop } });
    await tx.customerList.deleteMany({ where: { shop } });
    await tx.loyaltyTransaction.deleteMany({ where: { shop } });
    await tx.loyaltyReward.deleteMany({ where: { shop } });
    await tx.loyaltyProgram.deleteMany({ where: { shop } });
    await tx.analytics.deleteMany({ where: { shop } });
    await tx.wishlist.deleteMany({ where: { shop } });
    await tx.campaign.deleteMany({ where: { shop } });
    await tx.dataRequest.deleteMany({ where: { shop } });
    await tx.plan.deleteMany({ where: { shop } });
    await tx.wishlistPage.deleteMany({ where: { shop } });
    await tx.settings.deleteMany({ where: { shop } });
    await tx.customization.deleteMany({ where: { shop } });
    await tx.session.deleteMany({ where: { shop } });
  }, ERASURE_TRANSACTION);
}

export async function exportCustomer(shop, customerId, requestedOrders = []) {
  const customerIds = [String(customerId), `gid://shopify/Customer/${customerId}`];
  const giftOrderIds = Array.isArray(requestedOrders) ? requestedOrders.map(String).filter(id => /^\d+$/.test(id)) : [];
  const guestIds = (await db.guestRecovery.findMany({ where: { shop, customerId: { in: customerIds } }, select: { wishlistId: true } })).map(row => row.wishlistId);
  const wishlists = await db.wishlist.findMany({
    where: { shop, ...(guestIds.length ? { OR: [{ customerId: { in: customerIds } }, { id: { in: guestIds } }] } : { customerId: { in: customerIds } }) },
    include: {
      items: { include: { recoveryJobs: true, productAlertJobs: true } }, analytics: true, emailPreference: true,
      guestRecovery: { select: { verifiedAt: true, expiresAt: true } },
      campaignTouches: { select: { createdAt: true, expiresAt: true, revokedAt: true, campaign: { select: { name: true, provider: true } } } },
      lists: { include: { entries: { include: { giftPurchases: { select: { quantity: true } } } } } },
    },
  });
  const events = await db.wishlistEvent.findMany({ where: { shop }, select: { id: true } });
  const notifications = [];
  for (const ids of eventChunks(events)) notifications.push(...await db.notificationHistory.findMany({ where: { customerId: { in: customerIds }, eventId: { in: ids } } }));
  const unlinkedPurchases = giftOrderIds.length ? await db.analytics.findMany({ where: { shop, wishlistId: null, orderId: { in: giftOrderIds } } }) : [];
  const orderIds = [...new Set([...wishlists.flatMap(row => (row.analytics || []).map(event => event.orderId)), ...giftOrderIds].filter(Boolean))];
  const orderReconciliations = orderIds.length ? await db.orderReconciliation.findMany({ where: { shop, orderId: { in: orderIds } } }) : [];
  let forecastProcessing = null;
  if (giftOrderIds.length) {
    const requested = giftOrderIds.map(id => `gid://shopify/Order/${id}`);
    const job = await db.forecastJob.findUnique({ where: { shop } });
    if (job) {
      const pendingOrders = (job.state?.page?.nodes || []).filter(order => requested.includes(order.id));
      const processed = await db.forecastOrderSeen.findMany({ where: { jobId: job.id, orderId: { in: requested } }, select: { orderId: true } });
      if (pendingOrders.length || processed.length) forecastProcessing = { status: job.status, requestedAt: job.requestedAt, pendingOrders, processedOrderIds: processed.map(row => row.orderId) };
    }
  }
  const giftOrders = giftOrderIds.length ? await db.giftOrder.findMany({ where: { shop, orderId: { in: giftOrderIds } }, select: { orderId: true, sourceDate: true, purchases: { select: { quantity: true } } } }) : [];
  const recoveryOffers = await db.recoveryOffer.findMany({ where: { shop, customerId: { in: customerIds } } });
  const creatorPrograms = await db.creator.findMany({ where: { shop, customerId: { in: customerIds } }, include: { earnings: true, payouts: true } });
  const browserReminders = await db.pushSubscription.findMany({ where: { shop, customerId: { in: customerIds } }, select: { consentAt: true, expiresAt: true, createdAt: true } });
  const channelAttempts = await db.channelDispatch.findMany({ where: { shop, customerId: { in: customerIds } }, select: { channel: true, createdAt: true } });
  const advertisingConsent = await db.adConsent.findUnique({ where: { shop_customerId: { shop, customerId: String(customerId) } }, select: { granted: true, providers: true, version: true, updatedAt: true, expiresAt: true } });
  const guestEmailRequests = await db.guestEmailProof.findMany({ where: { shop, customerId: { in: customerIds } }, select: { createdAt: true, expiresAt: true, consumedAt: true } });
  const marketingEmails = wishlists.length ? await db.marketingEmailJob.findMany({ where: { shop, wishlistId: { in: wishlists.map(row => row.id) } }, select: { kind: true, productId: true, variantId: true, status: true, reason: true, sentAt: true, createdAt: true } }) : [];
  const customerLists = await db.customerListMember.findMany({ where: { shop, customerId: { in: customerIds } }, select: { mode: true, createdAt: true, list: { select: { name: true } } } });
  const loyaltyPoints = await db.loyaltyTransaction.findMany({ where: { shop, customerId: { in: customerIds } }, select: { kind: true, sourceId: true, points: true, availableAt: true, note: true, createdAt: true } });
  const loyaltyRewards = await db.loyaltyReward.findMany({ where: { shop, customerId: { in: customerIds } }, select: { code: true, points: true, value: true, currency: true, status: true, expiresAt: true, createdAt: true } });
  return { shop, customerId: String(customerId), wishlists, unlinkedPurchases, notifications, orderReconciliations, giftOrders, recoveryOffers, creatorPrograms, browserReminders, channelAttempts, advertisingConsent, guestEmailRequests, marketingEmails, customerLists, loyaltyPoints, loyaltyRewards, forecastProcessing };
}
