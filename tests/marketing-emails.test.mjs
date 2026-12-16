import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";
import * as design from "../app/utils/marketing-email.js";

const SHOP = "fixture.myshopify.com";
const NOW = new Date("2026-12-13T12:00:00Z");
const ago = minutes => new Date(NOW.getTime() - minutes * 60000);
const isDate = value => Object.prototype.toString.call(value) === "[object Date]";

// The store's own connected Brevo account.
const OWN = { brevoApiKey: "test-key-not-real", emailSender: "wishlist@example.test" };

// A tiny in-memory stand-in for the Prisma calls the sender makes.
function memoryDb({ automations = [], wishlists = [], items = [], purchases = [], jobs = [], settings = {}, preferences = [] } = {}) {
  const state = { automations, wishlists, items, purchases, jobs, settings: settings ? [{ shop: SHOP, ...OWN, ...settings }] : [], preferences, lists: [], members: [] };
  let sequence = 0;
  const matches = (row, where = {}) => Object.entries(where).every(([key, condition]) => {
    if (key === "wishlist") return matches(state.wishlists.find(wishlist => wishlist.id === row.wishlistId) || {}, condition);
    const value = row[key];
    if (condition && typeof condition === "object" && !isDate(condition)) {
      if ("in" in condition && !condition.in.includes(value)) return false;
      if ("not" in condition && (condition.not === null ? value == null : value === condition.not)) return false;
      if ("lte" in condition && !(value != null && +new Date(value) <= +new Date(condition.lte))) return false;
      if ("lt" in condition && !(value != null && (typeof value === "number" ? value < condition.lt : +new Date(value) < +new Date(condition.lt)))) return false;
      if ("gte" in condition && !(value != null && +new Date(value) >= +new Date(condition.gte))) return false;
      return true;
    }
    return isDate(condition) ? +new Date(value) === +condition : value === condition;
  });
  const apply = (row, data) => { for (const [key, value] of Object.entries(data)) row[key] = value && typeof value === "object" && "increment" in value ? (row[key] || 0) + value.increment
    : value && typeof value === "object" && "decrement" in value ? (row[key] || 0) - value.decrement : value; };
  const table = (rows, { unique } = {}) => ({
    findMany: async ({ where, take, skip = 0, distinct } = {}) => {
      let found = rows().filter(row => matches(row, where)).slice(skip);
      if (distinct) { const seen = new Set(); found = found.filter(row => { const key = distinct.map(field => row[field]).join("|"); return !seen.has(key) && seen.add(key); }); }
      return (take ? found.slice(0, take) : found).map(row => ({ ...row }));
    },
    findFirst: async ({ where } = {}) => { const row = rows().find(entry => matches(entry, where)); return row ? { ...row } : null; },
    findUnique: async ({ where } = {}) => { const row = rows().find(entry => matches(entry, where)); return row ? { ...row } : null; },
    count: async ({ where } = {}) => rows().filter(row => matches(row, where)).length,
    updateMany: async ({ where, data }) => { let count = 0; for (const row of rows()) if (matches(row, where)) { apply(row, data); count++; } return { count }; },
    createMany: async ({ data }) => {
      let count = 0;
      for (const entry of data) {
        if (unique && rows().some(row => unique.every(field => row[field] === entry[field]))) continue;
        rows().push({ id: `row-${++sequence}`, status: "pending", attempts: 0, reason: null, lockedUntil: null, messageId: null, sentAt: null, createdAt: NOW, ...entry }); count++;
      }
      return { count };
    },
    upsert: async ({ where, create, update }) => {
      const row = rows().find(entry => matches(entry, where));
      if (row) { apply(row, update); return { ...row }; }
      const created = { id: `row-${++sequence}`, ...create }; rows().push(created); return { ...created };
    },
  });
  const client = {
    state,
    emailAutomation: table(() => state.automations),
    marketingEmailJob: table(() => state.jobs, { unique: ["shop", "kind", "itemId", "triggerKey"] }),
    wishlistItem: table(() => state.items),
    analytics: table(() => state.purchases),
    settings: { ...table(() => state.settings), upsert: async ({ where, create }) => { if (!state.settings.some(row => row.shop === where.shop)) state.settings.push({ marketingTestDate: "", marketingTestCount: 0, ...create }); return state.settings[0]; } },
    emailPreference: table(() => state.preferences),
    customerList: { ...table(() => state.lists), findFirst: async ({ where, include }) => {
      const list = state.lists.find(row => matches(row, where));
      return list ? { ...list, members: include?.members ? state.members.filter(member => member.listId === list.id && matches(member, include.members.where)) : undefined } : null;
    } },
    customerListMember: table(() => state.members),
    wishlist: {
      findFirst: async ({ where }) => {
        const wishlist = state.wishlists.find(row => matches(row, where));
        return wishlist ? { ...wishlist, items: state.items.filter(item => item.wishlistId === wishlist.id).map(item => ({ ...item })), emailPreference: state.preferences.find(row => row.wishlistId === wishlist.id) || null } : null;
      },
      findMany: async ({ where }) => state.wishlists.filter(row => matches(row, where)).map(row => ({ ...row, items: state.items.filter(item => item.wishlistId === row.id) })),
    },
  };
  client.analytics.groupBy = async () => [];
  return client;
}

