// Run inside the configured app environment. No provider calls, jobs or mutations.
import { readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { roadmapEnabledForShop } from "../app/utils/launch-mode.js";

export async function releaseReadiness({ client, shop, migrations, environment = process.env, now = new Date(), includeRoadmap = false }) {
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop || "")) throw new Error("Specify an exact myshopify.com store hostname.");
  const checks = [];
  const add = (name, state, detail) => checks.push({ name, state, detail });
  const billingReady = /^\d{1,20}$/.test(environment.SHOPIFY_PARTNER_ID || "")
    && Boolean(String(environment.SHOPIFY_PARTNER_API_ACCESS_TOKEN || "").trim())
    && /^(?:\d{1,20}|gid:\/\/shopify\/App\/\d{1,20})$/.test(environment.SHOPIFY_PARTNER_APP_ID || "");
  add("billing_configuration", billingReady ? "pass" : "blocked", "Shopify App Pricing requires SHOPIFY_PARTNER_ID, SHOPIFY_PARTNER_APP_ID and SHOPIFY_PARTNER_API_ACCESS_TOKEN. Presence/format only; permissions and plan setup need live verification.");
  add("credential_encryption", /^[A-Za-z0-9+/]{43}=$/.test(environment.RECOVERY_CREDENTIAL_KEY || "") ? "pass" : "blocked", "Connected Brevo/provider credentials require a stable 32-byte base64 RECOVERY_CREDENTIAL_KEY. Value is never included in this report.");
  let migrationReady = false;
  try {
    const rows = await client.$queryRaw`SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations"`;
    const applied = new Set(rows.filter(row => row.finished_at && !row.rolled_back_at).map(row => row.migration_name));
    const pending = migrations.filter(name => !applied.has(name));
    const failed = rows.some(row => !row.finished_at && !row.rolled_back_at);
    migrationReady = !pending.length && !failed;
    add("database_migrations", migrationReady ? "pass" : "blocked", { pending, failedMigrationPresent: failed });
  } catch { add("database_migrations", "unknown", "Could not read migration records. Verify database connectivity and migration status privately."); }
  // New tables may not exist until migrations finish; do not cascade misleading errors.
  if (migrationReady) {
    try {
      const session = await client.session.findFirst({ where: { shop, isOnline: false }, select: { id: true, scope: true, expires: true } });
      const expired = session?.expires && new Date(session.expires) <= now;
      add("saved_installation", session && !expired ? "pass" : "blocked", session && !expired ? "An offline session is stored; Shopify token validity still needs authenticated verification." : "No unexpired offline session is stored.");
      const scopes = new Set((session?.scope || "").split(",").map(value => value.trim()));
      add("forecast_order_scope", scopes.has("read_orders") || scopes.has("write_orders") ? "pass" : "blocked", "Checks stored scope only. History beyond 60 days requires additional Shopify approval; live access is unverified.");
    } catch { add("saved_installation", "unknown", "Installation records could not be read."); }
    try {
      const settings = await client.settings.findUnique({ where: { shop }, select: { recoveryEnabled: true, recoveryProvider: true, guestRecoveryEnabled: true, shopifyFlowEnabled: true } });
      add("recovery_configuration", "info", { enabled: Boolean(settings?.recoveryEnabled), provider: settings?.recoveryProvider || "shopify", guestEnabled: Boolean(settings?.guestRecoveryEnabled), flowConfigured: Boolean(settings?.shopifyFlowEnabled), deliveryVerified: false });
      const connections = await client.adConnection.findMany({ where: { shop }, select: { provider: true, authMode: true, enabled: true, tokenExpiresAt: true, eraseRequestedAt: true } });
      for (const provider of ["meta", "google", "pinterest", "tiktok"]) {
        const row = connections.find(connection => connection.provider === provider);
        const expired = Boolean(row?.tokenExpiresAt && (!Number.isFinite(new Date(row.tokenExpiresAt).getTime()) || new Date(row.tokenExpiresAt) <= now));
        add(`${provider}_connection`, "info", { stored: Boolean(row), nativeSignIn: row?.authMode === `${provider}_oauth`, enabled: Boolean(row?.enabled), accessExpiryPassed: expired, erasurePending: Boolean(row?.eraseRequestedAt), providerVerified: false });
      }
    } catch { add("integration_configuration", "unknown", "Integration configuration could not be read."); }
  }
  const rollout = roadmapEnabledForShop(shop, environment);
  add("store_rollout", includeRoadmap && !rollout ? "blocked" : "info", rollout ? "Roadmap enabled for this exact store." : "Original wishlist, email and loyalty features need no roadmap allowlist.");
  add("worker_configuration", environment.APP_JOBS_DISABLED !== "true" ? "pass" : "blocked", "Worker delivers original-app emails, loyalty expiry and billing reconciliation regardless of roadmap. Process health and actual completion remain unverified.");
  add("installed_journeys", "unknown", "Requires Shopify login, enabled theme/account blocks, test customers and device/provider checks. This command cannot verify them.");
  return { shop, asOf: now.toISOString(), configurationReady: checks.every(check => !["blocked", "unknown"].includes(check.state) || check.name === "installed_journeys"), liveVerified: false, checks };
}

export async function main(args = process.argv.slice(2), environment = process.env) {
  if (args.length !== 2 || args[0] !== "--shop" || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(args[1])) {
    console.error("Usage: node scripts/check-release-readiness.mjs --shop STORE.myshopify.com"); return 2;
  }
  if (!environment.DATABASE_URL) { console.error("DATABASE_URL is not configured. Run inside the configured app environment; never paste credentials into reports."); return 2; }
  let client;
  try {
    const { PrismaClient } = await import("@prisma/client");
    client = new PrismaClient({ log: [], datasources: { db: { url: environment.DATABASE_URL } } });
    const entries = await readdir(new URL("../prisma/migrations/", import.meta.url), { withFileTypes: true });
    const migrations = entries.filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
    const report = await releaseReadiness({ client, shop: args[1], migrations, environment });
    console.log(JSON.stringify(report, null, 2));
    return report.configurationReady ? 0 : 1;
  } catch { console.error("Readiness inspection failed. Check server configuration privately; no raw database error is printed."); return 1; }
  finally { if (client) await client.$disconnect().catch(() => {}); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
