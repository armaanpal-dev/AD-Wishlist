import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./helpers/modules.mjs";

const SHOP = "fixture.myshopify.com";
const NOW = new Date("2026-12-14T12:00:00Z");
const DAY = 86400000;
const plain = value => JSON.parse(JSON.stringify(value));
const isDate = value => Object.prototype.toString.call(value) === "[object Date]";
const PROGRAM = { enabled: true, pointsPerUnit: 5, rewardPoints: 500, rewardValue: 5, pendingDays: 14, wishlistBonus: 0, rewardExpiryDays: 90, pointsExpiryMonths: 12,
  storefrontDisplay: "widget", widgetPosition: "left", rewardsPageHandle: null, currency: "USD", enabledAt: null };

// In-memory stand-in for the Prisma calls the loyalty code makes.
function memoryDb({ transactions = [], rewards = [], purchases = [] } = {}) {
  const state = { transactions, rewards, purchases };
  let sequence = 0;
  const matches = (row, where = {}) => Object.entries(where).every(([key, condition]) => {
    if (key === "shop_kind_sourceId") return row.shop === condition.shop && row.kind === condition.kind && row.sourceId === condition.sourceId;
    if (condition && typeof condition === "object" && !isDate(condition)) {
      if ("in" in condition) return condition.in.includes(row[key]);
      if ("gt" in condition) return +new Date(row[key]) > +new Date(condition.gt);
      if ("lte" in condition) return +new Date(row[key]) <= +new Date(condition.lte);
      return true;
    }
    return row[key] === condition;
  });
  const table = rows => ({
    findMany: async ({ where } = {}) => rows().filter(row => matches(row, where)).map(row => ({ ...row })),
    findUnique: async ({ where }) => { const row = rows().find(entry => matches(entry, where)); return row ? { ...row } : null; },
    findFirst: async ({ where }) => { const row = rows().find(entry => matches(entry, where)); return row ? { ...row } : null; },
    count: async ({ where } = {}) => rows().filter(row => matches(row, where)).length,
    create: async ({ data }) => {
      if (data.kind && rows().some(row => row.shop === data.shop && row.kind === data.kind && row.sourceId === data.sourceId)) throw new Error("Unique constraint");
      const row = { id: `row-${++sequence}`, createdAt: NOW, ...data }; rows().push(row); return { ...row };
    },
    createMany: async ({ data, skipDuplicates }) => { let count = 0; for (const entry of data) {
      if (rows().some(row => row.shop === entry.shop && row.kind === entry.kind && row.sourceId === entry.sourceId)) { if (skipDuplicates) continue; throw new Error("Unique constraint"); }
      rows().push({ id: `row-${++sequence}`, createdAt: NOW, ...entry }); count++;
    } return { count }; },
    update: async ({ where, data }) => { const row = rows().find(entry => matches(entry, where)); Object.assign(row, data); return { ...row }; },
    updateMany: async ({ where, data }) => { let count = 0; for (const row of rows()) if (matches(row, where)) { Object.assign(row, data); count++; } return { count }; },
    groupBy: async ({ where, having = {}, take }) => {
      const groups = new Map();
      for (const row of rows().filter(entry => matches(entry, where))) {
        const group = groups.get(row.customerId) || { customerId: row.customerId, _sum: { points: 0 }, _max: { createdAt: null, availableAt: null } };
        group._sum.points += row.points;
        if (!group._max.createdAt || +new Date(row.createdAt) > +group._max.createdAt) group._max.createdAt = new Date(row.createdAt);
        if (!group._max.availableAt || +new Date(row.availableAt) > +group._max.availableAt) group._max.availableAt = new Date(row.availableAt);
        groups.set(row.customerId, group);
      }
      return [...groups.values()].filter(group => (!having.points?._sum?.gt && having.points?._sum?.gt !== 0 || group._sum.points > having.points._sum.gt)
        && (!having.createdAt?._max?.lt || +group._max.createdAt < +new Date(having.createdAt._max.lt))
        && (!having.availableAt?._max?.lt || +group._max.availableAt < +new Date(having.availableAt._max.lt))).slice(0, take ?? Infinity);
    },
    deleteMany: async ({ where }) => { const before = rows().length; const keep = rows().filter(row => !matches(row, where)); rows().splice(0, rows().length, ...keep); return { count: before - keep.length }; },
  });
  return { state, loyaltyTransaction: table(() => state.transactions), loyaltyReward: table(() => state.rewards), analytics: table(() => state.purchases) };
}

