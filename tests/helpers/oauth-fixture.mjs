// Local synthetic merchant and provider data only. Never connects to a provider.
import assert from "node:assert/strict";
import path from "node:path";
import { createHmac } from "node:crypto";
import { load, root } from "./modules.mjs";
export const shop = "fixture.myshopify.com", now = new Date("2026-11-30T07:00:00Z");
export const environment = { GOOGLE_ADS_CLIENT_ID: "fixture-client", GOOGLE_ADS_CLIENT_SECRET: "fixture-secret", PINTEREST_ADS_CLIENT_ID: "fixture-pinterest-client", PINTEREST_ADS_CLIENT_SECRET: "fixture-pinterest-secret", META_ADS_CLIENT_ID: "1000000000000001", META_ADS_CLIENT_SECRET: "fixture-meta-secret", META_ADS_CONFIG_ID: "1000000000000002", META_ADS_API_VERSION: "v27.0", TIKTOK_ADS_CLIENT_ID: "7100000000000000001", TIKTOK_ADS_CLIENT_SECRET: "fixture-tiktok-secret", SHOPIFY_APP_URL: "https://app.test", RECOVERY_CREDENTIAL_KEY: Buffer.alloc(32, 7).toString("base64") };
export const context = { session: { shop }, access: { role: "owner", staffId: "42" } };
export const input = { accountId: "1234567890", audienceId: "22", segment: "wishlist" };

