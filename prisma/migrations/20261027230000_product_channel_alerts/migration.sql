ALTER TABLE "WishlistItem" ADD COLUMN "alertSourceAt" TIMESTAMP(3);
CREATE TABLE "ProductAlertJob" (
  "id" TEXT NOT NULL PRIMARY KEY, "shop" TEXT NOT NULL, "itemId" TEXT NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('price_drop', 'back_in_stock', 'low_stock')),
  "sourceAt" TIMESTAMP(3) NOT NULL, "oldPrice" DOUBLE PRECISION, "newPrice" DOUBLE PRECISION,
  "status" TEXT NOT NULL DEFAULT 'pending', "attempts" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMP(3), "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductAlertJob_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "WishlistItem"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductAlertJob_itemId_kind_sourceAt_key" ON "ProductAlertJob"("itemId", "kind", "sourceAt");
CREATE INDEX "ProductAlertJob_shop_status_createdAt_idx" ON "ProductAlertJob"("shop", "status", "createdAt");
ALTER TABLE "ChannelDispatch" ADD COLUMN "alertId" TEXT;
CREATE UNIQUE INDEX "ChannelDispatch_alertId_key" ON "ChannelDispatch"("alertId");
ALTER TABLE "ChannelDispatch" ADD CONSTRAINT "ChannelDispatch_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "ProductAlertJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ChannelDispatch" ADD CONSTRAINT "ChannelDispatch_one_source" CHECK (NOT ("jobId" IS NOT NULL AND "alertId" IS NOT NULL));
