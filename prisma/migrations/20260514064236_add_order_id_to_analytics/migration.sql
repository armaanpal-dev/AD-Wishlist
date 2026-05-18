-- AlterTable
ALTER TABLE "Analytics" ADD COLUMN     "orderId" TEXT;

-- CreateIndex
CREATE INDEX "Analytics_orderId_idx" ON "Analytics"("orderId");
