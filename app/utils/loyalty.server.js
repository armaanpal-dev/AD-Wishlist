import { randomBytes } from "node:crypto";

// Loyalty program: shoppers earn points on paid orders and spend them on one-use
// discount codes that only they can use. Kept free of database and Shopify imports so
// every function takes its client, which keeps it testable and usable inside a lock.

const DAY_MS = 86400000;
export const LOYALTY_DEFAULTS = { enabled: false, pointsPerUnit: 5, rewardPoints: 500, rewardValue: 5, pendingDays: 14, wishlistBonus: 0, rewardExpiryDays: 90, pointsExpiryMonths: 12,
  storefrontDisplay: "widget", widgetPosition: "left", rewardsPageHandle: null, currency: "USD", enabledAt: null };
// Where shoppers see the program on the online store. Customer accounts always can.
export const STOREFRONT_DISPLAYS = ["widget", "page", "none"];
export const WIDGET_POSITIONS = ["left", "right"];
const ACTIVITY_KINDS = ["order", "redeem", "adjust"];
const MAX_POINTS = 2_000_000_000; // The ledger column's limit, reached by very large orders at high earn rates.
const STALE_REWARD_MS = 600000;
const PAGE_HANDLE = /^[a-z0-9][a-z0-9-]{0,99}$/;
const FIELDS = {
  pointsPerUnit: [1, 100, "Points earned per unit spent must be a whole number from 1 to 100."],
  rewardPoints: [10, 100000, "Points for a reward must be a whole number from 10 to 100,000."],
  rewardValue: [1, 1000, "The reward amount must be a whole number from 1 to 1,000."],
  pendingDays: [0, 60, "The waiting period must be from 0 to 60 days."],
  wishlistBonus: [0, 10000, "Wishlist bonus points must be from 0 to 10,000."],
  rewardExpiryDays: [7, 365, "Rewards must last from 7 to 365 days."],
  pointsExpiryMonths: [0, 36, "Points expiry must be from 0 (never) to 36 months."],
};
const wholeIn = (value, min, max) => {
  const text = String(value ?? "").trim();
  if (!/^-?\d+$/.test(text)) return null;
  const number = Number(text);
  return number >= min && number <= max ? number : null;
};
const rawId = value => String(value ?? "").split("/").pop();

export function loyaltyProgram(row) {
  const program = { ...LOYALTY_DEFAULTS };
  if (!row) return program;
  program.enabled = Boolean(row.enabled);
  program.enabledAt = row.enabledAt || null;
  for (const [field, [min, max]] of Object.entries(FIELDS)) program[field] = wholeIn(row[field], min, max) ?? LOYALTY_DEFAULTS[field];
  program.storefrontDisplay = STOREFRONT_DISPLAYS.includes(row.storefrontDisplay) ? row.storefrontDisplay : LOYALTY_DEFAULTS.storefrontDisplay;
  program.widgetPosition = WIDGET_POSITIONS.includes(row.widgetPosition) ? row.widgetPosition : LOYALTY_DEFAULTS.widgetPosition;
  program.rewardsPageHandle = PAGE_HANDLE.test(String(row.rewardsPageHandle || "")) ? row.rewardsPageHandle : null;
  program.currency = /^[A-Z]{3}$/.test(String(row.currency || "")) ? row.currency : LOYALTY_DEFAULTS.currency;
  return program;
}

export function displayFields(form) {
  const storefrontDisplay = String(form.get("storefrontDisplay") || "");
  const widgetPosition = String(form.get("widgetPosition") || "left");
  if (!STOREFRONT_DISPLAYS.includes(storefrontDisplay)) return { error: "Choose where shoppers see the program." };
  if (!WIDGET_POSITIONS.includes(widgetPosition)) return { error: "Choose the left or right side for the button." };
  return { values: { storefrontDisplay, widgetPosition } };
}

// The program's public rules, shared by the storefront and customer-account endpoints.
export const loyaltyRules = (program, signedIn) => ({ enabled: true, display: program.storefrontDisplay, signedIn, pointsPerUnit: program.pointsPerUnit,
  rewardPoints: program.rewardPoints, rewardValue: program.rewardValue, currency: program.currency, pendingDays: program.pendingDays, pointsExpiryMonths: program.pointsExpiryMonths });
