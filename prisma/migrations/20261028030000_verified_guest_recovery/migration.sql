ALTER TABLE "Settings" ADD COLUMN "guestRecoveryEnabled" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "GuestRecovery" (
  "id" TEXT NOT NULL PRIMARY KEY, "wishlistId" TEXT NOT NULL, "shop" TEXT NOT NULL,
  "customerId" TEXT NOT NULL, "emailHash" TEXT NOT NULL,
  "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GuestRecovery_wishlistId_fkey" FOREIGN KEY ("wishlistId") REFERENCES "Wishlist"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GuestRecovery_wishlistId_key" ON "GuestRecovery"("wishlistId");
CREATE INDEX "GuestRecovery_shop_customerId_idx" ON "GuestRecovery"("shop","customerId");
CREATE TABLE "GuestEmailProof" (
  "id" TEXT NOT NULL PRIMARY KEY, "wishlistId" TEXT, "shop" TEXT NOT NULL,
  "customerId" TEXT NOT NULL, "emailHash" TEXT NOT NULL, "tokenHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL, "consumedAt" TIMESTAMP(3),
  CONSTRAINT "GuestEmailProof_wishlistId_fkey" FOREIGN KEY ("wishlistId") REFERENCES "Wishlist"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GuestEmailProof_tokenHash_key" ON "GuestEmailProof"("tokenHash");
CREATE INDEX "GuestEmailProof_shop_customerId_createdAt_idx" ON "GuestEmailProof"("shop","customerId","createdAt");