function shopifyAdmin({ customers = {}, unavailable = [], inventory = {}, untracked = [] } = {}) {
  const calls = [];
  const admin = { graphql: async (query, options = {}) => {
    calls.push(query);
    const reply = data => ({ json: async () => ({ data }) });
    if (query.includes("MarketingShopProfile")) return reply({ shop: { name: "Fixture & Co", contactEmail: "owner@example.test", currencyCode: "USD", primaryDomain: { url: "https://fixture.example" } } });
    if (query.includes("MarketingCustomer")) return reply({ customer: customers[options.variables.id.split("/").pop()] || null });
    // InventoryItem needs read_inventory OR read_products (Shopify docs), and the app has read_products.
    if (query.includes("MarketingVariants")) assert.match(query, /inventoryItem \{ tracked \}/, "low stock needs to know whether stock is tracked");
    if (query.includes("MarketingVariants")) return reply({ nodes: options.variables.ids.map(id => ({ id, title: "Default Title", price: "40.00", availableForSale: !unavailable.includes(id.split("/").pop()), image: null,
      inventoryQuantity: inventory[id.split("/").pop()] ?? 50, inventoryPolicy: "DENY", inventoryItem: { tracked: !untracked.includes(id.split("/").pop()) },
      product: { title: `Product <${id.split("/").pop()}>`, handle: `product-${id.split("/").pop()}`, status: "ACTIVE", featuredImage: null } })) });
    if (query.includes("MarketingSampleProducts")) return reply({ products: { nodes: [{ title: "Sample dress", handle: "sample", featuredImage: null, variants: { nodes: [{ id: "gid://shopify/ProductVariant/9", title: "M", price: "10.00" }] } }] } });
    throw new Error(`Unexpected query ${query.slice(0, 60)}`);
  } };
  return { admin, calls };
}

function brevo({ fail = false } = {}) {
  const sent = [];
  const transport = async (url, options) => { sent.push({ url, ...options, body: JSON.parse(options.body) }); return fail ? new Response("{}", { status: 400 }) : Response.json({ messageId: `<m${sent.length}@brevo>` }, { status: 201 }); };
  return { sent, transport };
}

async function sender({ planCalls = { count: 0 }, paid = true, admin } = {}) {
  return load("app/utils/marketing-emails.server.js", {
    [path.join(root, "app/db.server.js")]: { default: {} },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async shop => { assert.equal(shop, SHOP); return { admin }; } } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async shop => { assert.equal(shop, SHOP); planCalls.count++; return paid; } },
  }, { AbortSignal });
}
const subscribed = (first, email) => ({ firstName: first, lastName: "Test", defaultEmailAddress: { emailAddress: email, marketingState: "SUBSCRIBED" } });

test("designs are validated: unsafe links, colors and HTML never reach the email", () => {
  const unsafe = design.defaultDesign("first_reminder");
  unsafe.style.accentColor = "red;background:url(x)";
  unsafe.blocks.find(block => block.type === "button").url = "javascript:alert(1)";
  unsafe.blocks.find(block => block.type === "heading").text = "<script>alert(1)</script> Hi {{customer_first_name}}";
  unsafe.blocks.find(block => block.type === "footer").visible = false;
  unsafe.blocks.push({ id: "extra", type: "text", text: "after footer" });
  const safe = design.normalizeDesign(unsafe, "first_reminder");
  assert.equal(safe.style.accentColor, "#111827");
  assert.equal(safe.blocks.find(block => block.type === "button").url, "{{shop_url}}");
  assert.equal(safe.blocks.at(-1).type, "footer", "footer with the unsubscribe link stays last");
  assert.equal(safe.blocks.at(-1).visible, true, "footer cannot be hidden");
  const email = design.renderMarketingEmail({ design: unsafe, shopName: "A&B", shopUrl: "https://shop.example", unsubscribeUrl: "https://shop.example/apps/wishlist/unsubscribe?token=abc",
    customer: { firstName: "<b>Jo</b>" }, items: [{ title: "Dress \"<img>\"", price: "$5.00", url: "https://shop.example/products/dress" }] });
  assert.doesNotMatch(email.html, /<script>|<b>Jo|javascript:|<img>/);
  assert.match(email.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; Hi &lt;b&gt;Jo&lt;\/b&gt;/);
  assert.match(email.html, /token=abc/);
  assert.match(email.text, /Unsubscribe: https:\/\/shop\.example\/apps\/wishlist\/unsubscribe\?token=abc/);
  const removed = design.normalizeDesign({ blocks: [{ id: "only", type: "text", text: "x" }] }, "back_in_stock");
  for (const type of ["logo", "navigation", "products", "social", "footer"]) assert.ok(removed.blocks.some(block => block.type === type), `${type} restored`);
  assert.equal(design.normalizeDesign({ blocks: Array.from({ length: 50 }, (_, i) => ({ id: `t${i}`, type: "spacer" })) }).blocks.filter(block => block.type === "spacer").length, 30);
});

test("placeholders fill subject, links and product details", () => {
  const email = design.renderMarketingEmail({ design: design.defaultDesign("back_in_stock"), kind: "back_in_stock", shopName: "Fixture", shopUrl: "https://shop.example",
    customer: {}, items: [{ title: "Linen Dress", variantTitle: "Blue / M", price: "$80.00", url: "https://shop.example/products/linen?variant=1" }] });
  assert.equal(email.subject, "Good news: Linen Dress is back in stock");
  assert.match(email.html, /Hi there/);
  assert.match(email.html, /href="https:\/\/shop\.example\/products\/linen\?variant=1"/);
  assert.match(email.html, /Blue \/ M/);
  assert.equal(design.delayMinutes(3, "days"), 4320); assert.equal(design.describeDelay(60), "1 hour"); assert.equal(design.describeDelay(0), "immediately");
  assert.deepEqual({ ...design.delayParts(4320) }, { amount: 3, unit: "days" });
});

test("sending account: each store sends only through the Brevo account it connected", async () => {
  const api = await sender();
  assert.deepEqual({ ...api.sendingAccount({ ...OWN, marketingSenderName: "Fixture <Shop>" }, { contactEmail: "owner@example.test" }) },
    { apiKey: OWN.brevoApiKey, senderEmail: OWN.emailSender, senderName: "Fixture Shop", replyTo: "owner@example.test" });
  for (const settings of [null, {}, { brevoApiKey: OWN.brevoApiKey, emailSender: "" }, { emailSender: OWN.emailSender }]) {
    assert.equal(api.sendingAccount(settings, {}), null); assert.equal(api.sendingStatus(settings).ready, false);
  }
  assert.deepEqual({ ...api.sendingStatus({ brevoApiKey: "k", emailSender: "" }) }, { connected: true, ready: false }, "a sender must still be chosen");
  assert.equal(api.sendingStatus(OWN).ready, true);
});

