import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { load, root } from "./helpers/modules.mjs";

const SHOP = "fixture.myshopify.com";
const plain = value => JSON.parse(JSON.stringify(value));
const ext = name => readFile(path.join(root, "extensions/theme-extension", name), "utf8");

// The storefront route with a made-up store, shopper and Shopify.
async function storefront({ customerId = "42", state = "NOT_SUBSCRIBED", settings = {}, active = true, paid = true, ready = true, wishlists = [{ id: "w1", emailPreference: null }], refuse = false, offline = false } = {}) {
  const calls = { consent: [], preferences: [], reads: 0 };
  const admin = { graphql: async (query, { variables }) => {
    if (offline) throw new Error("offline");
    if (query.includes("customerEmailMarketingConsentUpdate")) {
      calls.consent.push(variables.input);
      return { json: async () => ({ data: { customerEmailMarketingConsentUpdate: { customer: null, userErrors: refuse ? [{ field: null, message: "private detail" }] : [] } } }) };
    }
    assert.equal(variables.id, "gid://shopify/Customer/42"); calls.reads++;
    return { json: async () => ({ data: { customer: { defaultEmailAddress: state ? { emailAddress: "shopper@example.test", marketingState: state } : null } } }) };
  } };
  const db = {
    settings: { findUnique: async ({ where }) => { assert.equal(where.shop, SHOP); return settings && { marketingAskShoppers: true, ...settings }; } },
    emailAutomation: { findFirst: async ({ where }) => { assert.equal(where.shop, SHOP); assert.equal(where.active, true); return active ? { id: "a1" } : null; } },
    wishlist: { findMany: async ({ where }) => { assert.equal(where.shop, SHOP); assert.deepEqual([...where.customerId.in], ["42", "gid://shopify/Customer/42"]); return wishlists; } },
    emailPreference: { upsert: async input => { calls.preferences.push([input.where.wishlistId, input.update.subscribed, input.create.subscribed, /^[a-f0-9]{48}$/.test(input.create.unsubscribeToken)]); } },
  };
  const api = await load("app/routes/api.email-updates.jsx", {
    [path.join(root, "app/utils/storefront.server.js")]: { authenticateStorefront: async () => ({ shop: SHOP, customerId, admin }), privateHeaders: { "Cache-Control": "private, no-store" } },
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => paid },
    [path.join(root, "app/utils/marketing-emails.server.js")]: { sendingStatus: () => ({ connected: ready, ready }) },
    "react-router": { data: (value, init) => ({ data: value, init }) },
  });
  const read = async () => plain((await api.loader({ request: new Request("https://app.test/api/email-updates") })).data);
  const choose = async (body, type = "application/json") => {
    const response = await api.action({ request: new Request("https://app.test/api/email-updates", { method: "POST", headers: { "Content-Type": type }, body: typeof body === "string" ? body : JSON.stringify(body) }) });
    return { status: response.init.status, ...plain(response.data) };
  };
  return { api, calls, read, choose };
}

test("the box shows the shopper's real choice and only asks people who never chose", async () => {
  const shown = async options => (await storefront(options)).read();
  assert.deepEqual(await shown(), { show: true, on: false, ask: true, signup: true });
  assert.deepEqual(await shown({ state: "SUBSCRIBED" }), { show: true, on: true, ask: false, signup: false });
  assert.deepEqual(await shown({ state: "UNSUBSCRIBED" }), { show: true, on: false, ask: false, signup: true }, "someone who left is never asked again");
  const left = [{ id: "w1", emailPreference: { subscribed: false } }];
  assert.deepEqual(await shown({ state: "SUBSCRIBED", wishlists: left }), { show: true, on: false, ask: false, signup: false }, "unsubscribed from wishlist emails only");
  assert.deepEqual(await shown({ wishlists: left }), { show: true, on: false, ask: false, signup: true });
});

test("the box stays hidden when the store could not send, or the shopper cannot choose", async () => {
  for (const options of [{ customerId: null }, { settings: null }, { settings: { marketingAskShoppers: false } }, { active: false }, { ready: false }, { paid: false }, { wishlists: [] }]) {
    const { read, calls } = await storefront(options);
    assert.deepEqual(await read(), { show: false }, JSON.stringify(options)); assert.equal(calls.reads, 0, "Shopify is not asked for nothing");
  }
  for (const state of ["PENDING", "INVALID", "REDACTED", null]) assert.deepEqual(await (await storefront({ state })).read(), { show: false }, String(state));
  const down = await storefront({ offline: true });
  assert.deepEqual(await down.read(), { show: false });
});

