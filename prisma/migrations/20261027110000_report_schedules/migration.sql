CREATE TABLE "ReportSchedule" (
 "id" TEXT PRIMARY KEY, "shop" TEXT NOT NULL, "report" TEXT NOT NULL,
 "format" TEXT NOT NULL DEFAULT 'csv', "days" INTEGER NOT NULL DEFAULT 30,
 "intervalDays" INTEGER NOT NULL DEFAULT 7, "enabled" BOOLEAN NOT NULL DEFAULT false,
 "nextRunAt" TIMESTAMP(3) NOT NULL, "lockedUntil" TIMESTAMP(3), "attempts" INTEGER NOT NULL DEFAULT 0,
 "lastRunAt" TIMESTAMP(3), "lastStatus" TEXT NOT NULL DEFAULT 'not_run',
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ReportSchedule_config_check" CHECK ("report" IN ('products','customers','inventory','options') AND "format" IN ('csv','xlsx') AND "days" IN (7,30,90,365) AND "intervalDays" IN (1,7,30))
);
CREATE INDEX "ReportSchedule_shop_enabled_nextRunAt_idx" ON "ReportSchedule"("shop", "enabled", "nextRunAt");
