CREATE TABLE "ChannelDispatch" (
  "id" TEXT NOT NULL PRIMARY KEY, "shop" TEXT NOT NULL, "jobId" TEXT,
  "customerId" TEXT NOT NULL, "channel" TEXT NOT NULL CHECK ("channel" IN ('twilio', 'push')),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChannelDispatch_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "RecoveryJob"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ChannelDispatch_jobId_key" ON "ChannelDispatch"("jobId");
CREATE INDEX "ChannelDispatch_shop_createdAt_idx" ON "ChannelDispatch"("shop", "createdAt");
CREATE INDEX "ChannelDispatch_shop_customerId_createdAt_idx" ON "ChannelDispatch"("shop", "customerId", "createdAt");
