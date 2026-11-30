ALTER TABLE "AdCampaignDraft" ADD COLUMN "controlRevision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "control" JSONB, ADD COLUMN "observed" JSONB, ADD COLUMN "metrics" JSONB;
CREATE TABLE "MetaCampaignStop" (
  "id" TEXT NOT NULL, "shop" TEXT NOT NULL, "campaignId" TEXT NOT NULL,
  "accountId" TEXT NOT NULL, "apiVersion" TEXT NOT NULL, "tokenEncrypted" TEXT NOT NULL,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedUntil" TIMESTAMP(3), "confirmations" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "MetaCampaignStop_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MetaCampaignStop_shop_campaignId_key" ON "MetaCampaignStop"("shop", "campaignId");
CREATE INDEX "MetaCampaignStop_nextAttemptAt_idx" ON "MetaCampaignStop"("nextAttemptAt");