// Shopify's stored scope string lists only write_discounts once it is granted, although
// write access includes read access; add the implied read scopes so the coupon-deletion
// check (read_discounts) matches what Shopify actually allows.
export const grantedScopes = session => {
  const listed = String(session?.scope || "").split(",").map(scope => scope.trim()).filter(Boolean);
  const implied = listed.filter(scope => scope.startsWith("write_")).map(scope => `read_${scope.slice(6)}`);
  return [...new Set([...listed, ...implied])];
};

// What every storefront page is told (inside the existing customization response), so a
// store with the program off or set to customer accounts only loads no loyalty code.
export function storefrontConfig(program, open) {
  if (!open || !program?.enabled || program.storefrontDisplay === "none") return null;
  if (program.storefrontDisplay === "page" && !program.rewardsPageHandle) return null;
  return { display: program.storefrontDisplay, position: program.widgetPosition, pageHandle: program.rewardsPageHandle };
}

export function programFields(form) {
  const values = { enabled: form.get("enabled") === "on" };
  for (const [field, [min, max, message]] of Object.entries(FIELDS)) {
    const value = wholeIn(form.get(field), min, max);
    if (value === null) return { error: message };
    values[field] = value;
  }
  return { values };
}

// What an order earns right now. Points are on the subtotal after discounts, before
// shipping and tax, and only once the order is paid. Cancelled, voided and fully
// refunded orders earn nothing; current_subtotal_price already reflects refunds.
export function orderEarning(payload, program, { wishlistPurchase = false } = {}) {
  const customerId = rawId(payload?.customer?.id);
  if (!/^\d+$/.test(customerId)) return null;
  const status = String(payload.financial_status || "");
  const cancelled = Boolean(payload.cancelled_at) || ["refunded", "voided"].includes(status);
  const paid = ["paid", "partially_refunded"].includes(status);
  const amount = Number(payload.current_subtotal_price ?? payload.subtotal_price);
  const amountCents = Number.isFinite(amount) && amount > 0 && !cancelled ? Math.round(amount * 100) : 0;
  const base = paid && amountCents > 0 ? Math.floor(amountCents * program.pointsPerUnit / 100) : 0;
  return { customerId, points: Math.min(MAX_POINTS, base > 0 && wishlistPurchase ? base + program.wishlistBonus : base), amountCents, cancelled };
}

// Called for every order update, payment and cancellation. An order's ledger row always
// holds what the order earns now, so duplicate and late deliveries are harmless.
export async function reconcileLoyaltyOrder(client, shop, payload, { program, canEarn, now = new Date() }) {
  const orderId = rawId(payload?.id);
  const sourceAt = new Date(payload?.updated_at);
  if (!/^\d+$/.test(orderId) || !Number.isFinite(sourceAt.getTime())) return null;
  const key = { shop_kind_sourceId: { shop, kind: "order", sourceId: orderId } };
  const existing = await client.loyaltyTransaction.findUnique({ where: key });
  if (existing?.sourceAt && new Date(existing.sourceAt) > sourceAt) return existing;
  if (!existing && !canEarn) return null;
  // Any later change to an old order arrives here too. Only orders placed while the program
  // was on earn points.
  if (!existing && program.enabledAt && !(new Date(payload.created_at) >= new Date(program.enabledAt))) return null;
  const wishlistPurchase = program.wishlistBonus > 0 && await client.analytics.count({ where: { shop, orderId, eventType: "PURCHASE" } }) > 0;
  const earning = orderEarning(payload, program, { wishlistPurchase });
  if (!earning) return null;
  const label = `Order ${String(payload.name || `#${orderId}`).slice(0, 40)}`;
  if (!existing) {
    if (earning.points <= 0) return null;
    return client.loyaltyTransaction.create({ data: {
      shop, customerId: earning.customerId, kind: "order", sourceId: orderId, points: earning.points, earnedPoints: earning.points, amountCents: earning.amountCents,
      availableAt: new Date(now.getTime() + program.pendingDays * DAY_MS), sourceAt, note: wishlistPurchase ? `${label} (includes a wishlist item)` : label,
    } });
  }
  // Refunds take back points in proportion to the subtotal refunded, never more than earned.
  const earned = existing.earnedPoints ?? existing.points;
  const originalCents = Number(existing.amountCents || 0); // A BigInt from the database.
  const points = earning.cancelled || !originalCents ? (earning.cancelled ? 0 : existing.points)
    : Math.min(earned, Math.floor(earned * earning.amountCents / originalCents));
  const note = points === 0 && earned > 0 ? `${label} (cancelled or refunded)` : points < earned ? `${label} (partly refunded)` : existing.note;
  const updated = await client.loyaltyTransaction.update({ where: key, data: { points, sourceAt, note } });
  if (points < existing.points) await returnExpired(client, shop, existing.customerId);
  return updated;
}