test("Brevo requests carry unsubscribe headers and an idempotency key", async () => {
  const api = await sender();
  const { sent, transport } = brevo();
  const result = await api.sendBrevoMarketing({ apiKey: "k", senderEmail: "s@example.test", senderName: "Shop", replyTo: "r@example.test" },
    { to: "c@example.test", toName: "C", subject: "Hi", html: "<p>Hi</p>", text: "Hi", unsubscribeUrl: "https://shop/apps/wishlist/unsubscribe?token=t", idempotencyKey: "abc" }, transport);
  assert.equal(result.ok, true); assert.equal(result.messageId, "<m1@brevo>");
  assert.equal(sent[0].url, "https://api.brevo.com/v3/smtp/email");
  assert.equal(sent[0].body.headers["List-Unsubscribe"], "<https://shop/apps/wishlist/unsubscribe?token=t>");
  assert.equal(sent[0].body.headers.IdempotencyKey, "abc");
  assert.equal(sent[0].body.replyTo.email, "r@example.test");
  assert.equal((await api.sendBrevoMarketing({ apiKey: "k", senderEmail: "s@example.test" }, { to: "not-an-email", subject: "x", html: "x" }, transport)).ok, false);
});

test("restocks queue one back-in-stock email per signed-in saved item, and retries do not duplicate", async () => {
  const client = memoryDb({ automations: [{ id: "a", shop: SHOP, kind: "back_in_stock", active: true }],
    wishlists: [{ id: "w1", shop: SHOP, customerId: "11" }, { id: "guest", shop: SHOP, customerId: null }, { id: "other", shop: "other.myshopify.com", customerId: "12" }],
    items: [{ id: "i1", wishlistId: "w1", productId: "1", variantId: "100", lastInventoryCount: 0, status: "added" }, { id: "i2", wishlistId: "guest", productId: "1", variantId: "100", lastInventoryCount: 0, status: "added" },
      { id: "i3", wishlistId: "other", productId: "1", variantId: "100", lastInventoryCount: 0, status: "added" }, { id: "i4", wishlistId: "w1", productId: "1", variantId: "101", lastInventoryCount: 4, status: "added" },
      { id: "i5", wishlistId: "w2", productId: "1", variantId: "100", lastInventoryCount: 0, status: "imported" }, { id: "i6", wishlistId: "w1", productId: "1", variantId: "103", lastInventoryCount: 0, status: "added" },
      { id: "i7", wishlistId: "w1", productId: "1", variantId: "104", lastInventoryCount: 0, status: "added" }] });
  client.state.wishlists.push({ id: "w2", shop: SHOP, customerId: "13" });
  const { queueBackInStockEmails } = await load("app/utils/marketing-queue.server.js");
  // Variant 103 has the 2026-07 payload shape, with no inventory_management field. 104 keeps selling when out of stock.
  const product = { updated_at: "2026-12-13T11:59:00Z", variants: [{ id: 100, inventory_management: "shopify", inventory_quantity: 3 }, { id: 101, inventory_management: "shopify", inventory_quantity: 5 },
    { id: 102, inventory_management: null, inventory_quantity: 9 }, { id: 103, inventory_policy: "deny", inventory_quantity: 2, old_inventory_quantity: 0 }, { id: 104, inventory_policy: "continue", inventory_quantity: 2 }] };
  assert.equal(await queueBackInStockEmails(client, SHOP, product, NOW), 2);
  assert.equal(await queueBackInStockEmails(client, SHOP, product, NOW), 0, "same webhook retried");
  assert.deepEqual(client.state.jobs.map(job => [job.itemId, job.kind, job.triggerKey]), [["i1", "back_in_stock", "restock:2026-12-13T11:59:00Z"], ["i6", "back_in_stock", "restock:2026-12-13T11:59:00Z"]],
    "imported items and guests are left out");
  client.state.automations[0].active = false;
  assert.equal(await queueBackInStockEmails(client, SHOP, { ...product, updated_at: "later" }, NOW), 0, "inactive email queues nothing");
});

test("price-drop and low-stock emails have their own designs, show the old price and a low-stock note", () => {
  assert.ok(design.EMAIL_KINDS.includes("price_drop") && design.EMAIL_KINDS.includes("low_stock"));
  assert.match(design.defaultDesign("price_drop").subject, /\{\{product_title\}\}/);
  assert.match(design.defaultDesign("low_stock").subject, /\{\{product_title\}\}/);
  const dropped = design.renderMarketingEmail({ design: design.defaultDesign("price_drop"), kind: "price_drop", shopName: "Fixture", shopUrl: "https://shop.example",
    items: [{ title: "Linen Dress", variantTitle: "Blue / M", price: "$80.00", oldPrice: "$100.00", url: "https://shop.example/products/linen?variant=1" }] });
  assert.match(dropped.html, /<s(?:pan)?[^>]*line-through[^>]*>\$100\.00/, "the old price is struck through");
  assert.match(dropped.html, /\$80\.00/);
  assert.match(dropped.text, /\$100\.00/);
  assert.equal(design.renderMarketingEmail({ design: { ...design.defaultDesign("price_drop"), subject: "Now {{product_price}}, was {{product_old_price}}" }, kind: "price_drop",
    items: [{ title: "A", price: "$80.00", oldPrice: "$100.00" }] }).subject, "Now $80.00, was $100.00");
  const low = design.renderMarketingEmail({ design: design.defaultDesign("low_stock"), kind: "low_stock", shopName: "Fixture", shopUrl: "https://shop.example",
    items: [{ title: "Linen Dress", price: "$80.00", note: "Only a few left", url: "https://shop.example/products/linen?variant=1" }] });
  assert.match(low.html, /Only a few left/);
  assert.match(design.defaultDesign("price_drop").blocks.find(block => block.type === "button").url, /product_url/);
});