const lockFor = client => { const calls = []; return { calls, lock: async (shop, operation) => { calls.push(shop); return operation(client); } }; };
const order = (overrides = {}) => ({ id: 9001, name: "#1001", customer: { id: 42 }, financial_status: "paid", cancelled_at: null, current_subtotal_price: "40.00", subtotal_price: "40.00", updated_at: "2026-12-14T11:00:00Z", ...overrides });

test("program settings are checked and fall back to safe defaults", async () => {
  const { programFields, loyaltyProgram } = await load("app/utils/loyalty.server.js");
  assert.deepEqual(plain(loyaltyProgram(null)), { ...PROGRAM, enabled: false });
  const form = fields => new URLSearchParams({ pointsPerUnit: "5", rewardPoints: "500", rewardValue: "5", pendingDays: "14", wishlistBonus: "0", rewardExpiryDays: "90", pointsExpiryMonths: "12", ...fields });
  assert.deepEqual(plain(programFields(form({ enabled: "on", wishlistBonus: "50" })).values), { enabled: true, pointsPerUnit: 5, rewardPoints: 500, rewardValue: 5, pendingDays: 14, wishlistBonus: 50, rewardExpiryDays: 90, pointsExpiryMonths: 12 });
  assert.equal(programFields(form({})).values.enabled, false);
  assert.equal(programFields(form({ pointsExpiryMonths: "0" })).values.pointsExpiryMonths, 0, "0 means points never expire");
  for (const [field, value] of [["pointsPerUnit", "0"], ["pointsPerUnit", "2.5"], ["rewardPoints", "5"], ["rewardValue", "0"], ["pendingDays", "61"], ["wishlistBonus", "-1"], ["rewardExpiryDays", "3"], ["rewardPoints", "abc"], ["pointsExpiryMonths", "37"], ["pointsExpiryMonths", "-1"]]) {
    assert.ok(programFields(form({ [field]: value })).error, `${field}=${value}`);
  }
});

test("paid orders earn points on the subtotal; unpaid, cancelled, refunded and guest orders do not", async () => {
  const { orderEarning } = await load("app/utils/loyalty.server.js");
  assert.deepEqual(plain(orderEarning(order(), PROGRAM)), { customerId: "42", points: 200, amountCents: 4000, cancelled: false });
  assert.equal(orderEarning(order({ current_subtotal_price: "19.99" }), PROGRAM).points, 99, "points round down");
  assert.equal(orderEarning(order({ customer: { id: "gid://shopify/Customer/42" } }), PROGRAM).customerId, "42");
  assert.equal(orderEarning(order({ financial_status: "pending" }), PROGRAM).points, 0);
  assert.equal(orderEarning(order({ financial_status: "authorized" }), PROGRAM).points, 0);
  assert.equal(orderEarning(order({ cancelled_at: "2026-12-14T11:30:00Z" }), PROGRAM).cancelled, true);
  assert.equal(orderEarning(order({ financial_status: "refunded" }), PROGRAM).points, 0);
  assert.equal(orderEarning(order({ financial_status: "voided" }), PROGRAM).cancelled, true);
  assert.equal(orderEarning(order({ customer: null }), PROGRAM), null);
  assert.equal(orderEarning(order(), { ...PROGRAM, wishlistBonus: 25 }, { wishlistPurchase: true }).points, 225, "bonus for buying a saved item");
  assert.equal(orderEarning(order({ financial_status: "pending" }), { ...PROGRAM, wishlistBonus: 25 }, { wishlistPurchase: true }).points, 0, "no bonus without a paid order");
});

