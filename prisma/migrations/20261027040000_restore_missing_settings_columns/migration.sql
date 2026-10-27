-- Earlier migrations added email branding to Customization while runtime reads Settings.
-- IF NOT EXISTS also supports installations that previously repaired this with db push.
ALTER TABLE "Settings"
 ADD COLUMN IF NOT EXISTS "emailLogoUrl" TEXT NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS "emailSocialFacebook" TEXT NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS "emailSocialInstagram" TEXT NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS "emailSocialTwitter" TEXT NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS "emailSocialPinterest" TEXT NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS "emailSocialYoutube" TEXT NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS "headerNav1Label" TEXT NOT NULL DEFAULT 'NEW ARRIVALS',
 ADD COLUMN IF NOT EXISTS "headerNav1Url" TEXT NOT NULL DEFAULT '/collections/new-arrivals',
 ADD COLUMN IF NOT EXISTS "headerNav2Label" TEXT NOT NULL DEFAULT 'DRESSES',
 ADD COLUMN IF NOT EXISTS "headerNav2Url" TEXT NOT NULL DEFAULT '/collections/dresses',
 ADD COLUMN IF NOT EXISTS "headerNav3Label" TEXT NOT NULL DEFAULT 'ACCESSORIES',
 ADD COLUMN IF NOT EXISTS "headerNav3Url" TEXT NOT NULL DEFAULT '/collections/accessories',
 ADD COLUMN IF NOT EXISTS "headerNav4Label" TEXT NOT NULL DEFAULT 'SALE',
 ADD COLUMN IF NOT EXISTS "headerNav4Url" TEXT NOT NULL DEFAULT '/collections/sale',
 ADD COLUMN IF NOT EXISTS "footerNav1Label" TEXT NOT NULL DEFAULT 'Contact Us',
 ADD COLUMN IF NOT EXISTS "footerNav1Url" TEXT NOT NULL DEFAULT '/pages/contact',
 ADD COLUMN IF NOT EXISTS "footerNav2Label" TEXT NOT NULL DEFAULT 'Privacy Policy',
 ADD COLUMN IF NOT EXISTS "footerNav2Url" TEXT NOT NULL DEFAULT '/policies/privacy-policy',
 ADD COLUMN IF NOT EXISTS "footerNav3Label" TEXT NOT NULL DEFAULT 'Unsubscribe',
 ADD COLUMN IF NOT EXISTS "footerNav3Url" TEXT NOT NULL DEFAULT '#';

ALTER TABLE "Customization"
 ADD COLUMN IF NOT EXISTS "shareIconStyle" TEXT NOT NULL DEFAULT 'nodes',
 ADD COLUMN IF NOT EXISTS "fixedShareIconColor" TEXT NOT NULL DEFAULT '#000000';

-- Copy legacy branding only where the runtime destination still has its default.
DO $$
DECLARE mapping RECORD;
BEGIN
 FOR mapping IN SELECT * FROM (VALUES
  ('emailLogoUrl', ''), ('emailSocialFacebook', ''), ('emailSocialInstagram', ''),
  ('emailSocialTwitter', ''), ('emailSocialPinterest', ''), ('emailSocialYoutube', ''),
  ('headerNav1Label', 'NEW ARRIVALS'), ('headerNav1Url', '/collections/new-arrivals'),
  ('headerNav2Label', 'DRESSES'), ('headerNav2Url', '/collections/dresses'),
  ('headerNav3Label', 'ACCESSORIES'), ('headerNav3Url', '/collections/accessories'),
  ('headerNav4Label', 'SALE'), ('headerNav4Url', '/collections/sale'),
  ('footerNav1Label', 'Contact Us'), ('footerNav1Url', '/pages/contact'),
  ('footerNav2Label', 'Privacy Policy'), ('footerNav2Url', '/policies/privacy-policy'),
  ('footerNav3Label', 'Unsubscribe'), ('footerNav3Url', '#')
 ) AS fields(name, default_value)
 LOOP
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'Customization' AND column_name = mapping.name) THEN
   EXECUTE format('UPDATE "Settings" s SET %1$I = c.%1$I FROM "Customization" c WHERE s.shop = c.shop AND s.%1$I = %2$L AND c.%1$I <> %2$L', mapping.name, mapping.default_value);
  END IF;
 END LOOP;
END $$;
