// Synthetic Business Login and advertiser OAuth exchanges. Never calls providers.
import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { createHmac } from "node:crypto";
import { setup, context, input, shop } from "./helpers/oauth-fixture.mjs";
import { load, root } from "./helpers/modules.mjs";
const now = new Date("2026-11-30T07:00:00Z"), DAY = 86400000;

test("Meta Business Login uses a pinned configuration and verifies app, permissions, business and audience before saving", async () => {
  const f = await setup("meta"), start = await f.begin(), url = new URL(start.url);
  assert.equal(url.origin, "https://www.facebook.com"); assert.equal(url.pathname, "/v27.0/dialog/oauth");
  assert.equal(url.searchParams.get("config_id"), f.environment.META_ADS_CONFIG_ID); assert.equal(url.searchParams.get("response_type"), "code"); assert.equal(url.searchParams.has("scope"), false);
  await f.api.finishMetaOAuth(f.request(start), now, f.provider);
  assert.equal(f.state.connection.authMode, "meta_oauth"); assert.equal(f.state.connection.apiVersion, "v27.0"); assert.equal(f.state.connection.enabled, false);
  assert.equal(f.state.connection.refreshTokenEncrypted, null); assert.equal(f.state.connection.tokenExpiresAt, null);
  assert.equal(await f.api.adAccessToken(f.state.connection, now, () => assert.fail("Meta must not invent a refresh call"), f.db), "synthetic-access");
  assert.ok(f.calls.some(call => new URL(call.url).pathname.endsWith("/debug_token"))); assert.ok(f.calls.some(call => new URL(call.url).pathname.endsWith("/me")));
});

for (const mode of ["foreign app", "invalid token", "missing scope", "expired token", "unknown expiry", "foreign audience", "unknown business", "configuration changed"]) test(`Meta callback rejects ${mode}`, async () => {
  const f = await setup("meta"), start = await f.begin();
  if (mode === "foreign app") f.metaMetadata.app_id = "9999";
  if (mode === "invalid token") f.metaMetadata.is_valid = false;
  if (mode === "missing scope") f.metaMetadata.scopes = ["ads_read"];
  if (mode === "expired token") f.metaMetadata.expires_at = now.getTime() / 1000 - 1;
  if (mode === "unknown expiry") delete f.metaMetadata.expires_at;
  if (mode === "foreign audience") f.metaAudience.account_id = "9999";
  if (mode === "unknown business") delete f.metaBusiness.client_business_id;
  if (mode === "configuration changed") f.environment.META_ADS_API_VERSION = "v28.0";
  await assert.rejects(f.api.finishMetaOAuth(f.request(start), now, f.provider), error => error instanceof Response);
  assert.equal(f.state.connection, null); assert.equal(f.state.audits.length, 0);
  if (mode === "configuration changed") assert.equal(f.calls.length, 0);
});

test("Meta exchanges short-lived user access, revalidates it, and respects the earlier data-access deadline", async () => {
  const f = await setup("meta"), start = await f.begin();
  Object.assign(f.metaMetadata, { type: "USER", expires_at: now.getTime() / 1000 + 3600 }); f.tokens.expires_in = 3600;
  f.extendedMetadata.data_access_expires_at = now.getTime() / 1000 + 10 * 86400;
  await f.api.finishMetaOAuth(f.request(start), now, f.provider);
  assert.ok(f.calls.some(call => new URL(call.url).searchParams.get("grant_type") === "fb_exchange_token"));
  assert.equal(f.state.connection.tokenExpiresAt.getTime(), now.getTime() + 10 * DAY);
  assert.equal(await f.api.adAccessToken(f.state.connection, now), "synthetic-extended-access");
  await assert.rejects(f.api.adAccessToken(f.state.connection, new Date(now.getTime() + 11 * DAY)), error => error.status === 409);
});

