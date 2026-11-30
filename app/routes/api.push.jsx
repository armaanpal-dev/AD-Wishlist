import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import { hasIntegrationAccess } from "../utils/planLimit.server";
import { validatePushSubscription, pushEndpointHash, encryptPush, publicPushAvailable, pushKeys } from "../utils/push.server";

export async function loader({ request }) {
  const { shop, customerId } = await authenticateStorefront(request);
  if (!customerId) return data({ enabled: false }, { headers: privateHeaders });
  const settings = await db.settings.findUnique({ where: { shop } });
  const enabled = publicPushAvailable(settings) && await hasIntegrationAccess(shop);
  return data({ enabled, publicKey: enabled ? pushKeys().publicKey : null }, { headers: privateHeaders });
}
export async function action({ request }) {
  const { shop, customerId } = await authenticateStorefront(request);
  if (!customerId) return data({ error: "Sign in to manage browser reminders." }, { status: 401, headers: privateHeaders });
  if (request.method !== "POST") throw new Response("Method not allowed", { status: 405 });
  const raw = await request.text(); if (raw.length > 6000) throw new Response("Request too large", { status: 413 });
  let input; try { input = JSON.parse(raw); } catch { throw new Response("Invalid JSON", { status: 400 }); }
  if (input?.intent === "remove") {
    // All current owner's devices: withdrawal must work even if the subscription
    // object was lost locally or the merchant has since disabled push.
    await db.pushSubscription.deleteMany({ where: { shop, customerId } });
    return data({ success: true }, { headers: privateHeaders });
  }
  if (input?.intent !== "subscribe" || input.consent !== true) throw new Response("Explicit browser reminder consent is required", { status: 400 });
  const subscription = validatePushSubscription(input.subscription), hash = pushEndpointHash(subscription.endpoint);
  if (!(await hasIntegrationAccess(shop))) throw new Response("Browser reminders unavailable", { status: 403 });
  await withWishlistLock(shop, async tx => {
    const settings = await tx.settings.findUnique({ where: { shop } });
    if (!publicPushAvailable(settings)) throw new Response("Browser reminders are disabled", { status: 403 });
    const existing = await tx.pushSubscription.findUnique({ where: { shop_endpointHash: { shop, endpointHash: hash } } });
    if (existing && existing.customerId !== customerId) throw new Response("This browser belongs to another account; disable its reminders first", { status: 409 });
    await tx.pushSubscription.deleteMany({ where: { shop, customerId, expiresAt: { lte: new Date() } } });
    if (!existing && await tx.pushSubscription.count({ where: { shop, customerId } }) >= 3) throw new Response("Disable browser reminders on your devices before adding another", { status: 409 });
    const values = { encrypted: encryptPush(subscription, shop), consentAt: new Date(), expiresAt: new Date(Date.now() + 90 * 86400000) };
    await tx.pushSubscription.upsert({ where: { shop_endpointHash: { shop, endpointHash: hash } }, create: { shop, customerId, endpointHash: hash, ...values }, update: values });
  });
  return data({ success: true }, { headers: privateHeaders });
}