// A refund takes back the order's points. If those points had already expired they would be
// taken twice and leave a debt, so the expiry gives back what would go below zero.
async function returnExpired(client, shop, customerId) {
  const rows = await client.loyaltyTransaction.findMany({ where: { shop, customerId }, select: { id: true, kind: true, points: true, createdAt: true } });
  let debt = -rows.reduce((sum, row) => sum + row.points, 0);
  for (const row of rows.filter(entry => entry.kind === "expire" && entry.points < 0).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))) {
    if (debt <= 0) break;
    const back = Math.min(debt, -row.points);
    await client.loyaltyTransaction.update({ where: { id: row.id }, data: { points: row.points + back } });
    debt -= back;
  }
}

// Shoppers stop seeing a code, and the store's "unused" count drops, once an order uses it.
export async function markRewardsUsed(client, shop, payload) {
  const codes = [...new Set((Array.isArray(payload?.discount_codes) ? payload.discount_codes : []).map(entry => String(entry?.code || "").toUpperCase()).filter(code => /^WL-[A-Z0-9]{8}$/.test(code)))];
  if (codes.length) await client.loyaltyReward.updateMany({ where: { shop, status: "active", code: { in: codes } }, data: { status: "used" } });
}

// Points arrive on their date, but spent points are gone at once. "now" is read before waiting
// for the store lock, so a spend by the request ahead of this one is dated slightly later.
const counts = (row, now) => row.points < 0 || new Date(row.availableAt) <= now;

export async function loyaltyBalance(client, shop, customerId, now = new Date()) {
  const rows = await client.loyaltyTransaction.findMany({ where: { shop, customerId: rawId(customerId) }, select: { points: true, availableAt: true } });
  let available = 0, pending = 0;
  for (const row of rows) {
    if (counts(row, now)) available += row.points;
    else pending += row.points;
  }
  return { available, pending };
}

// Every customer's points at once, for the admin Customers page: Map(customerId -> points in
// total and how many of them cannot be spent yet). Same rule as loyaltyBalance above.
export async function loyaltyBalances(client, shop, now = new Date()) {
  const [totals, waiting] = await Promise.all([
    client.loyaltyTransaction.groupBy({ by: ["customerId"], where: { shop }, _sum: { points: true } }),
    client.loyaltyTransaction.groupBy({ by: ["customerId"], where: { shop, points: { gt: 0 }, availableAt: { gt: now } }, _sum: { points: true } }),
  ]);
  const pending = new Map(waiting.map(row => [row.customerId, row._sum.points || 0]));
  return new Map(totals.map(row => [row.customerId, { points: row._sum.points || 0, pending: pending.get(row.customerId) || 0 }]));
}

const addMonths = (date, months) => {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
};
const validDate = value => { const date = new Date(value); return Number.isFinite(date.getTime()) ? date : null; };

