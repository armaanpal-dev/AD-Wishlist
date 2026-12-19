import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";
import * as loyalty from "../app/utils/loyalty.server.js";

const SHOP = "fixture.myshopify.com";
const plain = value => JSON.parse(JSON.stringify(value));
const PROGRAM = { enabled: true, pointsPerUnit: 5, rewardPoints: 500, rewardValue: 5, pendingDays: 14, wishlistBonus: 0, rewardExpiryDays: 90, pointsExpiryMonths: 12,
  storefrontDisplay: "widget", widgetPosition: "left", rewardsPageHandle: null, currency: "USD" };
const RULES = { enabled: true, display: "widget", pointsPerUnit: 5, rewardPoints: 500, rewardValue: 5, currency: "USD", pendingDays: 14, pointsExpiryMonths: 12 };
const SHOPPER = { balance: { available: 620, pending: 100 }, rewards: [{ code: "WL-BBBB2222", value: 5, currency: "USD", expiresAt: "2027-03-01T00:00:00.000Z" }], pointsExpireOn: "2027-12-01T00:00:00.000Z" };
const body = async response => plain(response?.data ?? response);

function storefront({ customerId = "42", program = PROGRAM, paid = true, scope = "read_discounts,write_discounts", redeem = async () => ({ reward: { code: "WL-AAAA1111", value: 5 } }) } = {}) {
  const calls = { redeem: [] };
  return load("app/routes/api.loyalty.jsx", {
    [path.join(root, "app/utils/storefront.server.js")]: {
      authenticateStorefront: async () => ({ shop: SHOP, customerId, admin: { graphql() {} }, session: { shop: SHOP, scope } }),
      privateHeaders: { "Cache-Control": "private, no-store" },
    },
    [path.join(root, "app/db.server.js")]: { default: { loyaltyProgram: { findUnique: async ({ where }) => { assert.equal(where.shop, SHOP); return program; } } } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => paid },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (shop, fn) => fn({}) },
    [path.join(root, "app/utils/loyalty.server.js")]: {
      ...loyalty,
      customerLoyalty: async (client, shop, customer, program) => { assert.equal(shop, SHOP); assert.equal(customer, "42"); assert.equal(program.rewardPoints, 500); return SHOPPER; },
      redeemReward: async input => { calls.redeem.push(input); return redeem(input); },
    },
    "react-router": { data: (value, init) => ({ data: value, init }) },
  }).then(api => ({ api, calls }));
}
const get = api => api.loader({ request: new Request("https://app.test/api/loyalty") });
const redeem = api => api.action({ request: new Request("https://app.test/api/loyalty", { method: "POST", body: new URLSearchParams({ intent: "redeem" }) }) });

test("signed-in shoppers see their points, the next reward and unused codes; nothing is cached", async () => {
  const { api } = await storefront();
  const response = await get(api);
  assert.equal(response.init.headers["Cache-Control"], "private, no-store");
  assert.deepEqual(await body(response), { ...RULES, signedIn: true, ...SHOPPER, canRedeem: true });
  const noScope = await storefront({ scope: "write_customers" });
  assert.equal((await body(await get(noScope.api))).canRedeem, false, "points show, but spending waits for the discount permission");
});

test("guests see how to earn, and a paused program or unpaid plan shows nothing", async () => {
  const guest = await storefront({ customerId: null });
  assert.deepEqual(await body(await get(guest.api)), { ...RULES, signedIn: false });
  for (const options of [{ program: { ...PROGRAM, enabled: false } }, { program: null }, { paid: false }]) {
    const { api } = await storefront(options);
    assert.deepEqual(await body(await get(api)), { enabled: false });
  }
});

