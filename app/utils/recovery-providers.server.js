import { createHash } from "node:crypto";

// API destinations are fixed; provider credentials can never select an arbitrary host.
export function mailchimpConfigured(key, audience) {
  return typeof key === "string" && /^[a-f0-9]{32}-us\d{1,3}$/.test(key) && /^[a-f0-9]{1,32}$/.test(audience || "");
}
export function omnisendConfigured(key) { return typeof key === "string" && /^[A-Za-z0-9_-]{16,512}$/.test(key); }
const validEmail = email => typeof email === "string" && email.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email);
export async function sendRecoveryEvent(settings, provider, { email, properties, jobId, now = new Date() }, transport = fetch) {
  if (!validEmail(email) || !jobId || !["mailchimp", "omnisend"].includes(provider)) return "retry";
  const normalized = email.trim().toLowerCase();
  try {
    if (provider === "mailchimp") {
      if (!mailchimpConfigured(settings.mailchimpApiKey, settings.mailchimpAudienceId)) return "retry";
      const dc = settings.mailchimpApiKey.split("-").at(-1), hash = createHash("md5").update(normalized).digest("hex");
      const base = `https://${dc}.api.mailchimp.com/3.0/lists/${settings.mailchimpAudienceId}/members/${hash}`;
      const headers = { Authorization: `Bearer ${settings.mailchimpApiKey}`, "Content-Type": "application/json" };
      const response = await transport(base, { headers, redirect: "error", signal: AbortSignal.timeout(15000) });
      if (response.status === 404) return "skipped";
      if (!response.ok) return "retry";
      const member = await response.json();
      if (typeof member.email_address !== "string" || member.email_address.toLowerCase() !== normalized || typeof member.status !== "string") return "retry";
      if (member.status !== "subscribed") return "skipped";
      // Mailchimp custom event properties must all be strings. Never subscribe a contact.
      const resolved = typeof properties === "function" ? await properties() : properties;
      const strings = Object.fromEntries(Object.entries({ ...resolved, jobId }).map(([key, value]) => [key, String(value ?? "").slice(0, 2048)]));
      const sent = await transport(`${base}/events`, { method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(15000), body: JSON.stringify({ name: "wishlist_reminder", properties: strings, occurred_at: now.toISOString(), is_syncing: false }) });
      return sent.ok ? "accepted" : "retry";
    }
    if (!omnisendConfigured(settings.omnisendApiKey)) return "retry";
    const headers = { Authorization: `Omnisend-API-Key ${settings.omnisendApiKey}`, "Omnisend-Version": "2026-03-15", "Content-Type": "application/json" };
    const url = new URL("https://api.omnisend.com/api/contacts"); url.searchParams.set("email", normalized); url.searchParams.set("limit", "2");
    const response = await transport(url.href, { headers, redirect: "error", signal: AbortSignal.timeout(15000) });
    if (!response.ok) return "retry";
    const result = await response.json();
    if (!Array.isArray(result.data) || result.data.length > 1) return "retry";
    if (!result.data.length) return "skipped";
    const identifiers = result.data[0].identifiers;
    if (!Array.isArray(identifiers)) return "retry";
    const identifier = identifiers.find(row => row.type === "email" && typeof row.id === "string" && row.id.toLowerCase() === normalized);
    if (!identifier || typeof identifier.channels?.email?.status !== "string") return "retry";
    if (identifier.channels.email.status !== "subscribed") return "skipped";
    const resolved = typeof properties === "function" ? await properties() : properties;
    const sent = await transport("https://api.omnisend.com/api/events", { method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(15000), body: JSON.stringify({ eventName: "Wishlist Reminder", origin: "api", contact: { email: normalized }, properties: { ...resolved, jobId }, eventID: jobId, eventTime: now.toISOString() }) });
    return sent.ok ? "accepted" : "retry";
  } catch { return "retry"; } // No recipient, key or provider response is logged.
}
