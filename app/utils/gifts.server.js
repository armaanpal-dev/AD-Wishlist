import { createHash } from "node:crypto";
const marker = line => Array.isArray(line.properties) ? line.properties.find(property => property.name === "_wgRegistryEntry")?.value : null;

export function retainedGiftQuantity(line, payload) {
  if (payload.cancelled_at || ["refunded", "voided"].includes(payload.financial_status)) return 0;
  if (!["paid", "partially_refunded"].includes(payload.financial_status)) return 0;
  if (!Number.isInteger(line.quantity) || line.quantity < 0 || line.quantity > 2147483647) return null;
  if (Number.isInteger(line.current_quantity) && line.current_quantity >= 0 && line.current_quantity <= line.quantity) return line.current_quantity;
  if (!Array.isArray(payload.refunds)) return null;
  if (payload.financial_status === "partially_refunded" && !payload.refunds.length) return null;
  let refunded = 0; const seen = new Map();
  for (const refund of payload.refunds) for (const row of refund.refund_line_items || []) {
    if (String(row.line_item_id) !== String(line.id)) continue;
    const key = String(row.id ?? `${refund.id}:${row.line_item_id}`);
    if (seen.has(key)) { if (seen.get(key) !== row.quantity) return null; continue; }
    seen.set(key, row.quantity);
    if (!Number.isInteger(row.quantity) || row.quantity < 0) return null;
    refunded += row.quantity;
  }
  return refunded <= line.quantity ? line.quantity - refunded : null;
}
export function giftProgress(entry) {
  const rows = entry.giftPurchases || [];
  const purchased = rows.reduce((sum, row) => sum + (row.quantity || 0), 0);
  const { giftPurchases, ...safe } = entry;
  void giftPurchases;
  return { ...safe, purchased, unverifiedPurchases: rows.filter(row => row.quantity == null).length };
}
export async function reconcileGiftOrder(tx, shop, payload) {
  const orderId = String(payload.id || ""), date = new Date(payload.updated_at);
  if (!/^\d+$/.test(orderId) || !Number.isFinite(date.getTime()) || !Array.isArray(payload.line_items)) return;
  const where = { shop_orderId: { shop, orderId } };
  const previous = await tx.giftOrder.findUnique({ where });
  if (previous && previous.sourceDate > date) return;
  const ids = [...new Set(payload.line_items.map(marker).filter(id => typeof id === "string" && /^[\w-]{1,128}$/.test(id)))];
  if (!ids.length && !previous) return;
  const entries = ids.length ? await tx.savedListEntry.findMany({ where: { id: { in: ids }, list: { kind: { not: "favorites" }, wishlist: { shop } } }, select: { id: true, item: { select: { variantId: true } } } }) : [];
  const quantities = new Map();
  for (const line of payload.line_items) {
    const id = marker(line);
    if (!entries.some(entry => entry.id === id && entry.item.variantId === String(line.variant_id))) continue;
    const quantity = retainedGiftQuantity(line, payload);
    const existing = quantities.get(id);
    const total = (existing || 0) + (quantity || 0);
    quantities.set(id, quantity == null || existing === null || total > 2147483647 ? null : total);
  }
  if (!quantities.size && !previous) return;
  const fingerprint = createHash("sha256").update(JSON.stringify({ rows: [...quantities].sort(([a], [b]) => a.localeCompare(b)), status: payload.financial_status, cancelled: Boolean(payload.cancelled_at) })).digest("hex");
  if (previous && previous.sourceDate.getTime() === date.getTime()) {
    if (previous.fingerprint === fingerprint) return;
    await tx.giftOrder.update({ where, data: { conflicted: true } });
    await tx.giftPurchase.updateMany({ where: { orderRef: previous.id }, data: { quantity: null } }); return;
  }
  const order = await tx.giftOrder.upsert({ where, create: { shop, orderId, sourceDate: date, fingerprint }, update: { sourceDate: date, fingerprint, conflicted: false } });
  // A removed marker is not proof that an earlier gift purchase was cancelled.
  await tx.giftPurchase.updateMany({ where: { orderRef: order.id }, data: { quantity: payload.cancelled_at || ["refunded", "voided"].includes(payload.financial_status) ? 0 : null } });
  for (const [entryId, quantity] of quantities) await tx.giftPurchase.upsert({ where: { orderRef_entryId: { orderRef: order.id, entryId } }, create: { orderRef: order.id, entryId, quantity }, update: { quantity } });
}
