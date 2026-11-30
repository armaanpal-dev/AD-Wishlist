ALTER TABLE "Campaign" DROP CONSTRAINT "Campaign_provider_check";
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_provider_check" CHECK ("provider" IN ('shopify','klaviyo','meta','google','tiktok','pinterest','mailchimp','omnisend','other','creator'));
ALTER TABLE "CampaignTouch" ADD COLUMN "creatorBps" INTEGER;
ALTER TABLE "CampaignTouch" ADD COLUMN "creatorVariants" JSONB;
CREATE TABLE "Creator" (
 "id" TEXT PRIMARY KEY, "shop" TEXT NOT NULL, "customerId" TEXT NOT NULL, "publicName" TEXT NOT NULL,
 "commissionBps" INTEGER NOT NULL DEFAULT 1000, "active" BOOLEAN NOT NULL DEFAULT false,
 "campaignId" TEXT NOT NULL, "savedListId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "Creator_rate_check" CHECK ("commissionBps" BETWEEN 1 AND 5000),
 CONSTRAINT "Creator_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "Creator_savedListId_fkey" FOREIGN KEY ("savedListId") REFERENCES "SavedList"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Creator_campaignId_key" ON "Creator"("campaignId");
CREATE UNIQUE INDEX "Creator_savedListId_key" ON "Creator"("savedListId");
CREATE INDEX "Creator_shop_customerId_idx" ON "Creator"("shop","customerId");
CREATE TABLE "AffiliateEarning" (
 "id" TEXT PRIMARY KEY, "shop" TEXT NOT NULL, "creatorId" TEXT NOT NULL, "orderId" TEXT NOT NULL, "variantId" TEXT NOT NULL,
 "currency" TEXT, "baseRevenue" DECIMAL(20,6), "commission" DECIMAL(20,6), "basisPoints" INTEGER NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "AffiliateEarning_rate_check" CHECK ("basisPoints" BETWEEN 1 AND 5000),
 CONSTRAINT "AffiliateEarning_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AffiliateEarning_shop_orderId_variantId_key" ON "AffiliateEarning"("shop","orderId","variantId");
CREATE INDEX "AffiliateEarning_shop_creatorId_currency_idx" ON "AffiliateEarning"("shop","creatorId","currency");
CREATE TABLE "AffiliatePayout" (
 "id" TEXT PRIMARY KEY, "shop" TEXT NOT NULL, "creatorId" TEXT, "currency" TEXT NOT NULL, "amount" DECIMAL(20,6) NOT NULL,
 "operationId" TEXT NOT NULL, "reference" TEXT NOT NULL DEFAULT '', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "AffiliatePayout_amount_check" CHECK ("amount" > 0),
 CONSTRAINT "AffiliatePayout_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AffiliatePayout_shop_operationId_key" ON "AffiliatePayout"("shop","operationId");
CREATE INDEX "AffiliatePayout_shop_creatorId_currency_idx" ON "AffiliatePayout"("shop","creatorId","currency");
