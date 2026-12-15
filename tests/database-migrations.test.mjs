import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { Prisma } from "@prisma/client";
import { root } from "./helpers/modules.mjs";
import { EMAIL_KINDS } from "../app/utils/marketing-email.js";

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
  await db.exec(`INSERT INTO "Settings" ("id", "shop", "updatedAt") VALUES ('fresh', 'fresh.myshopify.com', NOW());`);
  const senders = (await db.query('SELECT "id", "emailSenderName" FROM "Settings"')).rows;
  assert.equal(senders.find(row => row.id === "fresh").emailSenderName, "AD Wishlist");
  assert.equal(senders.find(row => row.id === "legacy").emailSenderName, "Wishlist Growth", "existing rows keep their saved sender name");
  const columns = (await db.query("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'")).rows;
  const missing = [];
  for (const model of Prisma.dmmf.datamodel.models) for (const field of model.fields.filter(row => row.kind !== "object")) {
    if (!columns.some(row => row.table_name === (model.dbName || model.name) && row.column_name === (field.dbName || field.name))) missing.push(`${model.name}.${field.name}`);
  }
  assert.deepEqual(missing, [], "Migration chain must produce every runtime Prisma column");
  assert.deepEqual(columns.filter(row => row.table_name === "Settings" && ["posEnabled", "posUserIds"].includes(row.column_name)), [], "removed POS access columns are dropped");
  await db.exec(`INSERT INTO "ForecastJob" ("id","shop","runKey","windowStart","windowEnd","state") VALUES ('forecast1','forecast.myshopify.com','generation1','2026-10-05','2026-11-30','{}');
    INSERT INTO "ForecastSeries" ("id","jobId","kind","key","days") VALUES ('series1','forecast1','variant','gid://shopify/ProductVariant/22','[2,3]');
    INSERT INTO "ForecastOrderSeen" ("jobId","orderId") VALUES ('forecast1','gid://shopify/Order/1');`);
  await assert.rejects(db.exec(`INSERT INTO "ForecastOrderSeen" ("jobId","orderId") VALUES ('forecast1','gid://shopify/Order/1')`), /unique/);
  await assert.rejects(db.exec(`INSERT INTO "ForecastSeries" ("id","jobId","kind","key","days") VALUES ('series2','forecast1','variant','gid://shopify/ProductVariant/22','[]')`), /unique/);
  await db.exec(`DELETE FROM "ForecastJob" WHERE "id"='forecast1'`);
  assert.equal((await db.query('SELECT * FROM "ForecastSeries"')).rows.length, 0);
  assert.equal((await db.query('SELECT * FROM "ForecastOrderSeen"')).rows.length, 0);

  await db.exec(`
    INSERT INTO "Wishlist" ("id", "shop", "sessionId", "updatedAt") VALUES ('w1', 'fixture.myshopify.com', 'guest_fixture_12345678901234567890', NOW());
    INSERT INTO "WishlistItem" ("id", "wishlistId", "productId", "variantId", "variantItem", "status") VALUES ('i1', 'w1', '11', '22', '{}', 'added');
    INSERT INTO "SavedList" ("id", "wishlistId", "name", "shareToken", "updatedAt") VALUES ('l1', 'w1', 'Gift ideas', 'fixture-token', NOW());
    INSERT INTO "SavedListEntry" ("id", "listId", "itemId") VALUES ('e1', 'l1', 'i1');
    INSERT INTO "RecoveryJob" ("id", "shop", "itemId", "hours", "dueAt") VALUES ('j1', 'fixture.myshopify.com', 'i1', 24, NOW());
    INSERT INTO "GuestRecovery" ("id","wishlistId","shop","customerId","emailHash","expiresAt") VALUES ('guest1','w1','fixture.myshopify.com','42','fixture-email-hash',NOW()+INTERVAL '1 day');
    INSERT INTO "GuestEmailProof" ("id","wishlistId","shop","customerId","emailHash","tokenHash","expiresAt") VALUES ('proof1','w1','fixture.myshopify.com','42','fixture-email-hash','fixture-token-hash',NOW()+INTERVAL '30 minutes');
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
  await db.exec(`UPDATE "Campaign" SET "operationId"='fixture-operation' WHERE "id"='c1'`);
  await assert.rejects(db.exec(`INSERT INTO "Campaign" ("id","shop","name","provider","linkToken","operationId","updatedAt") VALUES ('duplicate-op','fixture.myshopify.com','Fixture','shopify','different-public-token','fixture-operation',NOW())`), /unique/);
  await db.exec(`INSERT INTO "Campaign" ("id","shop","name","provider","linkToken","operationId","updatedAt") VALUES ('remote-op','remote.myshopify.com','Fixture','shopify','remote-public-token','fixture-operation',NOW())`);
  assert.equal((await eligible("2026-10-24")).rows.length, 1); assert.equal((await eligible("2026-10-25")).rows.length, 0); assert.equal((await eligible("2026-10-19")).rows.length, 0); assert.equal((await eligible("2026-10-28")).rows.length, 0);
  await assert.rejects(db.exec(`INSERT INTO "CampaignTouch" ("id", "campaignId", "wishlistId", "token", "expiresAt") VALUES ('t2','c1','w1','fixture-proof',NOW())`), /unique/);
  await db.exec(`UPDATE "Analytics" SET "netRevenue" = 0.100001, "refundedRevenue" = 0.200001, "financialStatus" = 'partially_refunded' WHERE "id" = 'a1';
    INSERT INTO "OrderReconciliation" ("id", "shop", "orderId", "sourceDate", "fingerprint") VALUES ('order1', 'fixture.myshopify.com', '123', NOW(), 'fixture-fingerprint');`);
  assert.equal((await db.query('SELECT "netRevenue"::text FROM "Analytics"')).rows[0].netRevenue, "0.100001");
  await assert.rejects(db.exec(`INSERT INTO "OrderReconciliation" ("id", "shop", "orderId", "sourceDate", "fingerprint") VALUES ('order2', 'fixture.myshopify.com', '123', NOW(), 'fixture-fingerprint')`), /unique/);
  await assert.rejects(db.exec(`INSERT INTO "SavedListEntry" ("id", "listId", "itemId") VALUES ('e2', 'l1', 'i1')`), /unique/);
  await assert.rejects(db.exec(`INSERT INTO "RecoveryJob" ("id", "shop", "itemId", "hours", "dueAt") VALUES ('j2', 'fixture.myshopify.com', 'i1', 24, NOW())`), /unique/);
  await db.exec(`INSERT INTO "RecoveryOffer" ("id","jobId","shop","customerId","variantId","code","percent","expiresAt") VALUES ('offer1','j1','fixture.myshopify.com','42','22','WG-FIXTURE-ONLY',10,NOW()+INTERVAL '1 day')`);
  await db.exec(`INSERT INTO "ChannelDispatch" ("id","jobId","shop","customerId","channel") VALUES ('dispatch1','j1','fixture.myshopify.com','42','twilio')`);
  await assert.rejects(db.exec(`INSERT INTO "ChannelDispatch" ("id","jobId","shop","customerId","channel") VALUES ('dispatch2','j1','fixture.myshopify.com','42','push')`), /unique/);
  await assert.rejects(db.exec(`INSERT INTO "RecoveryOffer" ("id","jobId","shop","customerId","variantId","code","percent","expiresAt") VALUES ('offer2','j1','fixture.myshopify.com','42','22','WG-OTHER-FIXTURE',10,NOW()+INTERVAL '1 day')`), /unique/);
  await db.exec(`INSERT INTO "Campaign" ("id","shop","name","provider","linkToken","updatedAt") VALUES ('creator-campaign','fixture.myshopify.com','Style Studio','creator','fixture-creator-public-link',NOW());
    INSERT INTO "Creator" ("id","shop","customerId","publicName","campaignId","savedListId","updatedAt") VALUES ('creator1','fixture.myshopify.com','99','Style Studio','creator-campaign','l1',NOW());
    INSERT INTO "AffiliateEarning" ("id","shop","creatorId","orderId","variantId","currency","baseRevenue","commission","basisPoints","updatedAt") VALUES ('earning1','fixture.myshopify.com','creator1','123','22','USD',0.300002,0.030000,1000,NOW());
    INSERT INTO "AffiliatePayout" ("id","shop","creatorId","currency","amount","operationId","reference") VALUES ('affiliate-payment1','fixture.myshopify.com','creator1','USD',0.010001,'fixture-payment-operation','fixture-transfer-ref');`);
  await assert.rejects(db.exec(`INSERT INTO "AffiliatePayout" ("id","shop","creatorId","currency","amount","operationId") VALUES ('affiliate-payment2','fixture.myshopify.com','creator1','USD',1,'fixture-payment-operation')`), /unique/);
  await db.exec('DELETE FROM "WishlistItem" WHERE "id" = \'i1\'');
  for (const table of ["SavedListEntry", "RecoveryJob"]) assert.equal((await db.query(`SELECT count(*)::int AS count FROM "${table}"`)).rows[0].count, 0, `${table} should be removed with its wishlist item`);
  assert.equal((await db.query('SELECT count(*)::int AS count FROM "GuestRecovery"')).rows[0].count, 1, "Guest verification belongs to the wishlist, not one saved item");
  assert.equal((await db.query('SELECT "wishlistId" FROM "GuestEmailProof" WHERE "id"=\'proof1\'')).rows[0].wishlistId, "w1");
  assert.equal((await db.query('SELECT "jobId" FROM "RecoveryOffer" WHERE "id"=\'offer1\'')).rows[0].jobId, null, "Removing/readding saved items must not reset offer quotas or cooldowns");
  assert.equal((await db.query('SELECT "jobId" FROM "ChannelDispatch" WHERE "id"=\'dispatch1\'')).rows[0].jobId, null, "Removing/readding items must not reset notification quotas");
  await db.exec('DELETE FROM "Wishlist" WHERE "id" = \'w1\'');
  assert.equal((await db.query('SELECT count(*)::int AS count FROM "GuestRecovery"')).rows[0].count, 0);
  assert.equal((await db.query('SELECT "wishlistId" FROM "GuestEmailProof" WHERE "id"=\'proof1\'')).rows[0].wishlistId, null);
  for (const table of ["SavedList", "EmailPreference", "CampaignTouch"]) assert.equal((await db.query(`SELECT count(*)::int AS count FROM "${table}"`)).rows[0].count, 0);
  assert.equal((await db.query('SELECT "wishlistId" FROM "Analytics"')).rows[0].wishlistId, null);
  assert.equal((await db.query('SELECT "savedListId" FROM "Creator" WHERE "id"=\'creator1\'')).rows[0].savedListId, null);
  await db.exec(`UPDATE "AffiliatePayout" SET "reference"='' WHERE "creatorId"='creator1'; DELETE FROM "Campaign" WHERE "id"='creator-campaign'`);
  assert.equal((await db.query('SELECT count(*)::int AS count FROM "AffiliateEarning"')).rows[0].count, 0);
  assert.equal((await db.query('SELECT "creatorId", "amount"::text, "reference" FROM "AffiliatePayout"')).rows[0].creatorId, null);
  assert.equal((await db.query('SELECT "amount"::text FROM "AffiliatePayout"')).rows[0].amount, "0.010001");
  await db.exec(`INSERT INTO "CampaignCostReview" ("id","campaignId","shop","currency","windowStart","windowEnd","investment","goodsCosts","otherCosts","sourceFingerprint","updatedAt") VALUES ('cost1','c1','fixture.myshopify.com','USD','2026-11-01','2026-12-01',0.300003,1,0,'fixture',NOW());`);
  assert.equal((await db.query('SELECT "investment"::text FROM "CampaignCostReview"')).rows[0].investment, "0.300003");
  await assert.rejects(db.exec(`INSERT INTO "CampaignCostReview" ("id","campaignId","shop","currency","windowStart","windowEnd","investment","goodsCosts","otherCosts","sourceFingerprint","updatedAt") VALUES ('cost2','c1','fixture.myshopify.com','USD','2026-11-01','2026-12-01',1,0,0,'fixture',NOW())`), /unique/);
  await assert.rejects(db.exec(`UPDATE "CampaignCostReview" SET "investment"=-1 WHERE "id"='cost1'`), /check/);
  await db.exec(`DELETE FROM "Campaign" WHERE "id"='c1'`);
  assert.equal((await db.query('SELECT count(*)::int AS count FROM "CampaignCostReview"')).rows[0].count, 0);
  assert.equal((await db.query('SELECT "campaignId" FROM "Analytics"')).rows[0].campaignId, null);

  // The Settings and Email marketing pages create one row per email the app sends, so every
  // kind must pass the table's check (production failed on price_drop on 2026-12-15).
  for (const [index, kind] of EMAIL_KINDS.entries()) {
    await db.query(`INSERT INTO "EmailAutomation" ("id","shop","kind","delayMinutes","design","updatedAt") VALUES ($1,'fixture.myshopify.com',$2,0,'{}',NOW())`, [`automation-${index}`, kind]);
  }
  await assert.rejects(db.query(`INSERT INTO "EmailAutomation" ("id","shop","kind","design","updatedAt") VALUES ('automation-unknown','fixture.myshopify.com','not_an_email','{}',NOW())`), /check/);
});
