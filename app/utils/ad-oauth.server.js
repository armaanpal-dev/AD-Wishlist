import { env } from "node:process";
import { createHash, randomBytes } from "node:crypto";
import db from "../db.server";
import { withWishlistLock } from "./wishlist-store.server";
import { canRole } from "./roles";
import { SEGMENTS } from "./segments";
import { roadmapForShop } from "./rollout.server";
import { credentialVaultReady, sealCredential, openCredential } from "./credential-vault.server";

export const GOOGLE_AUDIENCE_SCOPE = "https://www.googleapis.com/auth/datamanager";
const COOKIE = "__Host-wg_google_ad_oauth";
const CALLBACK = "/oauth/advertising/google/callback";
const hash = value => createHash("sha256").update(value).digest("hex");
const tokenString = value => typeof value === "string" && value.length > 0 && value.length <= 4096 && !/[\r\n]/.test(value);
export const oauthHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };

export function googleOAuthConfig(environment = env) {
  const clientId = environment.GOOGLE_ADS_CLIENT_ID, clientSecret = environment.GOOGLE_ADS_CLIENT_SECRET;
  if (!tokenString(clientId) || !tokenString(clientSecret)) return null;
  try {
    const origin = new URL(environment.SHOPIFY_APP_URL);
    if (origin.protocol !== "https:" || origin.username || origin.password || origin.search || origin.hash || origin.pathname !== "/") return null;
    return { clientId, clientSecret, origin: origin.origin, redirectUri: new URL(CALLBACK, origin).href };
  } catch { return null; }
}