test("redeeming uses the signed customer, the store lock and the granted permissions", async () => {
  const { api, calls } = await storefront();
  const response = await redeem(api);
  assert.equal(response.init.status, 200);
  assert.equal((await body(response)).reward.code, "WL-AAAA1111");
  const [input] = calls.redeem;
  assert.equal(input.shop, SHOP); assert.equal(input.customerId, "42"); assert.deepEqual(Array.from(input.scopes), ["read_discounts", "write_discounts"]);
  assert.equal(typeof input.lock, "function"); assert.equal(input.program.rewardPoints, 500);

  const failing = await storefront({ redeem: async () => ({ error: "You need 500 points for a reward." }) });
  assert.equal((await redeem(failing.api)).init.status, 400);
  const guest = await storefront({ customerId: null });
  const signedOut = await redeem(guest.api);
  assert.equal(signedOut.init.status, 401); assert.equal(guest.calls.redeem.length, 0);
  const paused = await storefront({ paid: false });
  assert.match((await body(await redeem(paused.api))).error, /not available/); assert.equal(paused.calls.redeem.length, 0);
  assert.equal((await api.action({ request: new Request("https://app.test/api/loyalty", { method: "PUT" }) })).status, 405);
});

test("the wishlist page panel shows progress, the redeem button only when allowed, and unused codes", async () => {
  const { readFile } = await import("node:fs/promises");
  const vm = await import("node:vm");
  const window = { wishlist_root_url: "/", wishlist_locale_iso: "en", wishlist_loyalty_translations: { title: "Your rewards" } };
  const document = { readyState: "complete", getElementById: () => null };
  vm.runInNewContext(await readFile(path.join(root, "extensions/theme-extension/assets/loyalty.js"), "utf8"), { window, document, Intl, Date, fetch: async () => { throw new Error("no network in tests"); } });
  const { model } = window.ADWishlistLoyalty;
  const base = { enabled: true, signedIn: true, pointsPerUnit: 5, rewardPoints: 500, rewardValue: 5, currency: "USD", canRedeem: true, rewards: [] };
  assert.equal(model({ enabled: false }), null);
  assert.equal(model(null), null);
  const guest = plain(model({ ...base, signedIn: false }));
  assert.deepEqual(guest.lines, ["Earn 5 points for every $1 you spend.", "Sign in to earn points on every order."]);
  assert.equal(guest.action, null);
  const short = plain(model({ ...base, balance: { available: 320, pending: 40 } }));
  assert.deepEqual(short.lines, ["You have 320 points", "40 more points on the way", "180 more points to a $5 reward"]);
  assert.equal(short.progress, 64); assert.equal(short.action, null);
  const ready = plain(model({ ...base, balance: { available: 650, pending: 0 }, rewards: [{ code: "WL-AAAA1111", value: 5, currency: "USD", expiresAt: "2027-03-01T00:00:00.000Z" }] }));
  assert.equal(ready.progress, 100); assert.equal(ready.action, "Get $5 off for 500 points");
  assert.equal(ready.codes[0].label, "$5 off: WL-AAAA1111");
  assert.equal(plain(model({ ...base, canRedeem: false, balance: { available: 650, pending: 0 } })).action, null, "no button until discount codes are allowed");
  assert.equal(plain(model({ ...base, balance: { available: -30, pending: 0 } })).progress, 0, "a negative balance after a refund shows as empty");
});

