import db from "../db.server";
import { env } from "node:process";
import { unauthenticated } from "../shopify.server";
import { syncShopPlan } from "../utils/app-pricing.server";
import { validJobAuthorization } from "../utils/job-auth.server";

export async function action({ request }) {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!validJobAuthorization(request.headers.get("Authorization"), env.RECOVERY_CRON_SECRET)) return new Response("Unauthorized", { status: 401 });
  let shop;
  try { shop = (await request.json()).shop; } catch { return new Response("Invalid JSON", { status: 400 }); }
  if (typeof shop !== "string" || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)) return new Response("Invalid shop", { status: 400 });
  if (!await db.session.findFirst({ where: { shop, isOnline: false }, select: { id: true } })) return new Response("Shop not installed", { status: 404 });
  try {
    const { admin } = await unauthenticated.admin(shop);
    await syncShopPlan({ admin, shop });
    return Response.json({ verified: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    // Keep the saved plan on an unknown answer. Never expose provider responses or keys.
    return new Response("Subscription verification unavailable", { status: 503 });
  }
}