test("Meta OAuth audience calls sign both verification and membership requests without sending the app secret", async () => {
  const f = await setup("meta"), start = await f.begin(); await f.api.finishMetaOAuth(f.request(start), now, f.provider);
  const api = await load("app/utils/ad-providers.server.js", { "node:process": { env: f.environment } }, { AbortSignal });
  const proof = createHmac("sha256", f.environment.META_ADS_CLIENT_SECRET).update("synthetic-access").digest("hex"), calls = [];
  const result = await api.sendAudienceBatch(f.state.connection, "synthetic-access", "add", ["a".repeat(64)], async (url, options) => {
    calls.push({ url, options }); assert.ok(!url.includes(f.environment.META_ADS_CLIENT_SECRET));
    if (!options.method) { assert.equal(new URL(url).searchParams.get("appsecret_proof"), proof); return { ok: true, json: async () => ({ account_id: input.accountId }) }; }
    const body = JSON.parse(options.body); assert.equal(body.appsecret_proof, proof); assert.equal(body.payload.data[0], "a".repeat(64));
    assert.ok(!options.body.includes(f.environment.META_ADS_CLIENT_SECRET)); return { ok: true, json: async () => ({ num_received: 1, num_invalid_entries: 0 }) };
  });
  assert.equal(result.accepted, true); assert.equal(calls.length, 2);
});

test("TikTok requests short-lived advertiser access and binds the selected account using auth_code", async () => {
  const f = await setup("tiktok"), start = await f.begin(), url = new URL(start.url);
  assert.equal(url.origin, "https://business-api.tiktok.com"); assert.equal(url.pathname, "/portal/auth"); assert.equal(url.searchParams.get("app_id"), f.environment.TIKTOK_ADS_CLIENT_ID);
  await f.api.finishTikTokOAuth(f.request(start), now, (actual, options) => {
    const body = JSON.parse(options.body); assert.equal(body.auth_code, "synthetic-code"); assert.equal(body.is_long_term, false); assert.equal(body.return_advertiser_ids, true); return f.provider(actual, options);
  });
  assert.equal(f.state.connection.authMode, "tiktok_oauth"); assert.equal(f.state.connection.enabled, false);
  assert.equal(f.state.connection.tokenExpiresAt.getTime(), now.getTime() + DAY); assert.equal(f.state.connection.refreshTokenExpiresAt.getTime(), now.getTime() + 365 * DAY);
});

for (const mode of ["foreign advertiser", "missing advertisers", "unsafe numeric advertiser", "no refresh", "unknown lifetime", "error code", "duplicate auth_code"]) test(`TikTok callback rejects ${mode}`, async () => {
  const f = await setup("tiktok"), start = await f.begin();
  if (mode === "foreign advertiser") f.tokens.advertiser_ids = ["9999"];
  if (mode === "missing advertisers") delete f.tokens.advertiser_ids;
  if (mode === "unsafe numeric advertiser") f.tokens.advertiser_ids = [Number.MAX_SAFE_INTEGER + 2];
  if (mode === "no refresh") delete f.tokens.refresh_token;
  if (mode === "unknown lifetime") delete f.tokens.expires_in;
  let request = f.request(start);
  if (mode === "duplicate auth_code") { const url = new URL(request.url); url.searchParams.append("auth_code", "second-code"); request = new Request(url, { headers: request.headers }); }
  await assert.rejects(f.api.finishTikTokOAuth(request, now, mode === "error code" ? async () => ({ ok: true, json: async () => ({ code: 40131, message: "private provider detail" }) }) : f.provider), error => error instanceof Response);
  assert.equal(f.state.connection, null); assert.equal(f.state.audits.length, 0);
});

test("TikTok renews before access expires and sends the saved access token only in its required header", async () => {
  const f = await setup("tiktok"), start = await f.begin(); await f.api.finishTikTokOAuth(f.request(start), now, f.provider);
  const old = { ...f.state.connection }, later = new Date(now.getTime() + 23 * 3600000); f.tokens.access_token = "renewed-access"; f.tokens.refresh_token = "renewed-refresh";
  // The refresh response need not repeat the advertiser list; it renews the same grant.
  delete f.tokens.advertiser_ids;
  const token = await f.api.adAccessToken(old, later, (url, options) => {
    assert.match(url, /v2\.0\/oauth2\/refresh_token\/$/); assert.equal(options.headers["Access-Token"], "synthetic-access");
    const body = JSON.parse(options.body); assert.equal(body.refresh_token, "synthetic-refresh"); assert.equal(body.auth_code, undefined); return f.provider(url, options);
  }, f.db);
  assert.equal(token, "renewed-access"); assert.notEqual(f.state.connection.refreshTokenEncrypted, old.refreshTokenEncrypted);
  assert.equal(f.state.connection.tokenExpiresAt.getTime(), later.getTime() + DAY);
});

