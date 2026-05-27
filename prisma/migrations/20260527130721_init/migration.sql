-- AlterTable
ALTER TABLE "Customization" ADD COLUMN     "productCardBorderColor" TEXT NOT NULL DEFAULT '#e8e8e8',
ADD COLUMN     "productCardBorderRadius" INTEGER NOT NULL DEFAULT 8,
ADD COLUMN     "productCardBorderStyle" TEXT NOT NULL DEFAULT 'solid',
ADD COLUMN     "productCardBorderWidth" INTEGER NOT NULL DEFAULT 1;