// Points expire after the chosen months without earning or spending, counted from the latest
// of: the last activity, the day its points became usable, and the day the program was last
// switched on (shoppers cannot use points while it is off).
function inactiveSince(rows, program) {
  const last = rows.filter(row => ACTIVITY_KINDS.includes(row.kind)).flatMap(row => [validDate(row.createdAt), row.points > 0 ? validDate(row.availableAt) : null]).filter(Boolean).sort((a, b) => b - a)[0];
  if (!last) return null;
  const opened = program.enabledAt ? validDate(program.enabledAt) : null;
  return opened && opened > last ? opened : last;
}
// The expiry row's source is the customer plus that day, so repeated runs write it only once.
export async function expireInactivePoints(client, shop, customerId, program, now = new Date()) {
  const customer = rawId(customerId);
  if (!program?.pointsExpiryMonths || !/^\d+$/.test(customer)) return 0;
  const rows = await client.loyaltyTransaction.findMany({ where: { shop, customerId: customer }, select: { kind: true, points: true, availableAt: true, createdAt: true } });
  const last = inactiveSince(rows, program);
  if (!last || addMonths(last, program.pointsExpiryMonths) > now) return 0;
  const available = rows.reduce((sum, row) => counts(row, now) ? sum + row.points : sum, 0);
  if (available <= 0) return 0;
  // skipDuplicates: a parallel request may have expired them. A failed insert would also abort
  // the caller's transaction when a shopper redeems.
  const written = await client.loyaltyTransaction.createMany({ data: [{ shop, customerId: customer, kind: "expire", sourceId: `${customer}:${last.toISOString()}`, points: -available, availableAt: now,
    note: `Points expired after ${program.pointsExpiryMonths} ${program.pointsExpiryMonths === 1 ? "month" : "months"} without activity` }], skipDuplicates: true });
  return written.count ? available : 0;
}

// The nightly sweep: customers with points left whose last ledger entry is older than the
// expiry window. Each one is then checked exactly as on a storefront visit.
export async function expireInactiveMembers(client, shop, program, now = new Date(), limit = 200) {
  if (!program?.pointsExpiryMonths) return 0;
  const stale = await client.loyaltyTransaction.groupBy({ by: ["customerId"], where: { shop }, _sum: { points: true }, _max: { createdAt: true, availableAt: true },
    having: { points: { _sum: { gt: 0 } }, createdAt: { _max: { lt: addMonths(now, -program.pointsExpiryMonths) } }, availableAt: { _max: { lt: addMonths(now, -program.pointsExpiryMonths) } } }, orderBy: { customerId: "asc" }, take: limit });
  let expired = 0;
  for (const row of stale) if (await expireInactivePoints(client, shop, row.customerId, program, now) > 0) expired++;
  return expired;
}

// Everything a signed-in shopper sees: balance after any expiry, unused codes, and when
// their points expire if they stay inactive.
export async function customerLoyalty(client, shop, customerId, program, now = new Date()) {
  await expireInactivePoints(client, shop, customerId, program, now);
  const [balance, rewards, rows] = await Promise.all([
    loyaltyBalance(client, shop, customerId, now), customerRewards(client, shop, customerId, now),
    program.pointsExpiryMonths ? client.loyaltyTransaction.findMany({ where: { shop, customerId: rawId(customerId), kind: { in: ACTIVITY_KINDS } }, select: { kind: true, points: true, createdAt: true, availableAt: true } }) : [],
  ]);
  const last = inactiveSince(rows, program);
  return { balance, rewards, pointsExpireOn: last && balance.available > 0 ? addMonths(last, program.pointsExpiryMonths).toISOString() : null };
}

export async function customerRewards(client, shop, customerId, now = new Date()) {
  const rows = await client.loyaltyReward.findMany({ where: { shop, customerId: rawId(customerId), status: "active", expiresAt: { gt: now } }, orderBy: { createdAt: "desc" }, take: 10 });
  return rows.map(row => ({ code: row.code, points: row.points, value: Number(row.value), currency: row.currency, expiresAt: new Date(row.expiresAt).toISOString() }));
}

const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const rewardCode = () => `WL-${[...randomBytes(8)].map(byte => CODE_LETTERS[byte % CODE_LETTERS.length]).join("")}`;

const REWARD_CODE = `#graphql
  mutation LoyaltyRewardCode($discount: DiscountCodeBasicInput!) {
    discountCodeBasicCreate(basicCodeDiscount: $discount) { codeDiscountNode { id } userErrors { field message code } }
  }`;

