import { openCredential, sealCredential } from "./credential-vault.server.js";
import { validEmail } from "./email.server.js";

// Every store sends its wishlist emails through its own Brevo account. Settings.brevoApiKey
// holds that account's key, encrypted for the store ("v1.…"). Keys saved before 2026-12-16
// are plain text and keep working until the merchant saves a new one.
export function brevoKey(settings, shop = settings?.shop) {
  const saved = settings?.brevoApiKey;
  if (typeof saved !== "string" || !saved) return "";
  if (!saved.startsWith("v1.")) return saved;
  try { return openCredential(saved, shop, "brevo"); } catch { return ""; }
}
export const sealBrevoKey = (key, shop) => sealCredential(key, shop, "brevo");

// Reasons Brevo turns the whole account away. They are the merchant's to fix, so emails wait for it.
export const BREVO_PROBLEMS = {
  key_refused: "Brevo doesn’t recognize the saved API key. It may have been deleted. Create a new key in Brevo and connect it here.",
  ip_blocked: "Brevo blocked AD Wishlist because your account only accepts known IP addresses. In Brevo, open your name > Security > Authorized IPs and turn off blocking of unknown IP addresses.",
  no_credits: "Your Brevo account has no email credits left. Wait for Brevo to renew them, or upgrade your Brevo plan.",
  account_refused: "Brevo isn’t letting this account send emails yet. Sign in to Brevo to see what it needs, or contact Brevo support.",
};
export const ACCOUNT_PROBLEMS = Object.keys(BREVO_PROBLEMS);

export function brevoProblem(status, reply) {
  if (status === 401) return /\bip\b/i.test(String(reply?.message || "")) ? "ip_blocked" : "key_refused";
  if (status === 402 || reply?.code === "not_enough_credits") return "no_credits";
  return status === 403 ? "account_refused" : null;
}

// The account's verified sender addresses. This is also how a key is checked.
export async function listBrevoSenders(apiKey, transport = fetch) {
  try {
    const response = await transport("https://api.brevo.com/v3/senders", { headers: { "api-key": apiKey, accept: "application/json" }, signal: AbortSignal.timeout(10000) });
    // Never log provider response bodies or credentials.
    let reply = null;
    try { reply = await response.json(); } catch { /* No readable body. */ }
    if (!response.ok) return { senders: [], problem: brevoProblem(response.status, reply) || "unreachable" };
    return { problem: null, senders: (Array.isArray(reply?.senders) ? reply.senders : []).filter(sender => sender?.active && validEmail(sender.email)).slice(0, 100)
      .map(sender => ({ email: sender.email, name: String(sender.name || "").slice(0, 70) })) };
  } catch { return { senders: [], problem: "unreachable" }; }
}
