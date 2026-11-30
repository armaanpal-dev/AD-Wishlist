import { createHash, randomBytes } from "node:crypto";
import db from "../db.server";
import { withWishlistLock } from "./wishlist-store.server";
import { canRole } from "./roles";
import { SEGMENTS } from "./segments";
import { roadmapForShop } from "./rollout.server";
import { credentialVaultReady, sealCredential, openCredential } from "./credential-vault.server";

import { adOAuthConfig, adAuthorizationUrl, OAUTH_AD_PROVIDERS, exchangeAdOAuthTokens, hasOAuthScopes, oauthProviderName, oauthTokenString as tokenString } from "./ad-oauth-providers.server";
export { GOOGLE_AUDIENCE_SCOPE, PINTEREST_AUDIENCE_SCOPES, OAUTH_AD_PROVIDERS, adOAuthConfig } from "./ad-oauth-providers.server";
const cookieName = provider => `__Host-wg_${provider}_ad_oauth`;
const hash = value => createHash("sha256").update(value).digest("hex");
export const oauthHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };

export const googleOAuthConfig = environment => adOAuthConfig("google", environment);
export const googleOAuthReady = () => adOAuthReady("google");
export const pinterestOAuthReady = () => adOAuthReady("pinterest");
export function adOAuthReady(provider) { return Boolean(adOAuthConfig(provider) && credentialVaultReady()); }
export function clearOAuthCookie(provider = "google") { return `${cookieName(provider)}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`; }

export function adOAuthConnectionInput(provider, params) {
  const values = { accountId: String(params.get("accountId") || "").trim(), audienceId: String(params.get("audienceId") || "").trim(), segment: String(params.get("segment") || "wishlist") };
  if (!OAUTH_AD_PROVIDERS.includes(provider) || !(provider === "google" ? /^\d{10}$/ : /^\d{1,32}$/).test(values.accountId) || !/^\d{1,32}$/.test(values.audienceId) || !SEGMENTS.includes(values.segment)) throw new Response(`Choose a valid ${oauthProviderName(provider)} advertising account, existing audience and segment.`, { status: 400 });
  if (provider === "meta") {
    const apiVersion = String(params.get("apiVersion") || adOAuthConfig("meta")?.apiVersion || "");
    if (!/^v\d{1,2}\.0$/.test(apiVersion)) throw new Response("Choose a supported Meta Graph API version.", { status: 400 });
    values.apiVersion = apiVersion;
  }
  return values;
}
export const googleConnectionInput = params => adOAuthConnectionInput("google", params);
export const pinterestConnectionInput = params => adOAuthConnectionInput("pinterest", params);

function sameConnection(row, attempt) {
  return (row?.id || null) === attempt.expectedConnectionId && (row ? hash(row.tokenEncrypted) : null) === attempt.expectedTokenHash &&
    (!row || row.accountId === attempt.accountId && row.audienceId === attempt.audienceId && (!attempt.apiVersion || row.apiVersion === attempt.apiVersion) && !row.eraseRequestedAt);
}

async function checkActor(client, shop, staffId) {
  if (!await client.session.findFirst({ where: { shop, isOnline: false }, select: { id: true } })) throw new Response("Shop not installed.", { status: 401 });
  const configured = await client.teamMember.count({ where: { shop, role: "owner" } });
  const member = configured && staffId ? await client.teamMember.findUnique({ where: { shop_staffId: { shop, staffId } } }) : null;
  if (configured && !canRole(member?.role || "unassigned", "security.manage")) throw new Response("Your app role no longer allows this connection.", { status: 403 });
  if (!roadmapForShop(shop)) throw new Response("Advertising is unavailable for this store.", { status: 404 });
}

// Called only after a fresh top-level Shopify admin authentication and role check.
export async function beginAdOAuth(provider, context, values, now = new Date()) {
  const config = adOAuthConfig(provider);
  const label = oauthProviderName(provider);
  if (!config || !credentialVaultReady()) throw new Response(`${label} connection is not configured by the app operator.`, { status: 503 });
  if (!canRole(context.access?.role || "legacy", "security.manage")) throw new Response("Only owners/admins can connect advertising accounts.", { status: 403 });
  const destination = adOAuthConnectionInput(provider, new URLSearchParams(values || {}));
  if (provider === "meta" && destination.apiVersion !== config.apiVersion) throw new Response("Use the Meta API version configured by the app operator.", { status: 409 });
  const shop = context.session.shop, staffId = context.access?.staffId || null;
  const state = randomBytes(32).toString("base64url"), browser = randomBytes(32).toString("base64url"), verifier = randomBytes(48).toString("base64url");
  await withWishlistLock(shop, async tx => {
    await checkActor(tx, shop, staffId);
    await tx.adOAuthAttempt.deleteMany({ where: { shop, expiresAt: { lte: now } } });
    if (await tx.adOAuthAttempt.count({ where: { shop } }) >= 5) throw new Response("Finish or wait for an existing connection attempt to expire.", { status: 429 });
    const existing = await tx.adConnection.findUnique({ where: { shop_provider: { shop, provider } } });
    if (existing && (existing.accountId !== destination.accountId || existing.audienceId !== destination.audienceId || provider === "meta" && existing.apiVersion !== destination.apiVersion || existing.eraseRequestedAt || existing.lockedUntil && new Date(existing.lockedUntil) > now)) throw new Response("Finish audience processing and keep the current destination when reconnecting. Delete an empty connection to choose another destination.", { status: 409 });
    await tx.adOAuthAttempt.create({ data: { stateHash: hash(state), shop, provider, staffId, browserHash: hash(browser), verifierEncrypted: sealCredential(verifier, shop, "ad_oauth_verifier"), ...destination, expectedConnectionId: existing?.id || null, expectedTokenHash: existing ? hash(existing.tokenEncrypted) : null, expiresAt: new Date(now.getTime() + 600000) } });
  });
  return { url: adAuthorizationUrl(config, state, createHash("sha256").update(verifier).digest("base64url")), cookie: `${cookieName(provider)}=${browser}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax` };
}

