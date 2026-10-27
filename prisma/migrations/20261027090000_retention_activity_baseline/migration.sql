-- Preserve the last stored guest activity before operational events may be pruned.
UPDATE "Wishlist" w SET "updatedAt" = GREATEST(w."updatedAt", activity.latest)
FROM (SELECT "wishlistId", MAX("createdAt") AS latest FROM "Analytics" WHERE "wishlistId" IS NOT NULL GROUP BY "wishlistId") activity
WHERE w.id = activity."wishlistId";
UPDATE "Wishlist" w SET "updatedAt" = GREATEST(w."updatedAt", items.latest)
FROM (SELECT "wishlistId", MAX("createdAt") AS latest FROM "WishlistItem" GROUP BY "wishlistId") items
WHERE w.id = items."wishlistId";
