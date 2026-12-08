-- New stores get the AD Wishlist sender name; existing rows keep their saved value.
ALTER TABLE "Settings" ALTER COLUMN "emailSenderName" SET DEFAULT 'AD Wishlist';
