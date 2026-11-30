import { createHash, createECDH } from "node:crypto";
import { Buffer } from "node:buffer";
import webpush from "web-push";
import { credentialVaultReady, sealCredential, openCredential } from "./credential-vault.server.js";
import { notificationCopy } from "./notification-copy.js";

export function pushKeys() {
  if (typeof process === "undefined") return null;
  const publicKey = process.env.WEB_PUSH_PUBLIC_KEY || "", privateKey = process.env.WEB_PUSH_PRIVATE_KEY || "";
  try {
    if (!credentialVaultReady() || !/^[A-Za-z0-9_-]{87}$/.test(publicKey) || !/^[A-Za-z0-9_-]{43}$/.test(privateKey)) return null;
    const curve = createECDH("prime256v1"); curve.setPrivateKey(Buffer.from(privateKey, "base64url"));
    return curve.getPublicKey().toString("base64url") === publicKey ? { publicKey, privateKey } : null;
  } catch { return null; }
}
export function validatePushSubscription(input) {
  if (!input || typeof input.endpoint !== "string" || input.endpoint.length > 2048) throw new Response("Invalid push subscription", { status: 400 });
  let endpoint; try { endpoint = new URL(input.endpoint); } catch { throw new Response("Invalid push endpoint", { status: 400 }); }
  // Push endpoints cause server-side HTTP requests. Never accept arbitrary hosts,
  // IP addresses, ports, embedded credentials or redirecting proxy destinations.
  const host = endpoint.hostname;
  const allowed = host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com" || host === "web.push.apple.com" || /^[a-z0-9-]+\.notify\.windows\.com$/.test(host);
  if (!allowed || endpoint.protocol !== "https:" || endpoint.port || endpoint.username || endpoint.password || endpoint.hash || endpoint.pathname === "/") throw new Response("Unsupported push endpoint", { status: 400 });
  const p256dh = input.keys?.p256dh, auth = input.keys?.auth;
  if (!/^[A-Za-z0-9_-]{87}$/.test(p256dh || "") || Buffer.from(p256dh, "base64url").length !== 65 || Buffer.from(p256dh, "base64url")[0] !== 4 || !/^[A-Za-z0-9_-]{22}$/.test(auth || "") || Buffer.from(auth, "base64url").length !== 16) throw new Response("Invalid push keys", { status: 400 });
  return { endpoint: endpoint.href, keys: { p256dh, auth } };
}
export function pushEndpointHash(endpoint) { return createHash("sha256").update(endpoint).digest("hex"); }
export function encryptPush(subscription, shop) { return sealCredential(JSON.stringify(subscription), shop, "push_subscription"); }
export function publicPushAvailable(settings) { return Boolean(settings?.recoveryEnabled && settings.recoveryProvider === "push" && pushKeys()); }
export async function deliverPush(db, shop, customerId, item, now = new Date(), send = (...args) => webpush.sendNotification(...args)) {
  const keys = pushKeys(); if (!keys) return "failed";
  const subscriptions = await db.pushSubscription.findMany({ where: { shop, customerId, expiresAt: { gt: now } }, orderBy: { createdAt: "asc" }, take: 3 });
  if (!subscriptions.length) return "skipped";
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) || !/^\d+$/.test(item.variantId || "")) return "failed";
  let accepted = 0, failed = 0;
  for (const row of subscriptions) {
    try {
      const subscription = validatePushSubscription(JSON.parse(openCredential(row.encrypted, shop, "push_subscription")));
      const payload = JSON.stringify({ title: notificationCopy(item.notificationKind), body: `${shop}: revisit your wishlist item.`, url: `/products/${encodeURIComponent(String(item.variantItem?.product_handle || "").slice(0, 80))}?variant=${item.variantId}`, tag: "wishlist-reminder" });
      await send(subscription, payload, { TTL: 3600, urgency: "normal", timeout: 15000, contentEncoding: "aes128gcm", vapidDetails: { subject: `https://${shop}`, ...keys } }); accepted++;
    } catch (error) {
      if ([404, 410].includes(error?.statusCode)) await db.pushSubscription.deleteMany({ where: { id: row.id, shop, customerId } });
      else failed++;
    }
  }
  return accepted ? "accepted" : failed ? "failed" : "skipped";
}
