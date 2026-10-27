CREATE TABLE "GiftOrder" (
 "id" TEXT PRIMARY KEY, "shop" TEXT NOT NULL, "orderId" TEXT NOT NULL,
 "sourceDate" TIMESTAMP(3) NOT NULL, "fingerprint" TEXT NOT NULL, "conflicted" BOOLEAN NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX "GiftOrder_shop_orderId_key" ON "GiftOrder"("shop", "orderId");
CREATE TABLE "GiftPurchase" (
 "id" TEXT PRIMARY KEY, "orderRef" TEXT NOT NULL REFERENCES "GiftOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "entryId" TEXT NOT NULL REFERENCES "SavedListEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "quantity" INTEGER
);
CREATE UNIQUE INDEX "GiftPurchase_orderRef_entryId_key" ON "GiftPurchase"("orderRef", "entryId");
CREATE INDEX "GiftPurchase_entryId_idx" ON "GiftPurchase"("entryId");
