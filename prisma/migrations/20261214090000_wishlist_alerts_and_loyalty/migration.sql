-- Wishlist price-drop and low-stock emails: per-store thresholds and each item's alert reference price.
ALTER TABLE "Settings"
ADD COLUMN "priceDropMinPercent" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN "lowStockThreshold" INTEGER NOT NULL DEFAULT 5;

ALTER TABLE "WishlistItem" ADD COLUMN "alertPrice" DOUBLE PRECISION;

-- Loyalty program: settings, points ledger and discount-code rewards.
CREATE TABLE "LoyaltyProgram" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "pointsPerUnit" INTEGER NOT NULL DEFAULT 5,
  "rewardPoints" INTEGER NOT NULL DEFAULT 500,
  "rewardValue" INTEGER NOT NULL DEFAULT 5,
  "pendingDays" INTEGER NOT NULL DEFAULT 14,
  "wishlistBonus" INTEGER NOT NULL DEFAULT 0,
  "rewardExpiryDays" INTEGER NOT NULL DEFAULT 90,
  "pointsExpiryMonths" INTEGER NOT NULL DEFAULT 12,
  "storefrontDisplay" TEXT NOT NULL DEFAULT 'widget',
  "widgetPosition" TEXT NOT NULL DEFAULT 'left',
  "rewardsPageId" TEXT,
  "rewardsPageHandle" TEXT,
  "lastExpiryRunAt" TIMESTAMP(3),
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LoyaltyProgram_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LoyaltyProgram_shop_key" ON "LoyaltyProgram"("shop");

CREATE TABLE "LoyaltyTransaction" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "points" INTEGER NOT NULL,
  "earnedPoints" INTEGER,
  "amountCents" INTEGER,
  "availableAt" TIMESTAMP(3) NOT NULL,
  "sourceAt" TIMESTAMP(3),
  "note" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LoyaltyTransaction_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LoyaltyTransaction_shop_kind_sourceId_key" ON "LoyaltyTransaction"("shop", "kind", "sourceId");
CREATE INDEX "LoyaltyTransaction_shop_customerId_idx" ON "LoyaltyTransaction"("shop", "customerId");

CREATE TABLE "LoyaltyReward" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "points" INTEGER NOT NULL,
  "value" INTEGER NOT NULL,
  "currency" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "discountId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoyaltyReward_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LoyaltyReward_shop_code_key" ON "LoyaltyReward"("shop", "code");
CREATE INDEX "LoyaltyReward_shop_customerId_idx" ON "LoyaltyReward"("shop", "customerId");
