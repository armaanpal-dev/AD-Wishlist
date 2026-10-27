-- Historical purchase events intentionally remain unpriced.
ALTER TABLE "Analytics"
  ADD COLUMN "quantity" INTEGER,
  ADD COLUMN "currency" TEXT,
  ADD COLUMN "revenue" DECIMAL(20,6);