test("price drops and low stock queue alert emails using the store's thresholds, once per item per week", async () => {
  const client = memoryDb({ automations: ["price_drop", "low_stock", "back_in_stock"].map(kind => ({ id: kind, shop: SHOP, kind, active: true })),
    wishlists: [{ id: "w1", shop: SHOP, customerId: "11" }, { id: "guest", shop: SHOP, customerId: null }],
    items: [
      { id: "i1", wishlistId: "w1", productId: "1", variantId: "200", lastPrice: 100, alertPrice: null, lastInventoryCount: 20, status: "added" },
      { id: "i2", wishlistId: "w1", productId: "1", variantId: "201", lastPrice: 100, alertPrice: null, lastInventoryCount: 20, status: "added" },
      { id: "i3", wishlistId: "w1", productId: "1", variantId: "202", lastPrice: 50, alertPrice: null, lastInventoryCount: 10, status: "added" },
      { id: "i4", wishlistId: "w1", productId: "1", variantId: "203", lastPrice: 50, alertPrice: null, lastInventoryCount: 4, status: "added" },
      { id: "i5", wishlistId: "w1", productId: "1", variantId: "204", lastPrice: 50, alertPrice: null, lastInventoryCount: 10, status: "added" },
      { id: "i6", wishlistId: "guest", productId: "1", variantId: "200", lastPrice: 100, alertPrice: null, lastInventoryCount: 20, status: "added" },
      { id: "i7", wishlistId: "w1", productId: "1", variantId: "205", lastPrice: 100, alertPrice: 120, lastInventoryCount: 20, status: "added" },
    ] });
  const { queueWishlistAlertEmails } = await load("app/utils/marketing-queue.server.js");
  const settings = { priceDropMinPercent: 10, lowStockThreshold: 5 };
  // 2026-07 payload shape: no inventory_management field.
  const product = { updated_at: "2026-12-13T11:59:00Z", variants: [
    { id: 200, price: "80.00", inventory_policy: "deny", inventory_quantity: 20 }, // 20% below the saved price
    { id: 201, price: "95.00", inventory_policy: "deny", inventory_quantity: 20 }, // only 5%
    { id: 202, price: "50.00", inventory_policy: "deny", inventory_quantity: 3 },  // crosses the threshold
    { id: 203, price: "50.00", inventory_policy: "deny", inventory_quantity: 3 },  // was already low
    { id: 204, price: "50.00", inventory_policy: "continue", inventory_quantity: 3 }, // keeps selling when out of stock
    { id: 205, price: "105.00", inventory_policy: "deny", inventory_quantity: 20 }, // 12.5% below the price last alerted
  ] };
  assert.equal(await queueWishlistAlertEmails(client, SHOP, product, settings, NOW), 3);
  const jobs = () => client.state.jobs.map(job => [job.itemId, job.kind, job.triggerKey]);
  assert.deepEqual(jobs(), [["i1", "price_drop", "price:100>80"], ["i3", "low_stock", "low:2026-12-13T11:59:00Z"], ["i7", "price_drop", "price:120>105"]]);
  assert.equal(client.state.items.find(item => item.id === "i1").alertPrice, 100, "the reference only moves once the alert is sent");
  assert.equal(client.state.items.find(item => item.id === "i2").alertPrice, 100, "the saved price is kept as the reference");
  assert.equal(await queueWishlistAlertEmails(client, SHOP, product, settings, NOW), 0, "same webhook retried");
  // A further drop within a week is not emailed again; after a week it is.
  const deeper = { updated_at: "later", variants: [{ id: 200, price: "60.00", inventory_policy: "deny", inventory_quantity: 20 }] };
  assert.equal(await queueWishlistAlertEmails(client, SHOP, deeper, settings, new Date(NOW.getTime() + 2 * 86400000)), 0);
  assert.equal(await queueWishlistAlertEmails(client, SHOP, { ...deeper, updated_at: "much later" }, settings, new Date(NOW.getTime() + 8 * 86400000)), 1);
  client.state.automations.find(row => row.kind === "price_drop").active = false;
  assert.equal(await queueWishlistAlertEmails(client, SHOP, { updated_at: "x", variants: [{ id: 201, price: "10.00", inventory_policy: "deny", inventory_quantity: 20 }] }, settings, NOW), 0, "inactive emails queue nothing");
});

