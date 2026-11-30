import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";
const now = new Date("2026-10-27T12:00:00Z"), shop = "a.myshopify.com";
async function fixture(mode = "create") {
  let stored = null; const requests = [], updates = [];
  const settings = { recoveryOfferEnabled: mode !== "disabled", recoveryOfferPercent: 10, recoveryOfferLifetimeHours: 24, recoveryOfferDailyCap: 10 };
  const tx = { settings: { findUnique: async query => { assert.equal(query.where.shop, shop); return settings; } }, session: { findFirst: async () => ({ scope: mode === "no scope" ? "read_products" : "write_discounts" }) }, recoveryJob: { findFirst: async () => mode === "foreign job" ? null : { id: "j1" } }, recoveryOffer: {
    findUnique: async () => stored,
    count: async query => query.where.customerId ? mode === "cooldown" ? 1 : 0 : mode === "daily cap" ? 10 : 0,
    create: async ({ data }) => { stored = { id: "grant1", ...data }; return stored; },
  }, auditEntry: { create: async () => {} } };
  const client = { recoveryOffer: { updateMany: async ({ where, data }) => { assert.equal(where.shop, shop); Object.assign(stored, data); updates.push(data); } }, auditEntry: { create: async () => {} } };
  const admin = { graphql: async (query, { variables }) => {
    requests.push({ query, variables });
    if (query.includes("query RecoveryDiscount")) return { json: async () => mode === "malformed lookup" ? {} : { data: { codeDiscountNodeByCode: mode === "crash recovery" ? { id: "gid://shopify/DiscountCodeNode/1", codeDiscount: { title: "Wishlist recovery offer" } } : mode === "collision" ? { id: "gid://shopify/DiscountCodeNode/1", codeDiscount: { title: "Not our code" } } : null } } };
    return { json: async () => ({ data: { discountCodeBasicCreate: { codeDiscountNode: mode === "rejected" ? null : { id: "gid://shopify/DiscountCodeNode/1" }, userErrors: mode === "rejected" ? [{ message: "Rejected" }] : [] } } }) };
  } };
  const api = await load("app/utils/recovery-offers.server.js", { [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock() {} } });
  const job = { id: "j1", hours: 72 }, item = { id: "i1", variantId: "22", wishlist: { customerId: "42" }, variantItem: { product_handle: "dress" } };
  const run = () => api.recoveryOffer(client, admin, shop, job, item, now, async (actualShop, fn) => { assert.equal(actualShop, shop); return fn(tx); });
  return { api, run, requests, updates, job, item, get stored() { return stored; } };
}
test("offer policy validates bounded caps and explicit opt-in", async () => {
  const { api } = await fixture(); const fields = { recoveryOfferPercent: "10", recoveryOfferLifetimeHours: "24", recoveryOfferDailyCap: "10" };
  assert.equal(api.validateOfferPolicy(new URLSearchParams(fields)).recoveryOfferEnabled, false);
  for (const override of [{ recoveryOfferPercent: "31" }, { recoveryOfferDailyCap: "0" }, { recoveryOfferLifetimeHours: "73" }, { recoveryOfferPercent: "1.5" }]) assert.throws(() => api.validateOfferPolicy(new URLSearchParams({ ...fields, ...override })), error => error.status === 400);
});
for (const mode of ["disabled", "no scope", "daily cap", "cooldown", "foreign job"]) test(`offer guard ${mode} makes no Shopify mutation`, async () => {
  const f = await fixture(mode); assert.equal(await f.run(), null); assert.equal(f.requests.length, 0); assert.equal(f.stored, null);
});
test("offer creation restricts customer, variant, redemption, expiry and combinations; retries reuse the grant", async () => {
  const f = await fixture(); const offer = await f.run(); const input = f.requests[1].variables.input;
  assert.deepEqual(Array.from(input.context.customers.add), ["gid://shopify/Customer/42"]);
  assert.deepEqual(Array.from(input.customerGets.items.products.productVariantsToAdd), ["gid://shopify/ProductVariant/22"]);
  assert.equal(input.customerGets.value.percentage, 0.1); assert.equal(input.usageLimit, 1); assert.equal(input.appliesOncePerCustomer, true);
  assert.equal(input.combinesWith.orderDiscounts, false); assert.equal(input.endsAt, "2026-10-28T12:00:00.000Z"); assert.equal(input.recurringCycleLimit, 1);
  assert.match(offer.discountCode, /^WG-[A-F0-9]{24}$/); assert.equal(f.updates.length, 1);
  assert.equal((await f.run()).discountCode, offer.discountCode); assert.equal(f.requests.length, 2);
});
test("a successful Shopify write followed by a crash is recovered by code without a second mutation", async () => {
  const f = await fixture("crash recovery"); assert.ok((await f.run()).discountCode); assert.equal(f.requests.length, 1); assert.equal(f.updates.length, 1);
});
for (const mode of ["collision", "rejected", "malformed lookup"]) test(`offer ${mode} never returns an unverified discount`, async () => {
  const f = await fixture(mode); await assert.rejects(f.run()); assert.equal(f.updates.length, 0);
});
test("offers are limited to three-day reminders and matching positive IDs", async () => {
  const f = await fixture(); f.job.hours = 168; assert.equal(await f.run(), null); f.job.hours = 72; f.item.wishlist.customerId = "0"; assert.equal(await f.run(), null); assert.equal(f.requests.length, 0);
});
