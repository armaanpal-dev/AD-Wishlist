import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { load, root } from "./helpers/modules.mjs";
import { createWishlistClient } from "../integrations/hydrogen/wishlist.server.mjs";
import { addSavedItemToPos } from "../extensions/pos-wishlist/src/cart.mjs";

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
test("POS requests require approved signed user and scope reads to verified shop and selected customer", async () => {
  const state = { approved: true }, queries = [], audits = [];
  const api = await load("app/routes/api.pos-wishlist.jsx", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { pos: async () => ({ sessionToken: { dest: `https://${shop}`, sub: "12" }, cors: response => response }) }, unauthenticated: { admin: async () => ({ admin: {} }) } },
    [path.join(root, "app/db.server.js")]: { default: { settings: { findUnique: async () => ({ posEnabled: true, posUserIds: state.approved ? ["12"] : ["99"] }) }, session: { findFirst: async () => ({ id: "offline" }) }, wishlist: { findFirst: async query => { queries.push(query); return { id: "w1", items: [] }; } }, auditEntry: { create: async query => audits.push(query) } } },
    [path.join(root, "app/utils/wishlist-actions.server.js")]: { wishlistAction: async (request, ctx) => { assert.equal(ctx.shop, shop); assert.equal(ctx.customerId, "42"); assert.ok((await request.json()).sessionId.startsWith("pos_customer_42")); return { data: { error: "Quota reached" }, init: { status: 403 } }; } },
    [path.join(root, "app/utils/storefront.server.js")]: { privateHeaders: { "Cache-Control": "private, no-store" } },
  });
  const request = new Request("https://app.test/api/pos-wishlist?shop=evil.myshopify.com&customerId=42");
  assert.equal((await api.loader({ request })).status, 200); assert.equal(queries[0].where.shop, shop); assert.equal(queries[0].where.customerId, "42"); assert.equal(queries[0].include.items.take, 101); assert.ok(audits.length);
  assert.equal((await api.action({ request: new Request(request.url, { method: "POST", body: JSON.stringify({ status: "added", customerId: "999" }) }) })).status, 403);
  state.approved = false; assert.equal((await api.loader({ request })).status, 403); assert.equal(queries.length, 1);
});
test("POS cart refuses different customers, preserves existing lines on tracking failure and handles cancellation", async () => {
  const state = { customer: "42", cancelled: false, fail: false }, calls = [];
  const cart = { current: { get value() { return { customer: { id: state.customer } }; } }, addLineItem: async (...args) => { calls.push(args); return state.cancelled ? "" : "existing-line"; }, addLineItemProperties: async (_id, props) => { assert.equal(props._wishlistId, "w1"); if (state.fail) throw new Error("metadata unavailable"); } };
  assert.equal((await addSavedItemToPos(cart, "42", "w1", { variantId: "22" })).tracked, true);
  state.customer = "99"; await assert.rejects(addSavedItemToPos(cart, "42", "w1", { variantId: "22" }), /same customer/); assert.equal(calls.length, 1);
  state.customer = "42"; state.fail = true; assert.equal((await addSavedItemToPos(cart, "42", "w1", { variantId: "22" })).added, true);
  state.cancelled = true; assert.equal((await addSavedItemToPos(cart, "42", "w1", { variantId: "22" })).added, false);
});
