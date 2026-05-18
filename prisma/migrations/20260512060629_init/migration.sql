/*
  Warnings:

  - You are about to drop the column `image` on the `WishlistItem` table. All the data in the column will be lost.
  - You are about to drop the column `price` on the `WishlistItem` table. All the data in the column will be lost.
  - You are about to drop the column `title` on the `WishlistItem` table. All the data in the column will be lost.
  - Made the column `variantId` on table `WishlistItem` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "WishlistItem" DROP COLUMN "image",
DROP COLUMN "price",
DROP COLUMN "title",
ADD COLUMN     "variantItem" JSONB[],
ALTER COLUMN "variantId" SET NOT NULL;