test("order points become available after the waiting period and follow refunds, cancellations and late deliveries", async () => {
  const { reconcileLoyaltyOrder, loyaltyBalance } = await load("app/utils/loyalty.server.js");
  const client = memoryDb();
  const run = (payload, options = {}) => reconcileLoyaltyOrder(client, SHOP, payload, { program: PROGRAM, canEarn: true, now: NOW, ...options });
  assert.equal(await run(order({ financial_status: "pending", updated_at: "2026-12-14T10:00:00Z" })), null, "unpaid orders write nothing");
  await run(order());
  assert.equal(client.state.transactions.length, 1);
  const [row] = client.state.transactions;
  assert.deepEqual([row.customerId, row.kind, row.sourceId, row.points, row.earnedPoints, row.amountCents], ["42", "order", "9001", 200, 200, 4000]);
  assert.equal(+new Date(row.availableAt), NOW.getTime() + 14 * DAY);
  assert.deepEqual(plain(await loyaltyBalance(client, SHOP, "42", NOW)), { available: 0, pending: 200 });
  assert.deepEqual(plain(await loyaltyBalance(client, SHOP, "42", new Date(NOW.getTime() + 15 * DAY))), { available: 200, pending: 0 });

  await run(order());
  assert.equal(client.state.transactions.length, 1, "a repeated webhook changes nothing");
  await run(order({ financial_status: "partially_refunded", current_subtotal_price: "10.00", updated_at: "2026-12-15T09:00:00Z" }));
  assert.equal(client.state.transactions[0].points, 50, "a quarter of the subtotal is left, so a quarter of the points");
  assert.match(client.state.transactions[0].note, /refund/i);
  await run(order({ financial_status: "paid", current_subtotal_price: "40.00", updated_at: "2026-12-14T11:30:00Z" }));
  assert.equal(client.state.transactions[0].points, 50, "an older delivery that arrives late is ignored");
  await run(order({ financial_status: "refunded", current_subtotal_price: "0.00", updated_at: "2026-12-16T09:00:00Z" }));
  assert.equal(client.state.transactions[0].points, 0);

  // A later change of earn rate never re-prices an order already earned.
  const second = memoryDb();
  await reconcileLoyaltyOrder(second, SHOP, order(), { program: PROGRAM, canEarn: true, now: NOW });
  await reconcileLoyaltyOrder(second, SHOP, order({ updated_at: "2026-12-15T00:00:00Z" }), { program: { ...PROGRAM, pointsPerUnit: 1 }, canEarn: true, now: NOW });
  assert.equal(second.state.transactions[0].points, 200);
});

test("a paused program or unpaid plan earns nothing new, but refunds still take points back", async () => {
  const { reconcileLoyaltyOrder } = await load("app/utils/loyalty.server.js");
  const client = memoryDb();
  assert.equal(await reconcileLoyaltyOrder(client, SHOP, order(), { program: PROGRAM, canEarn: false, now: NOW }), null);
  assert.equal(client.state.transactions.length, 0);
  await reconcileLoyaltyOrder(client, SHOP, order(), { program: PROGRAM, canEarn: true, now: NOW });
  await reconcileLoyaltyOrder(client, SHOP, order({ cancelled_at: "2026-12-15T00:00:00Z", financial_status: "voided", updated_at: "2026-12-15T00:00:00Z" }), { program: PROGRAM, canEarn: false, now: NOW });
  assert.equal(client.state.transactions[0].points, 0);
  assert.match(client.state.transactions[0].note, /cancel/i);
});

test("the wishlist bonus is added when the order includes an item bought from the wishlist", async () => {
  const { reconcileLoyaltyOrder } = await load("app/utils/loyalty.server.js");
  const client = memoryDb({ purchases: [{ shop: SHOP, orderId: "9001", eventType: "PURCHASE" }] });
  await reconcileLoyaltyOrder(client, SHOP, order(), { program: { ...PROGRAM, wishlistBonus: 30 }, canEarn: true, now: NOW });
  assert.equal(client.state.transactions[0].points, 230);
  assert.match(client.state.transactions[0].note, /wishlist/i);
});

function discountAdmin({ userErrors = [], fail = false } = {}) {
  const calls = [];
  return { calls, admin: { graphql: async (query, options) => {
    calls.push({ query, variables: options.variables });
    if (fail) throw new Error("Shopify unavailable");
    return { json: async () => ({ data: { discountCodeBasicCreate: { codeDiscountNode: userErrors.length ? null : { id: "gid://shopify/DiscountCodeNode/7" }, userErrors } } }) };
  } } };
}
const available = (points, customerId = "42") => ({ shop: SHOP, customerId, kind: "order", sourceId: `o${points}`, points, availableAt: new Date(NOW.getTime() - DAY) });

test("redeeming spends points for a one-use discount code that only this customer can use", async () => {
  const { redeemReward, loyaltyBalance } = await load("app/utils/loyalty.server.js");
  const client = memoryDb({ transactions: [available(620), { ...available(400), sourceId: "pending", availableAt: new Date(NOW.getTime() + DAY) }] });
  const { lock, calls: locks } = lockFor(client);
  const { admin, calls } = discountAdmin();
  const result = await redeemReward({ client, lock, admin, shop: SHOP, customerId: "42", program: PROGRAM, scopes: ["read_discounts", "write_discounts"], now: NOW });
  assert.match(result.reward.code, /^WL-[A-Z0-9]{8}$/);
  assert.equal(result.reward.value, 5);
  assert.deepEqual(locks, [SHOP], "the balance is checked and spent under the store lock");
  const discount = calls[0].variables.discount;
  assert.equal(discount.code, result.reward.code);
  assert.deepEqual(plain(discount.context), { customers: { add: ["gid://shopify/Customer/42"] } });
  assert.equal(discount.usageLimit, 1); assert.equal(discount.appliesOncePerCustomer, true);
  assert.deepEqual(plain(discount.customerGets), { value: { discountAmount: { amount: "5.00", appliesOnEachItem: false } }, items: { all: true } });
  assert.equal(+new Date(discount.endsAt), NOW.getTime() + 90 * DAY);
  assert.deepEqual(plain(await loyaltyBalance(client, SHOP, "42", NOW)), { available: 120, pending: 400 });
  assert.equal(client.state.rewards[0].status, "active"); assert.equal(client.state.rewards[0].discountId, "gid://shopify/DiscountCodeNode/7");

  const second = await redeemReward({ client, lock, admin, shop: SHOP, customerId: "42", program: PROGRAM, scopes: ["write_discounts"], now: NOW });
  assert.match(second.error, /500 points/, "pending points cannot be spent yet");
  assert.equal(calls.length, 1);
});

