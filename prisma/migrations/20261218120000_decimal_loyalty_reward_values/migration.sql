-- Preserve fractional currency values when shoppers redeem custom point amounts.
ALTER TABLE "LoyaltyReward"
  ALTER COLUMN "value" TYPE DECIMAL(16,3)
  USING "value"::DECIMAL(16,3);
