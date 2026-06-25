-- AlterTable
ALTER TABLE "Customization" ADD COLUMN     "emailLogoUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "emailNavContactUs" TEXT NOT NULL DEFAULT '/pages/contact',
ADD COLUMN     "emailNavNewArrivals" TEXT NOT NULL DEFAULT '/collections/all',
ADD COLUMN     "emailNavShopAll" TEXT NOT NULL DEFAULT '/collections/all',
ADD COLUMN     "emailSocialFacebook" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "emailSocialInstagram" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "emailSocialPinterest" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "emailSocialTwitter" TEXT NOT NULL DEFAULT '';
