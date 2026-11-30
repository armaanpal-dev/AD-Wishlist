// Synthetic OAuth server responses only. No provider credentials or real accounts.
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import path from "node:path";
import { load, root } from "./helpers/modules.mjs";

import { setup, shop, environment, input, context } from "./helpers/oauth-fixture.mjs";
const now = new Date("2026-11-30T07:00:00Z");
const digest = value => createHash("sha256").update(value).digest("hex");

test("Google OAuth uses Data Manager scope, PKCE, hashed state and a first-party secure cookie", async () => {
  const f = await setup(), start = await f.begin(), url = new URL(start.url), attempt = [...f.state.attempts.values()][0];
  assert.equal(url.origin, "https://accounts.google.com"); assert.equal(url.searchParams.get("scope"), f.api.GOOGLE_AUDIENCE_SCOPE);
  assert.equal(url.searchParams.get("access_type"), "offline"); assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("redirect_uri"), "https://app.test/oauth/advertising/google/callback");
  assert.equal(attempt.stateHash, digest(url.searchParams.get("state"))); assert.notEqual(attempt.stateHash, url.searchParams.get("state"));
  assert.match(attempt.verifierEncrypted, /^v1\./); assert.match(start.cookie, /^__Host-/); assert.match(start.cookie, /Path=\/;.*HttpOnly; Secure; SameSite=Lax/);
  assert.equal(attempt.expiresAt.getTime() - now.getTime(), 600000);
  await f.api.finishGoogleOAuth(f.request(start), now, async (actual, options) => {
    const challenge = createHash("sha256").update(options.body.get("code_verifier")).digest("base64url");
    assert.equal(challenge, url.searchParams.get("code_challenge"));
    assert.equal(options.body.get("grant_type"), "authorization_code"); return f.provider(actual, options);
  });
  assert.equal(f.state.connection.shop, shop); assert.equal(f.state.connection.enabled, false); assert.equal(f.state.connection.authMode, "google_oauth");
  assert.match(f.state.connection.refreshTokenEncrypted, /^v1\./); assert.match(f.state.connection.tokenEncrypted, /^v1\./);
  assert.ok(!JSON.stringify(f.state.audits).includes("synthetic")); assert.equal(f.state.attempts.size, 0);
  assert.equal(await f.api.adAccessToken(f.state.connection, now, () => assert.fail("Fresh access must not refresh")), "synthetic-access");
});

for (const mode of ["wrong browser", "expired", "denied", "revoked role", "uninstalled", "rollout removed", "no offline token", "scope denied", "provider outage", "concurrent replacement"]) test(`Google OAuth callback refuses ${mode}`, async () => {
  const f = await setup(), start = await f.begin(); let calls = 0;
  const request = mode === "wrong browser" ? new Request(f.request(start), { headers: { Cookie: "__Host-wg_google_ad_oauth=" + "x".repeat(43) } }) : f.request(start, mode === "denied" ? { error: "access_denied" } : {});
  if (mode === "revoked role") f.state.role = "support";
  if (mode === "uninstalled") f.state.installed = false;
  if (mode === "rollout removed") f.state.enabled = false;
  if (mode === "no offline token") delete f.tokens.refresh_token;
  if (mode === "scope denied") f.tokens.scope = "https://www.googleapis.com/auth/adwords";
  const transport = async (url, options) => {
    calls++;
    if (mode === "provider outage") throw new Error("private provider payload");
    if (mode === "concurrent replacement") f.state.connection = { id: "other", tokenEncrypted: "other-encrypted", ...input };
    return f.provider(url, options);
  };
  await assert.rejects(f.api.finishGoogleOAuth(request, mode === "expired" ? new Date(now.getTime() + 600001) : now, transport), error => error instanceof Response && error.status >= 400);
  if (["wrong browser", "expired", "denied", "revoked role", "uninstalled", "rollout removed"].includes(mode)) assert.equal(calls, 0);
  assert.equal(f.state.audits.length, 0); assert.equal(f.state.connection?.authMode, undefined);
});

test("Google OAuth state is single use and pending attempts are bounded", async () => {
  const f = await setup(), start = await f.begin();
  const results = await Promise.allSettled([f.api.finishGoogleOAuth(f.request(start), now, f.provider), f.api.finishGoogleOAuth(f.request(start), now, f.provider)]);
  assert.equal(results.filter(row => row.status === "fulfilled").length, 1); assert.equal(f.state.audits.length, 1);
  for (let i = 0; i < 5; i++) await f.begin();
  await assert.rejects(f.begin(), error => error.status === 429);
});

test("Google OAuth validates operator origin and destination input without using arbitrary endpoints", async () => {
  const { api } = await setup();
  for (const origin of ["http://app.test", "https://user:pass@app.test", "https://app.test/path", "https://app.test?x=1", "invalid"]) assert.equal(api.googleOAuthConfig({ ...environment, SHOPIFY_APP_URL: origin }), null);
  assert.equal(api.googleOAuthConfig({}), null);
  for (const accountId of ["bad", "123", "1234567890/../other"]) assert.throws(() => api.googleConnectionInput(new URLSearchParams({ ...input, accountId })), error => error.status === 400);
  assert.throws(() => api.googleConnectionInput(new URLSearchParams({ ...input, segment: "constructor" })), error => error.status === 400);
});