test("new consent cannot bypass Shopify's newsletter form; wishlist unsubscribe stays independent", async () => {
  const { choose, calls } = await storefront({ wishlists: [{ id: "w1", emailPreference: null }, { id: "w2", emailPreference: null }] });
  assert.deepEqual(await choose({ on: true, customerId: "999" }), { status: 409, error: "signup_required" });
  assert.deepEqual(calls.consent, []);
  assert.deepEqual(calls.preferences, []);

  const back = await storefront({ state: "SUBSCRIBED", wishlists: [{ id: "w1", emailPreference: { subscribed: false } }] });
  assert.equal((await back.choose({ on: true })).on, true); assert.equal(back.calls.consent.length, 0, "already subscribed in Shopify"); assert.equal(back.calls.preferences[0][1], true);

  const off = await storefront({ state: "SUBSCRIBED", settings: { marketingAskShoppers: false }, active: false });
  assert.deepEqual(await off.choose({ on: false }), { status: 200, on: false }, "leaving works even when the box is switched off");
  assert.equal(off.calls.consent.length, 0); assert.deepEqual(off.calls.preferences, [["w1", false, false, true]]);
});

test("a choice is refused without a sign-in, from another website, or when nothing can be sent", async () => {
  const guest = await storefront({ customerId: null });
  assert.equal((await guest.choose({ on: true })).status, 401);
  const { choose, calls } = await storefront();
  assert.equal((await choose("on=true", "application/x-www-form-urlencoded")).status, 415);
  for (const bad of ["{", "null", { on: "true" }, {}]) assert.equal((await choose(bad)).status, 400);
  assert.equal(calls.consent.length + calls.preferences.length, 0);
  const closed = await storefront({ active: false });
  assert.equal((await closed.choose({ on: true })).status, 409); assert.equal(closed.calls.consent.length, 0);
  for (const options of [{ offline: true }]) {
    const failing = await storefront(options), answer = await failing.choose({ on: true });
    assert.deepEqual(answer, { status: 502, error: "Could not be saved" }, "Shopify's wording is not passed on"); assert.equal(failing.calls.preferences.length, 0, "not recorded as on");
  }
});

// A page with just enough of the browser for email-updates.js.
function page({ wishlist = false, state = { show: true, on: false, ask: true }, config = {}, local = {}, blocked = false } = {}) {
  const requests = [], timers = [], listeners = {};
  let answer = { ok: true };
  class Node {
    constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, events: {}, className: "", own: "" }); }
    get textContent() { return this.own + this.children.map(child => child.textContent).join(" "); }
    set textContent(value) { this.own = String(value); this.children = []; }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    // Like the DOM: a missing reference node (null or undefined nextSibling) appends.
    insertBefore(child, before) { child.parentNode = this; const at = before ? this.children.indexOf(before) : -1; if (at < 0) this.children.push(child); else this.children.splice(at, 0, child); }
    remove() { this.parentNode.children = this.parentNode.children.filter(child => child !== this); }
    addEventListener(name, handler) { this.events[name] = handler; }
    all() { return [this, ...this.children.flatMap(child => child.all())]; }
  }
  const body = new Node("body"), wrapper = body.appendChild(new Node("div"));
  if (wishlist) wrapper.appendChild(new Node("div")).id = "wishlist-grid-container";
  const storage = values => blocked ? { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } } : { getItem: key => values[key] ?? null, setItem: (key, value) => { values[key] = value; } };
  const window = { localStorage: storage(local), sessionStorage: storage({}), wishlist_email_updates: { customer: 42, subscribed: false, shop: "My $& Store", root: "/fr", text: {}, ...config } };
  const document = { body, createElement: tag => new Node(tag), getElementById: id => body.all().find(node => node.id === id) || null, addEventListener: (name, handler) => { (listeners[name] ??= []).push(handler); } };
  const fetch = async (url, options = {}) => { requests.push([options.method || "GET", url, options.body]); return { ok: options.method ? answer.ok : true, json: async () => options.method ? {} : state }; };
  return { window, local, requests, timers, body, wrapper, setAnswer: value => { answer = value; },
    run: async () => { vm.runInNewContext(await ext("assets/email-updates.js"), { window, document, fetch, setTimeout: handler => timers.push(handler) }); await settle(); },
    fire: async name => { for (const handler of listeners[name] || []) handler(); await settle(); },
    box: () => body.all().find(node => /wishlist-email-updates(?: |$)/.test(node.className)), find: test => body.all().find(test) };
}
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const tick = async (view, checked) => { const input = view.find(node => node.type === "checkbox"); input.checked = checked; input.events.change(); await settle(); return input; };

