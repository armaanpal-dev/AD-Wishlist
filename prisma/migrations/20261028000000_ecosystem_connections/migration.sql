ALTER TABLE "Settings" ADD COLUMN "headlessEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "headlessKeyEncrypted" TEXT, ADD COLUMN "posEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "posUserIds" JSONB NOT NULL DEFAULT '[]';
CREATE TABLE "HeadlessNonce" (
  "id" TEXT NOT NULL PRIMARY KEY, "shop" TEXT NOT NULL, "nonce" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "HeadlessNonce_shop_nonce_key" ON "HeadlessNonce"("shop", "nonce");
CREATE INDEX "HeadlessNonce_shop_createdAt_idx" ON "HeadlessNonce"("shop", "createdAt");
