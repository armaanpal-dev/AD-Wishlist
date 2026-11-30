/* global process */
import { validJobAuthorization } from "../utils/job-auth.server";
import db from "../db.server";
import { runRecovery } from "../utils/recovery.server";
import { roadmapEnabledForShop } from "../utils/launch-mode";

export async function action({ request }) {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const secret = process.env.RECOVERY_CRON_SECRET;
  const authorization = request.headers.get("Authorization") || "";
  if (!validJobAuthorization(authorization, secret)) return new Response("Unauthorized", { status: 401 });
  let shop;
  try { ({ shop } = await request.json()); } catch { return new Response("JSON required", { status: 400 }); }
  if (typeof shop !== "string" || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)) return new Response("Invalid shop", { status: 400 });
  if (!roadmapEnabledForShop(shop, process.env)) return new Response("Roadmap not enabled for this shop", { status: 404 });
  if (!await db.session.findFirst({ where: { shop, isOnline: false }, select: { id: true } })) return new Response("Shop not installed", { status: 404 });
  return Response.json(await runRecovery(shop), { headers: { "Cache-Control": "private, no-store" } });
}
