import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { Prisma } from "@prisma/client";
import { root } from "./helpers/modules.mjs";

test("complete PostgreSQL migration chain preserves exact revenue, uniqueness and dependent cleanup", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const migrations = await readdir(path.join(root, "prisma/migrations"), { withFileTypes: true });
  for (const migration of migrations.filter(row => row.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    if (migration.name === "20261027040000_restore_missing_settings_columns") {
      await db.exec(`ALTER TABLE "Settings" ADD COLUMN "emailLogoUrl" TEXT NOT NULL DEFAULT '';
        INSERT INTO "Settings" ("id", "shop", "updatedAt", "emailLogoUrl") VALUES ('legacy', 'legacy.myshopify.com', NOW(), ''), ('current', 'current.myshopify.com', NOW(), 'https://example.test/current-logo.png');
        INSERT INTO "Customization" ("shop", "updatedAt", "emailLogoUrl") VALUES ('legacy.myshopify.com', NOW(), 'https://example.test/legacy-logo.png'), ('current.myshopify.com', NOW(), 'https://example.test/old-logo.png');`);
    }
    if (migration.name === "20261027060000_shopify_email_default") await db.exec(`INSERT INTO "Settings" ("id", "shop", "updatedAt", "recoveryEnabled", "recoveryProvider") VALUES ('active', 'active.myshopify.com', NOW(), true, 'klaviyo');`);
    await db.exec(await readFile(path.join(root, "prisma/migrations", migration.name, "migration.sql"), "utf8"));
  }
  const branding = (await db.query('SELECT "id", "emailLogoUrl" FROM "Settings" ORDER BY "id"')).rows;
  assert.equal(branding.find(row => row.id === "current").emailLogoUrl, "https://example.test/current-logo.png");
  assert.equal(branding.find(row => row.id === "legacy").emailLogoUrl, "https://example.test/legacy-logo.png");
  const providers = (await db.query('SELECT "id", "recoveryProvider" FROM "Settings"')).rows;
  assert.equal(providers.find(row => row.id === "active").recoveryProvider, "klaviyo");
  assert.equal(providers.find(row => row.id === "legacy").recoveryProvider, "shopify");
  const columns = (await db.query("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'")).rows;
  const missing = [];
  for (const model of Prisma.dmmf.datamodel.models) for (const field of model.fields.filter(row => row.kind !== "object")) {
    if (!columns.some(row => row.table_name === (model.dbName || model.name) && row.column_name === (field.dbName || field.name))) missing.push(`${model.name}.${field.name}`);
  }
  assert.deepEqual(missing, [], "Migration chain must produce every runtime Prisma column");
  await db.exec(`
    INSERT INTO "Wishlist" ("id", "shop", "sessionId", "updatedAt") VALUES ('w1', 'fixture.myshopify.com', 'guest_fixture_12345678901234567890', NOW());
    INSERT INTO "WishlistItem" ("id", "wishlistId", "productId", "variantId", "variantItem", "status") VALUES ('i1', 'w1', '11', '22', '{}', 'added');
    INSERT INTO "SavedList" ("id", "wishlistId", "name", "shareToken", "updatedAt") VALUES ('l1', 'w1', 'Gift ideas', 'fixture-token', NOW());
    INSERT INTO "SavedListEntry" ("id", "listId", "itemId") VALUES ('e1', 'l1', 'i1');
    INSERT INTO "RecoveryJob" ("id", "shop", "itemId", "hours", "dueAt") VALUES ('j1', 'fixture.myshopify.com', 'i1', 24, NOW());
    INSERT INTO "EmailPreference" ("id", "wishlistId", "unsubscribeToken") VALUES ('p1', 'w1', 'fixture-unsubscribe');
    INSERT INTO "Analytics" ("id", "shop", "wishlistId", "eventType", "productId", "variantId", "currency", "revenue", "quantity") VALUES ('a1', 'fixture.myshopify.com', 'w1', 'PURCHASE', '11', '22', 'KWD', 0.300002, 2);
  `);
  assert.equal((await db.query('SELECT "revenue"::text FROM "Analytics"')).rows[0].revenue, "0.300002");
  assert.equal((await db.query('SELECT "visibility" FROM "SavedList"')).rows[0].visibility, "private");
  await db.exec(`INSERT INTO "Campaign" ("id", "shop", "name", "provider", "linkToken", "updatedAt") VALUES ('c1','fixture.myshopify.com','Fixture','shopify','fixture-public-token',NOW());
    INSERT INTO "CampaignTouch" ("id", "campaignId", "wishlistId", "token", "createdAt", "expiresAt", "revokedAt") VALUES ('t1','c1','w1','fixture-proof','2026-10-20','2026-10-27','2026-10-25');
    UPDATE "Analytics" SET "campaignId" = 'c1' WHERE "id" = 'a1';
    INSERT INTO "ReportSchedule" ("id", "shop", "report", "nextRunAt") VALUES ('s1','fixture.myshopify.com','collections',NOW()), ('s2','fixture.myshopify.com','campaigns',NOW());`);
  const eligible = date => db.query(`SELECT t."id" FROM "CampaignTouch" t JOIN "Campaign" c ON c."id" = t."campaignId" WHERE c."shop" = 'fixture.myshopify.com' AND t."wishlistId" = 'w1' AND t."createdAt" <= $1 AND t."expiresAt" >= $1 AND (t."revokedAt" IS NULL OR t."revokedAt" > $1)`, [date]);
  assert.equal((await eligible("2026-10-24")).rows.length, 1); assert.equal((await eligible("2026-10-25")).rows.length, 0); assert.equal((await eligible("2026-10-19")).rows.length, 0); assert.equal((await eligible("2026-10-28")).rows.length, 0);
  await assert.rejects(db.exec(`INSERT INTO "CampaignTouch" ("id", "campaignId", "wishlistId", "token", "expiresAt") VALUES ('t2','c1','w1','fixture-proof',NOW())`), /unique/);
  await db.exec(`UPDATE "Analytics" SET "netRevenue" = 0.100001, "refundedRevenue" = 0.200001, "financialStatus" = 'partially_refunded' WHERE "id" = 'a1';
    INSERT INTO "OrderReconciliation" ("id", "shop", "orderId", "sourceDate", "fingerprint") VALUES ('order1', 'fixture.myshopify.com', '123', NOW(), 'fixture-fingerprint');`);
  assert.equal((await db.query('SELECT "netRevenue"::text FROM "Analytics"')).rows[0].netRevenue, "0.100001");
  await assert.rejects(db.exec(`INSERT INTO "OrderReconciliation" ("id", "shop", "orderId", "sourceDate", "fingerprint") VALUES ('order2', 'fixture.myshopify.com', '123', NOW(), 'fixture-fingerprint')`), /unique/);
  await assert.rejects(db.exec(`INSERT INTO "SavedListEntry" ("id", "listId", "itemId") VALUES ('e2', 'l1', 'i1')`), /unique/);
  await assert.rejects(db.exec(`INSERT INTO "RecoveryJob" ("id", "shop", "itemId", "hours", "dueAt") VALUES ('j2', 'fixture.myshopify.com', 'i1', 24, NOW())`), /unique/);
  await db.exec('DELETE FROM "WishlistItem" WHERE "id" = \'i1\'');
  for (const table of ["SavedListEntry", "RecoveryJob"]) assert.equal((await db.query(`SELECT count(*)::int AS count FROM "${table}"`)).rows[0].count, 0);
  await db.exec('DELETE FROM "Wishlist" WHERE "id" = \'w1\'');
  for (const table of ["SavedList", "EmailPreference", "CampaignTouch"]) assert.equal((await db.query(`SELECT count(*)::int AS count FROM "${table}"`)).rows[0].count, 0);
  assert.equal((await db.query('SELECT "wishlistId" FROM "Analytics"')).rows[0].wishlistId, null);
  await db.exec(`DELETE FROM "Campaign" WHERE "id"='c1'`);
  assert.equal((await db.query('SELECT "campaignId" FROM "Analytics"')).rows[0].campaignId, null);
});
