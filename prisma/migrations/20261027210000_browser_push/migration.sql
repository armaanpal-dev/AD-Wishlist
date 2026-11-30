CREATE TABLE "PushSubscription" (
  "id" TEXT NOT NULL PRIMARY KEY, "shop" TEXT NOT NULL, "customerId" TEXT NOT NULL,
  "endpointHash" TEXT NOT NULL, "encrypted" TEXT NOT NULL,
  "consentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "PushSubscription_shop_endpointHash_key" ON "PushSubscription"("shop", "endpointHash");
CREATE INDEX "PushSubscription_shop_customerId_expiresAt_idx" ON "PushSubscription"("shop", "customerId", "expiresAt");
