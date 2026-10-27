import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fixture, load, root } from "./helpers/modules.mjs";

async function setup({ missing = false, count = 0 } = {}) {
  const writes = [];
  const tx = {
    wishlist: { update: async () => {} },
    savedList: {
      count: async () => count,
      create: async ({ data }) => { writes.push(data); return data; },
      findFirst: async query => { assert.deepEqual(JSON.parse(JSON.stringify(query.where)), { id: "list1", wishlistId: "owner1" }); return missing ? null : { id: "list1" }; },
      update: async query => { writes.push(query); return query.data; }, delete: async query => writes.push(query),
    },
    wishlistItem: { findFirst: async query => { assert.equal(query.where.wishlistId, "owner1"); return missing ? null : { id: "item1" }; } },
    savedListEntry: { count: async () => count, findUnique: async () => null, upsert: async query => { writes.push(query); return query.create; }, deleteMany: async query => writes.push(query) },
  };
  const api = await load("app/utils/saved-lists.server.js", {
    [path.join(root, "app/utils/wishlist-store.server.js")]: {
      findOrMergeWishlist: async (_tx, shop, customerId, sid) => { assert.equal(shop, "a.myshopify.com"); assert.equal(customerId, "42"); assert.ok(sid.length >= 20); return { id: "owner1" }; },
      withWishlistLock: async (_shop, fn) => fn(tx),
    },
  });
  const run = body => api.updateSavedList("a.myshopify.com", "42", { sessionId: "guest_12345678901234567890", listId: "list1", ...body });
  return { api, run, writes, tx };
}

test("new gift lists are private and have cryptographically random sharing tokens", async () => {
  const { run, writes } = await setup(); await run({ action: "create", name: "  Wedding gifts  ", kind: "wedding" });
  assert.equal(writes[0].name, "Wedding gifts"); assert.equal(writes[0].wishlistId, "owner1"); assert.equal(writes[0].kind, "wedding");
  assert.match(writes[0].shareToken, /^[a-f0-9]{48}$/);
  assert.equal(writes[0].visibility, undefined); // Database's private default applies.
});
test("list ownership is checked before changing or exposing another customer's list", async () => {
  for (const action of ["rename", "delete", "publish", "private", "rotate", "add", "remove"]) {
    const { run, writes } = await setup({ missing: true });
    await assert.rejects(run({ action, name: "Name", itemId: "item1" }), error => error.status === 404); assert.equal(writes.length, 0);
  }
});
test("making a list private revokes old links and rotation produces fresh tokens", async () => {
  const { run } = await setup(); const first = await run({ action: "private" }); const second = await run({ action: "rotate" });
  assert.equal(first.visibility, "private"); assert.notEqual(first.shareToken, second.shareToken); assert.match(second.shareToken, /^[a-f0-9]{48}$/);
});
test("list quantity and limits are enforced before writes", async () => {
  const { run, writes } = await setup({ count: 100 });
  await assert.rejects(run({ action: "create", name: "Favorites" }), error => error.status === 400);
  await assert.rejects(run({ action: "add", itemId: "item1" }), error => error.status === 400);
  for (const desired of [0, -1, 101, 1.1, "2"]) await assert.rejects(run({ action: "add", itemId: "item1", desired }), error => error.status === 400);
  assert.equal(writes.length, 0);
});
test("list updates accept valid quantities and do not copy another wishlist's items", async () => {
  const { run, tx, writes } = await setup(); const entry = await run({ action: "add", itemId: "item1", desired: 3 });
  assert.equal(entry.desired, 3); assert.equal(entry.listId, "list1");
  tx.wishlistItem.findFirst = async () => null;
  await assert.rejects(run({ action: "add", itemId: "someone-elses-item" }), error => error.status === 404); assert.equal(writes.length, 1);
});

test("shared list response excludes owner identity and only accepts public lists in the same shop", async () => {
  let query;
  const api = await load("app/routes/api.lists.jsx", {
    [path.join(root, "app/utils/wishlist-store.server.js")]: { findOrMergeWishlist() { throw new Error("Public links must not access owner data"); }, withWishlistLock() { throw new Error("Public links must not merge private lists"); } },
    "react-router": { data: (data, options) => ({ data, ...options }) },
    [path.join(root, "app/utils/storefront.server.js")]: { authenticateStorefront: async () => ({ shop: "a.myshopify.com", customerId: null }), privateHeaders: { "Cache-Control": "private, no-store" } },
    [path.join(root, "app/db.server.js")]: { default: { savedList: { findFirst: async input => { query = input; return { name: "Gifts", entries: [] }; } } } },
  });
  const response = await api.loader({ request: new Request(`https://app.test?token=${"a".repeat(48)}`) });
  assert.equal(query.where.visibility, "public"); assert.equal(query.where.wishlist.shop, "a.myshopify.com"); assert.equal(query.select.wishlist, undefined); assert.equal(query.select.shareToken, undefined);
  assert.equal(response.headers["Cache-Control"], "private, no-store");
  await assert.rejects(api.loader({ request: new Request("https://app.test?token=bad") }), error => error.status === 404);
});

test("login merge preserves guest list memberships and opt-outs when variants overlap", async () => {
  const f = fixture(); const writes = [];
  f.state.wishlists.push({ id: "customer", shop: "a.myshopify.com", customerId: "42", sessionId: null }, { id: "guest", shop: "a.myshopify.com", customerId: null, sessionId: "guest_12345678901234567890" });
  f.state.items.push({ id: "retained", wishlistId: "customer", variantId: "22" }, { id: "duplicate", wishlistId: "guest", variantId: "22" });
  f.tx.savedListEntry.updateMany = async query => writes.push(["entries", query]);
  f.tx.savedList.updateMany = async query => writes.push(["lists", query]);
  f.tx.emailPreference.findUnique = async ({ where }) => where.wishlistId === "guest" ? { id: "guest-pref", subscribed: false } : { id: "customer-pref", subscribed: true };
  f.tx.emailPreference.update = async query => writes.push(["preference", query]);
  const api = await load("app/utils/wishlist-store.server.js", f.mocks);
  await api.withWishlistLock("a.myshopify.com", tx => api.findOrMergeWishlist(tx, "a.myshopify.com", "42", "guest_12345678901234567890"));
  assert.equal(writes[0][1].where.itemId, "duplicate"); assert.equal(writes[0][1].data.itemId, "retained");
  assert.equal(writes[1][1].data.wishlistId, "customer"); assert.equal(writes[2][1].data.subscribed, false);
  assert.equal(f.state.wishlists.length, 1);
});

test("verified guest account merge schedules recovery for transferred items once", async () => {
  const f = fixture(); const queued = [];
  f.state.wishlists.push({ id: "guest", shop: "a.myshopify.com", customerId: null, sessionId: "guest_12345678901234567890" });
  f.state.items.push({ id: "new-item", wishlistId: "guest", variantId: "22" });
  f.tx.settings.findUnique = async query => { assert.equal(query.where.shop, "a.myshopify.com"); return { recoveryEnabled: true }; };
  f.tx.recoveryJob = { createMany: async query => { assert.equal(query.skipDuplicates, true); queued.push(...query.data); } };
  const api = await load("app/utils/wishlist-store.server.js", f.mocks);
  await api.findOrMergeWishlist(f.tx, "a.myshopify.com", "42", "guest_12345678901234567890");
  assert.equal(queued.length, 4); assert.ok(queued.every(row => row.itemId === "new-item"));
  await api.findOrMergeWishlist(f.tx, "a.myshopify.com", "42", "guest_12345678901234567890");
  assert.equal(queued.length, 4);
});
