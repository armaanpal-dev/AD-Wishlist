CREATE TABLE "AdConnection" (
  "id" TEXT NOT NULL PRIMARY KEY, "shop" TEXT NOT NULL,
  "provider" TEXT NOT NULL CHECK ("provider" IN ('meta','google','tiktok','pinterest')),
  "accountId" TEXT NOT NULL, "audienceId" TEXT NOT NULL, "apiVersion" TEXT,
  "segment" TEXT NOT NULL DEFAULT 'wishlist', "tokenEncrypted" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false, "lockedUntil" TIMESTAMP(3),
  "cursor" TEXT NOT NULL DEFAULT '', "lastStatus" TEXT NOT NULL DEFAULT 'not_run',
  "lastRunAt" TIMESTAMP(3), "eraseRequestedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "AdConnection_shop_provider_key" ON "AdConnection"("shop","provider");
CREATE TABLE "AdConsent" (
  "id" TEXT NOT NULL PRIMARY KEY, "shop" TEXT NOT NULL, "customerId" TEXT NOT NULL,
  "granted" BOOLEAN NOT NULL DEFAULT false, "providers" JSONB NOT NULL DEFAULT '[]',
  "version" TEXT NOT NULL DEFAULT '2026-10-v1', "updatedAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "AdConsent_shop_customerId_key" ON "AdConsent"("shop","customerId");
CREATE INDEX "AdConsent_shop_id_idx" ON "AdConsent"("shop","id");
CREATE TABLE "AdMembership" (
  "id" TEXT NOT NULL PRIMARY KEY, "connectionId" TEXT NOT NULL, "consentId" TEXT,
  "fingerprint" TEXT NOT NULL, "encryptedHash" TEXT NOT NULL,
  "desired" BOOLEAN NOT NULL DEFAULT true, "status" TEXT NOT NULL DEFAULT 'pending_add',
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "attempts" INTEGER NOT NULL DEFAULT 0, "eraseAfter" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdMembership_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "AdConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AdMembership_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "AdConsent"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AdMembership_connectionId_fingerprint_key" ON "AdMembership"("connectionId","fingerprint");
CREATE INDEX "AdMembership_connectionId_status_nextAttemptAt_idx" ON "AdMembership"("connectionId","status","nextAttemptAt");
