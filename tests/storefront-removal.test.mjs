import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { root } from "./helpers/modules.mjs";

async function fixture() {
  const source = await readFile(path.join(root, "extensions/theme-extension/assets/wishlist.js"), "utf8");
  const storage = new Map([["wishlist_session_id", "guest_synthetic_1234567890"], ["shopify_wishlist", '["11"]']]);
  const state = { mounted: false, removed: false, errors: [], calls: 0, mode: "fail", resolve: null };
  const button = { disabled: false, isConnected: true, attributes: {}, setAttribute(key, value) { this.attributes[key] = value; }, removeAttribute(key) { delete this.attributes[key]; } };
  const card = { style: {}, querySelector: () => button, remove() { state.removed = true; button.isConnected = false; } };
  const container = { innerHTML: "", querySelector: () => state.errors[0] || null, prepend(node) { state.errors.unshift(node); } };
  const document = {
    documentElement: { style: { setProperty() {} } }, body: {}, addEventListener() {}, dispatchEvent() {},
    getElementById: id => state.mounted && id === "wishlist-grid-container" ? container : null,
    querySelector: selector => state.mounted && selector.startsWith(".wishlist__item[") && !state.removed ? card : null,
    querySelectorAll: () => [],
    createElement() { return { textContent: "", attributes: {}, setAttribute(key, value) { this.attributes[key] = value; }, remove() { state.errors = state.errors.filter(node => node !== this); } }; },
  };
  const fetch = (_url, init) => {
    if (init?.method !== "POST") return new Promise(() => {}); // Leave unrelated startup reads pending.
    state.calls++;
    if (state.mode === "pending") return new Promise(resolve => { state.resolve = resolve; });
    return Promise.resolve(state.mode === "success" ? Response.json({ items: [] }) : Response.json({ error: "private synthetic diagnostic" }, { status: 503 }));
  };
  const window = { fetch, wishlistFetchIntercepted: true, wishlistXHRIntercepted: true, addEventListener() {}, dispatchEvent() {}, location: { search: "", href: "https://fixture.test/pages/wishlist" } };
  const context = vm.createContext({ window, document, fetch, localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) }, console: { log() {}, error() {} }, MutationObserver: class { observe() {} }, requestAnimationFrame() {}, CustomEvent: class {}, URL, URLSearchParams, crypto: { randomUUID: () => "synthetic-session" }, setTimeout });
  vm.runInContext(source, context); state.mounted = true;
  return { window, state, button, card, container, storage };
}

test("failed storefront removal preserves the card and cache, announces a retry and then recovers", async () => {
  const f = await fixture();
  await f.window.removeFromWishlist("11");
  assert.equal(f.state.removed, false); assert.equal(f.storage.get("shopify_wishlist"), '["11"]');
  assert.equal(f.card.style.opacity, "1"); assert.equal(f.button.disabled, false);
  assert.equal(f.state.errors.length, 1); assert.equal(f.state.errors[0].attributes.role, "alert");
  assert.match(f.state.errors[0].textContent, /try again/i); assert.doesNotMatch(f.state.errors[0].textContent, /private synthetic diagnostic/);
  f.state.mode = "success"; await f.window.removeFromWishlist("11");
  assert.equal(f.state.removed, true); assert.equal(f.storage.get("shopify_wishlist"), "[]"); assert.equal(f.state.errors.length, 0);
  assert.match(f.container.innerHTML, /Your wishlist is empty/);
});

test("a pending storefront removal disables its control and suppresses duplicate requests", async () => {
  const f = await fixture(); f.state.mode = "pending";
  const first = f.window.removeFromWishlist("11");
  assert.equal(f.button.disabled, true); assert.equal(f.button.attributes["aria-busy"], "true");
  await f.window.removeFromWishlist("11"); assert.equal(f.state.calls, 1);
  f.state.resolve(Response.json({ error: "synthetic" }, { status: 503 })); await first;
  assert.equal(f.button.disabled, false); assert.equal(f.button.attributes["aria-busy"], undefined);
});

test("removal errors use the translated text as plain content even for the store's primary locale", async () => {
  const f = await fixture(); f.window.wishlist_is_primary_locale = true;
  f.window.wishlist_translations = { remove_error: "Veuillez réessayer. <img>" };
  await f.window.removeFromWishlist("11");
  assert.equal(f.state.errors[0]?.textContent, "Veuillez réessayer. <img>");
});
