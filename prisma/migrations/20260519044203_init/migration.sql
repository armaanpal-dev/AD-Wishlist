-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WishlistPage" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "pageName" TEXT NOT NULL,
    "pageHandle" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WishlistPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Wishlist" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "customerId" TEXT,
    "sessionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Wishlist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Analytics" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "wishlistId" TEXT,
    "eventType" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "orderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Analytics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WishlistItem" (
    "id" TEXT NOT NULL,
    "wishlistId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "variantItem" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "lastPrice" DOUBLE PRECISION,
    "lastInventoryCount" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WishlistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settings" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "klaviyoPublicId" TEXT,
    "klaviyoPrivateKey" TEXT,
    "priceDropAlerts" BOOLEAN NOT NULL DEFAULT false,
    "restockAlerts" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "planName" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "currentPeriodEnd" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customization" (
    "id" SERIAL NOT NULL,
    "shop" TEXT NOT NULL,
    "cardIconColor" TEXT NOT NULL DEFAULT '#ff4d4d',
    "headerIconColor" TEXT NOT NULL DEFAULT '#ffffff',
    "headerCountBgColor" TEXT NOT NULL DEFAULT '#ff4d4d',
    "headerCountTextColor" TEXT NOT NULL DEFAULT '#ffffff',
    "pdpBtnLabel" TEXT NOT NULL DEFAULT 'ADD TO WISHLIST',
    "pdpBtnAddedLabel" TEXT NOT NULL DEFAULT 'ADDED TO WISHLIST',
    "pdpBtnBgColor" TEXT NOT NULL DEFAULT '#000000',
    "pdpBtnTextColor" TEXT NOT NULL DEFAULT '#ffffff',
    "wishlistPageTitle" TEXT NOT NULL DEFAULT 'My Wishlist',
    "wishlistPageBtnLabel" TEXT NOT NULL DEFAULT 'Add to Cart',
    "wishlistPageAddedBtnLabel" TEXT NOT NULL DEFAULT 'Added to Cart',
    "wishlistPageBtnBgColor" TEXT NOT NULL DEFAULT '#000000',
    "wishlistPageAddedBtnBgColor" TEXT NOT NULL DEFAULT '#4CAF50',
    "wishlistPageBtnTextColor" TEXT NOT NULL DEFAULT '#ffffff',
    "wishlistPageRemoveIconColor" TEXT NOT NULL DEFAULT '#ff4d4d',
    "shareBtnBgColor" TEXT NOT NULL DEFAULT '#000000',
    "shareBtnIconColor" TEXT NOT NULL DEFAULT '#ffffff',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customization_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WishlistPage_pageHandle_key" ON "WishlistPage"("pageHandle");

-- CreateIndex
CREATE UNIQUE INDEX "WishlistPage_pageId_key" ON "WishlistPage"("pageId");

-- CreateIndex
CREATE INDEX "Wishlist_customerId_idx" ON "Wishlist"("customerId");

-- CreateIndex
CREATE INDEX "Wishlist_sessionId_idx" ON "Wishlist"("sessionId");

-- CreateIndex
CREATE INDEX "Analytics_shop_idx" ON "Analytics"("shop");

-- CreateIndex
CREATE INDEX "Analytics_productId_idx" ON "Analytics"("productId");

-- CreateIndex
CREATE INDEX "Analytics_orderId_idx" ON "Analytics"("orderId");

-- CreateIndex
CREATE INDEX "WishlistItem_productId_idx" ON "WishlistItem"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "Settings_shop_key" ON "Settings"("shop");

-- CreateIndex
CREATE UNIQUE INDEX "Plan_shop_key" ON "Plan"("shop");

-- CreateIndex
CREATE UNIQUE INDEX "Customization_shop_key" ON "Customization"("shop");

-- AddForeignKey
ALTER TABLE "Analytics" ADD CONSTRAINT "Analytics_wishlistId_fkey" FOREIGN KEY ("wishlistId") REFERENCES "Wishlist"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WishlistItem" ADD CONSTRAINT "WishlistItem_wishlistId_fkey" FOREIGN KEY ("wishlistId") REFERENCES "Wishlist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