export async function setup(oauthProvider = "google") {
  const configEnvironment = { ...environment };
  const state = { role: "owner", installed: true, enabled: true, connection: null, attempts: new Map(), audits: [], updates: [] };
  const match = (row, where) => Object.entries(where).every(([key, value]) => {
    if (key === "OR") return value.some(clause => match(row, clause));
    if (Object.prototype.toString.call(value) === "[object Date]") return new Date(row[key]).getTime() === value.getTime();
    if (value && typeof value === "object") return Object.entries(value).every(([op, limit]) => op === "lte" ? new Date(row[key]) <= limit : op === "gt" ? new Date(row[key]) > limit : op === "not" ? row[key] !== limit : false);
    return (row[key] ?? null) === value;
  });
  const db = {
    session: { findFirst: async query => { assert.equal(query.where.shop, shop); return state.installed ? { id: "offline" } : null; } },
    teamMember: { count: async () => 1, findUnique: async query => { assert.equal(query.where.shop_staffId.shop, shop); assert.equal(query.where.shop_staffId.staffId, "42"); return { role: state.role }; } },
    auditEntry: { create: async query => state.audits.push(query.data) },
    adOAuthAttempt: {
      findUnique: async query => state.attempts.get(query.where.stateHash) || null,
      create: async query => { state.attempts.set(query.data.stateHash, query.data); return query.data; },
      count: async () => state.attempts.size,
      deleteMany: async query => { let count = 0; for (const [key, row] of state.attempts) if (match(row, query.where)) { state.attempts.delete(key); count++; } return { count }; },
    },
    adConnection: {
      findUnique: async query => { assert.equal(query.where.shop_provider.shop, shop); assert.equal(query.where.shop_provider.provider, oauthProvider); return state.connection; },
      upsert: async query => { state.connection = state.connection ? { ...state.connection, ...query.update } : { id: "connection1", ...query.create }; return state.connection; },
      updateMany: async query => { state.updates.push(query); if (!state.connection || !match(state.connection, query.where)) return { count: 0 }; Object.assign(state.connection, query.data); return { count: 1 }; },
    },
  };
  const api = await load("app/utils/ad-oauth.server.js", {
    "node:process": { env: configEnvironment },
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/utils/rollout.server.js")]: { roadmapForShop: actual => actual === shop && state.enabled },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (actual, operation) => { assert.equal(actual, shop); return operation(db); } },
  }, { process: { env: configEnvironment }, Buffer, AbortSignal });
  const begin = () => api.beginAdOAuth(oauthProvider, context, input, now);
  const request = (start, extra = {}) => {
    const url = new URL(`https://app.test/oauth/advertising/${oauthProvider}/callback`);
    url.search = new URLSearchParams({ state: new URL(start.url).searchParams.get("state"), ...(oauthProvider === "tiktok" ? { auth_code: "synthetic-code", code: "ignored-tiktok-code" } : { code: "synthetic-code" }), shop: "spoof.myshopify.com", ...extra });
    return new Request(url, { headers: { Cookie: start.cookie.split(";")[0] } });
  };
  const tokens = { access_token: "synthetic-access", refresh_token: "synthetic-refresh", token_type: "Bearer", expires_in: oauthProvider === "google" ? 3600 : oauthProvider === "meta" ? 0 : oauthProvider === "tiktok" ? 86400 : 2592000,
    ...(["pinterest", "tiktok"].includes(oauthProvider) ? { refresh_token_expires_in: oauthProvider === "tiktok" ? 365 * 86400 : 5184000 } : {}),
    ...(oauthProvider === "tiktok" ? { advertiser_ids: [input.accountId] } : {}), scope: oauthProvider === "google" ? api.GOOGLE_AUDIENCE_SCOPE : api.PINTEREST_AUDIENCE_SCOPES.join(" ") };
  const metaMetadata = { app_id: environment.META_ADS_CLIENT_ID, type: "SYSTEM_USER", is_valid: true, scopes: ["ads_management"], expires_at: 0, data_access_expires_at: 0 };
  const metaBusiness = { client_business_id: "1000000000000003" }, metaAudience = { account_id: input.accountId };
  const extendedTokens = { access_token: "synthetic-extended-access", token_type: "bearer", expires_in: 60 * 86400 };
  const extendedMetadata = { ...metaMetadata, type: "USER", expires_at: now.getTime() / 1000 + 60 * 86400 };
  const calls = [];
  const provider = async (url, options) => {
    calls.push({ url, options }); assert.equal(options.redirect, "error"); assert.ok(options.signal);
    if (oauthProvider === "meta") {
      const target = new URL(url); assert.equal(target.origin, "https://graph.facebook.com");
      if (target.pathname.endsWith("/oauth/access_token")) {
        assert.equal(target.searchParams.get("client_secret"), configEnvironment.META_ADS_CLIENT_SECRET);
        return { ok: true, json: async () => target.searchParams.get("grant_type") === "fb_exchange_token" ? extendedTokens : tokens };
      }
      if (target.pathname.endsWith("/debug_token")) {
        assert.equal(options.headers.Authorization, `Bearer ${configEnvironment.META_ADS_CLIENT_ID}|${configEnvironment.META_ADS_CLIENT_SECRET}`);
        return { ok: true, json: async () => ({ data: target.searchParams.get("input_token") === extendedTokens.access_token ? extendedMetadata : metaMetadata }) };
      }
      const access = options.headers.Authorization.slice(7);
      assert.equal(target.searchParams.get("appsecret_proof"), createHmac("sha256", configEnvironment.META_ADS_CLIENT_SECRET).update(access).digest("hex"));
      if (target.pathname.endsWith("/me")) return { ok: true, json: async () => metaBusiness };
      assert.ok(target.pathname.endsWith("/22")); return { ok: true, json: async () => metaAudience };
    }
    if (oauthProvider === "tiktok") {
      assert.match(url, /^https:\/\/business-api\.tiktok\.com\/open_api\/v2\.0\/oauth2\/(access_token|refresh_token)\/$/);
      const body = JSON.parse(options.body); assert.equal(body.app_id, configEnvironment.TIKTOK_ADS_CLIENT_ID); assert.equal(body.secret, configEnvironment.TIKTOK_ADS_CLIENT_SECRET);
      return { ok: true, json: async () => ({ code: 0, data: tokens }) };
    }
    assert.equal(url, oauthProvider === "google" ? "https://oauth2.googleapis.com/token" : "https://api.pinterest.com/v5/oauth/token");
    if (oauthProvider === "google") assert.equal(options.body.get("client_secret"), "fixture-secret");
    else { assert.equal(options.headers.Authorization, `Basic ${Buffer.from("fixture-pinterest-client:fixture-pinterest-secret").toString("base64")}`); assert.equal(options.body.has("client_secret"), false); }
    return { ok: true, json: async () => tokens };
  };
  return { api, state, db, begin, request, tokens, provider, metaMetadata, metaBusiness, metaAudience, extendedTokens, extendedMetadata, calls, environment: configEnvironment };
}
