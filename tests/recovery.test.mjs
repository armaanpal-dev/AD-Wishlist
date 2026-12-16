import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { createHash } from "node:crypto";
import { recoverySchedule } from "../app/utils/recovery-schedule.js";
import { fixture, load as loadModule, root } from "./helpers/modules.mjs";
async function load(...args) {
  const client = args[1]?.[path.join(root, "app/db.server.js")]?.default;
  if (client) { client.emailPreference ||= {}; client.emailPreference.findUnique ||= async () => null; }
  return loadModule(...args);
}

for (const mode of ["sent", "changed email", "expired proof", "app opt-out"]) test(`verified guest email reminder: ${mode}`, async () => {
  const writes = [], sent = [], emailHash = createHash("sha256").update("fixture@example.test").digest("hex");
  const client = { settings: { findUnique: async () => ({ recoveryEnabled: true, recoveryProvider: "shopify", shopifyFlowEnabled: true, guestRecoveryEnabled: true }) }, recoveryJob: { findMany: async () => [{ id: "j1", itemId: "i1", hours: 24, attempts: 0, createdAt: new Date("2026-10-26") }], updateMany: async () => ({ count: 1 }), update: async query => writes.push(query.data) }, wishlistItem: { findFirst: async () => ({ id: "i1", productId: "11", variantId: "22", variantItem: {}, wishlist: { id: "w1", customerId: null, guestRecovery: { shop: "a.myshopify.com", customerId: "42", emailHash, expiresAt: new Date(mode === "expired proof" ? "2026-10-26" : "2027-01-01") } } }) }, analytics: { findFirst: async () => null }, emailPreference: { findUnique: async () => ({ subscribed: mode !== "app opt-out" }) } };
  const api = await load("app/utils/recovery.server.js", { [path.join(root, "app/db.server.js")]: { default: client },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async () => ({ admin: { graphql: async (_query, options) => { assert.equal(options.variables.id, "gid://shopify/Customer/42"); return { json: async () => ({ data: { customer: { email: mode === "changed email" ? "other@example.test" : "fixture@example.test", emailMarketingConsent: { marketingState: "SUBSCRIBED" } } } }) }; } } }) } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/flow.server.js")]: { triggerShopifyFlowEvent: async (_admin, _handle, payload) => { sent.push(payload); return true; } },
  });
  await api.runRecovery("a.myshopify.com", new Date("2026-10-27")); assert.equal(sent.length, mode === "sent" ? 1 : 0); assert.equal(writes.at(-1).status, mode === "sent" ? "sent" : "skipped");
});

test("recovery sequence schedules all four stages from the save time", () => {
  const now = new Date("2026-10-27T00:00:00Z"); const jobs = recoverySchedule("a.myshopify.com", "i1", now);
  assert.deepEqual(jobs.map(row => row.hours), [1, 24, 72, 168]);
  assert.equal(jobs[0].dueAt.toISOString(), "2026-10-27T01:00:00.000Z"); assert.equal(jobs[3].dueAt.toISOString(), "2026-11-03T00:00:00.000Z");
});

