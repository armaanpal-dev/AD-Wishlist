import { customerStats } from "./customer-insights.server.js";

// A list member is anyone added by hand, plus (when rules are on) every wishlist
// customer matching all of the list's rules, minus anyone excluded by hand. Someone added by
// hand may have no wishlist yet: emails reach them once they save an item.
export const BOUGHT_RULES = ["any", "yes", "no"];
export const DEFAULT_RULES = { minSavedNow: null, minEverSaved: null, bought: "any", savedWithinDays: null, notSavedWithinDays: null, productIds: [] };
export const MAX_LISTS = 50;

const optionalInt = (value, max) => {
  if (value === "" || value == null) return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 && number <= max ? number : null;
};

export function normalizeRules(input = {}) {
  const source = input && typeof input === "object" ? input : {};
  const products = (Array.isArray(source.productIds) ? source.productIds : []).slice(0, 25)
    .map(product => ({ id: String(product?.id || "").replace(/^gid:\/\/shopify\/Product\//, ""), title: String(product?.title || "").slice(0, 200) }))
    .filter(product => /^\d+$/.test(product.id));
  return {
    minSavedNow: optionalInt(source.minSavedNow, 10000),
    minEverSaved: optionalInt(source.minEverSaved, 10000),
    bought: BOUGHT_RULES.includes(source.bought) ? source.bought : "any",
    savedWithinDays: optionalInt(source.savedWithinDays, 3650),
    notSavedWithinDays: optionalInt(source.notSavedWithinDays, 3650),
    productIds: [...new Map(products.map(product => [product.id, product])).values()],
  };
}

export function hasAnyRule(rules) {
  const value = normalizeRules(rules);
  return value.minSavedNow != null || value.minEverSaved != null || value.bought !== "any" || value.savedWithinDays != null || value.notSavedWithinDays != null || value.productIds.length > 0;
}

export function matchesRules(stats, rules, now = new Date()) {
  if (!stats) return false;
  const value = normalizeRules(rules);
  if (value.minSavedNow != null && stats.savedNow < value.minSavedNow) return false;
  if (value.minEverSaved != null && stats.everSaved < value.minEverSaved) return false;
  if (value.bought === "yes" && !(stats.purchaseEvents > 0)) return false;
  if (value.bought === "no" && stats.purchaseEvents > 0) return false;
  const last = stats.lastSavedAt ? new Date(stats.lastSavedAt).getTime() : null;
  if (value.savedWithinDays != null && (last == null || last < now.getTime() - value.savedWithinDays * 86400000)) return false;
  if (value.notSavedWithinDays != null && last != null && last >= now.getTime() - value.notSavedWithinDays * 86400000) return false;
  if (value.productIds.length && !value.productIds.some(product => stats.productIds.includes(product.id))) return false;
  return true;
}

export function describeRules(rules) {
  const value = normalizeRules(rules);
  const parts = [];
  if (value.minSavedNow != null) parts.push(`${value.minSavedNow}+ items saved now`);
  if (value.minEverSaved != null) parts.push(`${value.minEverSaved}+ items ever saved`);
  if (value.bought === "yes") parts.push("bought through the wishlist");
  if (value.bought === "no") parts.push("never bought through the wishlist");
  if (value.savedWithinDays != null) parts.push(`saved in the last ${value.savedWithinDays} days`);
  if (value.notSavedWithinDays != null) parts.push(`no saves in the last ${value.notSavedWithinDays} days`);
  if (value.productIds.length) parts.push(`has saved ${value.productIds.map(product => product.title || `product ${product.id}`).join(" or ")}`);
  return parts.length ? parts.join(", ") : "every wishlist customer";
}

// Resolves the members of each list from one stats snapshot.
export function resolveMembers(list, stats, now = new Date()) {
  const include = new Set(), exclude = new Set();
  for (const member of list.members || []) (member.mode === "exclude" ? exclude : include).add(member.customerId);
  const members = new Set();
  for (const id of include) members.add(id);
  if (list.useRules) for (const [id, row] of stats) if (matchesRules(row, list.rules, now)) members.add(id);
  for (const id of exclude) members.delete(id);
  return members;
}

export async function listsWithCounts(db, shop, stats, now = new Date()) {
  const lists = await db.customerList.findMany({ where: { shop }, orderBy: { createdAt: "asc" }, include: { members: { select: { customerId: true, mode: true } }, automations: { select: { kind: true } } } });
  return lists.map(list => {
    const members = resolveMembers(list, stats, now);
    return { id: list.id, name: list.name, useRules: list.useRules, rules: normalizeRules(list.rules), summary: list.useRules ? describeRules(list.rules) : "Hand-picked customers only",
      count: members.size, included: list.members.filter(member => member.mode === "include").length, excluded: list.members.filter(member => member.mode === "exclude").length,
      usedBy: list.automations.map(row => row.kind), memberIds: [...members] };
  });
}

// One customer's membership, used by the sender just before delivery.
export async function customerInList(db, shop, listId, customerId, now = new Date()) {
  const list = await db.customerList.findFirst({ where: { id: listId, shop }, include: { members: { where: { customerId: String(customerId) }, select: { customerId: true, mode: true } } } });
  if (!list) return false;
  const manual = list.members[0];
  if (manual?.mode === "exclude") return false;
  if (manual?.mode === "include") return true;
  if (!list.useRules) return false;
  const stats = await customerStats(db, shop, { customerIds: [String(customerId)] });
  return matchesRules(stats.get(String(customerId)), list.rules, now);
}

export async function addCustomersToList(db, shop, listId, customerIds) {
  const list = await db.customerList.findFirst({ where: { id: listId, shop }, select: { id: true } });
  if (!list) throw new Response("List not found", { status: 404 });
  const ids = [...new Set(customerIds.map(String).filter(id => /^\d+$/.test(id)))].slice(0, 500);
  for (const customerId of ids) {
    await db.customerListMember.upsert({ where: { listId_customerId: { listId, customerId } }, create: { listId, shop, customerId, mode: "include" }, update: { mode: "include" } });
  }
  return ids.length;
}

export async function removeCustomerFromList(db, shop, listId, customerId) {
  const list = await db.customerList.findFirst({ where: { id: listId, shop }, select: { id: true, useRules: true, rules: true } });
  if (!list) throw new Response("List not found", { status: 404 });
  const id = String(customerId);
  if (!/^\d+$/.test(id)) throw new Response("Invalid customer", { status: 400 });
  // A rule match would re-add the customer, so record an explicit exclusion instead.
  if (list.useRules) {
    const stats = await customerStats(db, shop, { customerIds: [id] });
    if (matchesRules(stats.get(id), list.rules)) {
      await db.customerListMember.upsert({ where: { listId_customerId: { listId, customerId: id } }, create: { listId, shop, customerId: id, mode: "exclude" }, update: { mode: "exclude" } });
      return "excluded";
    }
  }
  await db.customerListMember.deleteMany({ where: { listId, shop, customerId: id } });
  return "removed";
}
