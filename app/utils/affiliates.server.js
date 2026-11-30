/* global BigInt */
import { decimal, money } from "./revenue.server.js";

function scaled(value) {
  if (!/^\d{1,40}(\.\d{1,6})?$/.test(String(value ?? ""))) return null;
  const [whole, fraction = ""] = String(value).split(".");
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"));
}
const signed = value => (value < 0n ? "-" : "") + decimal(value < 0n ? -value : value);
export function creatorFields(form) {
  const publicName = String(form.get("publicName") || "").trim(), raw = String(form.get("commissionBps") || "");
  if (!publicName || publicName.length > 80 || [...publicName].some(c => c.charCodeAt(0) < 32) || !/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 5000) throw new Response("Enter a public name and a commission rate from 1–5000 basis points", { status: 400 });
  return { publicName, commissionBps: Number(raw) };
}
export function commissionAmount(value, basisPoints) {
  const base = scaled(value);
  if (base === null || !Number.isInteger(basisPoints) || basisPoints < 1 || basisPoints > 5000) return null;
  return decimal((base * BigInt(basisPoints) + 5000n) / 10000n);
}

// Called in the same locked transaction after the signed financial reconciliation.
export async function reconcileAffiliateOrder(tx, shop, payload) {
  const orderId = String(payload.id || ""), sourceDate = new Date(payload.updated_at);
  const guard = await tx.orderReconciliation.findUnique({ where: { shop_orderId: { shop, orderId } } });
  if (!guard || !Number.isFinite(sourceDate.getTime()) || guard.sourceDate > sourceDate) return;
  const [events, previous] = await Promise.all([
    tx.analytics.findMany({ where: { shop, orderId, eventType: "PURCHASE" }, include: { campaign: { include: { creator: true } } } }),
    tx.affiliateEarning.findMany({ where: { shop, orderId } }),
  ]);
  for (const event of events) {
    const old = previous.find(row => row.variantId === event.variantId), creator = event.campaign?.creator;
    if (!old && !creator) continue;
    const rows = (payload.line_items || []).filter(line => String(line.variant_id) === event.variantId && Array.isArray(line.properties) && line.properties.some(p => p.name === "_eventType" && p.value === "PURCHASE"));
    const tokens = rows.map(line => line.properties.filter(p => p.name === "_wgCampaignTouch").map(p => p.value));
    let touch = null;
    const orderedAt = new Date(payload.created_at);
    if (creator && event.wishlistId && rows.length && tokens.every(values => values.length === 1 && /^[a-f0-9]{48}$/.test(values[0])) && new Set(tokens.map(values => values[0])).size === 1 && Number.isFinite(orderedAt.getTime())) touch = await tx.campaignTouch.findFirst({ where: { token: tokens[0][0], campaignId: event.campaignId, wishlistId: event.wishlistId, campaign: { shop }, createdAt: { lte: orderedAt }, expiresAt: { gte: orderedAt }, OR: [{ revokedAt: null }, { revokedAt: { gt: orderedAt } }] } });
    const eligible = creator && touch && Number.isInteger(touch.creatorBps) && touch.creatorBps >= 1 && touch.creatorBps <= 5000 && Array.isArray(touch.creatorVariants) && touch.creatorVariants.includes(event.variantId);
    const self = creator && String(payload.customer?.id || "") === creator.customerId;
    if (!old && (!eligible || self)) continue;
    const rate = old?.basisPoints || touch.creatorBps;
    const cancelled = payload.cancelled_at || ["refunded", "voided"].includes(payload.financial_status);
    let base = eligible && !self && (!old || old.creatorId === creator.id) ? event.netRevenue : null;
    if (cancelled || self) base = "0.000000";
    if (guard.conflicted) base = null;
    const updates = { currency: old?.currency || event.currency, baseRevenue: base, commission: commissionAmount(base, rate) };
    await tx.affiliateEarning.upsert({ where: { shop_orderId_variantId: { shop, orderId, variantId: event.variantId } }, create: { shop, creatorId: old?.creatorId || creator.id, orderId, variantId: event.variantId, basisPoints: rate, ...updates }, update: updates });
  }
}

