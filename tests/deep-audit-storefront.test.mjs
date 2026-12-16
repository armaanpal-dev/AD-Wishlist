import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { root } from "./helpers/modules.mjs";

const read = async file => (await readFile(path.join(root, "extensions/theme-extension", file), "utf8")).replaceAll("\r\n", "\n");
const snippet = await read("snippets/wishlistIconInProducts.liquid");
const pageScript = await read("assets/wishlist.js");
const experience = await read("assets/experience.js");
const between = (source, from, to) => { const start = source.indexOf(from); assert.ok(start >= 0, `missing: ${from}`); const end = source.indexOf(to, start); assert.ok(end > start, `missing: ${to}`); return source.slice(start, end); };

// The heart click handler with one product card whose first variant is 11.
function heart({ saved = [], handles = [], rect = { left: 10, right: 54, top: 10, bottom: 54, width: 44 }, fail = null, items } = {}) {
  const storage = new Map([["list", JSON.stringify(saved)], ["list_handles", JSON.stringify(handles)]]);
  const writes = [], toasts = []; let listener, blocked = 0;
  const inside = { name: "card link" };
  const card = { contains: node => node === inside || node === button, parentElement: null, querySelector: () => null };
  const button = {
    disabled: false, classList: { contains: () => false }, setAttribute() {}, removeAttribute() {}, getBoundingClientRect: () => rect,
    closest: selector => selector === "[data-product-id]" ? { getAttribute: () => "shirt" } : selector.startsWith("dialog") ? null : card,
  };
  const context = {
    window: { pageDataMap: { shirt: { id: 11, product_id: 1 } }, addEventListener: (_name, fn) => { listener = fn; } },
    document: { querySelectorAll: () => [button], dispatchEvent() {} }, CustomEvent: class {},
    customConfig: {}, APP_URL: "/apps/wishlist", WISHLIST_KEY: "list", customerId: null, console, URLSearchParams,
    getCurrentlySelectedVariantId: () => null, getSessionId: () => "guest_fixture_12345678901234567890",
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    getWishlist: () => JSON.parse(storage.get("list")), updateUI() {}, showWishlistToast: (_image, message) => toasts.push(message),
    fetch: async (url, options) => {
      if (url.endsWith(".js")) return { ok: true, json: async () => ({ id: 1, handle: "shirt", variants: [{ id: 11 }, { id: 12 }, { id: 13 }] }) };
      const body = JSON.parse(options.body); writes.push([body.status, body.variantId]);
      return fail === body.variantId ? { ok: false, json: async () => ({ error: "Plan limit" }) } : { ok: true, json: async () => ({ success: true, items }) };
    },
  };
  vm.runInNewContext(between(snippet, "const pendingWishlistHandles =", "      fetchCustomization();\n"), context);
  const event = { clientX: 30, clientY: 30, detail: 1, preventDefault: () => blocked++, stopPropagation() {}, stopImmediatePropagation() {} };
  return { writes, toasts, inside, list: () => JSON.parse(storage.get("list")), handles: () => JSON.parse(storage.get("list_handles")), blocked: () => blocked,
    click: (target, changes) => listener({ ...event, target, ...changes }), press: () => listener({ ...event, target: { closest: () => button } }) };
}
const node = { closest: () => null };

test("a heart only takes clicks that land on its own product card", async () => {
  // A cart button in a sticky header or drawer sitting above a card.
  const covered = heart(); await covered.click({ ...node, name: "checkout button" });
  assert.equal(covered.blocked(), 0); assert.deepEqual(covered.writes, []);
  // The card's own full-size link lies over the heart: still a press on the heart.
  const own = heart(); Object.assign(own.inside, node); await own.click(own.inside);
  assert.equal(own.blocked(), 1); assert.deepEqual(own.writes, [["added", "11"]]);
});

test("keyboard and scripted clicks never match a heart, hidden or not", async () => {
  const hidden = heart({ rect: { left: 0, right: 0, top: 0, bottom: 0, width: 0 } }); Object.assign(hidden.inside, node);
  await hidden.click(hidden.inside, { clientX: 0, clientY: 0, detail: 0 });
  await hidden.click(hidden.inside, { clientX: 0, clientY: 0, detail: 1 });
  assert.equal(hidden.blocked(), 0);
  const shown = heart({ rect: { left: 0, right: 44, top: 0, bottom: 44, width: 44 } }); Object.assign(shown.inside, node);
  await shown.click(shown.inside, { clientX: 0, clientY: 0, detail: 0 });
  assert.equal(shown.blocked(), 0); assert.deepEqual(shown.writes, []);
});

test("pressing a filled card heart removes whichever variants were saved", async () => {
  const other = heart({ saved: ["12"], handles: ["shirt"], items: [] }); await other.press();
  assert.deepEqual(other.writes, [["remove", "12"]]); assert.deepEqual(other.list(), []);
  const two = heart({ saved: ["11", "13", "99"], handles: ["shirt", "shirt", "hat"] }); await two.press();
  assert.deepEqual(two.writes, [["remove", "11"], ["remove", "13"]]);
  assert.deepEqual(two.list(), ["99"]); assert.deepEqual(two.handles(), ["hat"], "other products stay saved");
});

