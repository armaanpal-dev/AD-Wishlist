import db from "../db.server";

// Serialize per shop across processes, including usage checks and guest merges.
export function withWishlistLock(shop, operation) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${shop})::bigint)::text`;
    return operation(tx);
  }, { maxWait: 10000, timeout: 15000 });
}

export async function findOrMergeWishlist(tx, shop, customerId, sessionId, create = false) {
  const include = { items: true };
  let wishlist = customerId ? await tx.wishlist.findFirst({ where: { shop, customerId }, include }) : null;
  const guest = sessionId ? await tx.wishlist.findFirst({ where: { shop, sessionId, customerId: null }, include }) : null;
  if (customerId && guest) {
    if (!wishlist) {
      wishlist = await tx.wishlist.update({ where: { id: guest.id }, data: { customerId, sessionId: null }, include });
    } else {
      const variants = new Set(wishlist.items.map(item => item.variantId));
      for (const item of guest.items) {
        if (!variants.has(item.variantId)) {
          await tx.wishlistItem.update({ where: { id: item.id }, data: { wishlistId: wishlist.id } });
          variants.add(item.variantId);
        }
      }
      await tx.analytics.updateMany({ where: { wishlistId: guest.id }, data: { wishlistId: wishlist.id } });
      await tx.wishlist.delete({ where: { id: guest.id } });
      wishlist = await tx.wishlist.findUnique({ where: { id: wishlist.id }, include });
    }
  }
  wishlist ||= guest;
  if (!wishlist && create) wishlist = await tx.wishlist.create({ data: { shop, customerId, sessionId: customerId ? null : sessionId }, include });
  return wishlist;
}
