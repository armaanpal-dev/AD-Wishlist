// Synthetic Pinterest exchanges only; no account, customer or provider credentials.
import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { setup, context, input, shop, environment } from "./helpers/oauth-fixture.mjs";
import { load, root } from "./helpers/modules.mjs";

const now = new Date("2026-11-30T07:00:00Z"), DAY = 86400000;
async function connected() {
  const f = await setup("pinterest"), start = await f.begin();
  await f.api.finishPinterestOAuth(f.request(start), now, f.provider);
  return f;
}

test("Pinterest authorization requests only advertising scopes and exchanges code using fixed-host Basic auth", async () => {
  const f = await setup("pinterest"), start = await f.begin(), url = new URL(start.url);
  assert.equal(url.origin, "https://www.pinterest.com"); assert.equal(url.pathname, "/oauth/");
  assert.equal(url.searchParams.get("scope"), "ads:read ads:write");
  assert.equal(url.searchParams.get("redirect_uri"), "https://app.test/oauth/advertising/pinterest/callback");
  assert.equal(url.searchParams.has("client_secret"), false); assert.match(start.cookie, /^__Host-wg_pinterest_ad_oauth=/);
  f.tokens.scope = "ads:read,ads:write";
  await f.api.finishPinterestOAuth(f.request(start), now, (actual, options) => {
    assert.equal(options.body.get("continuous_refresh"), "true"); assert.equal(options.body.get("grant_type"), "authorization_code");
    assert.equal(options.body.has("code_verifier"), false); return f.provider(actual, options);
  });
  assert.equal(f.state.connection.provider, "pinterest"); assert.equal(f.state.connection.authMode, "pinterest_oauth"); assert.equal(f.state.connection.enabled, false);
  assert.equal(f.state.connection.tokenExpiresAt.getTime(), now.getTime() + 30 * DAY);
  assert.equal(f.state.connection.refreshTokenExpiresAt.getTime(), now.getTime() + 60 * DAY);
  assert.match(f.state.connection.refreshTokenEncrypted, /^v1\./);
  assert.equal(await f.api.adAccessToken(f.state.connection, now, () => assert.fail("Fresh access should not renew"), f.db), "synthetic-access");
});

test("provider-specific cookies and saved provider reject cross-provider callback substitution without consuming valid state", async () => {
  const f = await setup("pinterest"), start = await f.begin();
  const cookie = start.cookie.split(";")[0].replace("wg_pinterest_ad_oauth", "wg_google_ad_oauth");
  const request = new Request(f.request(start), { headers: { Cookie: cookie } });
  await assert.rejects(f.api.finishGoogleOAuth(request, now, () => assert.fail("No provider call allowed")), error => error.status === 400);
  assert.equal(f.state.attempts.size, 1);
  await f.api.finishPinterestOAuth(f.request(start), now, f.provider);
  assert.equal(f.state.attempts.size, 0);
});

for (const mode of ["wrong browser", "expired attempt", "cancelled", "role revoked", "uninstalled", "rollout removed", "scope missing", "refresh missing", "lifetime missing", "lifetime expired", "provider outage"]) test(`Pinterest callback refuses ${mode}`, async () => {
  const f = await setup("pinterest"), start = await f.begin(); let calls = 0;
  const request = mode === "wrong browser" ? new Request(f.request(start), { headers: { Cookie: "__Host-wg_pinterest_ad_oauth=" + "x".repeat(43) } }) : f.request(start, mode === "cancelled" ? { error: "access_denied" } : {});
  if (mode === "role revoked") f.state.role = "analyst";
  if (mode === "uninstalled") f.state.installed = false;
  if (mode === "rollout removed") f.state.enabled = false;
  if (mode === "scope missing") f.tokens.scope = "ads:read";
  if (mode === "refresh missing") delete f.tokens.refresh_token;
  if (mode === "lifetime missing") delete f.tokens.refresh_token_expires_in;
  if (mode === "lifetime expired") f.tokens.refresh_token_expires_at = now.getTime() / 1000 - 1;
  const transport = async (url, options) => { calls++; if (mode === "provider outage") throw new Error("private provider payload"); return f.provider(url, options); };
  await assert.rejects(f.api.finishPinterestOAuth(request, mode === "expired attempt" ? new Date(now.getTime() + 600001) : now, transport), error => error instanceof Response && error.status >= 400);
  assert.equal(f.state.connection, null); assert.equal(f.state.audits.length, 0);
  if (["wrong browser", "expired attempt", "cancelled", "role revoked", "uninstalled", "rollout removed"].includes(mode)) assert.equal(calls, 0);
});

