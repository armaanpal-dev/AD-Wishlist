import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { root } from "./helpers/modules.mjs";

test("Markets resolves each exact variant in localized Ajax data without product minimum ratios", async () => {
  const calls = [], window = { wishlist_root_url: "/fr-ca/", wishlist_currency_iso: "USD", wishlist_locale_iso: "en-CA" };
  vm.runInNewContext(await readFile(path.join(root, "extensions/theme-extension/assets/markets.js"), "utf8"), { window, Intl, AbortSignal, fetch: async url => { calls.push(url); return { ok: true, json: async () => url.endsWith("cart.js") ? { currency: "CAD" } : { price: 700, tags: ["Sale"], variants: [{ id: 22, price: 1750, compare_at_price: 2000, available: true }, { id: 23, price: 3499, available: false }] } }; } });
  const rows = await window.wishlistMarket.hydrate([22, 23, 24].map(variantId => ({ variantId: String(variantId), variantItem: { product_handle: "dress", price: 1000 } })));
  assert.equal(calls.filter(url => url.includes("products/")).length, 1); assert.ok(calls.every(url => url.startsWith("/fr-ca/")));
  assert.equal(rows[0].price, 1750); assert.equal(rows[1].price, 3499); assert.equal(rows[2].price, null); assert.equal(rows[2].marketPrice, "Price unavailable");
  assert.equal(rows[0].currency, "CAD"); assert.equal(rows[1].available, false); assert.equal(rows[0].hasSaleTag, true);
  assert.equal(window.wishlist_currency_iso, "CAD");
  window.wishlist_root_url = "//evil.test/"; assert.equal(window.wishlistMarket.root(), "/");
});
test("Markets failures never display a stale base amount under a different currency", async () => {
  const window = { wishlist_currency_iso: "EUR" };
  vm.runInNewContext(await readFile(path.join(root, "extensions/theme-extension/assets/markets.js"), "utf8"), { window, Intl, AbortSignal, fetch: async () => { throw new Error("Fixture outage"); } });
  const [row] = await window.wishlistMarket.hydrate([{ variantId: "22", variantItem: { product_handle: "dress", price: 10000 } }]);
  assert.equal(row.price, null); assert.equal(row.variantItem.price, null); assert.equal(row.marketPrice, "Price unavailable");
});