test("TikTok renewal is serialized and cannot overwrite a manual credential change", async () => {
  const f = await setup("tiktok"), start = await f.begin(); await f.api.finishTikTokOAuth(f.request(start), now, f.provider);
  const old = { ...f.state.connection }, later = new Date(now.getTime() + 23 * 3600000); let calls = 0;
  const transport = async (url, options) => { calls++; f.state.connection.tokenEncrypted = "manual-replacement"; return f.provider(url, options); };
  const outcomes = await Promise.allSettled([f.api.adAccessToken(old, later, transport, f.db), f.api.adAccessToken(old, later, transport, f.db)]);
  assert.equal(calls, 1); assert.ok(outcomes.every(row => row.status === "rejected")); assert.equal(f.state.connection.tokenEncrypted, "manual-replacement");
});

test("TikTok rejected refresh preserves the old grant and releases its renewal lease", async () => {
  const f = await setup("tiktok"), start = await f.begin(); await f.api.finishTikTokOAuth(f.request(start), now, f.provider);
  const old = { ...f.state.connection }, later = new Date(now.getTime() + 23 * 3600000);
  await assert.rejects(f.api.adAccessToken(old, later, async () => ({ ok: true, json: async () => ({ code: 40101 }) }), f.db), error => error.status === 502);
  assert.equal(f.state.connection.refreshLockedUntil, null); assert.equal(f.state.connection.refreshTokenEncrypted, old.refreshTokenEncrypted);
});

for (const provider of ["meta", "tiktok"]) for (const mode of ["wrong browser", "expired", "cancelled", "role revoked", "rollout removed", "replaced"]) test(`${provider} authorization guard: ${mode}`, async () => {
  const f = await setup(provider), start = await f.begin(); let calls = 0;
  if (mode === "role revoked") f.state.role = "support";
  if (mode === "rollout removed") f.state.enabled = false;
  const request = mode === "wrong browser" ? new Request(f.request(start), { headers: { Cookie: `__Host-wg_${provider}_ad_oauth=${"x".repeat(43)}` } }) : f.request(start, mode === "cancelled" ? { error: "access_denied" } : {});
  await assert.rejects(f.api.finishAdOAuth(provider, request, mode === "expired" ? new Date(now.getTime() + 600001) : now, async (url, options) => { calls++; if (mode === "replaced") f.state.connection = { id: "other", tokenEncrypted: "other-value", ...input }; return f.provider(url, options); }), error => error instanceof Response);
  assert.equal(f.state.audits.length, 0); if (mode !== "replaced") assert.equal(calls, 0);
});

for (const [provider, title] of [["meta", "Meta"], ["tiktok", "TikTok"]]) test(`${provider} routes recheck Shopify access, scope cookies and reject replay`, async () => {
  const f = await setup(provider); let checked = 0;
  const mocks = {
    [path.join(root, "app/utils/ad-oauth.server.js")]: { ...f.api, beginAdOAuth: (provider, actual, values) => f.api.beginAdOAuth(provider, actual, values, now), [`begin${title}OAuth`]: (actual, values) => f.api.beginAdOAuth(provider, actual, values, now), [`finish${title}OAuth`]: request => f.api.finishAdOAuth(provider, request, now, f.provider) },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => context } },
    [path.join(root, "app/utils/access.server.js")]: { authorizeAdminContext: async actual => { checked++; return actual; } },
  };
  const entry = await load(`app/routes/oauth.advertising.${provider}.start.jsx`, { ...mocks });
  const response = await entry.action({ request: new Request(`https://app.test/oauth/advertising/${provider}/start?${new URLSearchParams(input)}`, { method: "POST", headers: { Origin: "https://app.test" }, body: new URLSearchParams({ ...input, sessionToken: "fixture.session.jwt" }) }) });
  assert.equal(checked, 1); assert.equal(response.status, 302);
  const callback = await load(`app/routes/oauth.advertising.${provider}.callback.jsx`, { ...mocks });
  const request = f.request({ url: response.headers.get("Location"), cookie: response.headers.get("Set-Cookie") });
  const completed = await callback.loader({ request }); assert.equal(completed.status, 303); assert.equal(new URL(completed.headers.get("Location")).searchParams.get("shop"), shop);
  assert.match(completed.headers.get("Set-Cookie"), new RegExp(`^__Host-wg_${provider}_ad_oauth=;.*Max-Age=0`));
  const replay = await callback.loader({ request }); assert.equal(replay.status, 400); assert.match(await replay.text(), /Return to Wishlist Growth advertising/);
});
