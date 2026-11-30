import { randomBytes } from "node:crypto";
import { CAMPAIGN_PROVIDERS } from "./campaigns.js";
export function validateCampaign(form) {
  const name = String(form.get("name") || "").trim(), provider = String(form.get("provider") || "");
  if (!name || name.length > 80 || [...name].some(character => character.charCodeAt(0) < 32) || !CAMPAIGN_PROVIDERS.includes(provider)) throw new Response("Choose a campaign name and supported source.", { status: 400 });
  return { name, provider };
}

export async function recordCampaignTouch(tx, shop, owner, linkToken, now = new Date()) {
  const campaign = await tx.campaign.findFirst({ where: { shop, linkToken, active: true }, select: { id: true, creator: { select: { active: true, commissionBps: true, list: { select: { visibility: true, kind: true, entries: { take: 100, select: { item: { select: { variantId: true } } } } } } } } } });
  if (!campaign) throw new Response("Campaign unavailable", { status: 404 });
  if (campaign.creator && (!campaign.creator.active || campaign.creator.list?.visibility !== "public" || campaign.creator.list?.kind !== "favorites")) throw new Response("Creator collection unavailable", { status: 404 });
  const existing = await tx.campaignTouch.findFirst({ where: { campaignId: campaign.id, wishlistId: owner.id, expiresAt: { gt: now }, revokedAt: null }, orderBy: { createdAt: "desc" } });
  if (existing) return existing;
  // Expired proofs remain available for delayed order webhooks; bound new records per owner.
  if (await tx.campaignTouch.count({ where: { wishlistId: owner.id } }) >= 100) throw new Response("Campaign visit limit reached", { status: 429 });
  return tx.campaignTouch.create({ data: { campaignId: campaign.id, wishlistId: owner.id, token: randomBytes(24).toString("hex"), createdAt: now, expiresAt: new Date(now.getTime() + 7 * 86400000), ...(campaign.creator ? { creatorBps: campaign.creator.commissionBps, creatorVariants: [...new Set(campaign.creator.list.entries.map(entry => entry.item.variantId))] } : {}) } });
}

export async function purchaseCampaign(tx, shop, payload, variantId, wishlistId) {
  if (!wishlistId) return null;
  const lines = (payload.line_items || []).filter(line => String(line.variant_id) === variantId && Array.isArray(line.properties) && line.properties.some(p => p.name === "_eventType" && p.value === "PURCHASE"));
  const property = (line, name) => line.properties.filter(p => p.name === name).map(p => p.value);
  const tokens = lines.map(line => property(line, "_wgCampaignTouch"));
  if (!lines.length || tokens.some(values => values.length !== 1 || !/^[a-f0-9]{48}$/.test(values[0])) || new Set(tokens.map(values => values[0])).size !== 1 || lines.some(line => { const ids = property(line, "_wishlistId"); return ids.length !== 1 || ids[0] !== wishlistId; })) return null;
  const orderedAt = new Date(payload.created_at);
  if (!Number.isFinite(orderedAt.getTime())) return null;
  const touch = await tx.campaignTouch.findFirst({ where: { token: tokens[0][0], wishlistId, campaign: { shop }, createdAt: { lte: orderedAt }, expiresAt: { gte: orderedAt }, OR: [{ revokedAt: null }, { revokedAt: { gt: orderedAt } }] }, include: { wishlist: { select: { customerId: true } } } });
  if (!touch) return null;
  if (touch.wishlist.customerId && String(payload.customer?.id || "") !== touch.wishlist.customerId) return null;
  return touch.campaignId;
}

export async function loadCampaignReports(db, shop, window) {
  const [campaigns, events] = await Promise.all([
    db.campaign.findMany({ where: { shop }, orderBy: { createdAt: "desc" }, take: 100, include: { _count: { select: { touches: { where: { createdAt: { gte: window.from, lte: window.to } } } } } } }),
    db.analytics.groupBy({ by: ["campaignId", "currency"], where: { shop, campaignId: { not: null }, eventType: "PURCHASE", createdAt: { gte: window.from, lte: window.to } }, _count: { _all: true, netRevenue: true }, _sum: { revenue: true, netRevenue: true, refundedRevenue: true } }),
  ]);
  return campaigns.map(campaign => {
    const rows = events.filter(row => row.campaignId === campaign.id);
    const totals = key => rows.filter(row => row.currency && row._sum[key] != null).map(row => ({ currency: row.currency, amount: String(row._sum[key]) })).sort((a, b) => a.currency.localeCompare(b.currency));
    return { id: campaign.id, name: campaign.name, provider: campaign.provider, active: campaign.active, linkToken: campaign.linkToken, visits: campaign._count.touches, purchases: rows.reduce((sum, row) => sum + row._count._all, 0), unreconciled: rows.reduce((sum, row) => sum + row._count._all - (row.currency ? row._count.netRevenue : 0), 0), revenue: totals("revenue"), netRevenue: totals("netRevenue"), refunds: totals("refundedRevenue") };
  });
}
