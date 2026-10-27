import { canRole } from "./roles.js";

export async function loadWorkspace(client, context, now = new Date()) {
  const current = context.session.shop;
  const memberships = context.access?.staffId ? await client.teamMember.findMany({ where: { staffId: context.access.staffId, role: { in: ["owner", "admin", "marketing", "analyst"] }, verifiedUntil: { gt: now } }, select: { shop: true }, take: 50 }) : [];
  const requested = [...new Set([current, ...memberships.map(row => row.shop)])];
  const sessions = await client.session.findMany({ where: { shop: { in: requested }, isOnline: false }, distinct: ["shop"], select: { shop: true } });
  const shops = sessions.map(row => row.shop).filter(shop => shop !== current || canRole(context.access?.role || "legacy", "reports.read"));
  if (!shops.length) return [];
  const [events, owners] = await Promise.all([
    client.analytics.groupBy({ by: ["shop", "eventType", "currency"], where: { shop: { in: shops } }, _count: { _all: true }, _sum: { netRevenue: true } }),
    client.wishlist.groupBy({ by: ["shop"], where: { shop: { in: shops } }, _count: { _all: true } }),
  ]);
  return shops.sort().map(shop => ({ shop, wishlists: owners.find(row => row.shop === shop)?._count._all || 0,
    adds: events.filter(row => row.shop === shop && row.eventType === "ADD").reduce((sum, row) => sum + row._count._all, 0),
    purchases: events.filter(row => row.shop === shop && row.eventType === "PURCHASE").reduce((sum, row) => sum + row._count._all, 0),
    paid: events.filter(row => row.shop === shop && row.eventType === "PURCHASE" && row.currency && row._sum.netRevenue != null).map(row => ({ currency: row.currency, amount: String(row._sum.netRevenue) })),
  }));
}
