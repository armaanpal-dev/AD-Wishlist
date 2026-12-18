import { PrismaClient } from "@prisma/client";
import { setTimeout as delay } from "node:timers/promises";
import { roadmapShops } from "../app/utils/launch-mode.js";
const db = new PrismaClient();
const base = process.env.INTERNAL_APP_URL;
const secret = process.env.RECOVERY_CRON_SECRET;
if (!base || !secret || secret.length < 32) throw new Error("Internal scheduler configuration is missing.");
let stopped = false, offset = 0;
const shutdown = new AbortController();
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { stopped = true; shutdown.abort(); });
while (!stopped) {
  try {
    const ready = await fetch(new URL("/auth/login", base), { signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(5000)]), redirect: "error" });
    await ready.body?.cancel();
    if (ready.ok) {
      await db.adOAuthAttempt.deleteMany({ where: { expiresAt: { lte: new Date() } } });
      await db.forecastJob.deleteMany({ where: { requestedAt: { lt: new Date(Date.now() - 7 * 86400000) } } });
      const enabledShops = { in: roadmapShops(process.env) };
      const [recovery, reports, retention, alerts, audiences, forecasts, campaignStops, rollbackCampaigns, marketing, loyalty, rewards, billing] = await Promise.all([
        db.settings.findMany({ where: { shop: enabledShops, recoveryEnabled: true }, select: { shop: true } }),
        db.reportSchedule.findMany({ where: { shop: enabledShops, enabled: true }, distinct: ["shop"], select: { shop: true } }),
        db.dataPolicy.findMany({ where: { shop: enabledShops, enabled: true }, select: { shop: true } }),
        db.productAlertJob.findMany({ where: { shop: enabledShops, status: { in: ["pending", "sending"] } }, distinct: ["shop"], select: { shop: true } }),
        db.adConnection.findMany({ where: { OR: [{ eraseRequestedAt: { not: null } }, { shop: enabledShops, enabled: true, lastRunAt: null }, { shop: enabledShops, enabled: true, lastRunAt: { lte: new Date(Date.now() - 3600000) } }, { shop: enabledShops, members: { some: { desired: false, nextAttemptAt: { lte: new Date() } } } }] }, distinct: ["shop"], select: { shop: true } }),
        db.forecastJob.findMany({ where: { shop: enabledShops, status: { in: ["queued", "running"] }, nextAttemptAt: { lte: new Date() } }, select: { shop: true } }),
        db.metaCampaignStop.findMany({ where: { nextAttemptAt: { lte: new Date() } }, distinct: ["shop"], select: { shop: true } }),
        db.adCampaignDraft.findMany({ where: { shop: { notIn: enabledShops.in }, provider: "meta", status: { in: ["active", "controlling", "control_uncertain"] } }, distinct: ["shop"], select: { shop: true } }),
        // Marketing emails belong to the original app, so every store with an active email runs.
        db.emailAutomation.findMany({ where: { active: true }, distinct: ["shop"], select: { shop: true } }),
        // Loyalty points expiry: once a day for every store with the program on and an expiry set.
        db.loyaltyProgram.findMany({ where: { enabled: true, pointsExpiryMonths: { gt: 0 }, OR: [{ lastExpiryRunAt: null }, { lastExpiryRunAt: { lte: new Date(Date.now() - 86400000) } }] }, select: { shop: true } }),
        // Rewards left half-made because the app stopped while Shopify was creating the code.
        db.loyaltyReward.findMany({ where: { status: "pending", createdAt: { lte: new Date(Date.now() - 600000), gte: new Date(Date.now() - 7 * 86400000) } }, distinct: ["shop"], select: { shop: true } }),
        // Effective plan changes don't necessarily send a webhook. Reconcile every
        // installed store, including Free, without enabling any roadmap features.
        db.plan.findMany({ where: { planName: { not: "Custom Free" }, updatedAt: { lte: new Date(Date.now() - 600000) }, shop: { in: (await db.session.findMany({ where: { isOnline: false }, distinct: ["shop"], select: { shop: true } })).map(row => row.shop) } }, select: { shop: true } }),
      ]);
      const tasks = [...[...new Set([...campaignStops, ...rollbackCampaigns].map(row => row.shop))].map(shop => ({ shop, task: "campaign-stops" })), ...forecasts.map(row => ({ shop: row.shop, task: "forecasts" })), ...recovery.map(row => ({ shop: row.shop, task: "recovery" })), ...alerts.map(row => ({ shop: row.shop, task: "alerts" })), ...audiences.map(row => ({ shop: row.shop, task: "audiences" })), ...reports.map(row => ({ shop: row.shop, task: "reports" })), ...retention.map(row => ({ shop: row.shop, task: "retention" })), ...marketing.map(row => ({ shop: row.shop, task: "marketing-emails" })), ...[...new Set([...loyalty, ...rewards].map(row => row.shop))].map(shop => ({ shop, task: "loyalty-expiry" }))];
      tasks.push(...billing.map(row => ({ shop: row.shop, task: "billing" })));
      const batch = Array.from({ length: Math.min(20, tasks.length) }, (_, i) => tasks[(offset + i) % tasks.length]);
      offset = tasks.length ? (offset + batch.length) % tasks.length : 0;
      for (const task of batch) {
        if (stopped) break;
        // One store's slow or dropped job must never keep the other stores' jobs from running.
        try {
          const response = await fetch(new URL(task.task === "billing" ? "/internal/billing" : "/internal/jobs", base), { method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" }, body: JSON.stringify(task), signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(120000)]), redirect: "error" });
          await response.arrayBuffer();
          if (!response.ok) console.warn(`Scheduled ${task.task} job returned HTTP ${response.status}.`);
        } catch { if (!stopped) console.warn(`Scheduled ${task.task} job did not finish; it will retry.`); }
      }
    }
  } catch { if (!stopped) console.warn("Scheduled job cycle failed; it will retry."); }
  if (!stopped) await delay(30000, undefined, { signal: shutdown.signal }).catch(() => {});
}
await db.$disconnect();
