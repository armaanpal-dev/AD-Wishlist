import { createHash } from "node:crypto";
import { purchaseCampaign } from "./campaigns.server.js";
import { attributedPurchases, decimal, money } from "./revenue.server.js";

const marked = item => Array.isArray(item.properties) && item.properties.some(property => property.name === "_eventType" && property.value === "PURCHASE");

// The cart remembers the wishlist an item came from. Signing in merges a guest list into the
// account and deletes it, so an unknown ID falls back to the buyer's own wishlist.
export async function orderWishlist(client, shop, claimedId, customerId) {
  if (!claimedId) return null;
  const claimed = await client.wishlist.findFirst({ where: { shop, id: claimedId }, select: { id: true } });
  if (claimed) return claimed;
  const customer = String(customerId ?? "").split("/").pop();
  return /^[1-9]\d*$/.test(customer) ? client.wishlist.findFirst({ where: { shop, customerId: customer }, select: { id: true } }) : null;
}

// This is Shopify's recorded order state, not a cash settlement ledger.
export function reconcileAmounts(payload) {
  const purchases = attributedPurchases(payload);
  const byLine = new Map((payload.line_items || []).filter(marked).map(item => [String(item.id), item]));
  const refunds = new Map();
  const invalid = new Set();
  const refundQuantities = new Map();
  const seen = new Map();
  if ((payload.line_items || []).filter(marked).some(line => !/^\d+$/.test(String(line.id || "")))) purchases.forEach(row => invalid.add(row.variantId));
  if (payload.financial_status === "partially_refunded" && Array.isArray(payload.refunds) && !payload.refunds.length) purchases.forEach(row => invalid.add(row.variantId));
  if (Array.isArray(payload.refunds)) for (const refund of payload.refunds) {
    if (!Array.isArray(refund.refund_line_items)) { purchases.forEach(row => invalid.add(row.variantId)); continue; }
    for (const line of refund.refund_line_items) {
      const source = byLine.get(String(line.line_item_id ?? line.line_item?.id));
      if (!source) continue;
      const variantId = String(source.variant_id);
      const currency = source.price_set?.shop_money?.currency_code || payload.currency;
      const subtotal = line.subtotal_set?.shop_money;
      const tax = line.total_tax_set?.shop_money;
      const amount = money(subtotal ? subtotal.amount : line.subtotal);
      const taxAmount = payload.taxes_included ? money(tax ? tax.amount : line.total_tax) : 0n;
      const key = line.id != null ? String(line.id) : `${refund.id}:${line.line_item_id}`;
      const signature = JSON.stringify([amount?.toString(), taxAmount?.toString(), line.quantity, currency, variantId]);
      if (seen.has(key)) { if (seen.get(key) !== signature) invalid.add(variantId); continue; }
      seen.set(key, signature);
      if (amount === null || taxAmount === null || (subtotal && subtotal.currency_code !== currency) || (payload.taxes_included && tax && tax.currency_code !== currency) || !Number.isInteger(line.quantity) || line.quantity < 0) { invalid.add(variantId); continue; }
      refunds.set(variantId, (refunds.get(variantId) || 0n) + amount + taxAmount);
      const sourceId = String(source.id);
      refundQuantities.set(sourceId, (refundQuantities.get(sourceId) || 0) + line.quantity);
    }
  }
  // Partial order edits cannot be apportioned safely from an original line price.
  for (const line of byLine.values()) {
    if ((refundQuantities.get(String(line.id)) || 0) > line.quantity) invalid.add(String(line.variant_id));
    if (line.current_quantity != null && line.current_quantity !== line.quantity - (refundQuantities.get(String(line.id)) || 0)) invalid.add(String(line.variant_id));
  }
  return purchases.map(row => {
    const gross = money(row.revenue);
    const refunded = refunds.get(row.variantId) || 0n;
    const known = Array.isArray(payload.refunds) && !invalid.has(row.variantId) && gross !== null && refunded <= gross;
    let net = null;
    if (payload.cancelled_at || ["voided", "refunded"].includes(payload.financial_status)) net = "0.000000";
    else if (known && ["pending", "authorized", "unpaid"].includes(payload.financial_status)) net = "0.000000";
    else if (known && ["paid", "partially_refunded"].includes(payload.financial_status)) net = decimal(gross - refunded);
    return { ...row, netRevenue: gross === null ? null : net, refundedRevenue: known ? decimal(refunded) : null, financialStatus: typeof payload.financial_status === "string" ? orderStatus(payload) : "unknown" };
  });
}