test("Google reconnection preserves existing sync settings and rejects an intervening token replacement", async () => {
  const f = await setup(), initial = await f.begin(); await f.api.finishGoogleOAuth(f.request(initial), now, f.provider);
  f.state.connection.enabled = true; f.state.connection.segment = "high-intent";
  const reconnect = await f.begin(); f.tokens.access_token = "reconnected-access";
  await f.api.finishGoogleOAuth(f.request(reconnect), now, f.provider);
  assert.equal(f.state.connection.enabled, true); assert.equal(f.state.connection.segment, "high-intent");
  const stale = await f.begin(); f.state.connection.tokenEncrypted = "manual-replacement";
  await assert.rejects(f.api.finishGoogleOAuth(f.request(stale), now, f.provider), error => error.status === 409);
  assert.equal(f.state.connection.tokenEncrypted, "manual-replacement"); assert.equal(f.state.audits.length, 2);
});

test("top-level Google entry authenticates Shopify and app permissions before issuing its cookie", async () => {
  const f = await setup(); let authenticated = 0, checked = 0;
  const route = await load("app/routes/oauth.advertising.google.start.jsx", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => { authenticated++; return context; } } },
    [path.join(root, "app/utils/access.server.js")]: { authorizeAdminContext: async (actual, request) => { assert.equal(actual, context); assert.equal(new URL(request.url).pathname, "/app/advertising"); checked++; return context; } },
    [path.join(root, "app/utils/ad-oauth.server.js")]: f.api,
  });
  const url = `https://app.test/oauth/advertising/google/start?${new URLSearchParams(input)}`;
  assert.equal((await route.loader({ request: new Request(url, { method: "HEAD" }) })).status, 405);
  const response = await route.action({ request: new Request(url, { method: "POST", headers: { Origin: "https://app.test" }, body: new URLSearchParams({ ...input, sessionToken: "fixture.session.jwt" }) }) });
  assert.equal(authenticated, 1); assert.equal(checked, 1); assert.equal(response.status, 302);
  assert.match(response.headers.get("Set-Cookie"), /^__Host-/); assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(new URL(response.headers.get("Location")).origin, "https://accounts.google.com");
});

test("Google callback redirects without codes on success and gives a safe return page on replay", async () => {
  const f = await setup(), start = await f.begin();
  const route = await load("app/routes/oauth.advertising.google.callback.jsx", {
    [path.join(root, "app/utils/ad-oauth.server.js")]: { ...f.api, finishGoogleOAuth: request => f.api.finishGoogleOAuth(request, now, f.provider) },
  });
  const request = f.request(start), response = await route.loader({ request });
  assert.equal(response.status, 303); assert.equal(response.headers.get("Location"), `https://app.test/app/advertising?shop=${shop}`);
  assert.match(response.headers.get("Set-Cookie"), /Max-Age=0/);
  const replay = await route.loader({ request }); const text = await replay.text();
  assert.equal(replay.status, 400); assert.match(text, /Return to Wishlist Growth advertising/); assert.doesNotMatch(text, /synthetic-code|state=/);
  assert.match(replay.headers.get("Content-Security-Policy"), /default-src 'none'/);
});

for (const mode of ["renew", "revoked", "busy", "replaced while renewing"]) test(`Google access token renewal: ${mode}`, async () => {
  const f = await setup(), start = await f.begin(); await f.api.finishGoogleOAuth(f.request(start), now, f.provider);
  const connection = { ...f.state.connection }; f.tokens.access_token = "renewed-access"; delete f.tokens.refresh_token;
  const later = new Date(now.getTime() + 3600000); let calls = 0;
  if (mode === "busy") f.state.connection.refreshLockedUntil = new Date(later.getTime() + 10000);
  const transport = async (url, options) => {
    calls++; assert.equal(options.body.get("grant_type"), "refresh_token"); assert.equal(options.body.get("refresh_token"), "synthetic-refresh");
    if (mode === "revoked") return { ok: false };
    if (mode === "replaced while renewing") f.state.connection.tokenEncrypted = "manual-replacement";
    return f.provider(url, options);
  };
  if (mode === "renew") {
    assert.equal(await f.api.adAccessToken(connection, later, transport, f.db), "renewed-access");
    assert.equal(f.state.connection.refreshTokenEncrypted, connection.refreshTokenEncrypted);
    assert.equal(await f.api.adAccessToken(f.state.connection, later, () => assert.fail("Fresh access must not refresh"), f.db), "renewed-access");
  } else await assert.rejects(f.api.adAccessToken(connection, later, transport, f.db), error => error instanceof Response);
  assert.equal(calls, mode === "busy" ? 0 : 1);
  if (mode === "replaced while renewing") assert.equal(f.state.connection.tokenEncrypted, "manual-replacement");
  if (mode === "revoked") assert.equal(f.state.connection.refreshLockedUntil, null);
});
