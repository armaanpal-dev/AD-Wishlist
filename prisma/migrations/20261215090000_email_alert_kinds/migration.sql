-- Allow the price drop and low stock emails added on 2026-12-14. The check from
-- 20261213090000_marketing_emails_and_lists listed only the first three email kinds, so
-- the Settings and Email marketing pages failed while creating the new emails' rows.
ALTER TABLE "EmailAutomation" DROP CONSTRAINT "EmailAutomation_config_check";
ALTER TABLE "EmailAutomation" ADD CONSTRAINT "EmailAutomation_config_check" CHECK ("kind" IN ('first_reminder', 'second_reminder', 'back_in_stock', 'price_drop', 'low_stock') AND "grouping" IN ('customer', 'item') AND "delayMinutes" >= 0 AND "delayMinutes" <= 525600);
