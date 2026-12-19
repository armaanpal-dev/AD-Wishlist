import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../extensions/theme-extension/snippets/wishlistIconInProducts.liquid", import.meta.url), "utf8");
const handlerSource = source.slice(source.indexOf("const pendingWishlistHandles ="), source.indexOf("      fetchCustomization();", source.indexOf("const pendingWishlistHandles =")));

function fixture({ selected = null, cardVariant = null, formVariant = null, failProduct = false, failSave = false, waitForSave = null } = {}) {
  const storage = new Map(), calls = [], toasts = [], attributes = new Map();
  let listener, capture, stopped = false, prevented = false;
  const card = { querySelector: selector => selector.startsWith("a[") ? (cardVariant ? { href: `https://store.test/products/fixture?variant=${cardVariant}` } : null) : (formVariant ? { value: formVariant } : null) };
  const button = {
    disabled: false, classList: { contains: name => name === "wishlist-product-page-btn" && selected !== null },
    setAttribute: (key, value) => attributes.set(key, value), removeAttribute: key => attributes.delete(key),
    closest: selector => selector === "[data-product-id]" ? { getAttribute: () => "fixture" } : selector.startsWith("dialog") ? null : card,
  };
  const product = { id: 1, handle: "fixture", title: "Fixture", variants: [{ id: 11, price: 1000 }, { id: 12, price: 1100 }] };
  const context = {
    window: { pageDataMap: {}, Shopify: { routes: { root: "/fr/" } }, addEventListener: (name, fn, options) => { if (name === "click") { listener = fn; capture = options; } }, dispatchEvent() {}, location: { pathname: "/collections/all" } },
    document: { addEventListener: (name, fn, options) => { if (name === "click") { listener = fn; capture = options; } }, dispatchEvent() {} },
    CustomEvent: class { constructor(name) { this.type = name; } },
    customConfig: {}, APP_URL: "/apps/wishlist", WISHLIST_KEY: "fixture", customerId: null,
    getCurrentlySelectedVariantId: () => selected, getSessionId: () => "guest_fixture_12345678901234567890",
    localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
    getWishlist: () => JSON.parse(storage.get("fixture") || "[]"), updateUI() {},
    showWishlistToast: (image, message) => toasts.push(message),
    URLSearchParams, Set, console,
    fetch: async (url, options) => {
      calls.push({ url, body: options?.body ? JSON.parse(options.body) : null });
      if (url.endsWith(".js")) return { ok: !failProduct, json: async () => product };
      if (waitForSave) await waitForSave;
      return { ok: !failSave, json: async () => failSave ? { error: "Fixture limit reached" } : { success: true } };
    },
  };
  vm.runInNewContext(handlerSource, context);
  return { button, calls, toasts, attributes, storage, capture,
    click: () => listener({ target: { closest: () => button }, preventDefault() { prevented = true; }, stopPropagation() { stopped = true; }, stopImmediatePropagation() { stopped = true; } }),
    intercepted: () => stopped && prevented,
  };
}

test("card click is captured before theme handlers and resolves its own product using the locale root", async () => {
  const f = fixture(); await f.click();
  assert.equal(f.capture, true); assert.equal(f.intercepted(), true);
  assert.equal(f.calls[0].url, "/fr/products/fixture.js");
  assert.equal(f.calls[1].body.variantId, "11");
  assert.equal(f.button.disabled, false); assert.equal(f.attributes.has("aria-busy"), false);
});

for (const [label, options] of [["card swatch", { cardVariant: "12" }], ["card form", { formVariant: "12" }], ["PDP selection", { selected: "12" }]]) {
  test(`${label} saves the selected variant`, async () => {
    const f = fixture(options); await f.click(); assert.equal(f.calls[1].body.variantId, "12");
  });
}

test("rapid duplicate clicks send one write and success feedback waits for acceptance", async () => {
  let release;
  const waitForSave = new Promise(resolve => { release = resolve; });
  const f = fixture({ waitForSave });
  const first = f.click();
  await f.click();
  assert.equal(f.toasts.length, 0);
  assert.equal(f.button.disabled, true);
  release(); await first;
  assert.equal(f.calls.filter(call => call.body).length, 1);
  assert.equal(f.toasts.length, 1);
  assert.equal(f.button.disabled, false);
});

test("product loading failure announces retry, sends no save and unlocks the heart", async () => {
  const f = fixture({ failProduct: true }); await f.click();
  assert.equal(f.calls.length, 1); assert.match(f.toasts[0], /Unable to load this product/);
  assert.equal(f.button.disabled, false);
});

test("failed saves roll back the cache and show no successful save message", async () => {
  const f = fixture({ failSave: true }); await f.click();
  assert.equal(f.storage.get("fixture"), "[]");
  assert.deepEqual(f.toasts, ["Fixture limit reached"]);
  assert.equal(f.button.disabled, false);
});

test("Another Dev Search & Filter cards get a heart and are treated as product cards", () => {
  // The Search & Filter app renders collection grids as <article class="adsf-card"> with
  // the image in .adsf-card__media; without these selectors no heart was injected.
  const inject = source.slice(source.indexOf("function injectElements()"), source.indexOf("const addBtns", source.indexOf("function injectElements()")));
  assert.match(inject, /querySelectorAll\('[^']*\.adsf-card[,']/);
  assert.match(inject, /\.adsf-card__media/);
  const cardLists = source.match(/'\.card-wrapper, \.card, [^']*'/g);
  assert.ok(cardLists.length >= 5);
  for (const list of cardLists) assert.match(list, /\.adsf-card[,']/);
});
