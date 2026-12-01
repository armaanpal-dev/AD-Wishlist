CREATE TABLE "CampaignCostReview" (
  "id" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "currency" TEXT NOT NULL,
  "windowStart" TIMESTAMP(3) NOT NULL,
  "windowEnd" TIMESTAMP(3) NOT NULL,
  "investment" DECIMAL(20,6) NOT NULL,
  "goodsCosts" DECIMAL(20,6) NOT NULL,
  "otherCosts" DECIMAL(20,6) NOT NULL,
  "sourceFingerprint" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CampaignCostReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CampaignCostReview_costs_nonnegative" CHECK ("investment" >= 0 AND "goodsCosts" >= 0 AND "otherCosts" >= 0),
  CONSTRAINT "CampaignCostReview_valid_window" CHECK ("windowEnd" > "windowStart"),
  CONSTRAINT "CampaignCostReview_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CampaignCostReview_campaignId_currency_windowStart_windowEnd_key" ON "CampaignCostReview"("campaignId", "currency", "windowStart", "windowEnd");
CREATE INDEX "CampaignCostReview_shop_windowEnd_idx" ON "CampaignCostReview"("shop", "windowEnd");
