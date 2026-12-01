// Fail closed before operator activation; this script never changes any setting.
import { readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { releaseReadiness } from "./check-release-readiness.mjs";
export const verificationShop = "collection-filter-pro.myshopify.com";

export async function checkVerificationActivation(client, migrations, environment = process.env) {
  const report = await releaseReadiness({ client, shop: verificationShop, migrations, environment });
  const required = ["database_migrations", "saved_installation", "forecast_order_scope"];
  if (required.some(name => report.checks.find(check => check.name === name)?.state !== "pass") || report.checks.some(check => check.name === "integration_configuration" && check.state === "unknown")) throw new Error("Installation/database inspection must pass before activation.");
  const settings = await client.settings.findUnique({ where: { shop: verificationShop }, select: { recoveryEnabled: true, guestRecoveryEnabled: true } });
  const policy = await client.dataPolicy.findUnique({ where: { shop: verificationShop }, select: { enabled: true } });
  const [reports, audiences, stops, campaigns] = await Promise.all([
    client.reportSchedule.count({ where: { shop: verificationShop, enabled: true } }),
    client.adConnection.count({ where: { shop: verificationShop, OR: [{ enabled: true }, { eraseRequestedAt: { not: null } }] } }),
    client.metaCampaignStop.count({ where: { shop: verificationShop } }),
    client.adCampaignDraft.count({ where: { shop: verificationShop, status: { in: ["active", "controlling", "control_uncertain", "publishing", "uncertain"] } } }),
  ]);
  if (settings?.recoveryEnabled || settings?.guestRecoveryEnabled || policy?.enabled || reports || audiences || stops || campaigns) throw new Error("An enabled automation or unresolved campaign requires operator review before this verification activation.");
  return { shop: verificationShop, safeForVerification: true, messagingEnabled: false, advertisingEnabled: false };
}

export async function main() {
  let client;
  try {
    const { PrismaClient } = await import("@prisma/client");
    client = new PrismaClient({ log: [] });
    const entries = await readdir(new URL("../prisma/migrations/", import.meta.url), { withFileTypes: true });
    const migrations = entries.filter(entry => entry.isDirectory()).map(entry => entry.name);
    console.log(JSON.stringify(await checkVerificationActivation(client, migrations)));
    return 0;
  } catch { console.error("Verification activation preflight failed. Inspect installation, database and enabled automations privately; no settings were changed."); return 1; }
  finally { if (client) await client.$disconnect().catch(() => {}); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
