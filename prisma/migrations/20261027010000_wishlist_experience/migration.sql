ALTER TABLE "Customization"
 ADD COLUMN "customCss" TEXT NOT NULL DEFAULT '',
 ADD COLUMN "floatingLauncher" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN "wishlistDrawer" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN "stickyMobile" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "SavedList" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "wishlistId" TEXT NOT NULL REFERENCES "Wishlist"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "name" TEXT NOT NULL,
 "kind" TEXT NOT NULL DEFAULT 'favorites',
 "visibility" TEXT NOT NULL DEFAULT 'private',
 "shareToken" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "SavedList_shareToken_key" ON "SavedList"("shareToken");
CREATE INDEX "SavedList_wishlistId_idx" ON "SavedList"("wishlistId");
CREATE TABLE "SavedListEntry" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "listId" TEXT NOT NULL REFERENCES "SavedList"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "itemId" TEXT NOT NULL REFERENCES "WishlistItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "desired" INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX "SavedListEntry_listId_itemId_key" ON "SavedListEntry"("listId", "itemId");
CREATE INDEX "SavedListEntry_itemId_idx" ON "SavedListEntry"("itemId");
