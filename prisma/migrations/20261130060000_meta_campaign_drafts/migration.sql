CREATE TABLE "AdCampaignDraft" (
  "id" TEXT NOT NULL, "shop" TEXT NOT NULL, "provider" TEXT NOT NULL DEFAULT 'meta',
  "accountId" TEXT NOT NULL, "audienceId" TEXT NOT NULL, "apiVersion" TEXT NOT NULL,
  "operationKey" TEXT NOT NULL, "trackingCampaignId" TEXT NOT NULL, "linkUrl" TEXT NOT NULL,
  "config" JSONB NOT NULL, "remote" JSONB NOT NULL DEFAULT '{}',
  "status" TEXT NOT NULL DEFAULT 'draft', "pendingStep" TEXT,
  "lockedUntil" TIMESTAMP(3), "lockToken" TEXT, "message" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdCampaignDraft_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AdCampaignDraft_operationKey_key" ON "AdCampaignDraft"("operationKey");
CREATE INDEX "AdCampaignDraft_shop_createdAt_id_idx" ON "AdCampaignDraft"("shop", "createdAt", "id");