for (const mode of ["sent", "purchased", "removed", "guest", "unsubscribed", "missing email", "provider failure", "consent outage", "lease lost", "disabled", "final failure", "overdue stage"]) {
  test(`recovery worker: ${mode}`, async () => {
    const writes = [], sent = [];
    const owner = { id: "w1", shop: "a.myshopify.com", customerId: mode === "guest" ? null : "42" };
    const item = { id: "i1", wishlistId: "w1", wishlist: owner, productId: "11", variantId: "22", variantItem: { product_title: "Dress", product_handle: "dress" } };
    const job = { id: "j1", itemId: "i1", hours: mode === "overdue stage" ? 1 : 168, attempts: mode === "final failure" ? 4 : 0, createdAt: new Date("2026-10-26T00:00:00Z"), item };
    const db = {
      settings: { findUnique: async () => ({ recoveryEnabled: mode !== "disabled", klaviyoPrivateKey: "test-only" }) },
      recoveryJob: {
        findMany: async query => { assert.equal(query.where.shop, owner.shop); assert.equal(query.take, 50); return [job]; },
        updateMany: async query => { if (query.where.attempts.gte === 5) { assert.equal(query.where.shop, owner.shop); assert.equal(query.data.status, "failed"); return { count: 0 }; } assert.equal(query.where.id, "j1"); assert.equal(query.where.attempts.lt, 5); return { count: mode === "lease lost" ? 0 : 1 }; },
        update: async query => writes.push(query.data),
      },
      wishlistItem: { findFirst: async query => { assert.equal(query.where.wishlist.shop, owner.shop); return mode === "removed" ? null : item; } },
      analytics: { findFirst: async query => { assert.equal(query.where.shop, owner.shop); assert.equal(query.where.wishlistId, "w1"); assert.equal(query.where.variantId, "22"); return mode === "purchased" ? { id: "purchase" } : null; } },
    };
    const api = await load("app/utils/recovery.server.js", {
      [path.join(root, "app/db.server.js")]: { default: db },
      [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async () => ({ admin: { graphql: async () => {
        if (mode === "consent outage") throw new Error("Shopify unavailable");
        return { json: async () => ({ data: { customer: { email: mode === "missing email" ? null : "test@example.test", emailMarketingConsent: { marketingState: mode === "unsubscribed" ? "UNSUBSCRIBED" : "SUBSCRIBED" } } } }) };
      } } }) } },
      [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
      [path.join(root, "app/utils/klaviyo.server.js")]: { trackKlaviyoEvent: async (...args) => { sent.push(args); return !["provider failure", "final failure"].includes(mode); } },
    });
    const result = await api.runRecovery(owner.shop, new Date("2026-10-27T00:00:00Z"));
    if (mode === "disabled") { assert.equal(result.disabled, true); assert.equal(writes.length, 0); return; }
    if (mode === "lease lost") { assert.equal(writes.length, 0); assert.equal(sent.length, 0); return; }
    const status = mode === "sent" ? "sent" : ["provider failure", "consent outage"].includes(mode) ? "pending" : mode === "final failure" ? "failed" : "skipped";
    assert.equal(writes.at(-1).status, status);
    if (mode === "sent") { assert.equal(result.sent, 1); assert.equal(sent[0][2], "Abandoned Wishlist Alert"); assert.equal(sent[0][4], "wishlist-recovery-j1"); }
    if (["purchased", "removed", "guest", "unsubscribed", "missing email", "overdue stage"].includes(mode)) assert.equal(sent.length, 0);
  });
}

test("original wishlist saves do not enqueue hidden recovery reminders", async () => {
  for (const failure of [false, true]) {
    const f = fixture(); const queued = [];
    f.db.settings.findUnique = async () => ({ recoveryEnabled: true });
    f.tx.recoveryJob = { createMany: async ({ data }) => { if (failure) throw new Error("Queue unavailable"); queued.push(...data); } };
    const api = await load("app/routes/api.wishlist.jsx", f.mocks);
    const response = await api.action({ request: f.request({}) });
    assert.equal(response.data.success, true);
    await api.action({ request: f.request({}) });
    assert.equal(queued.length, 0);
    assert.equal(f.state.items.length, 1);
  }
});

for (const mode of ["signed in", "guest", "queue failure"]) test(`enabled store recovery enrollment: ${mode}`, async () => {
  const f = fixture({ customerId: mode === "guest" ? null : "42" }), queued = [];
  f.db.settings.findUnique = async () => ({ recoveryEnabled: true });
  f.tx.recoveryJob = { createMany: async query => { assert.equal(query.skipDuplicates, true); if (mode === "queue failure") throw new Error("Queue unavailable"); queued.push(...query.data); } };
  f.mocks[path.join(root, "app/utils/rollout.server.js")] = { roadmapForShop: shop => shop === "a.myshopify.com" };
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  const response = await api.action({ request: f.request({}) });
  if (mode === "queue failure") { assert.equal(response.status, 500); assert.equal(f.state.items.length, 0); assert.equal(f.state.analytics.length, 0); return; }
  assert.equal(response.data.success, true);
  await api.action({ request: f.request({}) });
  assert.equal(f.state.items.length, 1);
  assert.equal(queued.length, mode === "guest" ? 0 : 4);
  if (queued.length) { assert.deepEqual([...queued.map(row => row.hours)], [1, 24, 72, 168]); assert.ok(queued.every(row => row.shop === "a.myshopify.com" && row.itemId === f.state.items[0].id)); }
});

test("removal emits its Klaviyo event once without blocking ordinary wishlist removal", async () => {
  const f = fixture(); const events = [];
  f.db.plan.findUnique = async () => ({ planName: "Starter Monthly", status: "ACTIVE" });
  f.db.settings.findUnique = async () => ({ klaviyoPrivateKey: "test-only" });
  const original = f.admin.graphql;
  f.admin.graphql = async query => query.includes("getCustomer") ? { json: async () => ({ data: { customer: { email: "test@example.test" } } }) } : original(query);
  f.mocks[path.join(root, "app/utils/klaviyo.server.js")] = { trackKlaviyoEvent: async (_key, _email, event) => { events.push(event); return true; } };
  const api = await load("app/routes/api.wishlist.jsx", f.mocks);
  await api.action({ request: f.request({}) });
  await api.action({ request: f.request({ status: "remove" }) });
  await api.action({ request: f.request({ status: "remove" }) });
  assert.equal(events.filter(event => event === "Removed from Wishlist").length, 1); assert.equal(f.state.items.length, 0);
});

