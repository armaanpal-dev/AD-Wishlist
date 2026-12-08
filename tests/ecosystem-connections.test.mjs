import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { load, root } from "./helpers/modules.mjs";
import { createWishlistClient } from "../integrations/hydrogen/wishlist.server.mjs";
import ts from "typescript";

const shop = "a.myshopify.com", secret = "a".repeat(43), raw = JSON.stringify({ customerId: "42", sessionId: "guest_fixture_1234567890123", intent: "read" });
test("headless server client signatures bind shop, raw body, timestamp, nonce and route with replay protection", async () => {
  const nonces = new Set(), state = { enabled: true }, calls = [];
  const tx = { settings: { findUnique: async () => ({ headlessEnabled: state.enabled, headlessKeyEncrypted: "fixture-encrypted" }) }, session: { findFirst: async () => ({ id: "offline" }) }, headlessNonce: { findUnique: async ({ where }) => nonces.has(where.shop_nonce.nonce) ? {} : null, count: async () => nonces.size, deleteMany: async () => {}, create: async ({ data }) => { nonces.add(data.nonce); } } };
  const api = await load("app/utils/headless-auth.server.js", {
    [path.join(root, "app/utils/credential-vault.server.js")]: { openCredential: (_value, tenant, purpose) => { assert.equal(tenant, shop); assert.equal(purpose, "headless"); return secret; } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (tenant, operation) => { assert.equal(tenant, shop); return operation(tx); } },
  });
  const client = createWishlistClient({ appUrl: "https://app.example.test", shop, secret, transport: async (url, options) => { calls.push({ url, options }); assert.equal(await api.authenticateHeadless(new Request(url, options), options.body), shop); return Response.json({ items: [] }); } });
  await client.read({ customerId: "42", sessionId: "guest_fixture_1234567890123" });
  const { url, options } = calls[0];
  await assert.rejects(api.authenticateHeadless(new Request(url, options), options.body), error => error.status === 409);
  await assert.rejects(api.authenticateHeadless(new Request(url, options), raw + " "), error => error.status === 401);
  const expired = new Headers(options.headers); expired.set("X-Wishlist-Time", "1");
  await assert.rejects(api.authenticateHeadless(new Request(url, { ...options, headers: expired }), options.body), error => error.status === 401);
  state.enabled = false; await assert.rejects(api.authenticateHeadless(new Request(url, options), options.body), error => error.status === 401);
  assert.throws(() => createWishlistClient({ appUrl: "http://app.example.test", shop, secret }));
});
test("connections page keeps only the Hydrogen setting after the POS extension was removed", async () => {
  const selects = [], locked = [];
  const api = await load("app/routes/app.connections.jsx", {
    "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: "fragment" },
    "react-router": { Form: () => null, useActionData: () => null, useLoaderData: () => ({}) },
    "../styles/settings.css?url": { default: "settings.css" },
    [path.join(root, "app/db.server.js")]: { default: { settings: { findUnique: async query => { selects.push(query.select); return { headlessEnabled: true, headlessKeyEncrypted: "sealed", posEnabled: true, posUserIds: ["12"] }; } } } },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop }, access: null }) } },
    [path.join(root, "app/utils/credential-vault.server.js")]: { credentialVaultReady: () => true, sealCredential: () => "sealed" },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async tenant => { locked.push(tenant); } },
  }, {}, { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText : source });
  const page = await api.loader({ request: new Request("https://app.test/app/connections") });
  assert.deepEqual(Object.keys(page).sort(), ["headlessConnected", "headlessEnabled", "shop", "vaultReady"]);
  assert.deepEqual(Object.keys(selects[0]).sort(), ["headlessEnabled", "headlessKeyEncrypted"]);
  const form = new URLSearchParams({ intent: "pos", enabled: "on", users: "12" });
  await assert.rejects(api.action({ request: new Request("https://app.test/app/connections", { method: "POST", body: form }) }), error => error instanceof Response && error.status === 400);
  assert.deepEqual(locked, [], "the removed POS setting must not write to the database");
});