test("a failed discount code gives the points back, and rewards need the discount permission and an open program", async () => {
  const { redeemReward, loyaltyBalance } = await load("app/utils/loyalty.server.js");
  for (const options of [{ fail: true }, { userErrors: [{ field: ["code"], message: "Code taken" }] }]) {
    const client = memoryDb({ transactions: [available(600)] });
    const { lock } = lockFor(client);
    const { admin } = discountAdmin(options);
    const result = await redeemReward({ client, lock, admin, shop: SHOP, customerId: "42", program: PROGRAM, scopes: ["write_discounts"], now: NOW });
    assert.match(result.error, /points were not used/);
    assert.deepEqual(plain(await loyaltyBalance(client, SHOP, "42", NOW)), { available: 600, pending: 0 });
    assert.equal(client.state.rewards[0].status, "failed");
  }
  const client = memoryDb({ transactions: [available(600)] });
  const { lock, calls: locks } = lockFor(client);
  const { admin, calls } = discountAdmin();
  assert.match((await redeemReward({ client, lock, admin, shop: SHOP, customerId: "42", program: PROGRAM, scopes: [], now: NOW })).error, /not available/);
  assert.match((await redeemReward({ client, lock, admin, shop: SHOP, customerId: "42", program: { ...PROGRAM, enabled: false }, scopes: ["write_discounts"], now: NOW })).error, /not available/);
  assert.equal(locks.length + calls.length, 0);
});

test("merchants adjust points by hand with a reason, within limits", async () => {
  const { adjustPoints, loyaltyBalance } = await load("app/utils/loyalty.server.js");
  const client = memoryDb();
  assert.match((await adjustPoints(client, SHOP, { customerId: "42", points: "0", note: "x" }, NOW)).error, /points/);
  assert.match((await adjustPoints(client, SHOP, { customerId: "42", points: "1.5", note: "x" }, NOW)).error, /points/);
  assert.match((await adjustPoints(client, SHOP, { customerId: "abc", points: "10", note: "x" }, NOW)).error, /customer/i);
  assert.match((await adjustPoints(client, SHOP, { customerId: "42", points: "10", note: "" }, NOW)).error, /reason/i);
  assert.ok((await adjustPoints(client, SHOP, { customerId: "gid://shopify/Customer/42", points: "150", note: "Welcome gift" }, NOW)).success);
  assert.ok((await adjustPoints(client, SHOP, { customerId: "42", points: "-50", note: "Correction" }, NOW)).success);
  assert.deepEqual(plain(await loyaltyBalance(client, SHOP, "42", NOW)), { available: 100, pending: 0 });
  assert.equal(client.state.transactions.every(row => row.kind === "adjust" && row.shop === SHOP), true);
});

test("redeemable rewards list only working, unexpired codes", async () => {
  const { customerRewards } = await load("app/utils/loyalty.server.js");
  const client = memoryDb({ rewards: [
    { id: "r1", shop: SHOP, customerId: "42", code: "WL-AAAA1111", value: 5, currency: "USD", status: "active", expiresAt: new Date(NOW.getTime() + DAY), createdAt: NOW },
    { id: "r2", shop: SHOP, customerId: "42", code: "WL-BBBB2222", value: 5, currency: "USD", status: "failed", expiresAt: new Date(NOW.getTime() + DAY), createdAt: NOW },
    { id: "r3", shop: SHOP, customerId: "42", code: "WL-CCCC3333", value: 5, currency: "USD", status: "active", expiresAt: new Date(NOW.getTime() - DAY), createdAt: NOW },
    { id: "r4", shop: SHOP, customerId: "7", code: "WL-DDDD4444", value: 5, currency: "USD", status: "active", expiresAt: new Date(NOW.getTime() + DAY), createdAt: NOW },
  ] });
  assert.deepEqual((await customerRewards(client, SHOP, "42", NOW)).map(reward => reward.code), ["WL-AAAA1111"]);
});

