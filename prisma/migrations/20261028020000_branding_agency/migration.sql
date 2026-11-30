CREATE TABLE "BrandPortal" (
  "id" TEXT NOT NULL PRIMARY KEY, "shop" TEXT NOT NULL, "name" TEXT NOT NULL DEFAULT 'Wishlist',
  "logoUrl" TEXT NOT NULL DEFAULT '', "accent" TEXT NOT NULL DEFAULT '#5c6ac4',
  "domain" TEXT, "challenge" TEXT, "verifiedUntil" TIMESTAMP(3),
  "enabled" BOOLEAN NOT NULL DEFAULT false, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "BrandPortal_shop_key" ON "BrandPortal"("shop");
CREATE UNIQUE INDEX "BrandPortal_domain_key" ON "BrandPortal"("domain");
CREATE TABLE "AgencyClient" (
  "id" TEXT NOT NULL PRIMARY KEY, "shop" TEXT NOT NULL, "targetShop" TEXT NOT NULL,
  "label" TEXT NOT NULL, "servicePlan" TEXT NOT NULL DEFAULT 'Managed',
  "fee" DECIMAL(20,6), "currency" TEXT, "active" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "AgencyClient_shop_targetShop_key" ON "AgencyClient"("shop","targetShop");
CREATE INDEX "AgencyClient_shop_active_idx" ON "AgencyClient"("shop","active");