const REWARD_USAGE = `#graphql
  query LoyaltyRewardUsage($id: ID!, $query: String!) {
    node(id: $id) { ... on DiscountCodeNode { codeDiscount { ... on DiscountCodeBasic { asyncUsageCount } } } }
    orders(first: 1, query: $query) { nodes { id } }
  }`;
const REWARD_DELETE = `#graphql
  mutation LoyaltyRewardDelete($id: ID!) {
    discountCodeDelete(id: $id) { deletedCodeDiscountId userErrors { field message code } }
  }`;

// Remove only this customer's active reward. Shopify's usage counter plus an order
// search protects against returning points for a code already used at checkout.
export async function deleteUnusedReward({ client, lock, admin, shop, customerId, code, scopes = [], now = new Date() }) {
  const customer = rawId(customerId);
  const normalizedCode = String(code || "").trim().toUpperCase();
  if (!/^\d+$/.test(customer) || !/^WL-[A-Z0-9]{8}$/.test(normalizedCode)) {
    return { error: "This reward cannot be deleted right now." };
  }
  if (!scopes.includes("read_discounts") || !scopes.includes("write_discounts")) {
    return { error: "Allow discount access in the Loyalty program settings before deleting a coupon." };
  }
  const reward = await client.loyaltyReward.findFirst({ where: { shop, customerId: customer, code: normalizedCode, status: "active", expiresAt: { gt: now } } });
  if (!reward || !reward.discountId) return { error: "This reward is no longer available." };
  let usage;
  try {
    const response = await admin.graphql(REWARD_USAGE, { variables: { id: reward.discountId, query: `discount_code:${normalizedCode}` } });
    const json = await response.json();
    if (json.errors?.length) throw new Error("Reward usage lookup failed");
    usage = json.data;
  } catch {
    return { error: "We couldn't check whether this code was used. Please try again later." };
  }
  if (Number(usage?.node?.codeDiscount?.asyncUsageCount) > 0 || usage?.orders?.nodes?.length) {
    await client.loyaltyReward.updateMany({ where: { id: reward.id, shop, customerId: customer, status: "active" }, data: { status: "used" } });
    return { error: "This code has already been used and can't be deleted." };
  }
  if (usage?.node) {
    try {
      const response = await admin.graphql(REWARD_DELETE, { variables: { id: reward.discountId } });
      const json = await response.json();
      const deletedId = json.data?.discountCodeDelete?.deletedCodeDiscountId;
      if (json.errors?.length || json.data?.discountCodeDelete?.userErrors?.length || deletedId !== reward.discountId) throw new Error("Reward code deletion failed");
    } catch {
      return { error: "We couldn't delete this code. Your points are unchanged; please try again." };
    }
  }
  const removed = await lock(shop, async tx => {
    const current = await tx.loyaltyReward.findFirst({ where: { id: reward.id, shop, customerId: customer, status: "active" } });
    if (!current) return false;
    await tx.loyaltyTransaction.create({ data: { shop, customerId: customer, kind: "adjust", sourceId: `loyalty-reward-delete:${reward.id}`, points: reward.points, availableAt: now, note: `Unused reward ${normalizedCode} deleted; points returned` } });
    await tx.loyaltyReward.update({ where: { id: reward.id }, data: { status: "deleted" } });
    return true;
  });
  if (!removed) return { error: "The code was deleted, but points couldn't be returned automatically. Contact the store for help." };
  return { deleted: true, points: reward.points };
}

