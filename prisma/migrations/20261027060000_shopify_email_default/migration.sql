ALTER TABLE "Settings" ALTER COLUMN "recoveryProvider" SET DEFAULT 'shopify';
-- Preserve configured/active third-party integrations.
UPDATE "Settings" SET "recoveryProvider" = 'shopify'
WHERE "recoveryEnabled" = false AND "recoveryProvider" = 'klaviyo' AND "klaviyoPrivateKey" IS NULL;
