CREATE TABLE "Campaign" (
 "id" TEXT PRIMARY KEY, "shop" TEXT NOT NULL, "name" TEXT NOT NULL, "provider" TEXT NOT NULL,
 "linkToken" TEXT NOT NULL, "active" BOOLEAN NOT NULL DEFAULT true,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "Campaign_provider_check" CHECK ("provider" IN ('shopify','klaviyo','meta','google','tiktok','pinterest','mailchimp','omnisend','other'))
);
CREATE UNIQUE INDEX "Campaign_linkToken_key" ON "Campaign"("linkToken");
CREATE INDEX "Campaign_shop_createdAt_idx" ON "Campaign"("shop", "createdAt");
CREATE TABLE "CampaignTouch" (
 "id" TEXT PRIMARY KEY, "campaignId" TEXT NOT NULL, "wishlistId" TEXT NOT NULL,
 "token" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expiresAt" TIMESTAMP(3) NOT NULL, "revokedAt" TIMESTAMP(3),
 CONSTRAINT "CampaignTouch_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "CampaignTouch_wishlistId_fkey" FOREIGN KEY ("wishlistId") REFERENCES "Wishlist"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CampaignTouch_token_key" ON "CampaignTouch"("token");
CREATE INDEX "CampaignTouch_campaignId_wishlistId_expiresAt_idx" ON "CampaignTouch"("campaignId", "wishlistId", "expiresAt");
ALTER TABLE "Analytics" ADD COLUMN "campaignId" TEXT;
ALTER TABLE "Analytics" ADD CONSTRAINT "Analytics_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Analytics_shop_campaignId_idx" ON "Analytics"("shop", "campaignId");