// The balance is checked and the points spent under the store lock, so two clicks cannot
// spend the same points twice. The Shopify call happens after; if it fails the points
// are given back.
export async function redeemReward({ client, lock, admin, shop, customerId, program, points, scopes = [], now = new Date() }) {
  const customer = rawId(customerId);
  if (!program?.enabled || !scopes.includes("write_discounts") || !/^\d+$/.test(customer)) return { error: "Rewards are not available right now." };
  const requestedPoints = points == null || points === "" ? program.rewardPoints : Number(points);
  if (!Number.isSafeInteger(requestedPoints) || requestedPoints < program.rewardPoints || requestedPoints > MAX_POINTS) return { error: `Choose at least ${program.rewardPoints} points.` };
  let fractionDigits = 2;
  try { fractionDigits = new Intl.NumberFormat("en", { style: "currency", currency: program.currency }).resolvedOptions().maximumFractionDigits; } catch {}
  const value = Number((requestedPoints * program.rewardValue / program.rewardPoints).toFixed(fractionDigits));
  if (!Number.isFinite(value) || value <= 0) return { error: "That points amount cannot create a reward in this currency." };
  const code = rewardCode();
  const expiresAt = new Date(now.getTime() + program.rewardExpiryDays * DAY_MS);
  const reward = await lock(shop, async tx => {
    await expireInactivePoints(tx, shop, customer, program, now);
    const { available } = await loyaltyBalance(tx, shop, customer, now);
    if (available < requestedPoints) return null;
    const created = await tx.loyaltyReward.create({ data: { shop, customerId: customer, points: requestedPoints, value, currency: program.currency, code, status: "pending", expiresAt } });
    await tx.loyaltyTransaction.create({ data: { shop, customerId: customer, kind: "redeem", sourceId: created.id, points: -requestedPoints, availableAt: now, note: `Reward ${code}` } });
    return created;
  });
  if (!reward) return { error: `You need ${requestedPoints} available points for that reward.` };
  let discountId = null;
  try {
    const json = await (await admin.graphql(REWARD_CODE, { variables: { discount: {
      title: `Loyalty reward ${code}`, code, startsAt: now.toISOString(), endsAt: expiresAt.toISOString(),
      context: { customers: { add: [`gid://shopify/Customer/${customer}`] } },
      customerGets: { value: { discountAmount: { amount: value.toFixed(fractionDigits), appliesOnEachItem: false } }, items: { all: true } },
      appliesOncePerCustomer: true, usageLimit: 1,
    } } })).json();
    discountId = json.data?.discountCodeBasicCreate?.codeDiscountNode?.id || null;
    if (json.errors?.length || json.data?.discountCodeBasicCreate?.userErrors?.length || !discountId) throw new Error("Discount code not created");
  } catch {
    await lock(shop, async tx => {
      await tx.loyaltyTransaction.deleteMany({ where: { shop, kind: "redeem", sourceId: reward.id } });
      await tx.loyaltyReward.update({ where: { id: reward.id }, data: { status: "failed" } });
    });
    return { error: "We couldn’t create your reward, so your points were not used. Please try again later." };
  }
  await client.loyaltyReward.update({ where: { id: reward.id }, data: { status: "active", discountId } });
  return { reward: { code, points: requestedPoints, value, currency: program.currency, expiresAt: expiresAt.toISOString() } };
}

// If the app stops between spending the points and recording the code, the reward stays
// "pending". Shopify knows whether the code exists: finish it, or give the points back.
const REWARD_LOOKUP = `#graphql
  query LoyaltyRewardLookup($code: String!) { codeDiscountNodeByCode(code: $code) { id } }`;
export async function recoverPendingRewards({ client, lock, admin, shop, now = new Date() }) {
  const stuck = await client.loyaltyReward.findMany({ where: { shop, status: "pending", createdAt: { lte: new Date(now.getTime() - STALE_REWARD_MS) } }, orderBy: { createdAt: "asc" }, take: 20 });
  let recovered = 0;
  for (const reward of stuck) {
    const json = await (await admin.graphql(REWARD_LOOKUP, { variables: { code: reward.code } })).json();
    if (json.errors?.length || !json.data) continue;
    const discountId = json.data.codeDiscountNodeByCode?.id || null;
    await lock(shop, async tx => {
      const changed = await tx.loyaltyReward.updateMany({ where: { id: reward.id, shop, status: "pending" }, data: discountId ? { status: "active", discountId } : { status: "failed" } });
      if (changed.count && !discountId) await tx.loyaltyTransaction.deleteMany({ where: { shop, kind: "redeem", sourceId: reward.id } });
      recovered += changed.count;
    });
  }
  return recovered;
}