test("price-drop and low-stock emails re-check Shopify before sending and go at most once a day per customer", async () => {
  const alertDesigns = kind => ({ id: kind, shop: SHOP, kind, active: true, delayMinutes: 0, grouping: "customer", listId: null, activatedAt: ago(1440), design: design.defaultDesign(kind) });
  const client = memoryDb({ automations: [alertDesigns("price_drop"), alertDesigns("low_stock")], settings: { lowStockThreshold: 5 },
    wishlists: [{ id: "w11", shop: SHOP, customerId: "11" }],
    items: [{ id: "i1", wishlistId: "w11", productId: "1", variantId: "301", status: "added", createdAt: ago(5000) },
      { id: "i2", wishlistId: "w11", productId: "2", variantId: "302", status: "added", createdAt: ago(5000) },
      { id: "i3", wishlistId: "w11", productId: "3", variantId: "303", status: "added", createdAt: ago(5000) }],
    jobs: [
      { id: "j1", shop: SHOP, kind: "price_drop", wishlistId: "w11", itemId: "i1", productId: "1", variantId: "301", triggerKey: "price:100>40", baseAt: ago(1), nextAttemptAt: ago(1), status: "pending", attempts: 0, createdAt: ago(1) },
      { id: "j2", shop: SHOP, kind: "price_drop", wishlistId: "w11", itemId: "i2", productId: "2", variantId: "302", triggerKey: "price:35>30", baseAt: ago(1), nextAttemptAt: ago(1), status: "pending", attempts: 0, createdAt: ago(1) },
      { id: "j3", shop: SHOP, kind: "low_stock", wishlistId: "w11", itemId: "i3", productId: "3", variantId: "303", triggerKey: "low:x", baseAt: ago(1), nextAttemptAt: ago(1), status: "pending", attempts: 0, createdAt: ago(1) },
    ] });
  const { admin } = shopifyAdmin({ customers: { 11: subscribed("Ana", "ana@example.test") }, inventory: { 303: 3 } });
  const api = await sender({ admin });
  const { sent, transport } = brevo();
  const result = await api.runMarketingEmails(SHOP, NOW, { client, transport });
  assert.equal(result.sent, 2);
  const status = id => client.state.jobs.filter(job => job.id === id).map(job => `${job.status}:${job.reason || ""}`)[0];
  assert.equal(status("j1"), "sent:");
  assert.equal(status("j2"), "skipped:price_back_up", "the price is no longer below the alerted price");
  assert.equal(status("j3"), "sent:");
  const drop = sent.find(email => /Product &lt;301&gt;/.test(email.body.htmlContent));
  assert.match(drop.body.htmlContent, /\$100\.00/); assert.match(drop.body.htmlContent, /\$40\.00/);
  assert.match(sent.find(email => /Product &lt;303&gt;/.test(email.body.htmlContent)).body.htmlContent, /Only a few left/);

  // A second price drop the same day waits until a day after the first email.
  client.state.items.push({ id: "i4", wishlistId: "w11", productId: "4", variantId: "304", status: "added", createdAt: ago(5000) });
  client.state.jobs.push({ id: "j4", shop: SHOP, kind: "price_drop", wishlistId: "w11", itemId: "i4", productId: "4", variantId: "304", triggerKey: "price:100>40", baseAt: NOW, nextAttemptAt: NOW, status: "pending", attempts: 0, createdAt: NOW });
  const later = new Date(NOW.getTime() + 3600000);
  assert.equal((await api.runMarketingEmails(SHOP, later, { client, transport })).sent, 0);
  const waiting = client.state.jobs.find(job => job.id === "j4");
  assert.equal(waiting.status, "pending"); assert.equal(+new Date(waiting.nextAttemptAt), NOW.getTime() + 86400000); assert.equal(waiting.attempts, 0, "waiting is not a failed attempt");

  // Restocked above the threshold before sending: no low-stock email.
  const restocked = memoryDb({ automations: [alertDesigns("low_stock")], settings: { lowStockThreshold: 5 }, wishlists: [{ id: "w11", shop: SHOP, customerId: "11" }],
    items: [{ id: "i3", wishlistId: "w11", productId: "3", variantId: "303", status: "added", createdAt: ago(5000) }],
    jobs: [{ id: "j5", shop: SHOP, kind: "low_stock", wishlistId: "w11", itemId: "i3", productId: "3", variantId: "303", triggerKey: "low:y", baseAt: ago(1), nextAttemptAt: ago(1), status: "pending", attempts: 0, createdAt: ago(1) }] });
  const stocked = shopifyAdmin({ customers: { 11: subscribed("Ana", "ana@example.test") }, inventory: { 303: 40 } });
  const restockedApi = await sender({ admin: stocked.admin });
  await restockedApi.runMarketingEmails(SHOP, NOW, { client: restocked, transport });
  assert.equal(restocked.state.jobs[0].status, "skipped"); assert.equal(restocked.state.jobs[0].reason, "not_low");

  // Stock that Shopify does not track has no real count, so a low number is not "running low".
  const untrackedStore = memoryDb({ automations: [alertDesigns("low_stock")], settings: { lowStockThreshold: 5 }, wishlists: [{ id: "w11", shop: SHOP, customerId: "11" }],
    items: [{ id: "i3", wishlistId: "w11", productId: "3", variantId: "303", status: "added", createdAt: ago(5000) }],
    jobs: [{ id: "j6", shop: SHOP, kind: "low_stock", wishlistId: "w11", itemId: "i3", productId: "3", variantId: "303", triggerKey: "low:z", baseAt: ago(1), nextAttemptAt: ago(1), status: "pending", attempts: 0, createdAt: ago(1) }] });
  const untracked = shopifyAdmin({ customers: { 11: subscribed("Ana", "ana@example.test") }, inventory: { 303: 2 }, untracked: ["303"] });
  await (await sender({ admin: untracked.admin })).runMarketingEmails(SHOP, NOW, { client: untrackedStore, transport });
  assert.equal(untrackedStore.state.jobs[0].status, "skipped"); assert.equal(untrackedStore.state.jobs[0].reason, "not_low");
});

function reminderStore(overrides = {}) {
  return memoryDb({
    automations: [{ id: "a1", shop: SHOP, kind: "first_reminder", active: true, delayMinutes: 60, grouping: "customer", listId: null, activatedAt: ago(10 * 1440), design: design.defaultDesign("first_reminder") }],
    wishlists: [{ id: "w11", shop: SHOP, customerId: "11" }, { id: "w12", shop: SHOP, customerId: "gid://shopify/Customer/12" }, { id: "w13", shop: SHOP, customerId: "13" }, { id: "guest", shop: SHOP, customerId: null }],
    items: [
      { id: "i1", wishlistId: "w11", productId: "1", variantId: "101", status: "added", createdAt: ago(120) },
      { id: "i2", wishlistId: "w11", productId: "2", variantId: "102", status: "added", createdAt: ago(180) },
      { id: "i3", wishlistId: "w11", productId: "3", variantId: "103", status: "added", createdAt: ago(30) },
      { id: "i4", wishlistId: "w12", productId: "4", variantId: "104", status: "added", createdAt: ago(120) },
      { id: "i5", wishlistId: "w13", productId: "5", variantId: "105", status: "added", createdAt: ago(120) },
      { id: "i6", wishlistId: "guest", productId: "6", variantId: "106", status: "added", createdAt: ago(120) },
      { id: "i7", wishlistId: "w13", productId: "7", variantId: "107", status: "imported", createdAt: ago(120) },
    ],
    purchases: [{ shop: SHOP, wishlistId: "w13", eventType: "PURCHASE", variantId: "105", createdAt: ago(60) }],
    ...overrides,
  });
}
const people = { 11: subscribed("Ana", "ana@example.test"), 12: { firstName: "Ben", defaultEmailAddress: { emailAddress: "ben@example.test", marketingState: "NOT_SUBSCRIBED" } }, 13: subscribed("Cy", "cy@example.test") };

