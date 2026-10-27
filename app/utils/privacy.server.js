import db from "../db.server";

export async function redactCustomer(shop, customerId, requestedOrders = []) {
  const customerIds = [String(customerId), `gid://shopify/Customer/${customerId}`];
  return db.$transaction(async tx => {
    const giftOrderIds = Array.isArray(requestedOrders) ? requestedOrders.map(String).filter(id => /^\d+$/.test(id)) : [];
    if (giftOrderIds.length) await tx.giftOrder.deleteMany({ where: { shop, orderId: { in: giftOrderIds } } });
    const orders = await tx.analytics.findMany({ where: { shop, wishlist: { customerId: { in: customerIds } } }, select: { orderId: true } });
    await tx.analytics.deleteMany({ where: { shop, wishlist: { customerId: { in: customerIds } } } });
    const orderIds = [...new Set(orders.map(row => row.orderId).filter(Boolean))];
    if (orderIds.length) {
      const remaining = await tx.analytics.findMany({ where: { shop, orderId: { in: orderIds }, eventType: "PURCHASE" }, select: { orderId: true } });
      const retained = new Set(remaining.map(row => row.orderId));
      await tx.orderReconciliation.deleteMany({ where: { shop, orderId: { in: orderIds.filter(id => !retained.has(id)) } } });
    }
    const events = await tx.wishlistEvent.findMany({ where: { shop }, select: { id: true } });
    await tx.notificationHistory.deleteMany({ where: { customerId: { in: customerIds }, eventId: { in: events.map(e => e.id) } } });
    await tx.dataRequest.deleteMany({ where: { shop, customerId: { in: customerIds } } });
    await tx.wishlist.deleteMany({ where: { shop, customerId: { in: customerIds } } });
  });
}

export async function redactShop(shop) {
  return db.$transaction(async tx => {
    const events = await tx.wishlistEvent.findMany({ where: { shop }, select: { id: true } });
    await tx.notificationHistory.deleteMany({ where: { eventId: { in: events.map(e => e.id) } } });
    await tx.wishlistEvent.deleteMany({ where: { shop } });
    await tx.orderReconciliation.deleteMany({ where: { shop } });
    await tx.teamMember.deleteMany({ where: { shop } });
    await tx.dataPolicy.deleteMany({ where: { shop } });
    await tx.auditEntry.deleteMany({ where: { shop } });
    await tx.reportSchedule.deleteMany({ where: { shop } });
    await tx.giftOrder.deleteMany({ where: { shop } });
    await tx.analytics.deleteMany({ where: { shop } });
    await tx.wishlist.deleteMany({ where: { shop } });
    await tx.campaign.deleteMany({ where: { shop } });
    await tx.dataRequest.deleteMany({ where: { shop } });
    await tx.plan.deleteMany({ where: { shop } });
    await tx.wishlistPage.deleteMany({ where: { shop } });
    await tx.settings.deleteMany({ where: { shop } });
    await tx.customization.deleteMany({ where: { shop } });
    await tx.session.deleteMany({ where: { shop } });
  });
}

export async function exportCustomer(shop, customerId, requestedOrders = []) {
  const customerIds = [String(customerId), `gid://shopify/Customer/${customerId}`];
  const wishlists = await db.wishlist.findMany({
    where: { shop, customerId: { in: customerIds } },
    include: {
      items: { include: { recoveryJobs: true } }, analytics: true, emailPreference: true,
      campaignTouches: { select: { createdAt: true, expiresAt: true, revokedAt: true, campaign: { select: { name: true, provider: true } } } },
      lists: { include: { entries: { include: { giftPurchases: { select: { quantity: true } } } } } },
    },
  });
  const events = await db.wishlistEvent.findMany({ where: { shop }, select: { id: true } });
  const notifications = await db.notificationHistory.findMany({ where: { customerId: { in: customerIds }, eventId: { in: events.map(e => e.id) } } });
  const orderIds = [...new Set(wishlists.flatMap(row => (row.analytics || []).map(event => event.orderId)).filter(Boolean))];
  const orderReconciliations = orderIds.length ? await db.orderReconciliation.findMany({ where: { shop, orderId: { in: orderIds } } }) : [];
  const giftOrderIds = Array.isArray(requestedOrders) ? requestedOrders.map(String).filter(id => /^\d+$/.test(id)) : [];
  const giftOrders = giftOrderIds.length ? await db.giftOrder.findMany({ where: { shop, orderId: { in: giftOrderIds } }, select: { orderId: true, sourceDate: true, purchases: { select: { quantity: true } } } }) : [];
  return { shop, customerId: String(customerId), wishlists, notifications, orderReconciliations, giftOrders };
}
