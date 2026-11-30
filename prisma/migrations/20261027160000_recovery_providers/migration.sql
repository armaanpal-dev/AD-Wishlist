ALTER TABLE "Settings" ADD COLUMN "mailchimpApiKey" TEXT;
ALTER TABLE "Settings" ADD COLUMN "mailchimpAudienceId" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Settings" ADD COLUMN "omnisendApiKey" TEXT;