test("every storefront page learns where to show the program from the customization it already loads", async () => {
  const run = async ({ program = PROGRAM, paid = true } = {}) => {
    const calls = { paid: 0 };
    const api = await load("app/routes/api.customization.jsx", {
      [path.join(root, "app/utils/storefront.server.js")]: { authenticateStorefront: async () => ({ shop: SHOP }), privateHeaders: { "Cache-Control": "private, no-store" } },
      [path.join(root, "app/db.server.js")]: { default: { customization: { findUnique: async () => ({ id: "c1", cardIconColor: "#ff0000" }) }, loyaltyProgram: { findUnique: async ({ where }) => { assert.equal(where.shop, SHOP); return program; } } } },
      [path.join(root, "app/utils/rollout.server.js")]: { roadmapForShop: () => false },
      [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => { calls.paid++; return paid; } },
      "react-router": { data: (value, init) => ({ data: value, init }) },
    });
    const response = await api.loader({ request: new Request("https://app.test/api/customization") });
    return { json: plain(response.data), calls };
  };
  const widget = await run();
  assert.equal(widget.json.cardIconColor, "#ff0000", "the existing customization is unchanged");
  assert.deepEqual(widget.json.loyalty, { display: "widget", position: "left", pageHandle: null });
  assert.deepEqual((await run({ program: { ...PROGRAM, storefrontDisplay: "page", rewardsPageHandle: "rewards", widgetPosition: "right" } })).json.loyalty, { display: "page", position: "right", pageHandle: "rewards" });
  for (const options of [{ program: null }, { program: { ...PROGRAM, enabled: false } }, { program: { ...PROGRAM, storefrontDisplay: "none" } }]) {
    const result = await run(options);
    assert.equal(result.json.loyalty, null);
    assert.equal(result.calls.paid, 0, "no plan lookup when nothing would show");
  }
  assert.equal((await run({ paid: false })).json.loyalty, null);
});

function customerAccount({ customerId = "42", program = PROGRAM, paid = true, installed = true, scope = "read_discounts,write_discounts" } = {}) {
  const calls = { redeem: [], cors: 0 };
  return load("app/routes/api.customer.loyalty.jsx", {
    [path.join(root, "app/shopify.server.js")]: {
      authenticate: { public: { customerAccount: async () => ({ sessionToken: { dest: "https://fixture.myshopify.com", sub: customerId ? `gid://shopify/Customer/${customerId}` : null },
        cors: response => { calls.cors++; response.headers.set("X-Test-Cors", "applied"); return response; } }) } },
      unauthenticated: { admin: async shop => { assert.equal(shop, SHOP); if (!installed) throw new Error("No offline session"); return { admin: { graphql() {} }, session: { shop, scope } }; } },
    },
    [path.join(root, "app/db.server.js")]: { default: { loyaltyProgram: { findUnique: async ({ where }) => { assert.equal(where.shop, SHOP); return program; } },
      session: { findFirst: async ({ where }) => { assert.equal(where.shop, SHOP); return installed ? { scope } : null; } } } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => paid },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (shop, fn) => fn({}) },
    [path.join(root, "app/utils/loyalty.server.js")]: { ...loyalty, customerLoyalty: async (client, shop, customer) => { assert.equal(shop, SHOP); assert.equal(customer, "42"); return SHOPPER; },
      redeemReward: async input => { calls.redeem.push(input); return { reward: { code: "WL-CCCC3333", value: 5 } }; } },
  }).then(api => ({ api, calls }));
}

test("customer accounts show the signed-in customer's points, codes and rules, whatever the storefront setting", async () => {
  const { api } = await customerAccount({ program: { ...PROGRAM, storefrontDisplay: "none" } });
  const response = await api.loader({ request: new Request("https://app.test/api/customer/loyalty?customerId=999") });
  assert.equal(response.status, 200); assert.equal(response.headers.get("X-Test-Cors"), "applied"); assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await response.json(), { ...RULES, display: "none", signedIn: true, ...SHOPPER, canRedeem: true, rewardsUrl: null });
  const page = await customerAccount({ program: { ...PROGRAM, storefrontDisplay: "page", rewardsPageHandle: "rewards" } });
  assert.equal((await (await page.api.loader({ request: new Request("https://app.test/api/customer/loyalty") })).json()).rewardsUrl, "https://fixture.myshopify.com/pages/rewards");
  const signedOut = await customerAccount({ customerId: null });
  assert.equal((await signedOut.api.loader({ request: new Request("https://app.test/api/customer/loyalty") })).status, 401);
  for (const options of [{ program: { ...PROGRAM, enabled: false } }, { paid: false }]) {
    const closed = await customerAccount(options);
    assert.deepEqual(await (await closed.api.loader({ request: new Request("https://app.test/api/customer/loyalty") })).json(), { enabled: false });
  }
});