test("reminders go once per customer to subscribed customers, leaving out bought, guest and imported items", async () => {
  const client = reminderStore();
  const { admin } = shopifyAdmin({ customers: people });
  const planCalls = { count: 0 };
  const api = await sender({ admin, planCalls });
  const { sent, transport } = brevo();
  const result = await api.runMarketingEmails(SHOP, NOW, { client, transport });
  assert.equal(result.sent, 1);
  assert.equal(sent.length, 1);
  const [email] = sent;
  assert.equal(email.body.to[0].email, "ana@example.test");
  assert.match(email.body.htmlContent, /Product &lt;101&gt;[\s\S]*Product &lt;102&gt;|Product &lt;102&gt;[\s\S]*Product &lt;101&gt;/);
  assert.doesNotMatch(email.body.htmlContent, /Product &lt;103&gt;/, "an item saved 30 minutes ago waits for its own one-hour reminder");
  assert.match(email.body.headers["List-Unsubscribe"], /^<https:\/\/fixture\.example\/apps\/wishlist\/unsubscribe\?token=[0-9a-f]{48}>$/, "the primary domain, so no redirect");
  const status = id => client.state.jobs.filter(job => job.itemId === id).map(job => `${job.status}:${job.reason || ""}`);
  assert.deepEqual(status("i1"), ["sent:"]); assert.deepEqual(status("i3"), [], "not due yet");
  assert.deepEqual(status("i4"), ["skipped:not_subscribed"]);
  assert.deepEqual(status("i5"), ["skipped:purchased"]);
  assert.deepEqual(status("i6"), [], "guests have no customer to email");
  assert.deepEqual(status("i7"), [], "imported items never trigger reminders");
  const again = await api.runMarketingEmails(SHOP, new Date(NOW.getTime() + 60000), { client, transport });
  assert.equal(again.sent, 0); assert.equal(sent.length, 1, "nothing is sent twice");
  assert.equal(planCalls.count, 1, "idle runs stop before the plan and Shopify lookups");
  const due = await api.runMarketingEmails(SHOP, new Date(NOW.getTime() + 31 * 60000), { client, transport });
  assert.equal(due.sent, 1); assert.match(sent[1].body.htmlContent, /Product &lt;103&gt;/); assert.deepEqual(status("i3"), ["sent:"], "its own reminder once due");
});

test("items bought outside the wishlist button are left out of reminders; cancelled orders do not count", async () => {
  const client = reminderStore();
  const orders = { nodes: [
    { createdAt: ago(10).toISOString(), cancelledAt: null, lineItems: { nodes: [{ product: { id: "gid://shopify/Product/2" }, variant: { id: "gid://shopify/ProductVariant/999" } }] } },
    { createdAt: ago(5).toISOString(), cancelledAt: ago(1).toISOString(), lineItems: { nodes: [{ product: { id: "gid://shopify/Product/1" }, variant: { id: "gid://shopify/ProductVariant/101" } }] } },
    { createdAt: ago(500).toISOString(), cancelledAt: null, lineItems: { nodes: [{ product: { id: "gid://shopify/Product/1" }, variant: null }] } }] };
  const { admin } = shopifyAdmin({ customers: { ...people, 11: { ...people[11], orders } } });
  const api = await sender({ admin });
  const { sent, transport } = brevo();
  await api.runMarketingEmails(SHOP, NOW, { client, transport });
  const status = id => client.state.jobs.filter(job => job.itemId === id).map(job => `${job.status}:${job.reason || ""}`);
  assert.deepEqual(status("i2"), ["skipped:purchased"], "bought another size of the same product after saving it");
  assert.deepEqual(status("i1"), ["sent:"], "a cancelled order and an order from before the save do not count");
  assert.equal(sent.length, 1); assert.doesNotMatch(sent[0].body.htmlContent, /Product &lt;102&gt;/);
});

test("one email per item, unsubscribe and list membership are respected", async () => {
  const client = reminderStore();
  client.state.automations[0].grouping = "item";
  client.state.preferences.push({ wishlistId: "w13", subscribed: false, unsubscribeToken: "x".repeat(48) });
  const { admin } = shopifyAdmin({ customers: people });
  const api = await sender({ admin });
  const { sent, transport } = brevo();
  await api.runMarketingEmails(SHOP, NOW, { client, transport });
  assert.equal(sent.length, 2, "Ana's two due items each get an email; the third is not due yet");
  assert.ok(sent.every(email => email.body.to[0].email === "ana@example.test"));
  assert.deepEqual(client.state.jobs.filter(job => job.wishlistId === "w13").map(job => job.reason), ["unsubscribed"]);

  const listed = reminderStore();
  listed.state.lists.push({ id: "vip", shop: SHOP, useRules: false, rules: {} });
  listed.state.members.push({ listId: "vip", shop: SHOP, customerId: "13", mode: "include" });
  listed.state.automations[0].listId = "vip";
  const second = brevo();
  await api.runMarketingEmails(SHOP, NOW, { client: listed, transport: second.transport });
  assert.equal(second.sent.length, 0);
  assert.deepEqual(listed.state.jobs.filter(job => job.wishlistId === "w11").map(job => job.reason), ["not_in_list", "not_in_list"]);
});