test("the admin summary counts members, points earned and spent, and lists recent activity for this store only", async () => {
  const { loyaltySummary } = await load("app/utils/loyalty.server.js");
  const seen = [];
  const client = {
    $queryRaw: async (strings, ...values) => { seen.push(["members", values]); return [{ count: 3 }]; },
    loyaltyTransaction: {
      groupBy: async input => { seen.push(["groupBy", input]); return [{ customerId: "42", _sum: { points: 700 }, _max: { updatedAt: NOW } }, { customerId: "7", _sum: { points: -20 }, _max: { updatedAt: NOW } }]; },
      aggregate: async input => { seen.push(["aggregate", input]); return { _sum: { points: input.where.kind === "order" ? 900 : -500 } }; },
      findMany: async input => { seen.push(["recent", input]); return [{ customerId: "42", kind: "order", points: 200, note: "Order #1001", updatedAt: NOW }]; },
    },
    loyaltyReward: { count: async input => { seen.push(["rewards", input]); return 2; } },
  };
  const summary = plain(await loyaltySummary(client, SHOP, NOW));
  assert.deepEqual({ ...summary, recent: summary.recent.length }, { memberCount: 3, pointsEarned: 900, pointsSpent: 500, activeRewards: 2,
    members: [{ customerId: "42", points: 700, lastActivity: NOW.toISOString() }, { customerId: "7", points: -20, lastActivity: NOW.toISOString() }], recent: 1 });
  assert.deepEqual(seen.find(([name]) => name === "members")[1], [SHOP]);
  for (const [name, input] of seen.filter(([name]) => name !== "members")) assert.equal(input.where.shop, SHOP, name);
  assert.equal(seen.find(([name]) => name === "rewards")[1].where.expiresAt.gt.getTime(), NOW.getTime(), "expired codes are not counted");
});

test("merchants choose where shoppers see the program: a floating button, a Rewards page or customer accounts only", async () => {
  const { displayFields, loyaltyProgram, storefrontConfig } = await load("app/utils/loyalty.server.js");
  const form = fields => new URLSearchParams(fields);
  assert.deepEqual(plain(displayFields(form({ storefrontDisplay: "widget", widgetPosition: "right" })).values), { storefrontDisplay: "widget", widgetPosition: "right" });
  assert.deepEqual(plain(displayFields(form({ storefrontDisplay: "none" })).values), { storefrontDisplay: "none", widgetPosition: "left" });
  assert.ok(displayFields(form({ storefrontDisplay: "popup" })).error);
  assert.ok(displayFields(form({ storefrontDisplay: "widget", widgetPosition: "top" })).error);
  // Unknown stored values fall back to the floating button on the left.
  const odd = loyaltyProgram({ enabled: true, storefrontDisplay: "banner", widgetPosition: "middle", rewardsPageHandle: "Bad Handle!" });
  assert.deepEqual([odd.storefrontDisplay, odd.widgetPosition, odd.rewardsPageHandle], ["widget", "left", null]);
  const page = loyaltyProgram({ enabled: true, storefrontDisplay: "page", rewardsPageHandle: "rewards" });
  // What the storefront is told on every page: nothing when closed or set to customer accounts only.
  assert.deepEqual(plain(storefrontConfig(page, true)), { display: "page", position: "left", pageHandle: "rewards" });
  assert.equal(storefrontConfig(page, false), null, "no paid plan");
  assert.equal(storefrontConfig({ ...page, enabled: false }, true), null, "program off");
  assert.equal(storefrontConfig({ ...page, storefrontDisplay: "none" }, true), null, "customer accounts only");
  assert.equal(storefrontConfig({ ...page, rewardsPageHandle: null }, true), null, "page chosen but not created yet");
});

const at = (days, points, kind = "order", extra = {}) => ({ shop: SHOP, customerId: "42", kind, sourceId: `${kind}${days}${points}`, points,
  createdAt: new Date(NOW.getTime() - days * DAY), availableAt: new Date(NOW.getTime() - (days - 14) * DAY), ...extra });