test("cron authentication fails closed before database or provider access", async () => {
  for (const secret of [undefined, "short", "x".repeat(40)]) {
    const api = await load("app/routes/internal.recovery.jsx", {
      [path.join(root, "app/db.server.js")]: { default: {} },
      [path.join(root, "app/utils/recovery.server.js")]: { runRecovery: () => assert.fail("Unauthorized delivery") },
    }, { process: { env: { RECOVERY_CRON_SECRET: secret } }, Buffer });
    const response = await api.action({ request: new Request("https://app.test", { method: "POST", headers: { Authorization: "Bearer wrong" } }) });
    assert.equal(response.status, 401);
  }
});

for (const mode of ["SUBSCRIBED", "UNSUBSCRIBED", "disabled", "rejected"]) test(`Shopify recovery needs no email API key and respects consent: ${mode}`, async () => {
  const consent = mode === "UNSUBSCRIBED" ? mode : "SUBSCRIBED";
  const sent = [], writes = [];
  const item = { id: "i1", productId: "11", variantId: "22", variantItem: { product_title: "Dress", product_handle: "dress", variant_title: "Red / Small" }, wishlist: { id: "w1", customerId: "42" } };
  const db = {
    settings: { findUnique: async () => ({ recoveryEnabled: true, recoveryProvider: "shopify", shopifyFlowEnabled: mode !== "disabled" }) },
    recoveryJob: { findMany: async () => [{ id: "j1", itemId: "i1", hours: 24, attempts: 0, createdAt: new Date("2026-10-26") }], updateMany: async () => ({ count: 1 }), update: async query => writes.push(query.data) },
    wishlistItem: { findFirst: async () => item }, analytics: { findFirst: async () => null },
  };
  const api = await load("app/utils/recovery.server.js", {
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async () => ({ admin: { graphql: async () => ({ json: async () => ({ data: { customer: { email: "test@example.test", emailMarketingConsent: { marketingState: consent } } } }) }) } }) } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/klaviyo.server.js")]: { trackKlaviyoEvent: () => assert.fail("Wrong provider") },
    [path.join(root, "app/utils/email.server.js")]: { validEmail: () => true, recoveryEmail() {}, sendBrevoEmail: () => assert.fail("Wrong provider") },
    [path.join(root, "app/utils/flow.server.js")]: { triggerShopifyFlowEvent: async (_admin, handle, payload) => { sent.push({ handle, payload }); return mode !== "rejected"; } },
  });
  const result = await api.runRecovery("a.myshopify.com", new Date("2026-10-27"));
  assert.equal(result.sent, mode === "SUBSCRIBED" ? 1 : 0);
  if (mode === "disabled") { assert.equal(result.disabled, true); assert.equal(writes.length, 0); return; }
  if (sent.length) { assert.equal(sent[0].handle, "wishlist-reminder-ready"); assert.equal(sent[0].payload.customer_id, 42); assert.equal(sent[0].payload.product_id, 11); assert.equal(sent[0].payload.recoveryHours, "24"); assert.equal(sent[0].payload.jobId, "j1"); }
  assert.equal(writes.at(-1).status, mode === "SUBSCRIBED" ? "sent" : mode === "rejected" ? "pending" : "skipped");
});

for (const subscribed of [true, false]) test(`Brevo recovery respects app unsubscribe preference: ${subscribed}`, async () => {
  const sent = [], writes = [];
  const item = { id: "i1", productId: "11", variantId: "22", variantItem: { product_title: "Dress", product_handle: "dress" }, wishlist: { id: "w1", customerId: "42" } };
  const db = {
    settings: { findUnique: async () => ({ recoveryEnabled: true, recoveryProvider: "brevo", brevoApiKey: "test-key", emailSender: "sender@example.test" }) },
    recoveryJob: { findMany: async () => [{ id: "j1", itemId: "i1", hours: 24, attempts: 0, createdAt: new Date("2026-10-26") }], updateMany: async () => ({ count: 1 }), update: async query => writes.push(query.data) },
    wishlistItem: { findFirst: async () => item }, analytics: { findFirst: async () => null },
    emailPreference: { upsert: async () => ({ subscribed, unsubscribeToken: "a".repeat(48) }) },
  };
  const api = await load("app/utils/recovery.server.js", {
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async () => ({ admin: { graphql: async () => ({ json: async () => ({ data: { customer: { email: "test@example.test", emailMarketingConsent: { marketingState: "SUBSCRIBED" } } } }) }) } }) } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/klaviyo.server.js")]: { trackKlaviyoEvent: () => assert.fail("Wrong provider") },
    [path.join(root, "app/utils/email.server.js")]: { validEmail: () => true, recoveryEmail: () => ({ subject: "Wishlist", text: "Fixture reminder" }), sendBrevoEmail: async (_settings, email) => { sent.push(email); return true; } },
  });
  const result = await api.runRecovery("a.myshopify.com", new Date("2026-10-27"));
  assert.equal(sent.length, subscribed ? 1 : 0); assert.equal(writes.at(-1).status, subscribed ? "sent" : "skipped"); assert.equal(result.sent, subscribed ? 1 : 0);
});

