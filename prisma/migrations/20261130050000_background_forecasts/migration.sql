CREATE TABLE "ForecastJob" (
  "id" TEXT NOT NULL, "shop" TEXT NOT NULL, "runKey" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'queued', "windowStart" TIMESTAMP(3) NOT NULL,
  "windowEnd" TIMESTAMP(3) NOT NULL, "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3), "lockedUntil" TIMESTAMP(3), "lockToken" TEXT,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "failures" INTEGER NOT NULL DEFAULT 0, "orders" INTEGER NOT NULL DEFAULT 0,
  "excludedOrders" INTEGER NOT NULL DEFAULT 0, "unassignedUnits" INTEGER NOT NULL DEFAULT 0,
  "message" TEXT, "state" JSONB NOT NULL,
  CONSTRAINT "ForecastJob_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ForecastJob_shop_key" ON "ForecastJob"("shop");
CREATE INDEX "ForecastJob_status_nextAttemptAt_idx" ON "ForecastJob"("status", "nextAttemptAt");
CREATE TABLE "ForecastSeries" (
  "id" TEXT NOT NULL, "jobId" TEXT NOT NULL, "kind" TEXT NOT NULL,
  "key" TEXT NOT NULL, "days" JSONB NOT NULL,
  CONSTRAINT "ForecastSeries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ForecastSeries_jobId_kind_key_key" ON "ForecastSeries"("jobId", "kind", "key");
ALTER TABLE "ForecastSeries" ADD CONSTRAINT "ForecastSeries_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ForecastJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "ForecastOrderSeen" (
  "jobId" TEXT NOT NULL, "orderId" TEXT NOT NULL,
  CONSTRAINT "ForecastOrderSeen_pkey" PRIMARY KEY ("jobId", "orderId")
);
ALTER TABLE "ForecastOrderSeen" ADD CONSTRAINT "ForecastOrderSeen_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ForecastJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