test("customers redeem from their account with the store's own permissions, under the store lock", async () => {
  const { api, calls } = await customerAccount();
  const response = await api.action({ request: new Request("https://app.test/api/customer/loyalty", { method: "POST" }) });
  assert.equal(response.status, 200); assert.equal((await response.json()).reward.code, "WL-CCCC3333"); assert.equal(response.headers.get("X-Test-Cors"), "applied");
  const [input] = calls.redeem;
  assert.equal(input.shop, SHOP); assert.equal(input.customerId, "42"); assert.deepEqual(Array.from(input.scopes), ["read_discounts", "write_discounts"]); assert.equal(typeof input.lock, "function");
  const signedOut = await customerAccount({ customerId: null });
  assert.equal((await signedOut.api.action({ request: new Request("https://app.test/api/customer/loyalty", { method: "POST" }) })).status, 401);
  const uninstalled = await customerAccount({ installed: false });
  const failed = await uninstalled.api.action({ request: new Request("https://app.test/api/customer/loyalty", { method: "POST" }) });
  assert.equal(failed.status, 400); assert.match((await failed.json()).error, /not available/); assert.equal(uninstalled.calls.redeem.length, 0);
  assert.equal((await api.action({ request: new Request("https://app.test/api/customer/loyalty", { method: "PUT" }) })).status, 405);
});

// A tiny stand-in for the browser page, enough for loyalty.js.
function fakePage() {
  class Node {
    constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.attributes = {}; this.listeners = {}; this.style = {}; this.hidden = false; this._text = ""; this.className = ""; this.parentElement = null; }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(" "); }
    set textContent(value) { this._text = String(value); this.children = []; }
    appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
    prepend(child) { child.parentElement = this; this.children.unshift(child); return child; }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) { return name in this.attributes ? this.attributes[name] : null; }
    addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
    fire(type, event = {}) { for (const listener of this.listeners[type] || []) listener({ preventDefault() {}, ...event }); }
    focus() { page.document.activeElement = this; }
    querySelector() { return null; }
    closest() { return null; }
  }
  const all = node => [node, ...node.children.flatMap(all)];
  const page = { requests: [], state: null, document: { readyState: "complete", body: new Node("body"), activeElement: null, listeners: {},
    createElement: tag => new Node(tag),
    getElementById: id => all(page.document.body).find(node => node.id === id) || null,
    querySelector: () => null,
    addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); },
  } };
  page.find = test => all(page.document.body).find(test);
  page.fetch = async (url, options = {}) => { page.requests.push({ url, method: options.method || "GET" }); return { ok: (page.status ?? 200) < 400, json: async () => page.state }; };
  return page;
}
const settle = () => new Promise(resolve => setImmediate(resolve));
async function runLoyaltyScript(page, window) {
  const { readFile } = await import("node:fs/promises");
  const vm = await import("node:vm");
  const source = await readFile(path.join(root, "extensions/theme-extension/assets/loyalty.js"), "utf8");
  const context = { window, document: page.document, Intl, Date, fetch: page.fetch, navigator: {} };
  vm.runInNewContext(source, context);
  return () => vm.runInNewContext(source, context);
}
const STATE = { enabled: true, display: "widget", signedIn: true, pointsPerUnit: 5, rewardPoints: 500, rewardValue: 5, currency: "USD", pendingDays: 14, pointsExpiryMonths: 12,
  balance: { available: 320, pending: 0 }, canRedeem: true, rewards: [], pointsExpireOn: "2027-12-01T00:00:00.000Z" };