// State and browser nonce must match, expire in ten minutes, and be consumed once.
// Tokens, authorization codes and raw provider responses never enter UI/audit logs.
export async function finishAdOAuth(provider, request, now = new Date(), transport = fetch) {
  const COOKIE = cookieName(provider), label = oauthProviderName(provider);
  const params = new URL(request.url).searchParams, state = params.get("state") || "";
  const cookies = (request.headers.get("Cookie") || "").split(";").map(part => part.trim()).filter(part => part.startsWith(`${COOKIE}=`));
  const browser = cookies.length === 1 ? cookies[0].slice(COOKIE.length + 1) : "";
  if (params.getAll("state").length !== 1 || (params.getAll("code").length > 1 || params.getAll("auth_code").length > 1) || !/^[A-Za-z0-9_-]{43}$/.test(state) || !/^[A-Za-z0-9_-]{43}$/.test(browser)) throw new Response("This connection attempt is missing or expired. Start again from Advertising.", { status: 400 });
  const saved = await db.adOAuthAttempt.findUnique({ where: { stateHash: hash(state) } });
  if (!saved || saved.provider !== provider || saved.browserHash !== hash(browser) || new Date(saved.expiresAt) <= now) throw new Response("This connection attempt is missing or expired. Start again from Advertising.", { status: 400 });
  await withWishlistLock(saved.shop, async tx => {
    const consumed = await tx.adOAuthAttempt.deleteMany({ where: { stateHash: hash(state), browserHash: hash(browser), expiresAt: { gt: now } } });
    if (consumed.count !== 1) throw new Response("This connection attempt has already been used.", { status: 409 });
  });
  if (params.has("error")) throw new Response(`${label} connection was cancelled. No settings changed.`, { status: 400 });
  const code = params.get(provider === "tiktok" ? "auth_code" : "code");
  if (!tokenString(code)) throw new Response(`${label} did not return an authorization code.`, { status: 400 });
  const config = adOAuthConfig(provider);
  if (!config || !credentialVaultReady()) throw new Response(`${label} connection configuration is unavailable.`, { status: 503 });
  if (provider === "meta" && saved.apiVersion !== config.apiVersion) throw new Response("Meta API configuration changed. Start the connection again.", { status: 409 });
  // Check access before the exchange and again before committing its result.
  await checkActor(db, saved.shop, saved.staffId);
  const result = await exchangeAdOAuthTokens(config, { grant_type: "authorization_code", code, redirect_uri: config.redirectUri, ...(config.pkce ? { code_verifier: openCredential(saved.verifierEncrypted, saved.shop, "ad_oauth_verifier") } : {}) }, now, transport, saved);
  if ((provider !== "meta" && !tokenString(result.refresh_token)) || (["google", "pinterest"].includes(provider) && !hasOAuthScopes(config, result.scope)) || (["meta", "tiktok"].includes(provider) && !result.destinationVerified)) throw new Response(`${label} did not grant renewable audience access. Reconnect and allow the requested permission.`, { status: 400 });
  await withWishlistLock(saved.shop, async tx => {
    await checkActor(tx, saved.shop, saved.staffId);
    const existing = await tx.adConnection.findUnique({ where: { shop_provider: { shop: saved.shop, provider } } });
    if (!sameConnection(existing, saved) || existing?.lockedUntil && new Date(existing.lockedUntil) > now) throw new Response("The connection changed while authorizing. Start again from Advertising.", { status: 409 });
    const credentials = { ...(provider === "meta" ? { apiVersion: saved.apiVersion } : {}), authMode: `${provider}_oauth`, tokenEncrypted: sealCredential(result.access_token, saved.shop, "ad_token"), refreshTokenEncrypted: result.refresh_token ? sealCredential(result.refresh_token, saved.shop, "ad_refresh") : null, tokenExpiresAt: result.accessExpiresAt !== undefined ? result.accessExpiresAt : new Date(now.getTime() + result.expires_in * 1000), refreshLockedUntil: null, refreshTokenExpiresAt: result.refreshExpiresAt };
    await tx.adConnection.upsert({ where: { shop_provider: { shop: saved.shop, provider } }, create: { shop: saved.shop, provider, accountId: saved.accountId, audienceId: saved.audienceId, segment: saved.segment, enabled: false, ...credentials }, update: credentials });
    await tx.auditEntry.create({ data: { shop: saved.shop, actor: saved.staffId || "shop-admin", action: "advertising_oauth_connected", target: "advertising", details: { provider } } });
  });
  return new URL(`/app/advertising?${new URLSearchParams({ shop: saved.shop })}`, config.origin).href;
}

