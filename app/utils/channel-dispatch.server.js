import { withWishlistLock } from "./wishlist-store.server";

// Reservations survive item/job removal so re-saving cannot reset the cap.
// Counts are attempts, not delivered messages or a monetary/segment budget.
export function reserveChannelDispatch(shop, job, customerId, channel, now = new Date()) {
  if (!["push", "twilio"].includes(channel) || !/^\d+$/.test(customerId || "")) return false;
  return withWishlistLock(shop, async tx => {
    const settings = await tx.settings.findUnique({ where: { shop } });
    if (!settings?.recoveryEnabled || settings.recoveryProvider !== channel) return false;
    const alert = ["price_drop", "back_in_stock", "low_stock"].includes(job.kind);
    const queue = alert ? tx.productAlertJob : tx.recoveryJob, source = alert ? { alertId: job.id } : { jobId: job.id };
    const owned = await queue.findFirst({ where: { id: job.id, shop, itemId: job.itemId, status: "sending", item: { wishlist: { shop, customerId } } }, select: { id: true } });
    if (!owned || await tx.channelDispatch.findUnique({ where: source })) return false;
    const day = new Date(now); day.setUTCHours(0, 0, 0, 0);
    if (await tx.channelDispatch.count({ where: { shop, createdAt: { gte: day } } }) >= 10) return false;
    if (await tx.channelDispatch.count({ where: { shop, customerId, createdAt: { gte: new Date(now.getTime() - 86400000) } } })) return false;
    await tx.channelDispatch.deleteMany({ where: { shop, createdAt: { lt: new Date(now.getTime() - 30 * 86400000) } } });
    await tx.channelDispatch.create({ data: { shop, ...source, customerId, channel, createdAt: now } });
    // Atomic with reservation: no crash window between the cap and terminal marker.
    await queue.update({ where: { id: job.id }, data: { status: "failed", lockedUntil: null } });
    return true;
  });
}