test("a failed removal puts back only what was not removed", async () => {
  const f = heart({ saved: ["11", "13"], handles: ["shirt", "shirt"], fail: "13" }); await f.press();
  assert.deepEqual(f.list(), ["13"]); assert.deepEqual(f.handles(), ["shirt"]); assert.deepEqual(f.toasts, ["Plan limit"]);
});

test("the product button reads the variant only from an id field", () => {
  const form = fields => ({ querySelector: selector => fields.find(field => selector.includes("option") ? field.option : field.name === "id") || null, querySelectorAll: () => fields.filter(field => field.name === "id") });
  const read = fields => {
    const context = { window: { pageDataMap: {}, location: { search: "", pathname: "/products/shirt" } }, document: { querySelector: () => null }, URLSearchParams };
    vm.runInNewContext(`${between(snippet, "const getCurrentlySelectedVariantId =", "      const updateUI =")}; this.read = getCurrentlySelectedVariantId;`, context);
    const target = form(fields); return context.read("shirt", { closest: selector => selector.startsWith("form") ? target : null });
  };
  assert.equal(read([{ option: true, name: "options[Size]", type: "radio", checked: true, value: "Large" }, { name: "id", type: "hidden", value: "32" }]), "32");
  assert.equal(read([{ name: "id", type: "radio", checked: false, value: "31" }, { name: "id", type: "radio", checked: true, value: "32" }]), "32");
  assert.equal(read([{ option: true, name: "option1", type: "radio", checked: true, value: "42" }]), null, "an option called 42 is not a variant");
});

test("product handles in links are decoded once, so non-Latin products can be saved", () => {
  const context = {}; vm.runInNewContext(`${between(snippet, "function productHandle(url)", "      let isUpdating")}; this.productHandle = productHandle;`, context);
  assert.equal(context.productHandle("/products/%E3%83%86%E3%82%B9%E3%83%88?variant=1"), "テスト");
  assert.equal(context.productHandle("/fr/collections/all/products/shirt#reviews"), "shirt");
  assert.equal(context.productHandle("/products/100%"), "100%", "a malformed link does not stop the page");
  assert.equal(context.productHandle("/cart"), undefined);
});

test("a card added during the short pause after another change still gets a heart, without looping", () => {
  const timers = []; let passes = 0, dropped = 0;
  const context = { isPlanExceeded: false, injectHeaderIcon: () => { passes++; }, updateUI() {}, observer: { takeRecords: () => { dropped++; } }, setTimeout: fn => timers.push(fn), document: { querySelectorAll: () => [] } };
  vm.runInNewContext(`${between(snippet, "let isUpdating = false", "      const pendingWishlistHandles")}; this.inject = injectElements;`, context);
  context.inject(); context.inject(); context.inject();
  assert.equal(passes, 1); timers.shift()(); assert.equal(passes, 2, "the missed change is picked up once");
  timers.shift()(); assert.equal(passes, 2); assert.equal(timers.length, 0); assert.equal(dropped, 2);
});

