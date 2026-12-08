import db from "../db.server";
import { env } from "node:process";
import { unauthenticated } from "../shopify.server";
import { hasIntegrationAccess } from "./planLimit.server";
import { triggerShopifyFlowEvent } from "./flow.server";

export function validateReportSchedule(form, now = new Date()) {
  const report = String(form.get("report") || ""), format = String(form.get("format") || ""), days = Number(form.get("days")), intervalDays = Number(form.get("intervalDays"));
  if (!["products", "customers", "inventory", "options", "collections", "campaigns", "cohorts"].includes(report) || !["csv", "xlsx"].includes(format) || ![7, 30, 90, 365].includes(days) || ![1, 7, 30].includes(intervalDays)) throw new Response("Invalid report configuration.", { status: 400 });
  const raw = String(form.get("nextRunAt") || "");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) throw new Response("Choose a first run time in UTC.", { status: 400 });
  const nextRunAt = new Date(raw + ":00Z");
  if (!Number.isFinite(nextRunAt.getTime()) || nextRunAt.toISOString().slice(0, 16) !== raw || nextRunAt < now || nextRunAt.getTime() > now.getTime() + 366 * 86400000) throw new Response("First run must be within the next year.", { status: 400 });
  return { report, format, days, intervalDays, nextRunAt, enabled: form.get("enabled") === "on" };
}

export async function runReportSchedules(shop, now = new Date()) {
  const settings = await db.settings.findUnique({ where: { shop } });
  if (!settings?.shopifyFlowEnabled || !(await hasIntegrationAccess(shop))) return { disabled: true, accepted: 0, failed: 0 };
  await db.reportSchedule.updateMany({ where: { shop, enabled: true, attempts: { gte: 5 }, lockedUntil: { lte: now } }, data: { enabled: false, lockedUntil: null, lastStatus: "failed" } });
  if (!env.SHOPIFY_APP_URL) throw new Error("SHOPIFY_APP_URL must be set to build scheduled report links.");
  const base = new URL(env.SHOPIFY_APP_URL);
  const eligible = { shop, enabled: true, nextRunAt: { lte: now }, attempts: { lt: 5 }, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] };
  const schedules = await db.reportSchedule.findMany({ where: eligible, orderBy: { nextRunAt: "asc" }, take: 20 });
  const { admin } = await unauthenticated.admin(shop); const result = { accepted: 0, failed: 0 };
  for (const schedule of schedules) {
    const claim = await db.reportSchedule.updateMany({ where: { ...eligible, id: schedule.id }, data: { lockedUntil: new Date(now.getTime() + 300000), attempts: { increment: 1 } } });
    if (!claim.count) continue;
    const interval = schedule.intervalDays * 86400000;
    const slot = new Date(schedule.nextRunAt.getTime() + Math.floor((now - schedule.nextRunAt) / interval) * interval);
    const route = schedule.report === "collections" ? "/app/collection-reports" : schedule.report === "campaigns" ? "/app/campaigns" : "/app/reports";
    // Email links open the protected report page. Its authenticated controls fetch
    // attachments from resource routes; a page GET with download= renders invalid UI.
    const link = new URL(route, base); link.search = new URLSearchParams({ shop, days: String(schedule.days), report: schedule.report, format: schedule.format, asOf: slot.toISOString() }).toString();
    try {
      const accepted = await triggerShopifyFlowEvent(admin, "wishlist-report-ready", { reportType: schedule.report, format: schedule.format, periodDays: String(schedule.days), asOf: slot.toISOString(), reportUrl: link.href, jobId: `${schedule.id}:${slot.toISOString()}` });
      if (!accepted) throw new Error("Report dispatch rejected");
      await db.reportSchedule.update({ where: { id: schedule.id }, data: { nextRunAt: new Date(slot.getTime() + interval), lockedUntil: null, attempts: 0, lastRunAt: now, lastStatus: "accepted" } }); result.accepted++;
    } catch {
      await db.reportSchedule.update({ where: { id: schedule.id }, data: { lockedUntil: new Date(now.getTime() + 900000), lastStatus: "failed", ...(schedule.attempts + 1 >= 5 ? { enabled: false } : {}) } }); result.failed++;
    }
  }
  return result;
}
