// Local synthetic merchant and provider data only. Never connects to a provider.
import assert from "node:assert/strict";
import path from "node:path";
import { load, root } from "./modules.mjs";
export const shop = "fixture.myshopify.com", now = new Date("2026-11-30T07:00:00Z");
export const environment = { GOOGLE_ADS_CLIENT_ID: "fixture-client", GOOGLE_ADS_CLIENT_SECRET: "fixture-secret", PINTEREST_ADS_CLIENT_ID: "fixture-pinterest-client", PINTEREST_ADS_CLIENT_SECRET: "fixture-pinterest-secret", SHOPIFY_APP_URL: "https://app.test", RECOVERY_CREDENTIAL_KEY: Buffer.alloc(32, 7).toString("base64") };
export const context = { session: { shop }, access: { role: "owner", staffId: "42" } };
export const input = { accountId: "1234567890", audienceId: "22", segment: "wishlist" };

export async function setup(oauthProvider = "google") {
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
    "node:process": { env: environment },
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/utils/rollout.server.js")]: { roadmapForShop: actual => actual === shop && state.enabled },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (actual, operation) => { assert.equal(actual, shop); return operation(db); } },
  }, { process: { env: environment }, Buffer, AbortSignal });
  const begin = () => api.beginAdOAuth(oauthProvider, context, input, now);
  const request = (start, extra = {}) => {
    const url = new URL(`https://app.test/oauth/advertising/${oauthProvider}/callback`);
    url.search = new URLSearchParams({ state: new URL(start.url).searchParams.get("state"), code: "synthetic-code", shop: "spoof.myshopify.com", ...extra });
    return new Request(url, { headers: { Cookie: start.cookie.split(";")[0] } });
  };
  const tokens = { access_token: "synthetic-access", refresh_token: "synthetic-refresh", token_type: "Bearer", expires_in: oauthProvider === "google" ? 3600 : 2592000, ...(oauthProvider === "pinterest" ? { refresh_token_expires_in: 5184000 } : {}), scope: oauthProvider === "google" ? api.GOOGLE_AUDIENCE_SCOPE : api.PINTEREST_AUDIENCE_SCOPES.join(" ") };
  const provider = async (url, options) => {
    assert.equal(url, oauthProvider === "google" ? "https://oauth2.googleapis.com/token" : "https://api.pinterest.com/v5/oauth/token"); assert.equal(options.redirect, "error"); assert.ok(options.signal);
    if (oauthProvider === "google") assert.equal(options.body.get("client_secret"), "fixture-secret");
    else { assert.equal(options.headers.Authorization, `Basic ${Buffer.from("fixture-pinterest-client:fixture-pinterest-secret").toString("base64")}`); assert.equal(options.body.has("client_secret"), false); }
    return { ok: true, json: async () => tokens };
  };
  return { api, state, db, begin, request, tokens, provider };
}

