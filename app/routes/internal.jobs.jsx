/* global process */
import db from "../db.server";
import { validJobAuthorization } from "../utils/job-auth.server";
import { runRecovery } from "../utils/recovery.server";
import { runReportSchedules } from "../utils/report-schedules.server";
import { applyRetention } from "../utils/retention.server";
export async function action({ request }) {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!validJobAuthorization(request.headers.get("Authorization"), process.env.RECOVERY_CRON_SECRET)) return new Response("Unauthorized", { status: 401 });
  let body; try { body = await request.json(); } catch { return new Response("Invalid JSON", { status: 400 }); }
  const { shop, task } = body || {};
  if (typeof shop !== "string" || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) || !["recovery", "reports", "retention"].includes(task)) return new Response("Invalid job", { status: 400 });
  if (!await db.session.findFirst({ where: { shop, isOnline: false }, select: { id: true } })) return new Response("Shop not installed", { status: 404 });
  const result = task === "recovery" ? await runRecovery(shop) : task === "reports" ? await runReportSchedules(shop) : await applyRetention(shop);
  return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
}