export async function adjustPoints(client, shop, { customerId, points, note }, now = new Date()) {
  const customer = rawId(customerId);
  if (!/^\d+$/.test(customer)) return { error: "Choose a customer." };
  const amount = wholeIn(points, -100000, 100000);
  if (!amount) return { error: "Enter a whole number of points other than 0, up to 100,000 either way." };
  const reason = String(note || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200);
  if (!reason) return { error: "Add a reason for the change." };
  await client.loyaltyTransaction.create({ data: { shop, customerId: customer, kind: "adjust", sourceId: randomBytes(12).toString("hex"), points: amount, availableAt: now, note: reason } });
  return { success: `${amount > 0 ? "Added" : "Removed"} ${Math.abs(amount)} points.` };
}

// Program totals and the 25 customers with the most points, for the admin page.
export async function loyaltySummary(client, shop, now = new Date()) {
  const [counted, members, earned, spent, activeRewards, recent] = await Promise.all([
    client.$queryRaw`SELECT COUNT(DISTINCT "customerId")::int AS count FROM "LoyaltyTransaction" WHERE "shop" = ${shop}`,
    client.loyaltyTransaction.groupBy({ by: ["customerId"], where: { shop }, _sum: { points: true }, _max: { updatedAt: true }, orderBy: { _sum: { points: "desc" } }, take: 25 }),
    client.loyaltyTransaction.aggregate({ where: { shop, kind: "order" }, _sum: { points: true } }),
    client.loyaltyTransaction.aggregate({ where: { shop, kind: "redeem" }, _sum: { points: true } }),
    client.loyaltyReward.count({ where: { shop, status: "active", expiresAt: { gt: now } } }),
    client.loyaltyTransaction.findMany({ where: { shop }, orderBy: { updatedAt: "desc" }, take: 15, select: { customerId: true, kind: true, points: true, note: true, updatedAt: true } }),
  ]);
  return {
    memberCount: Number(counted?.[0]?.count || 0),
    pointsEarned: earned._sum.points || 0,
    pointsSpent: Math.abs(spent._sum.points || 0),
    activeRewards,
    members: members.map(row => ({ customerId: row.customerId, points: row._sum.points || 0, lastActivity: new Date(row._max.updatedAt).toISOString() })),
    recent: recent.map(row => ({ customerId: row.customerId, kind: row.kind, points: row.points, note: row.note, at: new Date(row.updatedAt).toISOString() })),
  };
}

// The optional Rewards page: a normal online store page (handle "rewards") that the app
// embed fills with the program. Reuses the saved page, or one the store already has.
const REWARDS_PAGE = `#graphql
  query LoyaltyRewardsPage($id: ID!) { page(id: $id) { id handle title } }`;
const REWARDS_PAGE_BY_HANDLE = `#graphql
  query LoyaltyRewardsPageByHandle { pages(first: 1, query: "handle:rewards") { nodes { id handle title } } }`;
const REWARDS_PAGE_CREATE = `#graphql
  mutation LoyaltyRewardsPageCreate($page: PageCreateInput!) { pageCreate(page: $page) { page { id handle title } userErrors { field message } } }`;

export async function rewardsPage(admin, id) {
  if (!id) return null;
  const json = await (await admin.graphql(REWARDS_PAGE, { variables: { id } })).json();
  if (json.errors?.length) throw new Error("Rewards page lookup failed");
  return json.data?.page || null;
}

export async function ensureRewardsPage(admin, savedId) {
  const saved = await rewardsPage(admin, savedId).catch(() => null);
  if (saved) return saved;
  const found = (await (await admin.graphql(REWARDS_PAGE_BY_HANDLE)).json()).data?.pages?.nodes?.find(page => page?.handle === "rewards");
  if (found) return found;
  const json = await (await admin.graphql(REWARDS_PAGE_CREATE, { variables: { page: {
    title: "Rewards", handle: "rewards", isPublished: true, body: "<p>Earn points on every order and turn them into money off your next one.</p>",
  } } })).json();
  const page = json.data?.pageCreate?.page;
  return page && !json.errors?.length && !json.data?.pageCreate?.userErrors?.length ? page : null;
}
