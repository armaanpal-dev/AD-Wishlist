export async function addSavedItemToPos(cart, customerId, wishlistId, item) {
  const variant = Number(item.variantId);
  if (!Number.isSafeInteger(variant) || variant < 1 || !/^[\w-]{1,128}$/.test(wishlistId || "")) throw new Error("This saved variant cannot be added in POS.");
  if (String(cart.current.value.customer?.id || "") !== String(customerId)) throw new Error("Select this same customer in the POS cart before adding their saved items.");
  const uuid = await cart.addLineItem(variant, 1);
  if (!uuid) return { added: false, tracked: false };
  if (String(cart.current.value.customer?.id || "") !== String(customerId)) return { added: true, tracked: false };
  try { await cart.addLineItemProperties(uuid, { _eventType: "PURCHASE", _wishlistId: wishlistId }); return { added: true, tracked: true }; }
  catch { return { added: true, tracked: false }; }
  // Do not delete a line on metadata failure: POS can merge the addition into a
  // pre-existing line containing items the cashier already added.
}
