-- Fixes found by the full-project test on 2026-12-15. Nothing here removes or rewrites saved data.

-- The schedule form offers "Owner cohorts and retention", but the check never listed it, so
-- saving that schedule failed every time.
ALTER TABLE "ReportSchedule" DROP CONSTRAINT "ReportSchedule_config_check";
ALTER TABLE "ReportSchedule" ADD CONSTRAINT "ReportSchedule_config_check" CHECK ("report" IN ('products','customers','inventory','options','collections','campaigns','cohorts') AND "format" IN ('csv','xlsx') AND "days" IN (7,30,90,365) AND "intervalDays" IN (1,7,30));

-- Deleting a wishlist updates or deletes these rows by wishlistId. Without an index each
-- deleted wishlist read the whole table, which made uninstall and retention time out.
CREATE INDEX "Analytics_wishlistId_idx" ON "Analytics"("wishlistId");
CREATE INDEX "CampaignTouch_wishlistId_idx" ON "CampaignTouch"("wishlistId");
CREATE INDEX "GuestEmailProof_wishlistId_idx" ON "GuestEmailProof"("wishlistId");

-- Order subtotals above 21,474,836.47 (about 800 USD in VND) did not fit in INTEGER.
ALTER TABLE "LoyaltyTransaction" ALTER COLUMN "amountCents" SET DATA TYPE BIGINT;

-- Only orders placed after the program was switched on earn points. Programs already on
-- use the day they were set up, the earliest date they can have been on.
ALTER TABLE "LoyaltyProgram" ADD COLUMN "enabledAt" TIMESTAMP(3);
UPDATE "LoyaltyProgram" SET "enabledAt" = "createdAt" WHERE "enabled" = true;

-- The storefront header heart is black until a store chooses a color. The old default
-- turned it white (invisible on a white header) on a store's first save of anything.
ALTER TABLE "Customization" ALTER COLUMN "headerIconColor" SET DEFAULT '#000000';

-- Same for the wishlist grid: the storefront uses 16px until a store saves its own spacing.
ALTER TABLE "Customization" ALTER COLUMN "productCardGridGap" SET DEFAULT 16;
