ALTER TABLE "Settings"
 ADD COLUMN "recoveryProvider" TEXT NOT NULL DEFAULT 'klaviyo',
 ADD COLUMN "brevoApiKey" TEXT,
 ADD COLUMN "emailSender" TEXT NOT NULL DEFAULT '',
 ADD COLUMN "emailSenderName" TEXT NOT NULL DEFAULT 'Wishlist Growth';
CREATE TABLE "EmailPreference" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "wishlistId" TEXT NOT NULL REFERENCES "Wishlist"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "unsubscribeToken" TEXT NOT NULL,
 "subscribed" BOOLEAN NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX "EmailPreference_wishlistId_key" ON "EmailPreference"("wishlistId");
CREATE UNIQUE INDEX "EmailPreference_unsubscribeToken_key" ON "EmailPreference"("unsubscribeToken");
