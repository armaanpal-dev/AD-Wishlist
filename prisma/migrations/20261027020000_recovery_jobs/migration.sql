ALTER TABLE "Settings" ADD COLUMN "recoveryEnabled" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "RecoveryJob" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "shop" TEXT NOT NULL,
 "itemId" TEXT NOT NULL REFERENCES "WishlistItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "hours" INTEGER NOT NULL,
 "dueAt" TIMESTAMP(3) NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'pending',
 "attempts" INTEGER NOT NULL DEFAULT 0,
 "lockedUntil" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "RecoveryJob_itemId_hours_key" ON "RecoveryJob"("itemId", "hours");
CREATE INDEX "RecoveryJob_shop_status_dueAt_idx" ON "RecoveryJob"("shop", "status", "dueAt");
