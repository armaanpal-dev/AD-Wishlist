import { existsSync } from "node:fs";
import { env, loadEnvFile } from "node:process";
import { brevoKey } from "./brevo-account.server.js";

// Ignored local configuration is optional and excluded from the Docker context.
if (existsSync(".env.brevo.local")) loadEnvFile(".env.brevo.local");

export function resolveEmailSettings(settings, shop, environment = env) {
  const result = { ...settings };
  if (result.brevoApiKey) result.brevoApiKey = brevoKey(settings, shop);
  // A shared server's environment key must never apply to other merchants.
  if (environment.BREVO_SHOP !== shop) return result;
  result.brevoApiKey ||= environment.BREVO_API_KEY;
  result.emailSender ||= environment.BREVO_SENDER_EMAIL;
  result.emailSenderName = settings?.emailSender ? (result.emailSenderName || "AD Wishlist") : environment.BREVO_SENDER_NAME || result.emailSenderName || "AD Wishlist";
  return result;
}
