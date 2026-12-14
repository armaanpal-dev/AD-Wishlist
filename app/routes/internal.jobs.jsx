/* global process */
import db from "../db.server";
import { validJobAuthorization } from "../utils/job-auth.server";
import { runRecovery } from "../utils/recovery.server";
import { runReportSchedules } from "../utils/report-schedules.server";
import { applyRetention } from "../utils/retention.server";
import { runProductAlerts } from "../utils/product-alerts.server";
import { runAudienceSync } from "../utils/ad-sync.server";
import { runForecastJob } from "../utils/forecast-jobs.server";
import { runMetaCampaignStops } from "../utils/meta-campaign-stops.server";
import { roadmapEnabledForShop } from "../utils/launch-mode";
import { runMarketingEmails } from "../utils/marketing-emails.server";
import { runLoyaltyExpiry } from "../utils/loyalty-jobs.server";
export async function action({ request }) {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!validJobAuthorization(request.headers.get("Authorization"), process.env.RECOVERY_CRON_SECRET)) return new Response("Unauthorized", { status: 401 });
  let body; try { body = await request.json(); } catch { return new Response("Invalid JSON", { status: 400 }); }
  const { shop, task } = body || {};
  if (typeof shop !== "string" || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) || !["recovery", "reports", "retention", "alerts", "audiences", "forecasts", "campaign-stops", "marketing-emails", "loyalty-expiry"].includes(task)) return new Response("Invalid job", { status: 400 });
  // Marketing emails are an original-app feature: every installed store, no rollout flag.
  // Loyalty points expiry is also an original-app feature.
  if (task === "marketing-emails" || task === "loyalty-expiry") {
    if (!await db.session.findFirst({ where: { shop, isOnline: false }, select: { id: true } })) return new Response("Shop not installed", { status: 404 });
    return Response.json(task === "marketing-emails" ? await runMarketingEmails(shop) : await runLoyaltyExpiry(shop), { headers: { "Cache-Control": "private, no-store" } });
  }
  const enabled = roadmapEnabledForShop(shop, process.env);
  if (task === "campaign-stops") {
    const pending = await db.metaCampaignStop.findFirst({ where: { shop }, select: { id: true } });
    const existing = await db.adCampaignDraft.findFirst({ where: { shop, provider: "meta", status: { in: ["active", "controlling", "control_uncertain"] } }, select: { id: true } });
    if (!pending && (enabled || !existing)) return new Response("No stop-only cleanup", { status: 404 });
    return Response.json(await runMetaCampaignStops(shop), { headers: { "Cache-Control": "private, no-store" } });
  }
  if (!enabled && !(task === "audiences" && await db.adConnection.findFirst({ where: { shop, enabled: false, eraseRequestedAt: { not: null } }, select: { id: true } }))) return new Response("Roadmap not enabled for this shop", { status: 404 });
  if (!await db.session.findFirst({ where: { shop, isOnline: false }, select: { id: true } }) && !(task === "audiences" && await db.adConnection.findFirst({ where: { shop, enabled: false, eraseRequestedAt: { not: null } }, select: { id: true } }))) return new Response("Shop not installed", { status: 404 });
  const result = task === "forecasts" ? await runForecastJob(shop) : task === "recovery" ? await runRecovery(shop) : task === "audiences" ? await runAudienceSync(shop, new Date(), { cleanupOnly: !enabled }) : task === "alerts" ? await runProductAlerts(shop) : task === "reports" ? await runReportSchedules(shop) : await applyRetention(shop);
  return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
}
