import { Buffer } from "node:buffer";
import { openCredential } from "./credential-vault.server.js";
import { notificationCopy } from "./notification-copy.js";

export const validSmsPhone = value => typeof value === "string" && /^\+[1-9]\d{7,14}$/.test(value);
export const validTwilioAccount = value => typeof value === "string" && /^AC[a-fA-F0-9]{32}$/.test(value);
export const validTwilioToken = value => typeof value === "string" && /^[a-fA-F0-9]{32}$/.test(value);
export function smsConfigured(settings) { return validTwilioAccount(settings?.twilioAccountSid) && validSmsPhone(settings?.twilioFrom) && Boolean(settings?.twilioTokenEncrypted); }
export function recoverySms(shop, item) {
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) || !/^\d+$/.test(item?.variantId || "")) throw new Error("Invalid SMS product");
  // Fixed ASCII content avoids injected product titles and keeps the body bounded.
  return `${shop}: ${notificationCopy(item.notificationKind)}. https://${shop}/products/${encodeURIComponent(String(item.variantItem?.product_handle || "").slice(0, 80))}?variant=${item.variantId} Reply STOP to unsubscribe.`;
}
// Never retry automatically: a timeout or server failure can follow an accepted,
// billable send. The caller records an attempt before crossing this boundary.
export async function sendRecoverySms(settings, shop, phone, body, transport = fetch) {
  if (!smsConfigured(settings) || !validSmsPhone(phone) || typeof body !== "string" || !body || body.length > 700) return "failed";
  try {
    const token = openCredential(settings.twilioTokenEncrypted, shop, "twilio");
    if (!validTwilioToken(token)) return "failed";
    const response = await transport(`https://api.twilio.com/2010-04-01/Accounts/${settings.twilioAccountSid}/Messages.json`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Basic ${Buffer.from(`${settings.twilioAccountSid}:${token}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: phone, From: settings.twilioFrom, Body: body }).toString(),
    });
    const result = await response.json();
    if (Number(result.code) === 21610) return "skipped";
    return response.ok && /^SM[a-fA-F0-9]{32}$/.test(result.sid || "") && ["accepted", "queued", "sending", "sent", "delivered"].includes(result.status) ? "accepted" : "failed";
  } catch { return "failed"; }
}
