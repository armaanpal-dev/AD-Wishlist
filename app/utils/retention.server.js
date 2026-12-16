import db from "../db.server";

export function validatePolicy(form) {
  const values = {};
  for (const key of ["activityDays", "guestDays", "auditDays"]) {
    const raw = String(form.get(key) || "");
    if (!/^\d+$/.test(raw) || Number(raw) < 30 || Number(raw) > 730) throw new Response("Retention periods must be 30 to 730 days.", { status: 400 });
    values[key] = Number(raw);
  }
  return { ...values, enabled: form.get("enabled") === "on" };
}

export async function applyRetention(shop, client = db, now = new Date()) {
  const policy = await client.dataPolicy.findUnique({ where: { shop } });
  if (!policy?.enabled) return { disabled: true, activity: 0, guests: 0, audit: 0 };
  const cutoff = days => new Date(now.getTime() - days * 86400000);
  // Never erase ADD/PURCHASE events used for billing and financial attribution.
  const activityWhere = { shop, eventType: { in: ["VIEW", "REMOVE", "ADD_TO_CART"] }, createdAt: { lt: cutoff(policy.activityDays) } };
  const guestWhere = { shop, customerId: null, updatedAt: { lt: cutoff(policy.guestDays) }, items: { none: { createdAt: { gte: cutoff(policy.guestDays) } } }, analytics: { none: { createdAt: { gte: cutoff(policy.guestDays) } } } };
  return client.$transaction(async tx => {
    const activityIds = await tx.analytics.findMany({ where: activityWhere, select: { id: true }, take: 1000 });
    const guests = await tx.wishlist.findMany({ where: guestWhere, select: { id: true }, take: 1000 });
    const auditIds = await tx.auditEntry.findMany({ where: { shop, createdAt: { lt: cutoff(policy.auditDays) } }, select: { id: true }, take: 1000 });
    const activity = await tx.analytics.deleteMany({ where: { ...activityWhere, id: { in: activityIds.map(row => row.id) } } });
    const removed = await tx.wishlist.deleteMany({ where: { ...guestWhere, id: { in: guests.map(row => row.id) } } });
    const audit = await tx.auditEntry.deleteMany({ where: { shop, id: { in: auditIds.map(row => row.id) }, createdAt: { lt: cutoff(policy.auditDays) } } });
    await tx.auditEntry.create({ data: { shop, actor: "system", action: "retention_applied", target: "data-policy", details: { activity: activity.count, guests: removed.count, audit: audit.count } } });
    return { activity: activity.count, guests: removed.count, audit: audit.count };
  }, { maxWait: 10_000, timeout: 60_000 }); // Prisma's 5 second default is too short for this many rows.
}