test("the floating Rewards button opens a panel, loads points only when opened, and closes with Escape", async () => {
  const page = fakePage();
  page.state = STATE;
  const window = { wishlist_root_url: "/fr/", wishlist_locale_iso: "en", wishlist_loyalty_mode: { display: "widget", position: "right" } };
  const runAgain = await runLoyaltyScript(page, window);
  const launcher = page.document.getElementById("adw-loyalty-launcher");
  const panel = page.document.getElementById("adw-loyalty-panel");
  assert.ok(launcher && panel);
  assert.match(launcher.className, /--right/);
  assert.equal(launcher.textContent.trim(), "Rewards");
  assert.equal(launcher.getAttribute("aria-expanded"), "false"); assert.equal(launcher.getAttribute("aria-controls"), "adw-loyalty-panel");
  assert.equal(panel.hidden, true); assert.equal(panel.getAttribute("role"), "dialog");
  assert.equal(page.requests.length, 0, "no request until a shopper opens it");
  launcher.fire("click");
  await settle(); await settle();
  assert.equal(panel.hidden, false); assert.equal(launcher.getAttribute("aria-expanded"), "true");
  assert.deepEqual(page.requests, [{ url: "/fr/apps/wishlist/loyalty", method: "GET" }]);
  assert.match(panel.textContent, /You have 320 points/);
  assert.match(panel.textContent, /How it works/);
  assert.match(panel.textContent, /500 points = \$5 off your order/);
  assert.match(panel.textContent, /expire on/);
  for (const listener of page.document.listeners.keydown) listener({ key: "Escape" });
  assert.equal(panel.hidden, true); assert.equal(page.document.activeElement, launcher, "focus returns to the button");
  launcher.fire("click"); await settle();
  assert.equal(page.requests.length, 1, "opening again reuses what was loaded");
  runAgain();
  assert.equal(page.find(node => node.id === "adw-loyalty-launcher" && node !== launcher), undefined, "loading the script twice adds no second button");
});

test("the Rewards page shows the program to guests with a sign-in link, and the wishlist panel honors 'customer accounts only'", async () => {
  const page = fakePage();
  page.state = { ...STATE, display: "page", signedIn: false, balance: undefined, pointsExpireOn: undefined };
  const window = { wishlist_root_url: "/", wishlist_loyalty_mode: { display: "page", position: "left" }, wishlist_loyalty_login_url: "/account/login" };
  await runLoyaltyScript(page, window);
  await settle(); await settle();
  const section = page.document.getElementById("adw-loyalty-page");
  assert.ok(section); assert.match(section.className, /wishlist-loyalty--page/);
  assert.equal(page.requests.length, 1);
  assert.match(section.textContent, /Earn 5 points for every \$1 you spend/);
  assert.match(section.textContent, /Points can be used 14 days after your order is paid/);
  assert.match(section.textContent, /Points expire after 12 months/);
  const link = page.find(node => node.tagName === "A");
  assert.equal(link.href, "/account/login");

  const { model } = window.ADWishlistLoyalty;
  assert.equal(model({ ...STATE, display: "none" }, "panel"), null, "the wishlist-page panel hides when the store chose customer accounts only");
  assert.ok(model({ ...STATE, display: "none" }, "widget"));
  assert.deepEqual(plain(model({ ...STATE, pointsExpiryMonths: 0, pendingDays: 0 }, "page")).rules, ["Earn 5 points for every $1 you spend.", "500 points = $5 off your order"]);
});

