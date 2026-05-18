/*
  Warnings:

  - A unique constraint covering the columns `[pageHandle]` on the table `WishlistPage` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[pageId]` on the table `WishlistPage` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `pageHandle` to the `WishlistPage` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "WishlistPage" ADD COLUMN     "pageHandle" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "WishlistPage_pageHandle_key" ON "WishlistPage"("pageHandle");

-- CreateIndex
CREATE UNIQUE INDEX "WishlistPage_pageId_key" ON "WishlistPage"("pageId");
