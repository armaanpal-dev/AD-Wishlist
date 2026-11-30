ALTER TABLE "Settings" ADD COLUMN "recoveryOfferEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Settings" ADD COLUMN "recoveryOfferPercent" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "Settings" ADD COLUMN "recoveryOfferLifetimeHours" INTEGER NOT NULL DEFAULT 24;
ALTER TABLE "Settings" ADD COLUMN "recoveryOfferDailyCap" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "Settings" ADD CONSTRAINT "Settings_recovery_offer_policy_check" CHECK ("recoveryOfferPercent" BETWEEN 1 AND 30 AND "recoveryOfferLifetimeHours" BETWEEN 1 AND 72 AND "recoveryOfferDailyCap" BETWEEN 1 AND 100);
CREATE TABLE "RecoveryOffer" (
 "id" TEXT PRIMARY KEY, "jobId" TEXT, "shop" TEXT NOT NULL, "customerId" TEXT NOT NULL, "variantId" TEXT NOT NULL,
 "code" TEXT NOT NULL, "percent" INTEGER NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "expiresAt" TIMESTAMP(3) NOT NULL, "discountId" TEXT,
 CONSTRAINT "RecoveryOffer_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "RecoveryJob"("id") ON DELETE SET NULL ON UPDATE CASCADE,
 CONSTRAINT "RecoveryOffer_percent_check" CHECK ("percent" BETWEEN 1 AND 30)
);
CREATE UNIQUE INDEX "RecoveryOffer_jobId_key" ON "RecoveryOffer"("jobId");
CREATE UNIQUE INDEX "RecoveryOffer_code_key" ON "RecoveryOffer"("code");
CREATE INDEX "RecoveryOffer_shop_createdAt_idx" ON "RecoveryOffer"("shop", "createdAt");
CREATE INDEX "RecoveryOffer_shop_customerId_createdAt_idx" ON "RecoveryOffer"("shop", "customerId", "createdAt");