test("points expire after the chosen months without earning or spending, once, and never when set to 0", async () => {
  const { expireInactivePoints, loyaltyBalance, customerLoyalty } = await load("app/utils/loyalty.server.js");
  // Last earned 13 months ago with a 12-month window: the 600 points expire.
  const client = memoryDb({ transactions: [at(400, 300), at(395, 300)] });
  assert.equal(await expireInactivePoints(client, SHOP, "42", PROGRAM, NOW), 600);
  assert.deepEqual(plain(await loyaltyBalance(client, SHOP, "42", NOW)), { available: 0, pending: 0 });
  const expired = client.state.transactions.find(row => row.kind === "expire");
  assert.equal(expired.points, -600); assert.match(expired.note, /12 months/);
  assert.equal(await expireInactivePoints(client, SHOP, "42", PROGRAM, NOW), 0, "a second run changes nothing");
  assert.equal(client.state.transactions.filter(row => row.kind === "expire").length, 1);
  // Spending counts as activity, and 0 months never expires.
  const active = memoryDb({ transactions: [at(400, 900), at(20, -500, "redeem")] });
  assert.equal(await expireInactivePoints(active, SHOP, "42", PROGRAM, NOW), 0);
  assert.equal(await expireInactivePoints(memoryDb({ transactions: [at(900, 600)] }), SHOP, "42", { ...PROGRAM, pointsExpiryMonths: 0 }, NOW), 0);
  // Shoppers see when their points will expire.
  const view = plain(await customerLoyalty(active, SHOP, "42", PROGRAM, NOW));
  assert.deepEqual(view.balance, { available: 400, pending: 0 });
  assert.equal(view.pointsExpireOn, new Date(Date.UTC(2027, 10, 24, 12)).toISOString(), "12 months after the last activity");
  assert.equal(plain(await customerLoyalty(active, SHOP, "42", { ...PROGRAM, pointsExpiryMonths: 0 }, NOW)).pointsExpireOn, null);
});

test("expired points can't be redeemed, and a nightly sweep expires inactive members in bulk", async () => {
  const { redeemReward, expireInactiveMembers } = await load("app/utils/loyalty.server.js");
  const client = memoryDb({ transactions: [at(500, 800)] });
  const { lock } = lockFor(client);
  const { admin, calls } = discountAdmin();
  assert.match((await redeemReward({ client, lock, admin, shop: SHOP, customerId: "42", program: PROGRAM, scopes: ["write_discounts"], now: NOW })).error, /500 points/);
  assert.equal(calls.length, 0);
  const many = memoryDb({ transactions: [at(500, 800), { ...at(500, 300), customerId: "7" }, { ...at(10, 300), customerId: "8" }, { ...at(500, 50), customerId: "9" }, { ...at(500, -50, "redeem"), customerId: "9" }] });
  assert.equal(await expireInactiveMembers(many, SHOP, PROGRAM, NOW), 2, "customers 42 and 7; 8 is active and 9 has nothing left");
  assert.deepEqual(many.state.transactions.filter(row => row.kind === "expire").map(row => row.customerId).sort(), ["42", "7"]);
  assert.equal(await expireInactiveMembers(many, SHOP, PROGRAM, NOW), 0);
  assert.equal(await expireInactiveMembers(many, SHOP, { ...PROGRAM, pointsExpiryMonths: 0 }, NOW), 0);
});

test("the daily expiry job runs only for an open program, and comes back soon when a batch was full", async () => {
  const path = await import("node:path");
  const { root } = await import("./helpers/modules.mjs");
  const loyalty = await load("app/utils/loyalty.server.js");
  const run = async ({ row, expired, open = true }) => {
    const calls = { updates: [], sweeps: 0 };
    const jobs = await load("app/utils/loyalty-jobs.server.js", {
      [path.join(root, "app/db.server.js")]: { default: { loyaltyReward: { findFirst: async () => null }, loyaltyProgram: { findUnique: async ({ where }) => { assert.equal(where.shop, SHOP); return row; }, update: async input => calls.updates.push(input) } } },
      [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async () => { throw new Error("No stuck rewards, so Shopify is not needed"); } } },
      [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => open },
      [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async () => {} },
      [path.join(root, "app/utils/loyalty.server.js")]: { ...loyalty, expireInactiveMembers: async (client, shop, program, now, limit) => { calls.sweeps++; assert.equal(limit, 200); return expired; } },
    });
    return { result: plain(await jobs.runLoyaltyExpiry(SHOP, NOW)), calls };
  };
  const done = await run({ row: { ...PROGRAM }, expired: 3 });
  assert.deepEqual(done.result, { expired: 3, recovered: 0 });
  assert.equal(+done.calls.updates[0].data.lastExpiryRunAt, +NOW, "next run tomorrow");
  const full = await run({ row: { ...PROGRAM }, expired: 200 });
  assert.equal(full.calls.updates.length, 0, "a full batch runs again on the next cycle");
  const lapsed = await run({ row: { ...PROGRAM }, expired: 3, open: false });
  assert.equal(lapsed.calls.sweeps, 0, "shoppers cannot use points while the plan is lapsed, so none expire");
  assert.equal(lapsed.calls.updates.length, 1, "and the job is not repeated every cycle");
  for (const row of [null, { ...PROGRAM, enabled: false }, { ...PROGRAM, pointsExpiryMonths: 0 }, { ...PROGRAM, lastExpiryRunAt: new Date(NOW - DAY / 2) }]) {
    const skipped = await run({ row, expired: 0 });
    assert.equal(skipped.calls.sweeps, 0);
  }
});

