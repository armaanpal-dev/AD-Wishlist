-- AlterTable
ALTER TABLE "Customization" ADD COLUMN     "productCardGridDesktop" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "productCardGridGap" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "productCardGridMobile" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "productCardGridTablet" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "wishlistPageFont" TEXT NOT NULL DEFAULT 'inherit';