test("the app embed loads loyalty code only when the store shows it, and every text has a translation", async () => {
  const { readFile } = await import("node:fs/promises");
  const embed = await readFile(path.join(root, "extensions/theme-extension/blocks/wishlist_in_products.liquid"), "utf8");
  const snippet = await readFile(path.join(root, "extensions/theme-extension/snippets/wishlistIconInProducts.liquid"), "utf8");
  const config = await readFile(path.join(root, "extensions/theme-extension/snippets/loyalty-config.liquid"), "utf8");
  const pageBlock = await readFile(path.join(root, "extensions/theme-extension/blocks/wishlist_page.liquid"), "utf8");
  assert.match(snippet, /window\.ADWishlistLoyaltyConfig = data\.loyalty \|\| null/);
  assert.match(snippet, /new CustomEvent\('adwishlist:loyalty'/);
  assert.match(embed, /adwishlist:loyalty/); assert.match(embed, /'loyalty\.js' \| asset_url/); assert.match(embed, /render 'loyalty-config'/);
  assert.doesNotMatch(embed, /<script src="\{\{ 'loyalty\.js'/, "the embed never loads loyalty.js up front");
  assert.match(pageBlock, /render 'loyalty-config'/);
  const keys = [...config.matchAll(/'wishlist\.loyalty\.(\w+)' \| t/g)].map(match => match[1]);
  assert.ok(keys.length >= 20, `found ${keys.length} keys`);
  for (const language of ["en.default", "fr", "de", "es", "it", "pt"]) {
    const locale = JSON.parse(await readFile(path.join(root, `extensions/theme-extension/locales/${language}.json`), "utf8"));
    for (const key of keys) assert.equal(typeof locale.wishlist.loyalty[key], "string", `${language}: wishlist.loyalty.${key}`);
  }
  const english = JSON.parse(await readFile(path.join(root, "extensions/theme-extension/locales/en.default.json"), "utf8")).wishlist.loyalty;
  const script = await readFile(path.join(root, "extensions/theme-extension/assets/loyalty.js"), "utf8");
  for (const key of keys) assert.match(script, new RegExp(`\\b${key}: ${JSON.stringify(english[key]).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), `loyalty.js default for ${key} matches English`);
});

test("a Rewards panel that failed to load says so and tries again when reopened", async () => {
  const page = fakePage(), window = { wishlist_root_url: "/", wishlist_loyalty_mode: { display: "widget", position: "left" } };
  await runLoyaltyScript(page, window);
  const answer = page.state; page.status = 500;
  const launcher = page.document.getElementById("adw-loyalty-launcher"), panel = page.document.getElementById("adw-loyalty-panel");
  launcher.fire("click"); await settle(); await settle();
  assert.match(panel.textContent, /Something went wrong/);
  launcher.fire("click"); page.status = 200; page.state = answer || STATE;
  launcher.fire("click"); await settle(); await settle();
  assert.match(panel.textContent, /You have 320 points/);
});

test("escaped translations read normally, and deleting a coupon shows a loader without a browser alert", async () => {
  const { readFile } = await import("node:fs/promises");
  const vm = await import("node:vm");
  const source = await readFile(path.join(root, "extensions/theme-extension/assets/loyalty.js"), "utf8");
  // Shopify's `t` filter escapes apostrophes; the panel sets textContent, so it must decode.
  const window = { wishlist_root_url: "/", wishlist_locale_iso: "en", wishlist_loyalty_translations: { sign_in: "Sign in &amp; you&#39;ll earn &quot;points&quot;" } };
  vm.runInNewContext(source, { window, document: { readyState: "complete", getElementById: () => null }, Intl, Date, fetch: async () => { throw new Error("no network in tests"); } });
  const guest = JSON.parse(JSON.stringify(window.ADWishlistLoyalty.model({ enabled: true, signedIn: false, pointsPerUnit: 5, rewardPoints: 500, rewardValue: 5, currency: "USD", rewards: [] })));
  assert.equal(guest.lines[1], "Sign in & you'll earn \"points\"");
  assert.doesNotMatch(source, /window\.confirm|confirm\(/, "no browser confirmation before deleting");
  const remove = source.slice(source.indexOf("function deleteReward"), source.indexOf("// Floating button."));
  assert.match(remove, /classList\.add\("is-loading"\)/); assert.match(remove, /aria-busy/); assert.match(remove, /text\("deleting"\)/);
  const css = await readFile(path.join(root, "extensions/theme-extension/assets/loyalty.css"), "utf8");
  assert.match(css, /\.wishlist-loyalty__delete\.is-loading::before/);
});