// Regressions found by the full-project test on 2026-12-15.
test("orders placed before the program was switched on earn nothing when they change later", async () => {
  const { reconcileLoyaltyOrder, loyaltyBalance } = await load("app/utils/loyalty.server.js");
  const program = { ...PROGRAM, enabledAt: new Date("2026-12-10T00:00:00Z") };
  const client = memoryDb();
  // An old order is tagged or fulfilled, so Shopify sends it again.
  await reconcileLoyaltyOrder(client, SHOP, order({ created_at: "2026-11-01T10:00:00Z" }), { program, canEarn: true, now: NOW });
  assert.equal(client.state.transactions.length, 0);
  await reconcileLoyaltyOrder(client, SHOP, order({ id: 9002, created_at: "2026-12-11T10:00:00Z" }), { program, canEarn: true, now: NOW });
  assert.equal(client.state.transactions.length, 1);
  assert.ok((await loyaltyBalance(client, SHOP, "42", NOW)).pending > 0);
});

test("order amounts read back from the database as BigInt still scale refunds, and huge orders stay within the column", async () => {
  const { reconcileLoyaltyOrder, orderEarning } = await load("app/utils/loyalty.server.js");
  const client = memoryDb({ transactions: [{ id: "t1", shop: SHOP, customerId: "42", kind: "order", sourceId: "9001", points: 200, amountCents: 4000n, sourceAt: new Date(NOW - DAY), availableAt: NOW, createdAt: new Date(NOW - DAY) }] });
  await reconcileLoyaltyOrder(client, SHOP, order({ current_subtotal_price: "20.00", financial_status: "partially_refunded" }), { program: PROGRAM, canEarn: true, now: NOW });
  assert.equal(client.state.transactions[0].points, 100);
  assert.ok(orderEarning(order({ current_subtotal_price: "900000000.00" }), { ...PROGRAM, pointsPerUnit: 1000 }).points <= 2_147_483_647);
});

test("a refund after the points expired does not leave a debt", async () => {
  const { reconcileLoyaltyOrder, loyaltyBalance } = await load("app/utils/loyalty.server.js");
  const client = memoryDb({ transactions: [
    { id: "t1", shop: SHOP, customerId: "42", kind: "order", sourceId: "9001", points: 200, amountCents: 4000n, sourceAt: new Date(NOW - 400 * DAY), availableAt: new Date(NOW - 400 * DAY), createdAt: new Date(NOW - 400 * DAY) },
    { id: "t2", shop: SHOP, customerId: "42", kind: "expire", sourceId: "x", points: -200, availableAt: new Date(NOW - 10 * DAY), createdAt: new Date(NOW - 10 * DAY) }] });
  await reconcileLoyaltyOrder(client, SHOP, order({ current_subtotal_price: "0.00", financial_status: "refunded" }), { program: PROGRAM, canEarn: true, now: NOW });
  assert.deepEqual(plain(await loyaltyBalance(client, SHOP, "42", NOW)), { available: 0, pending: 0 });
});

test("inactivity counts from when points became usable and from when the program was last switched on", async () => {
  const { expireInactivePoints } = await load("app/utils/loyalty.server.js");
  const ago = days => new Date(NOW.getTime() - days * DAY);
  const earned = { id: "t1", shop: SHOP, customerId: "42", kind: "order", sourceId: "1", points: 300, createdAt: ago(40), availableAt: ago(10) };
  const month = { ...PROGRAM, pointsExpiryMonths: 1 };
  assert.equal(await expireInactivePoints(memoryDb({ transactions: [{ ...earned }] }), SHOP, "42", month, NOW), 0, "usable for only ten days");
  const old = { ...earned, createdAt: ago(90), availableAt: ago(80) };
  assert.equal(await expireInactivePoints(memoryDb({ transactions: [{ ...old }] }), SHOP, "42", { ...month, enabledAt: ago(3) }, NOW), 0, "the program was off until three days ago");
  assert.equal(await expireInactivePoints(memoryDb({ transactions: [{ ...old }] }), SHOP, "42", { ...month, enabledAt: ago(200) }, NOW), 300);
});