test("Pinterest refresh saves the rotated grant once and rejects concurrent reuse of the old snapshot", async () => {
  const f = await connected(), old = { ...f.state.connection }, later = new Date(now.getTime() + 30 * DAY);
  f.tokens.access_token = "rotated-access"; f.tokens.refresh_token = "rotated-refresh"; let calls = 0;
  const transport = (url, options) => { calls++; assert.equal(options.body.get("refresh_token"), "synthetic-refresh"); assert.equal(options.body.get("grant_type"), "refresh_token"); return f.provider(url, options); };
  const outcomes = await Promise.allSettled([f.api.adAccessToken(old, later, transport, f.db), f.api.adAccessToken(old, later, transport, f.db)]);
  assert.equal(outcomes.filter(row => row.status === "fulfilled").length, 1); assert.equal(calls, 1);
  assert.notEqual(f.state.connection.refreshTokenEncrypted, old.refreshTokenEncrypted);
  assert.equal(f.state.connection.refreshTokenExpiresAt.getTime(), later.getTime() + 60 * DAY);
  assert.equal(await f.api.adAccessToken(f.state.connection, later, () => assert.fail("Fresh access must not renew"), f.db), "rotated-access");
});

test("Pinterest renews a nearly expiring continuous grant even when access is still fresh", async () => {
  const f = await connected(); f.state.connection.refreshTokenExpiresAt = new Date(now.getTime() + 2 * DAY);
  f.tokens.access_token = "proactive-access"; f.tokens.refresh_token = "proactive-refresh";
  const token = await f.api.adAccessToken({ ...f.state.connection }, now, f.provider, f.db);
  assert.equal(token, "proactive-access"); assert.equal(f.state.connection.refreshTokenExpiresAt.getTime(), now.getTime() + 60 * DAY);
});

test("Pinterest uses the earlier of absolute and relative grant deadlines and rejects expired or missing renewal metadata", async () => {
  const f = await setup("pinterest"), start = await f.begin();
  f.tokens.refresh_token_expires_at = (now.getTime() + 10 * DAY) / 1000;
  await f.api.finishPinterestOAuth(f.request(start), now, f.provider);
  assert.equal(f.state.connection.refreshTokenExpiresAt.getTime(), now.getTime() + 10 * DAY);
  for (const refreshTokenExpiresAt of [null, new Date(now.getTime() - 1), new Date("invalid")]) await assert.rejects(f.api.adAccessToken({ ...f.state.connection, refreshTokenExpiresAt }, now, () => assert.fail("Expired renewal must not call provider"), f.db), error => error.status === 409);
});

test("Pinterest renewal failure preserves the saved grant and releases its lease", async () => {
  const f = await connected(), old = { ...f.state.connection }, later = new Date(now.getTime() + 30 * DAY);
  await assert.rejects(f.api.adAccessToken(old, later, async () => ({ ok: false }), f.db), error => error.status === 502);
  assert.equal(f.state.connection.tokenEncrypted, old.tokenEncrypted); assert.equal(f.state.connection.refreshTokenEncrypted, old.refreshTokenEncrypted); assert.equal(f.state.connection.refreshLockedUntil, null);
});

test("Pinterest operator config cannot use Google credentials or accept path injection", async () => {
  const f = await setup("pinterest");
  assert.equal(f.api.adOAuthConfig("pinterest", { ...environment, PINTEREST_ADS_CLIENT_SECRET: "" }), null);
  assert.equal(f.api.adOAuthConfig("evil", environment), null);
  assert.throws(() => f.api.pinterestConnectionInput(new URLSearchParams({ ...input, accountId: "1/../../other" })), error => error.status === 400);
});

test("Pinterest routes reauthenticate at entry, clear only their own cookie, and reject replay", async () => {
  const f = await setup("pinterest"); let checked = 0;
  const mocks = {
    [path.join(root, "app/utils/ad-oauth.server.js")]: { ...f.api, beginAdOAuth: (provider, actual, values) => f.api.beginAdOAuth(provider, actual, values, now), beginPinterestOAuth: (actual, values) => f.api.beginPinterestOAuth(actual, values, now), finishPinterestOAuth: request => f.api.finishPinterestOAuth(request, now, f.provider) },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => context } },
    [path.join(root, "app/utils/access.server.js")]: { authorizeAdminContext: async (actual, request) => { checked++; assert.equal(new URL(request.url).pathname, "/app/advertising"); return actual; } },
  };
  const entry = await load("app/routes/oauth.advertising.pinterest.start.jsx", { ...mocks });
  const response = await entry.action({ request: new Request(`https://app.test/oauth/advertising/pinterest/start?${new URLSearchParams(input)}`, { method: "POST", headers: { Origin: "https://app.test" }, body: new URLSearchParams({ ...input, sessionToken: "fixture.session.jwt" }) }) });
  assert.equal(checked, 1); assert.equal(response.status, 302);
  const callback = await load("app/routes/oauth.advertising.pinterest.callback.jsx", { ...mocks });
  const request = f.request({ url: response.headers.get("Location"), cookie: response.headers.get("Set-Cookie") });
  const returned = await callback.loader({ request });
  assert.equal(returned.status, 303); assert.equal(new URL(returned.headers.get("Location")).searchParams.get("shop"), shop);
  assert.match(returned.headers.get("Set-Cookie"), /^__Host-wg_pinterest_ad_oauth=;.*Max-Age=0/);
  const replay = await callback.loader({ request }); assert.equal(replay.status, 400); assert.match(await replay.text(), /Return to Wishlist Growth advertising/);
});
