ALTER TABLE "AdConnection"
  ADD COLUMN "authMode" TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN "refreshTokenEncrypted" TEXT,
  ADD COLUMN "tokenExpiresAt" TIMESTAMP(3),
  ADD COLUMN "refreshLockedUntil" TIMESTAMP(3);

CREATE TABLE "AdOAuthAttempt" (
  "stateHash" TEXT NOT NULL PRIMARY KEY,
  "shop" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "staffId" TEXT,
  "browserHash" TEXT NOT NULL,
  "verifierEncrypted" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "audienceId" TEXT NOT NULL,
  "segment" TEXT NOT NULL,
  "expectedConnectionId" TEXT,
  "expectedTokenHash" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AdOAuthAttempt_shop_expiresAt_idx" ON "AdOAuthAttempt"("shop", "expiresAt");
CREATE INDEX "AdOAuthAttempt_expiresAt_idx" ON "AdOAuthAttempt"("expiresAt");
