import db from "../db.server";

export async function redactCustomer(shop, customerId) {
  const customerIds = [String(customerId), `gid://shopify/Customer/${customerId}`];
  return db.$transaction(async tx => {
    await tx.analytics.deleteMany({ where: { shop, wishlist: { customerId: { in: customerIds } } } });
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
    await tx.analytics.deleteMany({ where: { shop } });
    await tx.wishlist.deleteMany({ where: { shop } });
    await tx.dataRequest.deleteMany({ where: { shop } });
    await tx.plan.deleteMany({ where: { shop } });
    await tx.wishlistPage.deleteMany({ where: { shop } });
    await tx.settings.deleteMany({ where: { shop } });
    await tx.customization.deleteMany({ where: { shop } });
    await tx.session.deleteMany({ where: { shop } });
  });
}

export async function exportCustomer(shop, customerId) {
  const customerIds = [String(customerId), `gid://shopify/Customer/${customerId}`];
  const wishlists = await db.wishlist.findMany({ where: { shop, customerId: { in: customerIds } }, include: { items: true, analytics: true } });
  const events = await db.wishlistEvent.findMany({ where: { shop }, select: { id: true } });
  const notifications = await db.notificationHistory.findMany({ where: { customerId: { in: customerIds }, eventId: { in: events.map(e => e.id) } } });
  return { shop, customerId: String(customerId), wishlists, notifications };
}