const UNPAID = ["pending", "authorized", "unpaid", "partially_paid"];
// Shopify leaves a cancelled cash-on-delivery order "pending" for good. Saved as voided, it
// stops counting as something the customer bought.
const orderStatus = payload => payload.cancelled_at && UNPAID.includes(payload.financial_status) ? "voided" : payload.financial_status;

export async function reconcileOrder(tx, shop, payload) {
  if (!/^\d+$/.test(String(payload.id || "")) || !Array.isArray(payload.line_items)) throw new Response("Incomplete order", { status: 400 });
  const date = new Date(payload.updated_at);
  if (!payload.updated_at || !Number.isFinite(date.getTime())) throw new Response("Order update time required", { status: 400 });
  const orderId = String(payload.id);
  const rows = reconcileAmounts(payload);
  const existing = await tx.analytics.findMany({ where: { shop, orderId, eventType: "PURCHASE" } });
  if (!rows.length && !existing.length) return { skipped: true };
  const signatureRows = rows.map(row => { const copy = { ...row, financialStatus: typeof payload.financial_status === "string" ? payload.financial_status : "unknown" }; delete copy.wishlistIds; return copy; }).sort((a, b) => a.variantId.localeCompare(b.variantId));
  const campaignMarkers = payload.line_items.map(line => [String(line.id), (Array.isArray(line.properties) ? line.properties : []).filter(p => ["_wgCampaignTouch", "_wishlistId"].includes(p.name)).map(p => [p.name, p.value]).sort()]).sort(([a], [b]) => a.localeCompare(b));
  const fingerprint = createHash("sha256").update(JSON.stringify({ rows: signatureRows, financialStatus: payload.financial_status, cancelled: Boolean(payload.cancelled_at), campaignMarkers, customer: payload.customer?.id || null })).digest("hex");
  const key = { shop_orderId: { shop, orderId } };
  const previous = await tx.orderReconciliation.findUnique({ where: key });
  if (previous && previous.sourceDate > date) return { stale: true };
  if (previous && previous.sourceDate.getTime() === date.getTime()) {
    if (previous.fingerprint === fingerprint) return { duplicate: true };
    // Timestamp ties with contradictory contents cannot be ordered reliably.
    await tx.orderReconciliation.update({ where: key, data: { conflicted: true } });
    await tx.analytics.updateMany({ where: { shop, orderId, eventType: "PURCHASE" }, data: { netRevenue: null, refundedRevenue: null, financialStatus: "conflicting_updates" } });
    return { conflicted: true };
  }
  const seen = new Set();
  for (const row of rows) {
    seen.add(row.variantId);
    const event = existing.find(item => item.variantId === row.variantId);
    const updates = { netRevenue: row.netRevenue, refundedRevenue: row.refundedRevenue, financialStatus: row.financialStatus };
    if (event) {
      if (event.campaignId && await purchaseCampaign(tx, shop, payload, row.variantId, event.wishlistId) !== event.campaignId) updates.campaignId = null;
      if (event.currency && row.currency && event.currency !== row.currency) Object.assign(updates, { netRevenue: null, refundedRevenue: null, financialStatus: "currency_changed" });
      else if (!event.currency && row.currency) updates.currency = row.currency;
      await tx.analytics.updateMany({ where: { shop, orderId, variantId: row.variantId, eventType: "PURCHASE" }, data: updates });
    }
    else {
      const claimed = row.wishlistIds.length === 1 ? row.wishlistIds[0] : null;
      const owner = await orderWishlist(tx, shop, claimed, payload.customer?.id);
      const campaignId = await purchaseCampaign(tx, shop, payload, row.variantId, owner?.id);
      await tx.analytics.create({ data: { shop, orderId, eventType: "PURCHASE", productId: row.productId, variantId: row.variantId, revenue: row.revenue, quantity: row.quantity, currency: row.currency, ...(owner ? { wishlistId: owner.id } : {}), ...(campaignId ? { campaignId } : {}), ...updates } });
    }
  }
  // A marker disappearing does not prove that an earlier attributed purchase was refunded.
  for (const event of existing.filter(row => !seen.has(row.variantId))) await tx.analytics.updateMany({ where: { shop, orderId, variantId: event.variantId, eventType: "PURCHASE" }, data: { netRevenue: payload.cancelled_at || ["refunded", "voided"].includes(payload.financial_status) ? "0.000000" : null, refundedRevenue: null, financialStatus: "line_missing" } });
  await tx.orderReconciliation.upsert({ where: key, create: { shop, orderId, sourceDate: date, fingerprint }, update: { sourceDate: date, fingerprint, conflicted: false } });
  return { updated: rows.length };
}
