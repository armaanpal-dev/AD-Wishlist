-- CreateTable
CREATE TABLE "Customization" (
    "id" SERIAL NOT NULL,
    "shop" TEXT NOT NULL,
    "cardIconColor" TEXT NOT NULL DEFAULT '#ff4d4d',
    "headerIconColor" TEXT NOT NULL DEFAULT '#121212',
    "headerCountBgColor" TEXT NOT NULL DEFAULT '#ff4d4d',
    "headerCountTextColor" TEXT NOT NULL DEFAULT '#ffffff',
    "pdpBtnLabel" TEXT NOT NULL DEFAULT 'ADD TO WISHLIST',
    "pdpBtnAddedLabel" TEXT NOT NULL DEFAULT 'ADDED TO WISHLIST',
    "pdpBtnBgColor" TEXT NOT NULL DEFAULT '#000000',
    "pdpBtnTextColor" TEXT NOT NULL DEFAULT '#ffffff',
    "wishlistPageBtnLabel" TEXT NOT NULL DEFAULT 'Add to Cart',
    "wishlistPageAddedBtnLabel" TEXT NOT NULL DEFAULT 'Added to Cart',
    "wishlistPageBtnBgColor" TEXT NOT NULL DEFAULT '#000000',
    "wishlistPageAddedBtnBgColor" TEXT NOT NULL DEFAULT '#4CAF50',
    "wishlistPageBtnTextColor" TEXT NOT NULL DEFAULT '#ffffff',
    "wishlistPageRemoveIconColor" TEXT NOT NULL DEFAULT '#ff4d4d',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customization_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Customization_shop_key" ON "Customization"("shop");
