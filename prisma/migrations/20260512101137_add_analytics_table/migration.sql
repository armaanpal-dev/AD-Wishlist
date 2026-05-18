-- CreateTable
CREATE TABLE "Analytics" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "wishlistId" TEXT,
    "eventType" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Analytics_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Analytics_shop_idx" ON "Analytics"("shop");

-- CreateIndex
CREATE INDEX "Analytics_productId_idx" ON "Analytics"("productId");

-- AddForeignKey
ALTER TABLE "Analytics" ADD CONSTRAINT "Analytics_wishlistId_fkey" FOREIGN KEY ("wishlistId") REFERENCES "Wishlist"("id") ON DELETE SET NULL ON UPDATE CASCADE;