export function affiliateBalances(earnings, payouts) {
  const groups = new Map();
  const get = currency => { const key = currency || ""; if (!groups.has(key)) groups.set(key, { currency: currency || "Unknown", earned: 0n, paid: 0n, held: false }); return groups.get(key); };
  for (const row of earnings) { const value = scaled(row._sum ? row._sum.commission : row.commission), group = get(row.currency); if (value === null || !row.currency || (row._count && row._count._all !== row._count.commission)) group.held = true; if (value !== null && row.currency) group.earned += value; }
  for (const row of payouts) { const value = scaled(row._sum ? row._sum.amount : row.amount); if (value !== null) get(row.currency).paid += value; }
  const unknownCurrency = groups.get("")?.held;
  return [...groups.values()].map(group => ({ currency: group.currency, earned: decimal(group.earned), paid: decimal(group.paid), balance: signed(group.earned - group.paid), held: group.held || Boolean(unknownCurrency) })).sort((a, b) => a.currency.localeCompare(b.currency));
}

export async function creatorSummaries(client, shop, ownerCustomerId = null) {
  const creators = await client.creator.findMany({ where: { shop, ...(ownerCustomerId ? { customerId: { in: [String(ownerCustomerId), `gid://shopify/Customer/${ownerCustomerId}`] } } : {}) }, take: 100, orderBy: { createdAt: "desc" }, include: { campaign: { select: { linkToken: true, active: true } }, list: { select: { name: true, visibility: true, shareToken: true } } } });
  if (!creators.length) return [];
  const ids = creators.map(row => row.id);
  const [earnings, payouts] = await Promise.all([
    client.affiliateEarning.groupBy({ by: ["creatorId", "currency"], where: { shop, creatorId: { in: ids } }, _sum: { commission: true }, _count: { _all: true, commission: true } }),
    client.affiliatePayout.groupBy({ by: ["creatorId", "currency"], where: { shop, creatorId: { in: ids } }, _sum: { amount: true } }),
  ]);
  return creators.map(row => ({ id: row.id, publicName: row.publicName, active: row.active && row.campaign.active, rate: row.commissionBps / 100, commissionBps: row.commissionBps, balances: affiliateBalances(earnings.filter(value => value.creatorId === row.id), payouts.filter(value => value.creatorId === row.id)), link: row.list?.visibility === "public" ? `https://${shop}/pages/wishlist?list_token=${row.list.shareToken}&wg_campaign=${row.campaign.linkToken}` : null }));
}

export async function recordAffiliatePayout(tx, shop, creatorId, form, actor) {
  const currency = String(form.get("currency") || ""), raw = String(form.get("amount") || ""), amount = money(raw), operationId = String(form.get("operationId") || ""), reference = String(form.get("reference") || "").trim();
  if (form.get("confirmed") !== "on" || !/^[A-Z]{3}$/.test(currency) || amount === null || amount <= 0n || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(operationId) || !reference || reference.length > 120 || [...reference].some(c => c.charCodeAt(0) < 32)) throw new Response("Confirm an external payment and enter valid amount, currency and reference.", { status: 400 });
  if (!await tx.creator.findFirst({ where: { id: creatorId, shop }, select: { id: true } })) throw new Response("Creator not found", { status: 404 });
  const duplicate = await tx.affiliatePayout.findUnique({ where: { shop_operationId: { shop, operationId } } });
  if (duplicate) {
    if (duplicate.creatorId !== creatorId || duplicate.currency !== currency || scaled(duplicate.amount) !== amount || duplicate.reference !== reference) throw new Response("Payment request was changed", { status: 409 });
    return duplicate;
  }
  const [earned, paid, unknown] = await Promise.all([
    tx.affiliateEarning.aggregate({ where: { shop, creatorId, currency }, _sum: { commission: true }, _count: { _all: true, commission: true } }),
    tx.affiliatePayout.aggregate({ where: { shop, creatorId, currency }, _sum: { amount: true } }),
    tx.affiliateEarning.count({ where: { shop, creatorId, currency: null } }),
  ]);
  const outstanding = (scaled(earned._sum.commission) || 0n) - (scaled(paid._sum.amount) || 0n);
  if (unknown || earned._count._all !== earned._count.commission || amount > outstanding) throw new Response("Payment exceeds the available balance or earnings need review.", { status: 409 });
  const payout = await tx.affiliatePayout.create({ data: { shop, creatorId, currency, amount: decimal(amount), operationId, reference } });
  await tx.auditEntry.create({ data: { shop, actor, action: "affiliate_external_payment_recorded", target: "creators", details: { creatorId, currency, amount: decimal(amount), payoutId: payout.id } } });
  return payout;
}
