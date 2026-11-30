import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import { AD_PROVIDERS } from "../utils/ad-providers.server";
export async function loader({ request }) {
  const { shop, customerId } = await authenticateStorefront(request);
  if (!customerId) return data({ providers: [] }, { headers: privateHeaders });
  const [connections, consent] = await Promise.all([db.adConnection.findMany({ where: { shop, enabled: true }, select: { provider: true }, take: 4 }), db.adConsent.findUnique({ where: { shop_customerId: { shop, customerId } }, select: { granted: true, expiresAt: true } })]);
  return data({ providers: connections.map(row => row.provider), granted: Boolean(consent?.granted && new Date(consent.expiresAt) > new Date()) }, { headers: privateHeaders });
}
export async function action({ request }) {
  const { shop, customerId } = await authenticateStorefront(request);
  if (!customerId) return data({ error: "Sign in to manage advertising preferences" }, { status: 401, headers: privateHeaders });
  if (request.method !== "POST") throw new Response("Method not allowed", { status: 405 });
  const raw = await request.text(); if (raw.length > 3000) throw new Response("Request too large", { status: 413 });
  let body; try { body = JSON.parse(raw); } catch { throw new Response("Invalid JSON", { status: 400 }); }
  if (!["grant", "withdraw"].includes(body?.intent)) throw new Response("Invalid preference", { status: 400 });
  const granted = body.intent === "grant";
  if (granted && (body.marketingAllowed !== true || body.saleOfDataAllowed !== true || !Array.isArray(body.providers) || !body.providers.length || body.providers.length > 4 || body.providers.some(provider => !AD_PROVIDERS.includes(provider)))) throw new Response("Explicit permission for advertising data and personalization is required", { status: 400 });
  await withWishlistLock(shop, async tx => {
    const connections = granted ? await tx.adConnection.findMany({ where: { shop, enabled: true, provider: { in: body.providers } }, select: { provider: true }, take: 4 }) : [];
    const providers = [...new Set(connections.map(row => row.provider))];
    if (granted && providers.length !== new Set(body.providers).size) throw new Response("Advertising destinations changed; review your preferences again", { status: 409 });
    const values = { granted, providers, version: "2026-10-v1", expiresAt: new Date(Date.now() + (granted ? 90 : 0) * 86400000) };
    const consent = await tx.adConsent.upsert({ where: { shop_customerId: { shop, customerId } }, create: { shop, customerId, ...values }, update: values });
    if (!granted) await tx.adMembership.updateMany({ where: { consentId: consent.id, connection: { shop } }, data: { desired: false, status: "pending_remove", nextAttemptAt: new Date() } });
  });
  return data({ success: true, granted }, { headers: privateHeaders });
}