test("unconfigured sending waits, overdue emails expire and provider failures retry then fail", async () => {
  const { admin } = shopifyAdmin({ customers: people });
  const api = await sender({ admin });
  const waiting = reminderStore({ settings: null });
  assert.equal((await api.runMarketingEmails(SHOP, NOW, { client: waiting, transport: brevo().transport })).disabled, "sender");
  assert.ok(waiting.state.jobs.length && waiting.state.jobs.every(job => job.status === "pending"));
  const later = new Date(NOW.getTime() + 4 * 86400000);
  await api.runMarketingEmails(SHOP, later, { client: waiting, transport: brevo().transport });
  assert.ok(waiting.state.jobs.every(job => job.status === "skipped" && job.reason === "expired"), "not sent days late");

  const failing = reminderStore();
  const provider = brevo({ fail: true });
  for (let attempt = 0; attempt < 3; attempt++) {
    const at = new Date(NOW.getTime() + attempt * 31 * 60000);
    const result = await api.runMarketingEmails(SHOP, at, { client: failing, transport: provider.transport });
    assert.equal(result.failed, 1, `attempt ${attempt + 1}`);
  }
  const ana = failing.state.jobs.filter(job => job.wishlistId === "w11" && job.itemId !== "i3");
  assert.ok(ana.length === 2 && ana.every(job => job.status === "failed" && job.reason === "provider_error"), JSON.stringify(ana.map(job => [job.status, job.attempts])));
  const later3 = failing.state.jobs.find(job => job.itemId === "i3");
  assert.ok(later3.status === "pending" && later3.attempts < 3, "the item that became due later keeps its own retries");
});

test("when Brevo turns the account away, emails wait for the merchant without using up a retry", async () => {
  for (const [status, body, reason] of [[401, { code: "unauthorized", message: "Key not found" }, "key_refused"], [401, { code: "unauthorized", message: "Unrecognised IP address 203.0.113.9" }, "ip_blocked"],
    [402, { code: "not_enough_credits" }, "no_credits"], [400, { code: "not_enough_credits" }, "no_credits"], [403, { code: "permission_denied" }, "account_refused"]]) {
    const client = reminderStore();
    const { admin } = shopifyAdmin({ customers: people });
    const api = await sender({ admin });
    let calls = 0;
    const result = await api.runMarketingEmails(SHOP, NOW, { client, transport: async () => { calls++; return Response.json(body, { status }); } });
    assert.equal(calls, 1, `${reason}: the rest of the store's emails are not tried`); assert.equal(result.failed, 0); assert.equal(result.deferred, 1);
    const waiting = client.state.jobs.filter(job => job.status === "pending");
    assert.ok(waiting.length && waiting.every(job => job.reason === reason && job.attempts === 0 && +new Date(job.nextAttemptAt) === +NOW + 3600000), JSON.stringify(waiting));
    assert.equal(await api.sendingProblem(client, SHOP), reason);

    // Connecting a working account sends them on the next run.
    await api.releaseWaitingEmails(client, SHOP, NOW);
    const { sent, transport } = brevo();
    await api.runMarketingEmails(SHOP, NOW, { client, transport });
    assert.ok(sent.length > 0, reason); assert.equal(await api.sendingProblem(client, SHOP), null);
  }
});

test("free plans and inactive emails send nothing", async () => {
  const { admin } = shopifyAdmin({ customers: people });
  const free = await sender({ admin, paid: false });
  const client = reminderStore();
  assert.equal((await free.runMarketingEmails(SHOP, NOW, { client, transport: brevo().transport })).disabled, "plan");
  client.state.automations[0].active = false;
  assert.equal((await free.runMarketingEmails(SHOP, NOW, { client, transport: brevo().transport })).disabled, "inactive");
});

test("test emails need a valid address and a sending account, and are capped per day", async () => {
  const { admin } = shopifyAdmin();
  const api = await sender({ admin });
  const client = memoryDb({ settings: { marketingTestDate: "", marketingTestCount: 0 } });
  const { sent, transport } = brevo();
  const args = { client, admin, shop: SHOP, kind: "first_reminder", design: design.defaultDesign("first_reminder"), now: NOW, transport };
  assert.match((await api.sendTestEmail({ ...args, to: "nope" })).error, /valid email/);
  assert.match((await api.sendTestEmail({ ...args, to: "me@example.test", client: memoryDb({ settings: null }) })).error, /Connect your email account/);
  assert.match((await api.sendTestEmail({ ...args, to: "me@example.test" })).success, /accepted/);
  assert.equal(sent[0].body.subject, "[Test] You left something you love");
  assert.match(sent[0].body.htmlContent, /Sample dress/, "previews use the store's own products");
  assert.equal(sent[0].headers["api-key"], OWN.brevoApiKey); assert.equal(sent[0].body.sender.email, OWN.emailSender);
  const refused = async () => Response.json({ code: "unauthorized", message: "Key not found" }, { status: 401 });
  assert.match((await api.sendTestEmail({ ...args, client: memoryDb(), transport: refused, to: "me@example.test" })).error, /doesn’t recognize the saved API key/);
  for (let i = 1; i < api.TEST_SENDS_PER_DAY; i++) await api.sendTestEmail({ ...args, to: "me@example.test" });
  assert.match((await api.sendTestEmail({ ...args, to: "me@example.test" })).error, /up to 20 test emails/);
  assert.equal(sent.length, 20);
  assert.match((await api.sendTestEmail({ ...args, to: "me@example.test", now: new Date(NOW.getTime() + 86400000) })).success, /accepted/, "the allowance resets the next day");
});