export async function adAccessToken(connection, now = new Date(), transport, client = db) {
  if (!connection.authMode || connection.authMode === "manual") return openCredential(connection.tokenEncrypted, connection.shop, "ad_token");
  const provider = connection.provider, config = adOAuthConfig(provider), label = oauthProviderName(provider);
  if (connection.authMode !== `${provider}_oauth` || provider !== "meta" && (!connection.tokenExpiresAt || !connection.refreshTokenEncrypted)) throw new Response("Reconnect this advertising account.", { status: 409 });
  if (!config) throw new Response(`${label} connection configuration is unavailable.`, { status: 503 });
  if (provider === "meta") {
    if (connection.apiVersion !== config.apiVersion || connection.tokenExpiresAt && (!Number.isFinite(new Date(connection.tokenExpiresAt).getTime()) || new Date(connection.tokenExpiresAt) <= now)) throw new Response("Meta access expired or its API version changed. Reconnect this account.", { status: 409 });
    return openCredential(connection.tokenEncrypted, connection.shop, "ad_token");
  }
  const refreshDeadline = connection.refreshTokenExpiresAt ? new Date(connection.refreshTokenExpiresAt).getTime() : null;
  if (["pinterest", "tiktok"].includes(provider) && refreshDeadline == null) throw new Response(`${label} renewal information is missing. Reconnect this account.`, { status: 409 });
  if (refreshDeadline != null && (!Number.isFinite(refreshDeadline) || refreshDeadline <= now.getTime())) throw new Response("Renewable access expired. Reconnect this advertising account.", { status: 409 });
  const renewContinuous = ["pinterest", "tiktok"].includes(provider) && refreshDeadline != null && refreshDeadline <= now.getTime() + 3 * 86400000;
  if (!renewContinuous && new Date(connection.tokenExpiresAt).getTime() > now.getTime() + (provider === "tiktok" ? 2 * 3600000 : 60000)) return openCredential(connection.tokenEncrypted, connection.shop, "ad_token");
  const where = { id: connection.id, shop: connection.shop, authMode: `${provider}_oauth`, tokenEncrypted: connection.tokenEncrypted, refreshTokenEncrypted: connection.refreshTokenEncrypted, eraseRequestedAt: connection.eraseRequestedAt || null };
  const lease = new Date(now.getTime() + 30000);
  const claimed = await client.adConnection.updateMany({ where: { ...where, OR: [{ refreshLockedUntil: null }, { refreshLockedUntil: { lte: now } }] }, data: { refreshLockedUntil: lease } });
  if (!claimed.count) throw new Response("Credential renewal is busy or the connection changed. Try again.", { status: 409 });
  try {
    const result = await exchangeAdOAuthTokens(config, { grant_type: "refresh_token", refresh_token: openCredential(connection.refreshTokenEncrypted, connection.shop, "ad_refresh"), ...(provider === "tiktok" ? { current_access_token: openCredential(connection.tokenEncrypted, connection.shop, "ad_token") } : {}) }, now, transport || fetch, connection);
    const updated = await client.adConnection.updateMany({ where: { ...where, refreshLockedUntil: lease }, data: { tokenEncrypted: sealCredential(result.access_token, connection.shop, "ad_token"), ...(result.refresh_token ? { refreshTokenEncrypted: sealCredential(result.refresh_token, connection.shop, "ad_refresh") } : {}), tokenExpiresAt: new Date(now.getTime() + result.expires_in * 1000), refreshLockedUntil: null, ...(result.refreshExpiresAt ? { refreshTokenExpiresAt: result.refreshExpiresAt } : {}) } });
    if (updated.count !== 1) throw new Response("The connection changed during credential renewal.", { status: 409 });
    return result.access_token;
  } finally { await client.adConnection.updateMany({ where: { ...where, refreshLockedUntil: lease }, data: { refreshLockedUntil: null } }); }
}


export const beginGoogleOAuth = (context, values, now) => beginAdOAuth("google", context, values, now);
export const beginPinterestOAuth = (context, values, now) => beginAdOAuth("pinterest", context, values, now);
export const finishGoogleOAuth = (request, now, transport) => finishAdOAuth("google", request, now, transport);
export const finishPinterestOAuth = (request, now, transport) => finishAdOAuth("pinterest", request, now, transport);

export const beginMetaOAuth = (context, values, now) => beginAdOAuth("meta", context, values, now);
export const beginTikTokOAuth = (context, values, now) => beginAdOAuth("tiktok", context, values, now);
export const finishMetaOAuth = (request, now, transport) => finishAdOAuth("meta", request, now, transport);
export const finishTikTokOAuth = (request, now, transport) => finishAdOAuth("tiktok", request, now, transport);