export function googleOAuthReady() { return Boolean(googleOAuthConfig() && credentialVaultReady()); }
export function clearOAuthCookie() { return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`; }

export function googleConnectionInput(params) {
  const values = { accountId: String(params.get("accountId") || "").trim(), audienceId: String(params.get("audienceId") || "").trim(), segment: String(params.get("segment") || "wishlist") };
  if (!/^\d{10}$/.test(values.accountId) || !/^\d{1,32}$/.test(values.audienceId) || !SEGMENTS.includes(values.segment)) throw new Response("Choose a valid Google Ads account, existing audience and segment.", { status: 400 });
  return values;
}

function sameConnection(row, attempt) {
  return (row?.id || null) === attempt.expectedConnectionId && (row ? hash(row.tokenEncrypted) : null) === attempt.expectedTokenHash &&
    (!row || row.accountId === attempt.accountId && row.audienceId === attempt.audienceId && !row.eraseRequestedAt);
}

async function checkActor(client, shop, staffId) {
  if (!await client.session.findFirst({ where: { shop, isOnline: false }, select: { id: true } })) throw new Response("Shop not installed.", { status: 401 });
  const configured = await client.teamMember.count({ where: { shop, role: "owner" } });
  const member = configured && staffId ? await client.teamMember.findUnique({ where: { shop_staffId: { shop, staffId } } }) : null;
  if (configured && !canRole(member?.role || "unassigned", "security.manage")) throw new Response("Your app role no longer allows this connection.", { status: 403 });
  if (!roadmapForShop(shop)) throw new Response("Advertising is unavailable for this store.", { status: 404 });
}

// Called only after a fresh top-level Shopify admin authentication and role check.
export async function beginGoogleOAuth(context, values, now = new Date()) {
  const config = googleOAuthConfig();
  if (!config || !credentialVaultReady()) throw new Response("Google connection is not configured by the app operator.", { status: 503 });
  if (!canRole(context.access?.role || "legacy", "security.manage")) throw new Response("Only owners/admins can connect advertising accounts.", { status: 403 });
  const shop = context.session.shop, staffId = context.access?.staffId || null;
  const state = randomBytes(32).toString("base64url"), browser = randomBytes(32).toString("base64url"), verifier = randomBytes(48).toString("base64url");
  await withWishlistLock(shop, async tx => {
    await checkActor(tx, shop, staffId);
    await tx.adOAuthAttempt.deleteMany({ where: { shop, expiresAt: { lte: now } } });
    if (await tx.adOAuthAttempt.count({ where: { shop } }) >= 5) throw new Response("Finish or wait for an existing connection attempt to expire.", { status: 429 });
    const existing = await tx.adConnection.findUnique({ where: { shop_provider: { shop, provider: "google" } } });
    if (existing && (existing.accountId !== values.accountId || existing.audienceId !== values.audienceId || existing.eraseRequestedAt || existing.lockedUntil && new Date(existing.lockedUntil) > now)) throw new Response("Finish audience processing and keep the current destination when reconnecting. Delete an empty connection to choose another destination.", { status: 409 });
    await tx.adOAuthAttempt.create({ data: { stateHash: hash(state), shop, provider: "google", staffId, browserHash: hash(browser), verifierEncrypted: sealCredential(verifier, shop, "ad_oauth_verifier"), ...values, expectedConnectionId: existing?.id || null, expectedTokenHash: existing ? hash(existing.tokenEncrypted) : null, expiresAt: new Date(now.getTime() + 600000) } });
  });
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code", scope: GOOGLE_AUDIENCE_SCOPE, access_type: "offline", prompt: "consent", state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" }).toString();
  return { url: url.href, cookie: `${COOKIE}=${browser}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax` };
}

async function tokenRequest(config, fields, transport) {
  let response;
  try {
    response = await transport("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...fields }), redirect: "error", signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (!tokenString(result.access_token) || String(result.token_type).toLowerCase() !== "bearer" || !Number.isFinite(result.expires_in) || result.expires_in < 60 || result.expires_in > 86400 || result.refresh_token != null && !tokenString(result.refresh_token)) throw new Error();
    if (result.scope != null && (typeof result.scope !== "string" || !result.scope.split(" ").includes(GOOGLE_AUDIENCE_SCOPE))) throw new Error();
    return result;
  } catch { throw new Response("Google authorization failed or expired. Reconnect and try again.", { status: 502 }); }
}

// State and browser nonce must match, expire in ten minutes, and be consumed once.
// Tokens, authorization codes and raw provider responses never enter UI/audit logs.
export async function finishGoogleOAuth(request, now = new Date(), transport = fetch) {
  const params = new URL(request.url).searchParams, state = params.get("state") || "";
  const cookies = (request.headers.get("Cookie") || "").split(";").map(part => part.trim()).filter(part => part.startsWith(`${COOKIE}=`));
  const browser = cookies.length === 1 ? cookies[0].slice(COOKIE.length + 1) : "";
  if (params.getAll("state").length !== 1 || params.getAll("code").length > 1 || !/^[A-Za-z0-9_-]{43}$/.test(state) || !/^[A-Za-z0-9_-]{43}$/.test(browser)) throw new Response("This connection attempt is missing or expired. Start again from Advertising.", { status: 400 });
  const saved = await db.adOAuthAttempt.findUnique({ where: { stateHash: hash(state) } });
  if (!saved || saved.provider !== "google" || saved.browserHash !== hash(browser) || new Date(saved.expiresAt) <= now) throw new Response("This connection attempt is missing or expired. Start again from Advertising.", { status: 400 });
  await withWishlistLock(saved.shop, async tx => {
    const consumed = await tx.adOAuthAttempt.deleteMany({ where: { stateHash: hash(state), browserHash: hash(browser), expiresAt: { gt: now } } });
    if (consumed.count !== 1) throw new Response("This connection attempt has already been used.", { status: 409 });
  });
  if (params.has("error")) throw new Response("Google connection was cancelled. No settings changed.", { status: 400 });
  const code = params.get("code");
  if (!tokenString(code)) throw new Response("Google did not return an authorization code.", { status: 400 });
  const config = googleOAuthConfig();
  if (!config || !credentialVaultReady()) throw new Response("Google connection configuration is unavailable.", { status: 503 });
  // Check access before the exchange and again before committing its result.
  await checkActor(db, saved.shop, saved.staffId);
  const result = await tokenRequest(config, { grant_type: "authorization_code", code, redirect_uri: config.redirectUri, code_verifier: openCredential(saved.verifierEncrypted, saved.shop, "ad_oauth_verifier") }, transport);
  if (!tokenString(result.refresh_token) || !String(result.scope || "").split(" ").includes(GOOGLE_AUDIENCE_SCOPE)) throw new Response("Google did not grant offline audience access. Reconnect and allow the requested permission.", { status: 400 });
  await withWishlistLock(saved.shop, async tx => {
    await checkActor(tx, saved.shop, saved.staffId);
    const existing = await tx.adConnection.findUnique({ where: { shop_provider: { shop: saved.shop, provider: "google" } } });
    if (!sameConnection(existing, saved) || existing?.lockedUntil && new Date(existing.lockedUntil) > now) throw new Response("The connection changed while authorizing. Start again from Advertising.", { status: 409 });
    const credentials = { authMode: "google_oauth", tokenEncrypted: sealCredential(result.access_token, saved.shop, "ad_token"), refreshTokenEncrypted: sealCredential(result.refresh_token, saved.shop, "ad_refresh"), tokenExpiresAt: new Date(now.getTime() + result.expires_in * 1000), refreshLockedUntil: null };
    await tx.adConnection.upsert({ where: { shop_provider: { shop: saved.shop, provider: "google" } }, create: { shop: saved.shop, provider: "google", accountId: saved.accountId, audienceId: saved.audienceId, segment: saved.segment, enabled: false, ...credentials }, update: credentials });
    await tx.auditEntry.create({ data: { shop: saved.shop, actor: saved.staffId || "shop-admin", action: "advertising_oauth_connected", target: "advertising", details: { provider: "google" } } });
  });
  return new URL(`/app/advertising?${new URLSearchParams({ shop: saved.shop })}`, config.origin).href;
}

export async function adAccessToken(connection, now = new Date(), transport, client = db) {
  if (connection.authMode !== "google_oauth") return openCredential(connection.tokenEncrypted, connection.shop, "ad_token");
  if (connection.provider !== "google" || !connection.tokenExpiresAt || !connection.refreshTokenEncrypted) throw new Response("Reconnect this advertising account.", { status: 409 });
  if (new Date(connection.tokenExpiresAt).getTime() > now.getTime() + 60000) return openCredential(connection.tokenEncrypted, connection.shop, "ad_token");
  const config = googleOAuthConfig();
  if (!config) throw new Response("Google connection configuration is unavailable.", { status: 503 });
  const where = { id: connection.id, shop: connection.shop, authMode: "google_oauth", tokenEncrypted: connection.tokenEncrypted, refreshTokenEncrypted: connection.refreshTokenEncrypted, eraseRequestedAt: connection.eraseRequestedAt || null };
  const lease = new Date(now.getTime() + 30000);
  const claimed = await client.adConnection.updateMany({ where: { ...where, OR: [{ refreshLockedUntil: null }, { refreshLockedUntil: { lte: now } }] }, data: { refreshLockedUntil: lease } });
  if (!claimed.count) throw new Response("Credential renewal is busy or the connection changed. Try again.", { status: 409 });
  try {
    const result = await tokenRequest(config, { grant_type: "refresh_token", refresh_token: openCredential(connection.refreshTokenEncrypted, connection.shop, "ad_refresh") }, transport || fetch);
    const updated = await client.adConnection.updateMany({ where: { ...where, refreshLockedUntil: lease }, data: { tokenEncrypted: sealCredential(result.access_token, connection.shop, "ad_token"), ...(result.refresh_token ? { refreshTokenEncrypted: sealCredential(result.refresh_token, connection.shop, "ad_refresh") } : {}), tokenExpiresAt: new Date(now.getTime() + result.expires_in * 1000), refreshLockedUntil: null } });
    if (updated.count !== 1) throw new Response("The connection changed during credential renewal.", { status: 409 });
    return result.access_token;
  } finally { await client.adConnection.updateMany({ where: { ...where, refreshLockedUntil: lease }, data: { refreshLockedUntil: null } }); }
}
