-- CreateTable
CREATE TABLE "WishlistEvent" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "oldPrice" DOUBLE PRECISION,
    "newPrice" DOUBLE PRECISION,
    "inventory" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WishlistEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationHistory" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WishlistEvent_shop_idx" ON "WishlistEvent"("shop");

-- CreateIndex
CREATE INDEX "WishlistEvent_productId_idx" ON "WishlistEvent"("productId");

-- CreateIndex
CREATE INDEX "NotificationHistory_eventId_idx" ON "NotificationHistory"("eventId");

-- CreateIndex
CREATE INDEX "NotificationHistory_customerId_idx" ON "NotificationHistory"("customerId");
