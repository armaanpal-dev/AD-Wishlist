import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { normalizeId, validateWishlistInput, stockTransitions } from "../app/utils/wishlist-rules.js";
import { load, root } from "./helpers/modules.mjs";

const sessionId = "guest_12345678901234567890";
for (const value of [null, undefined, "", " ", -1, 1.5, Infinity, {}, [], "1e3", "123\n", "22\"}"]) {
  test(`reject malformed identifier ${JSON.stringify(value)}`, () => assert.throws(() => normalizeId(value)));
}
for (const body of [null, false, "text", {}, { status: "delete" }, { status: "added", sessionId: "x".repeat(129) }, { status: "added", sessionId: "x".repeat(19) }, { status: "bulk_add", sessionId, items: {} }, { status: "bulk_add", sessionId, items: [null] }]) {
  test(`reject malformed wishlist input ${JSON.stringify(body)}`, () => assert.throws(() => validateWishlistInput(body)));
}
test("bulk import deduplicates numeric and GID representations", () => {
  const items = validateWishlistInput({ status: "bulk_add", sessionId, items: [{ productId: 11, variantId: 22 }, { productId: "gid://shopify/Product/11", variantId: "gid://shopify/ProductVariant/22" }] });
  assert.deepEqual(items, [{ productId: "11", variantId: "22" }]);
});
test("empty and exactly 100 item imports are accepted", () => {
  assert.deepEqual(validateWishlistInput({ status: "bulk_add", sessionId, items: [] }), []);
  assert.equal(validateWishlistInput({ status: "bulk_add", sessionId, items: Array.from({ length: 100 }, (_, i) => ({ productId: "11", variantId: String(i + 1) })) }).length, 100);
});
for (const [before, after, expected] of [[6, 5, ["low_stock"]], [5, 1, []], [0, 1, ["back_in_stock"]], [-2, 1, ["back_in_stock"]], [1, -1, ["out_of_stock"]], [0, 0, []], [6, 6, []], [null, 5, []], [3, NaN, []], [Infinity, 3, []]]) {
  test(`inventory transition ${before} -> ${after}`, () => assert.deepEqual(stockTransitions(before, after), expected));
}

for (const [planName, status, used, expectedName, limit, exceeded] of [
  ["Free", "ACTIVE", 48, "Free", 49, false], ["Free", "ACTIVE", 49, "Free", 49, true],
  ["Starter Monthly", "ACTIVE", 1500, "Starter Monthly", 1500, true],
  ["Pro Annual", "ACTIVE", 99, "Pro Annual", 9999999, false],
  ["Starter Monthly", "CANCELLED", 0, "Free", 49, false],
  ["constructor", "ACTIVE", 0, "Free", 49, false], ["toString", "ACTIVE", 0, "Free", 49, false],
]) {
  test(`quota ${planName}/${status}/${used}`, async () => {
    let query;
    const db = { plan: { findUnique: async () => ({ planName, status }) }, analytics: { count: async input => { query = input; return used; } } };
    const api = await load("app/utils/planLimit.server.js", { [path.join(root, "app/db.server.js")]: { default: db } });
    const result = await api.checkPlanLimit("a.myshopify.com");
    assert.equal(result.planName, expectedName);
    assert.equal(result.limit, limit);
    assert.equal(result.isExceeded, exceeded);
    assert.equal(result.remaining, Math.max(0, limit - used));
    assert.equal(query.where.shop, "a.myshopify.com");
    assert.equal(query.where.eventType, "ADD");
  });
}
test("Free counts saves from the 1st of the current month, even after a cancelled subscription", async () => {
  let query;
  const db = { plan: { findUnique: async () => ({ planName: "Starter Monthly", status: "CANCELLED", currentPeriodEnd: new Date("2025-01-15T00:00:00Z") }) }, analytics: { count: async input => { query = input; return 49; } } };
  const api = await load("app/utils/planLimit.server.js", { [path.join(root, "app/db.server.js")]: { default: db } });
  const result = await api.checkPlanLimit("a.myshopify.com"), now = new Date();
  assert.equal(result.planName, "Free"); assert.equal(result.limit, 49); assert.equal(result.type, "monthly"); assert.equal(result.isExceeded, true);
  assert.equal(new Date(query.where.createdAt.gte).toISOString(), new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString());
  assert.equal(new Date(result.resetDate).toISOString(), new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString());
});
test("VIP lookup is case insensitive and does not query the database", async () => {
  const api = await load("app/utils/planLimit.server.js", { [path.join(root, "app/db.server.js")]: { default: {} } });
  const result = await api.checkPlanLimit("Partner-Store.myshopify.com", {}, ["partner-store.myshopify.com"]);
  assert.equal(result.isVip, true);
  assert.equal(result.isExceeded, false);
});
test("the previous app's stores no longer receive free Pro access", async () => {
  const api = await load("app/utils/planLimit.server.js", { [path.join(root, "app/db.server.js")]: { default: {} } });
  for (const shop of ["thedressoutlet.myshopify.com", "thedressoutletuk.myshopify.com"]) {
    const client = { plan: { findUnique: async () => null }, analytics: { count: async () => 0 } };
    const result = await api.checkPlanLimit(shop, client);
    assert.equal(result.planName, "Free");
    assert.notEqual(result.isVip, true);
  }
});
for (const [name, used, allowed] of [["Free", 0, false], ["Starter Annual", 1499, true], ["Starter Annual", 1500, false]]) {
  test(`integration access ${name} at ${used} actions`, async () => {
    const api = await load("app/utils/planLimit.server.js", { [path.join(root, "app/db.server.js")]: { default: { plan: { findUnique: async () => ({ planName: name, status: "ACTIVE" }) }, analytics: { count: async () => used } } } });
    assert.equal(await api.hasIntegrationAccess("a.myshopify.com"), allowed);
    if (allowed) await api.requireIntegrationAccess("a.myshopify.com");
    else await assert.rejects(api.requireIntegrationAccess("a.myshopify.com"), error => error.status === 403);
  });
}
for (const name of ["constructor", "toString", "Unknown", "Free"]) {
  test(`billing rejects unsupported plan ${name}`, async () => {
    const api = await load("app/billingPlanText/planDetails.js");
    assert.throws(() => api.getPlanDetails(name));
  });
}
for (const [name, price, interval] of [["Starter Monthly", 21, "EVERY_30_DAYS"], ["Starter Annual", 210, "ANNUAL"], ["Pro Monthly", 49, "EVERY_30_DAYS"], ["Pro Annual", 490, "ANNUAL"]]) {
  test(`billing price ${name}`, async () => {
    const api = await load("app/billingPlanText/planDetails.js");
    const result = api.getPlanDetails(name);
    assert.equal(result.price.amount, price);
    assert.equal(result.price.currencyCode, "USD");
    assert.equal(result.interval, interval);
  });
}
