-- Marketing emails sent by the app, customer lists, and per-store sending preferences.
ALTER TABLE "Settings"
ADD COLUMN "marketingSenderName" TEXT NOT NULL DEFAULT '',
ADD COLUMN "marketingReplyTo" TEXT NOT NULL DEFAULT '',
ADD COLUMN "marketingUseOwnBrevo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "marketingTestDate" TEXT NOT NULL DEFAULT '',
ADD COLUMN "marketingTestCount" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "CustomerList" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "useRules" BOOLEAN NOT NULL DEFAULT false,
  "rules" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerList_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CustomerList_shop_idx" ON "CustomerList"("shop");

CREATE TABLE "CustomerListMember" (
  "id" TEXT NOT NULL,
  "listId" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'include',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerListMember_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerListMember_mode_check" CHECK ("mode" IN ('include', 'exclude'))
);
CREATE UNIQUE INDEX "CustomerListMember_listId_customerId_key" ON "CustomerListMember"("listId", "customerId");
CREATE INDEX "CustomerListMember_shop_customerId_idx" ON "CustomerListMember"("shop", "customerId");
ALTER TABLE "CustomerListMember" ADD CONSTRAINT "CustomerListMember_listId_fkey" FOREIGN KEY ("listId") REFERENCES "CustomerList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "EmailAutomation" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT false,
  "delayMinutes" INTEGER NOT NULL DEFAULT 60,
  "grouping" TEXT NOT NULL DEFAULT 'customer',
  "listId" TEXT,
  "design" JSONB NOT NULL,
  "activatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EmailAutomation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EmailAutomation_config_check" CHECK ("kind" IN ('first_reminder', 'second_reminder', 'back_in_stock') AND "grouping" IN ('customer', 'item') AND "delayMinutes" >= 0 AND "delayMinutes" <= 525600)
);
CREATE UNIQUE INDEX "EmailAutomation_shop_kind_key" ON "EmailAutomation"("shop", "kind");
CREATE INDEX "EmailAutomation_shop_active_idx" ON "EmailAutomation"("shop", "active");
ALTER TABLE "EmailAutomation" ADD CONSTRAINT "EmailAutomation_listId_fkey" FOREIGN KEY ("listId") REFERENCES "CustomerList"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "MarketingEmailJob" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "wishlistId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "variantId" TEXT NOT NULL,
  "triggerKey" TEXT NOT NULL,
  "baseAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "reason" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedUntil" TIMESTAMP(3),
  "messageId" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingEmailJob_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MarketingEmailJob_shop_kind_itemId_triggerKey_key" ON "MarketingEmailJob"("shop", "kind", "itemId", "triggerKey");
CREATE INDEX "MarketingEmailJob_shop_status_nextAttemptAt_idx" ON "MarketingEmailJob"("shop", "status", "nextAttemptAt");
CREATE INDEX "MarketingEmailJob_wishlistId_idx" ON "MarketingEmailJob"("wishlistId");
ALTER TABLE "MarketingEmailJob" ADD CONSTRAINT "MarketingEmailJob_wishlistId_fkey" FOREIGN KEY ("wishlistId") REFERENCES "Wishlist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