test("the theme snippet keeps its names private and prints store data as JSON", () => {
  const script = snippet.slice(snippet.indexOf("<script>"), snippet.indexOf("(function () {"));
  assert.doesNotMatch(script, /^\s*(const|let|class) /m, "a top-level name can clash with the theme's own and stop the script");
  assert.doesNotMatch(script, /"\{\{[^}]*(title|handle|image|\| t )/, "quoted Liquid breaks on a backslash and shows &amp; in names");
  assert.match(script, /remove_error/);
  assert.ok(snippet.lastIndexOf("checkCustomerSession();\n      syncWithDB();") > 0, "a logout is noticed before anything can be saved");
});

test("the automatic wishlist page loads the price helper before the page script", async () => {
  const embed = await read("blocks/wishlist_in_products.liquid");
  const prices = embed.indexOf("'markets.js' | asset_url"), page = embed.indexOf("'wishlist.js' | asset_url");
  assert.ok(prices > 0 && prices < page);
});

test("cart updates change only text that is a count", () => {
  const el = (textContent, { hidden = false, children = 0, count = false } = {}) => ({ textContent, children: { length: children }, classList: { contains: name => hidden && name === "visually-hidden", add() {}, remove() {} }, matches: () => count, style: {}, querySelector: () => null });
  const icon = el("", { children: 1 }), label = el("Cart", { hidden: true }), total = el("$12.00"), bubble = el("2"), words = el("2 items", { hidden: true }), wrapped = el("(2)"), empty = el("", { count: true });
  const context = { document: { querySelectorAll: selector => selector.includes("[data-cart-count]") ? [icon, label, total, bubble, words, wrapped, empty] : [] } };
  vm.runInNewContext(`${between(pageScript, "function updateHeaderCartCount(", "  // Intercept Cart AJAX")}; updateHeaderCartCount(3);`, context);
  assert.deepEqual([icon, label, total, bubble, words, wrapped, empty].map(item => String(item.textContent)), ["", "Cart", "$12.00", "3", "3 items", "(3)", "3"]);
});

test("the wishlist page leaves XMLHttpRequest's constants and class in place", () => {
  class XHR { static DONE = 4; open() { return "opened"; } addEventListener(name) { this.listening = name; } }
  const context = { window: { XMLHttpRequest: XHR }, setTimeout() {}, syncCartState() {} };
  vm.runInNewContext(between(pageScript, "  if (!window.wishlistXHRIntercepted) {", "  function hasAllowedTag()"), context);
  assert.equal(context.window.XMLHttpRequest, XHR); assert.equal(context.window.XMLHttpRequest.DONE, 4);
  const cart = new XHR(), other = new XHR();
  assert.equal(cart.open("POST", new URL("https://store.test/fr/cart/add.js")), "opened"); assert.equal(cart.listening, "load");
  other.open("GET", "/search"); assert.equal(other.listening, undefined);
});

test("wishlist links keep the shopper's language and open the saved variant", () => {
  const context = { STORE_ROOT: "/fr/" };
  vm.runInNewContext(`${between(pageScript, "  const storeLink =", "\n  const SHOP")}; this.storeLink = storeLink;`, context);
  assert.equal(context.storeLink("/collections/all"), "/fr/collections/all");
  assert.equal(context.storeLink("/fr/collections/all"), "/fr/collections/all"); assert.equal(context.storeLink("https://other.test/a"), "https://other.test/a"); assert.equal(context.storeLink("//cdn.test/a"), "//cdn.test/a");
  assert.match(pageScript, /productUrl = `\$\{STORE_ROOT\}products\/\$\{encodeHandle\(data\.product_handle\)\}\?variant=\$\{item\.variantId\}`/);
  const fixedPath = /(?:fetch\(|href\s*[=:]\s*|assign\()["'`]?\/(?:pages\/|products\/|account\/|cart\.js|cart\/)/;
  for (const source of [pageScript, snippet, experience]) assert.doesNotMatch(source.replace(/^\s*\/\/.*$/gm, ""), fixedPath, "a fixed path sends the shopper to the store's main language");
});

test("blocked browser storage falls back to memory instead of an endless spinner", () => {
  const context = { window: {} }; Object.defineProperty(context, "localStorage", { configurable: true, get() { throw new Error("denied"); } });
  const source = between(pageScript, "  const localStorage =", "  // Keep store links inside");
  vm.runInNewContext(`(() => { ${source}; localStorage.setItem("a", 1); window.value = localStorage.getItem("a"); localStorage.removeItem("a"); window.gone = localStorage.getItem("a"); })()`, context);
  assert.equal(context.window.value, "1"); assert.equal(context.window.gone, null);
});

test("rich text outside the page content stays visible on the wishlist page", async () => {
  const css = await read("assets/wishlist.css");
  assert.doesNotMatch(css, /(^|,)\s*\.rte\s*[,{]/m); assert.match(css, /\.main-page-title ~ \.rte/);
});

test("roadmap messages are visible while the list drawer is closed", () => {
  const made = [], feedback = {}, dialog = { open: false };
  const context = { feedback, dialog, document: { getElementById: () => made[0] || null, body: { append: item => made.push(item) } }, element: () => ({}), setTimeout: () => 1, clearTimeout() {} };
  vm.runInNewContext(`${between(experience, "let noticeTimer;", "  const button =")}; this.notify = notify;`, context);
  context.notify(""); assert.equal(made.length, 0);
  context.notify("Wishlist plan limit reached"); assert.equal(made[0].textContent, "Wishlist plan limit reached"); assert.equal(made[0].hidden, false);
  dialog.open = true; context.notify("Added to cart."); assert.equal(feedback.textContent, "Added to cart."); assert.equal(made[0].textContent, "Wishlist plan limit reached", "an open drawer shows its own status");
});

test("a short plain-text refusal is shown to the shopper, a server page is not", async () => {
  const ask = async (text, status) => {
    const context = { API: "", session: () => "guest", fetch: async () => new Response(text, { status }) };
    vm.runInNewContext(`${between(experience, "async function request(", "  let noticeTimer;")}; this.request = request;`, context);
    return context.request("/push", {}).then(value => value, error => error.message);
  };
  assert.equal(await ask("This browser belongs to another account", 409), "This browser belongs to another account");
  assert.match(await ask("<html>Error</html>", 502), /Refresh and try again/); assert.match(await ask("Unexpected Server Error", 500), /Refresh and try again/);
  assert.equal(JSON.stringify(await ask('{"ok":true}', 200)), '{"ok":true}');
});