test("rewards left half-made by a restart are finished or refunded", async () => {
  const { recoverPendingRewards, loyaltyBalance } = await load("app/utils/loyalty.server.js");
  const reward = (id, code, minutes) => ({ id, shop: SHOP, customerId: "42", code, points: 500, status: "pending", createdAt: new Date(NOW - minutes * 60000), expiresAt: new Date(+NOW + DAY) });
  const client = memoryDb({ transactions: [{ id: "t0", shop: SHOP, customerId: "42", kind: "adjust", sourceId: "a", points: 1500, availableAt: new Date(NOW - DAY), createdAt: new Date(NOW - DAY) },
    ...["made", "lost", "busy"].map(id => ({ id: `spend-${id}`, shop: SHOP, customerId: "42", kind: "redeem", sourceId: id, points: -500, availableAt: new Date(NOW - DAY), createdAt: new Date(NOW - DAY) }))],
    rewards: [reward("made", "WL-MADE2222", 60), reward("lost", "WL-LOST2222", 60), reward("busy", "WL-BUSY2222", 1)] });
  const admin = { graphql: async (_query, { variables }) => ({ json: async () => ({ data: { codeDiscountNodeByCode: variables.code === "WL-MADE2222" ? { id: "gid://shopify/DiscountCodeNode/9" } : null } }) }) };
  assert.equal(await recoverPendingRewards({ client, lock: lockFor(client).lock, admin, shop: SHOP, now: NOW }), 2);
  assert.deepEqual(client.state.rewards.map(row => row.status), ["active", "failed", "pending"], "a redemption still in progress is left alone");
  assert.equal(client.state.rewards[0].discountId, "gid://shopify/DiscountCodeNode/9");
  assert.equal((await loyaltyBalance(client, SHOP, "42", NOW)).available, 500, "the lost reward's points are back");
  const outage = { graphql: async () => ({ json: async () => ({ errors: [{ message: "Throttled" }] }) }) };
  client.state.rewards[2].createdAt = new Date(NOW - DAY);
  assert.equal(await recoverPendingRewards({ client, lock: lockFor(client).lock, admin: outage, shop: SHOP, now: NOW }), 0, "an unanswered lookup changes nothing");
});

test("a reward code used on an order is no longer offered", async () => {
  const { markRewardsUsed, customerRewards } = await load("app/utils/loyalty.server.js");
  const row = (id, shop, code) => ({ id, shop, customerId: "42", code, value: 5, currency: "USD", status: "active", expiresAt: new Date(+NOW + DAY), createdAt: NOW });
  const client = memoryDb({ rewards: [row("r1", SHOP, "WL-AAAA2222"), row("r2", SHOP, "WL-BBBB2222"), row("r3", "other.myshopify.com", "WL-AAAA2222")] });
  await markRewardsUsed(client, SHOP, { discount_codes: [{ code: "wl-aaaa2222" }, { code: "SUMMER" }, null] });
  assert.deepEqual(client.state.rewards.map(reward => reward.status), ["used", "active", "active"]);
  assert.deepEqual((await customerRewards(client, SHOP, "42", NOW)).map(reward => reward.code), ["WL-BBBB2222"]);
  await markRewardsUsed(client, SHOP, {});
});

test("two redemptions at the same moment cannot spend the same points", async () => {
  // The request that started first can get the store lock second. The points the other one
  // spent are then dated a few milliseconds "in the future" and must still count as spent.
  const { redeemReward, loyaltyBalance } = await load("app/utils/loyalty.server.js");
  const client = memoryDb({ transactions: [available(600)] });
  const { admin, calls } = discountAdmin();
  const redeem = now => redeemReward({ client, lock: lockFor(client).lock, admin, shop: SHOP, customerId: "42", program: PROGRAM, scopes: ["write_discounts"], now });
  assert.ok((await redeem(new Date(+NOW + 5))).reward);
  assert.match((await redeem(NOW)).error, /500 points/);
  assert.equal(calls.length, 1);
  assert.equal((await loyaltyBalance(client, SHOP, "42", NOW)).available, 100);
});

test("stored write scopes imply the matching read scope, as Shopify grants them", async () => {
  const { grantedScopes } = await load("app/utils/loyalty.server.js");
  // Shopify lists only write_discounts in an access token's scope string once it is granted.
  const scopes = grantedScopes({ scope: "write_app_proxy,read_orders,write_discounts" });
  assert.ok(scopes.includes("write_discounts"));
  assert.ok(scopes.includes("read_discounts"));
  assert.ok(scopes.includes("read_app_proxy"));
  assert.equal(grantedScopes({ scope: "" }).length, 0);
  assert.equal(grantedScopes(null).length, 0);
  assert.ok(!grantedScopes({ scope: "read_discounts" }).includes("write_discounts"));
});
