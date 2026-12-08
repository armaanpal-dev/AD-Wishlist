-- AD Wishlist no longer includes the Shopify POS extension; drop its unused access settings.
ALTER TABLE "Settings" DROP COLUMN IF EXISTS "posEnabled", DROP COLUMN IF EXISTS "posUserIds";