for (const provider of ["mailchimp", "omnisend"]) for (const delivery of ["accepted", "retry", "skipped", "app opt-out"]) test(`${provider} recovery dispatch ${delivery}`, async () => {
  const writes = [], calls = [];
  const settings = { recoveryEnabled: true, recoveryProvider: provider, mailchimpApiKey: "a".repeat(32) + "-us1", mailchimpAudienceId: "abc123", omnisendApiKey: "fixture_key_123456" };
  const item = { id: "i1", productId: "11", variantId: "22", variantItem: { product_handle: "dress" }, wishlist: { id: "w1", customerId: "42" } };
  const db = { settings: { findUnique: async () => settings }, recoveryJob: { findMany: async () => [{ id: "j1", itemId: "i1", hours: 24, attempts: 0, createdAt: new Date("2026-10-26") }], updateMany: async () => ({ count: 1 }), update: async query => writes.push(query.data) }, wishlistItem: { findFirst: async () => item }, analytics: { findFirst: async () => null }, emailPreference: { findUnique: async () => ({ subscribed: delivery !== "app opt-out" }) } };
  const real = await import("../app/utils/recovery-providers.server.js");
  const api = await load("app/utils/recovery.server.js", {
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async () => ({ admin: { graphql: async () => ({ json: async () => ({ data: { customer: { email: "fixture@example.test", emailMarketingConsent: { marketingState: "SUBSCRIBED" } } } }) }) } }) } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/recovery-providers.server.js")]: { mailchimpConfigured: real.mailchimpConfigured, omnisendConfigured: real.omnisendConfigured, sendRecoveryEvent: async (_settings, actualProvider, event) => { calls.push({ ...event, properties: await event.properties() }); assert.equal(actualProvider, provider); return delivery; } },
  });
  await api.runRecovery("a.myshopify.com", new Date("2026-10-27"));
  assert.equal(writes.at(-1).status, delivery === "accepted" ? "sent" : delivery === "retry" ? "pending" : "skipped"); assert.equal(calls.length, delivery === "app opt-out" ? 0 : 1);
  if (calls.length) { assert.equal(calls[0].jobId, "wishlist-recovery-j1"); assert.equal(calls[0].properties.recoveryHours, "24"); assert.equal(calls[0].now.toISOString(), "2026-10-27T00:00:00.000Z"); }
});

for (const eligible of [true, false]) test(`native recovery offer is prepared only after marketing consent: ${eligible}`, async () => {
  const writes = [], offers = [], events = [];
  const db = { settings: { findUnique: async () => ({ recoveryEnabled: true, recoveryProvider: "shopify", shopifyFlowEnabled: true, recoveryOfferEnabled: true }) }, recoveryJob: { findMany: async () => [{ id: "j1", itemId: "i1", hours: 72, attempts: 0, createdAt: new Date("2026-10-24") }], updateMany: async () => ({ count: 1 }), update: async query => writes.push(query.data) }, wishlistItem: { findFirst: async () => ({ id: "i1", productId: "11", variantId: "22", variantItem: {}, wishlist: { id: "w1", customerId: "42" } }) }, analytics: { findFirst: async () => null } };
  const api = await load("app/utils/recovery.server.js", {
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async () => ({ admin: { graphql: async () => ({ json: async () => ({ data: { customer: { email: "fixture@example.test", emailMarketingConsent: { marketingState: eligible ? "SUBSCRIBED" : "UNSUBSCRIBED" } } } }) }) } }) } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/recovery-offers.server.js")]: { recoveryOffer: async (_db, _admin, shop) => { offers.push(shop); return { discountCode: "WG-FIXTURE", discountPercent: "10", discountExpiresAt: "2026-10-28T00:00:00Z", discountUrl: "https://a.myshopify.com/discount/WG-FIXTURE" }; } },
    [path.join(root, "app/utils/flow.server.js")]: { triggerShopifyFlowEvent: async (_admin, _handle, payload) => { events.push(payload); return true; } },
  });
  await api.runRecovery("a.myshopify.com", new Date("2026-10-27"));
  assert.equal(offers.length, eligible ? 1 : 0); assert.equal(events.length, offers.length); assert.equal(writes.at(-1).status, eligible ? "sent" : "skipped");
  if (eligible) assert.equal(events[0].discountCode, "WG-FIXTURE");
});
