/*
  Warnings:

  - Changed the type of `variantItem` on the `WishlistItem` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.

*/
-- AlterTable
ALTER TABLE "WishlistItem" DROP COLUMN "variantItem",
ADD COLUMN     "variantItem" JSONB NOT NULL;
