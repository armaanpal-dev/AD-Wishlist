-- Preserve analytics and items while consolidating pre-existing duplicate owners.
BEGIN;
UPDATE "Wishlist" SET "customerId" = regexp_replace("customerId", '^gid://shopify/Customer/', '') WHERE "customerId" LIKE 'gid://shopify/Customer/%';
UPDATE "WishlistItem" SET "variantId" = regexp_replace("variantId", '^gid://shopify/ProductVariant/', ''), "productId" = regexp_replace("productId", '^gid://shopify/Product/', '');
UPDATE "Analytics" SET "variantId" = regexp_replace("variantId", '^gid://shopify/ProductVariant/', ''), "productId" = regexp_replace("productId", '^gid://shopify/Product/', '');
UPDATE "Wishlist" SET "customerId" = NULL WHERE "customerId" = '';
UPDATE "Wishlist" SET "sessionId" = NULL WHERE "sessionId" = '' OR "customerId" IS NOT NULL;
CREATE TEMP TABLE wishlist_merge_map ON COMMIT DROP AS
SELECT "id", first_value("id") OVER (
  PARTITION BY "shop", CASE WHEN "customerId" IS NOT NULL THEN 'customer:' || "customerId" ELSE 'guest:' || "sessionId" END
  ORDER BY "createdAt", "id"
) AS canonical_id
FROM "Wishlist" WHERE "customerId" IS NOT NULL OR "sessionId" IS NOT NULL;
UPDATE "Analytics" a SET "wishlistId" = m.canonical_id FROM wishlist_merge_map m
WHERE a."wishlistId" = m."id" AND m."id" <> m.canonical_id;
UPDATE "WishlistItem" i SET "wishlistId" = m.canonical_id FROM wishlist_merge_map m
WHERE i."wishlistId" = m."id" AND m."id" <> m.canonical_id;
DELETE FROM "Wishlist" w USING wishlist_merge_map m WHERE w."id" = m."id" AND m."id" <> m.canonical_id;
DELETE FROM "WishlistItem" WHERE "id" IN (
  SELECT "id" FROM (
    SELECT "id", row_number() OVER (PARTITION BY "wishlistId", "variantId" ORDER BY "createdAt", "id") AS n
    FROM "WishlistItem"
  ) duplicates WHERE n > 1
);
DROP INDEX IF EXISTS "WishlistPage_pageHandle_key";
CREATE UNIQUE INDEX "WishlistPage_shop_pageHandle_key" ON "WishlistPage"("shop", "pageHandle");
DROP INDEX IF EXISTS "Wishlist_customerId_idx";
DROP INDEX IF EXISTS "Wishlist_sessionId_idx";
CREATE UNIQUE INDEX "Wishlist_shop_customerId_key" ON "Wishlist"("shop", "customerId");
CREATE UNIQUE INDEX "Wishlist_shop_sessionId_key" ON "Wishlist"("shop", "sessionId");
CREATE UNIQUE INDEX "WishlistItem_wishlistId_variantId_key" ON "WishlistItem"("wishlistId", "variantId");
CREATE INDEX "WishlistItem_variantId_idx" ON "WishlistItem"("variantId");
CREATE TABLE "DataRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "requestId" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "data" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "DataRequest_shop_requestId_key" ON "DataRequest"("shop", "requestId");
CREATE INDEX "DataRequest_shop_customerId_idx" ON "DataRequest"("shop", "customerId");
COMMIT;
