/* global BigInt */
import { createHash } from "node:crypto";
import { money } from "./revenue.server.js";

const scaled = value => {
  const text = String(value ?? "");
  if (!/^\d{1,40}(\.\d{1,6})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split("."); return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"));
};
const display = value => { const sign = value < 0n ? "-" : "", absolute = value < 0n ? -value : value; return `${sign}${absolute / 1000000n}.${String(absolute % 1000000n).padStart(6, "0")}`; };
function percent(profit, investment) {
  if (!investment) return null;
  const sign = profit < 0n ? "-" : "", absolute = profit < 0n ? -profit : profit;
  const rounded = (absolute * 10000n + investment / 2n) / investment;
  return `${rounded ? sign : ""}${rounded / 100n}.${String(rounded % 100n).padStart(2, "0")}`;
}
const validId = id => typeof id === "string" && /^[\w-]{1,128}$/.test(id);
const validCurrency = currency => typeof currency === "string" && /^[A-Z]{3}$/.test(currency);

export function campaignProfit(events, currency, costs) {
  if (!validCurrency(currency)) throw new Response("Choose a three-letter reporting currency.", { status: 400 });
  if (events.length > 10000) return { known: false, available: false, reason: "More than 10,000 purchase records. Choose a shorter reporting period." };
  // Include all event identifiers and financial/quantity fields in the receipt.
  // A later refund, erasure, quantity change or delayed order requires renewed cost review.
  const fingerprint = createHash("sha256").update(JSON.stringify(events.map(row => [row.id, row.orderId, row.variantId, row.currency, row.quantity, row.netRevenue == null ? null : String(row.netRevenue), row.refundedRevenue == null ? null : String(row.refundedRevenue), row.financialStatus]))).digest("hex");
  let revenue = 0n, purchases = 0;
  for (const event of events) {
    if (!validCurrency(event.currency) || scaled(event.netRevenue) === null) return { known: false, available: false, fingerprint, reason: "Purchase values are unreconciled or have unknown currency. Complete order reconciliation before reviewing profit." };
    if (event.currency === currency) { revenue += scaled(event.netRevenue); purchases++; }
  }
  const base = { known: true, available: false, fingerprint, netRevenue: display(revenue), purchases, currency };
  if (!costs) return { ...base, reason: "Review all costs for this exact currency and reporting period." };
  if (costs.currency !== currency || costs.sourceFingerprint !== fingerprint) return { ...base, reason: "Purchase records changed since the cost review. Review the costs again before using profit or ROI." };
  const investment = scaled(costs.investment), goods = scaled(costs.goodsCosts), other = scaled(costs.otherCosts);
  if ([investment, goods, other].includes(null)) return { ...base, reason: "Cost information is invalid. Review the costs again." };
  const profit = revenue - investment - goods - other;
  return { ...base, available: true, profit: display(profit), roi: percent(profit, investment), totalCosts: display(investment + goods + other) };
}

export async function loadCampaignProfit(client, shop, campaignId, currency, window) {
  if (!validId(campaignId)) throw new Response("Choose a campaign.", { status: 400 });
  if (!validCurrency(currency)) throw new Response("Choose a three-letter reporting currency.", { status: 400 });
  const campaign = await client.campaign.findFirst({ where: { shop, id: campaignId }, select: { id: true, name: true } });
  if (!campaign) throw new Response("Campaign not found", { status: 404 });
  const where = { shop, campaignId, currency, windowStart: window.from, windowEnd: window.to };
  const [events, stored] = await Promise.all([
    client.analytics.findMany({ where: { shop, campaignId, eventType: "PURCHASE", createdAt: { gte: window.from, lte: window.to } }, orderBy: { id: "asc" }, take: 10001, select: { id: true, orderId: true, variantId: true, currency: true, quantity: true, netRevenue: true, refundedRevenue: true, financialStatus: true } }),
    client.campaignCostReview.findFirst({ where }),
  ]);
  const costs = stored ? { id: stored.id, currency: stored.currency, investment: String(stored.investment), goodsCosts: String(stored.goodsCosts), otherCosts: String(stored.otherCosts), sourceFingerprint: stored.sourceFingerprint, revision: stored.revision, reviewedAt: stored.updatedAt.toISOString() } : null;
  return { campaign, costs, result: campaignProfit(events, currency, costs) };
}

export async function saveCampaignCosts(client, shop, form, window, actor) {
  if (form.get("completeCosts") !== "on") throw new Response("Confirm that all costs for this currency and reporting period have been included.", { status: 400 });
  const campaignId = String(form.get("campaignId") || ""), currency = String(form.get("currency") || "");
  const costs = Object.fromEntries(["investment", "goodsCosts", "otherCosts"].map(key => {
    const value = money(form.get(key)); if (value === null) throw new Response("Enter nonnegative costs with at most six decimal places and fourteen whole digits.", { status: 400 }); return [key, display(value)];
  }));
  const report = await loadCampaignProfit(client, shop, campaignId, currency, window);
  const revision = String(form.get("revision") || "");
  if (!report.result.known || form.get("sourceFingerprint") !== report.result.fingerprint || revision !== String(report.costs?.revision || 0)) throw new Response("Purchase data or the cost review changed. Refresh and review the current report.", { status: 409 });
  const data = { shop, campaignId, currency, windowStart: window.from, windowEnd: window.to, ...costs, sourceFingerprint: report.result.fingerprint };
  if (report.costs) await client.campaignCostReview.update({ where: { id: report.costs.id }, data: { ...data, revision: { increment: 1 } } });
  else await client.campaignCostReview.create({ data });
  await client.auditEntry.create({ data: { shop, actor: actor || "shop-admin", action: "campaign_costs_reviewed", target: "campaign-profit", details: { campaignId, currency, windowStart: window.from.toISOString(), windowEnd: window.to.toISOString() } } });
}
