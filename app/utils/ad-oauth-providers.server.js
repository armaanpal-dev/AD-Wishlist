import { env } from "node:process";
import { Buffer } from "node:buffer";
import { AD_PROVIDER_LABELS } from "./ad-providers.js";
import { exchangeMetaAdToken, exchangeTikTokAdToken } from "./ad-oauth-business.server.js";

export const GOOGLE_AUDIENCE_SCOPE = "https://www.googleapis.com/auth/datamanager";
export const PINTEREST_AUDIENCE_SCOPES = ["ads:read", "ads:write"];
export const OAUTH_AD_PROVIDERS = ["google", "pinterest", "meta", "tiktok"];
export const oauthProviderName = provider => Object.hasOwn(AD_PROVIDER_LABELS, provider) ? AD_PROVIDER_LABELS[provider] : "Advertising";
export const oauthTokenString = value => typeof value === "string" && value.length > 0 && value.length <= 4096 && !/[\r\n]/.test(value);

export function adOAuthConfig(provider, environment = env) {
  if (!OAUTH_AD_PROVIDERS.includes(provider)) return null;
  const prefix = `${provider.toUpperCase()}_ADS`;
  const clientId = environment[`${prefix}_CLIENT_ID`], clientSecret = environment[`${prefix}_CLIENT_SECRET`];
  if (!oauthTokenString(clientId) || !oauthTokenString(clientSecret)) return null;
  const apiVersion = environment.META_ADS_API_VERSION, configId = environment.META_ADS_CONFIG_ID;
  if (["meta", "tiktok"].includes(provider) && !/^\d{1,32}$/.test(clientId)) return null;
  if (provider === "meta" && (!/^v\d{1,2}\.0$/.test(apiVersion || "") || !/^\d{1,32}$/.test(configId || ""))) return null;
  try {
    const origin = new URL(environment.SHOPIFY_APP_URL);
    if (origin.protocol !== "https:" || origin.username || origin.password || origin.search || origin.hash || origin.pathname !== "/") return null;
    return { provider, clientId, clientSecret, origin: origin.origin, redirectUri: new URL(`/oauth/advertising/${provider}/callback`, origin).href,
      ...(provider === "meta" ? { apiVersion, configId } : {}),
      authorizationUrl: { google: "https://accounts.google.com/o/oauth2/v2/auth", pinterest: "https://www.pinterest.com/oauth/", meta: `https://www.facebook.com/${apiVersion}/dialog/oauth`, tiktok: "https://business-api.tiktok.com/portal/auth" }[provider],
      tokenUrl: { google: "https://oauth2.googleapis.com/token", pinterest: "https://api.pinterest.com/v5/oauth/token", meta: `https://graph.facebook.com/${apiVersion}/oauth/access_token`, tiktok: "https://business-api.tiktok.com/open_api/v2.0/oauth2/access_token/" }[provider],
      scopes: provider === "google" ? [GOOGLE_AUDIENCE_SCOPE] : provider === "pinterest" ? PINTEREST_AUDIENCE_SCOPES : provider === "meta" ? ["ads_management"] : [], pkce: provider === "google" };
  } catch { return null; }
}

export function adAuthorizationUrl(config, state, verifierChallenge) {
  const url = new URL(config.authorizationUrl);
  url.search = new URLSearchParams({ redirect_uri: config.redirectUri, state, ...(config.provider === "tiktok" ? { app_id: config.clientId } : { client_id: config.clientId, response_type: "code" }),
    ...(["google", "pinterest"].includes(config.provider) ? { scope: config.scopes.join(" ") } : {}),
    ...(config.provider === "meta" ? { config_id: config.configId, override_default_response_type: "true" } : {}),
    ...(config.pkce ? { access_type: "offline", prompt: "consent", code_challenge: verifierChallenge, code_challenge_method: "S256" } : {}) }).toString();
  return url.href;
}

export function hasOAuthScopes(config, scope) {
  return typeof scope === "string" && config.scopes.every(required => scope.split(/[\s,]+/).includes(required));
}

// Pinterest documents confidential-client Basic authentication. Google uses its
// web-client credentials in the form body. Provider endpoints never come from input.
export async function exchangeAdOAuthTokens(config, fields, now, transport, destination) {
  if (config.provider === "meta") return exchangeMetaAdToken(config, fields, now, transport, destination);
  if (config.provider === "tiktok") return exchangeTikTokAdToken(config, fields, now, transport, destination);
  try {
    const google = config.provider === "google";
    const headers = { "Content-Type": "application/x-www-form-urlencoded", ...(!google ? { Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}` } : {}) };
    const body = new URLSearchParams({ ...(google ? { client_id: config.clientId, client_secret: config.clientSecret } : {}), ...fields,
      ...(!google && fields.grant_type === "authorization_code" ? { continuous_refresh: "true" } : {}) });
    const response = await transport(config.tokenUrl, { method: "POST", headers, body, redirect: "error", signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (!oauthTokenString(result.access_token) || String(result.token_type).toLowerCase() !== "bearer" || !Number.isFinite(result.expires_in) || result.expires_in < 60 || result.expires_in > (google ? 86400 : 32 * 86400) || result.refresh_token != null && !oauthTokenString(result.refresh_token)) throw new Error();
    if (result.scope != null && !hasOAuthScopes(config, result.scope)) throw new Error();
    // Continuous Pinterest refresh returns both a new grant and its lifetime.
    if (!google && (!oauthTokenString(result.refresh_token) || !hasOAuthScopes(config, result.scope))) throw new Error();
    let refreshExpiresAt = null;
    if (result.refresh_token_expires_in != null) {
      if (!Number.isFinite(result.refresh_token_expires_in) || result.refresh_token_expires_in < 60 || result.refresh_token_expires_in > 366 * 86400) throw new Error();
      refreshExpiresAt = new Date(now.getTime() + result.refresh_token_expires_in * 1000);
    }
    if (result.refresh_token_expires_at != null) {
      const absolute = result.refresh_token_expires_at * 1000;
      if (typeof result.refresh_token_expires_at !== "number" || !Number.isFinite(absolute) || absolute <= now.getTime() || absolute > now.getTime() + 366 * 86400000) throw new Error();
      refreshExpiresAt = new Date(Math.min(absolute, refreshExpiresAt?.getTime() ?? absolute));
    }
    if (!google && !refreshExpiresAt) throw new Error();
    return { ...result, refreshExpiresAt };
  } catch { throw new Response(`${oauthProviderName(config.provider)} authorization failed or expired. Reconnect and try again.`, { status: 502 }); }
}
