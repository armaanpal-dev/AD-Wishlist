ALTER TABLE "Campaign" ADD COLUMN "operationId" TEXT;
CREATE UNIQUE INDEX "Campaign_shop_operationId_key" ON "Campaign"("shop", "operationId");
