-- Bound chronological cohort scans to one shop and reporting window.
CREATE INDEX "Analytics_shop_createdAt_id_idx" ON "Analytics"("shop", "createdAt", "id");
