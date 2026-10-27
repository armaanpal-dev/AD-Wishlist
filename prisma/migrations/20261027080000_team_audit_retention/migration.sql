CREATE TABLE "TeamMember" (
 "id" TEXT PRIMARY KEY, "shop" TEXT NOT NULL, "staffId" TEXT NOT NULL, "role" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "TeamMember_role_check" CHECK ("role" IN ('owner','admin','marketing','analyst','support'))
);
CREATE UNIQUE INDEX "TeamMember_shop_staffId_key" ON "TeamMember"("shop", "staffId");
CREATE INDEX "TeamMember_shop_role_idx" ON "TeamMember"("shop", "role");
CREATE TABLE "AuditEntry" (
 "id" TEXT PRIMARY KEY, "shop" TEXT NOT NULL, "actor" TEXT NOT NULL,
 "action" TEXT NOT NULL, "target" TEXT NOT NULL, "details" JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AuditEntry_shop_createdAt_idx" ON "AuditEntry"("shop", "createdAt");
CREATE TABLE "DataPolicy" (
 "id" TEXT PRIMARY KEY, "shop" TEXT NOT NULL, "enabled" BOOLEAN NOT NULL DEFAULT false,
 "activityDays" INTEGER NOT NULL DEFAULT 365, "guestDays" INTEGER NOT NULL DEFAULT 365,
 "auditDays" INTEGER NOT NULL DEFAULT 365, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "DataPolicy_days_check" CHECK ("activityDays" BETWEEN 30 AND 730 AND "guestDays" BETWEEN 30 AND 730 AND "auditDays" BETWEEN 30 AND 730)
);
CREATE UNIQUE INDEX "DataPolicy_shop_key" ON "DataPolicy"("shop");