test("after a save the box asks once, starts unticked, and ticking it signs the shopper up", async () => {
  const view = page({ config: { saved: true } });
  await view.run();
  assert.deepEqual(view.requests, [["GET", "/fr/apps/wishlist/email-updates", undefined]]);
  const box = view.box(); assert.match(box.className, /--ask/);
  assert.match(box.textContent, /Email me about my saved items/); assert.match(box.textContent, /wishlist emails only/);
  assert.equal(view.find(node => node.type === "checkbox").checked, false, "never ticked in advance");
  await view.fire("wishlist:saved"); assert.equal(view.requests.length, 1, "a second save does not ask again");
  const input = await tick(view, true);
  assert.deepEqual(view.requests[1], ["POST", "/fr/apps/wishlist/email-updates", '{"on":true}']);
  assert.match(box.textContent, /Done\. We'll email you/); assert.equal(input.disabled, false);
  view.timers[0](); assert.equal(view.box(), undefined, "it leaves by itself");
});

test("closing the box is final, and subscribers or people who left are not asked", async () => {
  const view = page({ config: { saved: true } });
  await view.run();
  view.find(node => node.tagName === "BUTTON").events.click(); assert.equal(view.box(), undefined);
  const later = page({ config: { saved: true }, local: view.local });
  await later.run(); assert.equal(later.requests.length, 0);
  for (const options of [{ config: { saved: true, subscribed: true } }, { config: { saved: true }, state: { show: true, on: false, ask: false } }, { config: { saved: true }, state: { show: false } }]) {
    const quiet = page(options); await quiet.run(); assert.equal(quiet.box(), undefined, JSON.stringify(options));
  }
  const blocked = page({ config: { saved: true }, blocked: true }); await blocked.run(); assert.ok(blocked.box(), "works when the browser blocks storage");
});

test("the wishlist page shows the box below the list, follows the choice, and undoes a failed one", async () => {
  const view = page({ wishlist: true, state: { show: true, on: true, ask: false } });
  await view.run(); assert.equal(view.requests.length, 0, "waits until the list belongs to the shopper");
  await view.fire("wishlist:loaded"); await view.fire("wishlist:loaded");
  assert.deepEqual(view.wrapper.children.map(node => node.id), ["wishlist-grid-container", "wishlist-email-updates"]);
  assert.doesNotMatch(view.box().className, /--ask/); assert.equal(view.find(node => node.tagName === "BUTTON"), undefined);
  assert.equal(view.find(node => node.type === "checkbox").checked, true);
  await tick(view, false); assert.match(view.box().textContent, /won't get wishlist emails/); assert.ok(view.box(), "the page box stays");
  view.setAnswer({ ok: false });
  const input = await tick(view, true); assert.equal(input.checked, false); assert.match(view.box().textContent, /didn't work/);
  await view.fire("wishlist:saved"); assert.equal(view.body.all().filter(node => /--ask/.test(node.className)).length, 0);
});

test("the theme loads the box only for signed-in shoppers, with every text translated", async () => {
  const snippet = await ext("snippets/email-updates.liquid"), script = await ext("assets/email-updates.js");
  assert.match(snippet, /\{%- if customer and customer\.email != blank -%\}/); assert.doesNotMatch(snippet, /<script src=|stylesheet_tag/, "its files load only when needed");
  for (const block of ["wishlist_in_products", "wishlist_page"]) assert.match(await ext(`blocks/${block}.liquid`), /render 'email-updates', block_id: block.id/);
  assert.match(await ext("assets/wishlist.js"), /renderWishlist\(items\);[\s\S]{0,200}new CustomEvent\("wishlist:loaded"\)/);
  const keys = [...snippet.matchAll(/'wishlist\.email_updates\.(\w+)' \| t/g)].map(match => match[1]);
  assert.ok(keys.includes("subscribe") && keys.includes("confirmation") && keys.includes("preference"));
  for (const language of ["en.default", "fr", "de", "es", "it", "pt"]) {
    const texts = JSON.parse(await ext(`locales/${language}.json`)).wishlist.email_updates;
    for (const key of keys) { assert.equal(typeof texts[key], "string", `${language}: ${key}`); if (language === "en.default" && !["subscribe", "confirmation"].includes(key)) assert.ok(script.includes(`${key}: ${JSON.stringify(texts[key])}`), key); }
    assert.match(texts.detail, /\{shop\}/, language);
  }
});

test("the signup uses a real native customer form and never declares confirmation complete", async () => {
  const snippet = await ext("snippets/email-updates.liquid");
  assert.match(snippet, /form 'customer'/);
  assert.match(snippet, /name="contact\[email\]" value="\{\{ customer\.email \| escape \}\}"/);
  assert.match(snippet, /type="checkbox" required/);
  assert.doesNotMatch(snippet, /checked(?:=|\s|>)/);
  assert.match(snippet, /form\.errors/);
  assert.match(snippet, /form\.posted_successfully\?/);
  const pending = await storefront({ state: "PENDING" });
  assert.equal((await pending.choose({ on: true })).status, 409);
  assert.equal(pending.calls.consent.length + pending.calls.preferences.length, 0);
});
