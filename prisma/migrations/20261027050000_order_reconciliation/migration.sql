ALTER TABLE "Analytics"
 ADD COLUMN "netRevenue" DECIMAL(20,6),
 ADD COLUMN "refundedRevenue" DECIMAL(20,6),
 ADD COLUMN "financialStatus" TEXT;
CREATE TABLE "OrderReconciliation" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "shop" TEXT NOT NULL,
 "orderId" TEXT NOT NULL,
 "sourceDate" TIMESTAMP(3) NOT NULL,
 "fingerprint" TEXT NOT NULL,
 "conflicted" BOOLEAN NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX "OrderReconciliation_shop_orderId_key" ON "OrderReconciliation"("shop", "orderId");