// Regressions found by the full-project test on 2026-12-15.
test("stock that flickers sends one back-in-stock email a week", async () => {
  const { queueBackInStockEmails } = await load("app/utils/marketing-queue.server.js");
  const client = memoryDb({ automations: [{ id: "b", shop: SHOP, kind: "back_in_stock", active: true }], wishlists: [{ id: "w1", shop: SHOP, customerId: "11" }],
    items: [{ id: "i1", wishlistId: "w1", productId: "1", variantId: "200", lastInventoryCount: 0, status: "added" }] });
  const restock = stamp => ({ updated_at: stamp, variants: [{ id: 200, inventory_quantity: 4, inventory_policy: "deny" }] });
  assert.equal(await queueBackInStockEmails(client, SHOP, restock("one"), NOW), 1);
  assert.equal(await queueBackInStockEmails(client, SHOP, restock("two"), new Date(+NOW + 3600000)), 0, "back again an hour later");
  // Sold out again before the email left, so the shopper was told nothing.
  Object.assign(client.state.jobs[0], { status: "skipped", reason: "not_available" });
  assert.equal(await queueBackInStockEmails(client, SHOP, restock("three"), new Date(+NOW + 7200000)), 1);
  client.state.jobs.forEach(job => { job.status = "sent"; });
  assert.equal(await queueBackInStockEmails(client, SHOP, restock("four"), new Date(+NOW + 8 * 86400000)), 1, "a week later");
});

function dropStore() {
  return memoryDb({ automations: [{ id: "p", shop: SHOP, kind: "price_drop", active: true, delayMinutes: 0, grouping: "customer", listId: null, activatedAt: ago(1440), design: design.defaultDesign("price_drop") }], settings: {},
    wishlists: [{ id: "w11", shop: SHOP, customerId: "11" }], items: [{ id: "i1", wishlistId: "w11", productId: "1", variantId: "301", status: "added", lastPrice: 100, alertPrice: 100, createdAt: ago(5000) }],
    jobs: [{ id: "j1", shop: SHOP, kind: "price_drop", wishlistId: "w11", itemId: "i1", productId: "1", variantId: "301", triggerKey: "price:100>40", baseAt: ago(1), nextAttemptAt: ago(1), status: "pending", attempts: 0, createdAt: ago(1) }] });
}

test("the price a drop is measured from moves only when the alert was really sent", async () => {
  const { admin } = shopifyAdmin({ customers: { 11: subscribed("Ana", "ana@example.test") } });
  const failing = dropStore();
  await (await sender({ admin })).runMarketingEmails(SHOP, NOW, { client: failing, transport: brevo({ fail: true }).transport });
  assert.equal(failing.state.items[0].alertPrice, 100);
  const working = dropStore();
  await (await sender({ admin })).runMarketingEmails(SHOP, NOW, { client: working, transport: brevo().transport });
  assert.equal(working.state.jobs[0].status, "sent");
  assert.equal(working.state.items[0].alertPrice, 40);
});

test("an email whose answer was lost is retried soon with the same key and never sent twice", async () => {
  const { admin } = shopifyAdmin({ customers: { 11: subscribed("Ana", "ana@example.test") } });
  const client = dropStore(); const keys = [];
  const api = await sender({ admin });
  const key = options => JSON.parse(options.body).headers.idempotencyKey ?? JSON.parse(options.body).headers.IdempotencyKey ?? JSON.parse(options.body).headers["Idempotency-Key"];
  await api.runMarketingEmails(SHOP, NOW, { client, transport: async (_url, options) => { keys.push(key(options)); throw new Error("The operation was aborted due to timeout"); } });
  assert.equal(client.state.jobs[0].status, "pending");
  assert.equal(+new Date(client.state.jobs[0].nextAttemptAt) - +NOW, 600000, "the key is only remembered for a while");
  const result = await api.runMarketingEmails(SHOP, new Date(+NOW + 660000), { client, transport: async (_url, options) => { keys.push(key(options)); return Response.json({ code: "duplicate_parameter", message: "Duplicate request" }, { status: 400 }); } });
  assert.equal(result.sent, 1); assert.equal(client.state.jobs[0].status, "sent", "Brevo already sent it the first time");
  assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]);
  assert.match(keys[0], /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("emails wait when the store's currency cannot be read", async () => {
  const { admin } = shopifyAdmin({ customers: { 11: subscribed("Ana", "ana@example.test") } });
  const blind = { graphql: async (query, options) => query.includes("MarketingShopProfile") ? { json: async () => ({ errors: [{ message: "Throttled" }] }) } : admin.graphql(query, options) };
  const client = dropStore(), { sent, transport } = brevo();
  const result = await (await sender({ admin: blind })).runMarketingEmails(SHOP, NOW, { client, transport });
  assert.equal(sent.length, 0); assert.equal(result.disabled, "shop"); assert.equal(client.state.jobs[0].status, "pending");
});

test("the activity summary says why saved items got no email", async () => {
  const { marketingActivity } = await sender();
  const row = (status, reason, count, kind = "second_reminder") => ({ kind, status, reason, _count: { _all: count } });
  const client = { marketingEmailJob: {
    groupBy: async ({ by, where }) => { assert.equal(where.shop, SHOP); assert.deepEqual([...by], ["kind", "status", "reason"]);
      return [row("sent", null, 4), row("pending", null, 1), row("pending", "retrying", 1), row("pending", "no_credits", 2), row("skipped", "purchased", 1), row("skipped", "not_subscribed", 3), row("failed", "provider_error", 1), row("skipped", "not_low", 5, "low_stock")]; },
    findMany: async () => [{ kind: "second_reminder" }, { kind: "second_reminder" }],
  } };
  const activity = JSON.parse(JSON.stringify(await marketingActivity(client, SHOP, NOW)));
  const { reasons, ...counts } = activity.second_reminder;
  assert.deepEqual(counts, { emails: 2, pending: 4, skipped: 4, failed: 1 });
  assert.deepEqual(reasons[0], { text: "the customer is not subscribed to email marketing in Shopify", count: 3 });
  assert.equal(reasons.length, 4, "account problems have their own message, and waiting without a reason needs none");
  assert.deepEqual(activity.low_stock.reasons, [{ text: "the item is no longer low in stock", count: 5 }]); assert.deepEqual(activity.first_reminder.reasons, []);
});
