import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";

export const root = path.resolve(import.meta.dirname, "../..");
export async function load(relative, mocks = {}, globals = {}, { transform = source => source } = {}) {
  const context = vm.createContext({ console: { log() {}, warn() {}, error() {} }, Request, Response, Headers, URL, URLSearchParams, Set, AbortSignal, ...globals });
  const cache = new Map();
  async function moduleFor(filename) {
    if (cache.has(filename)) return cache.get(filename);
    if (mocks[filename]) {
      const values = mocks[filename];
      const mod = new vm.SyntheticModule(Object.keys(values), function () {
        for (const [key, value] of Object.entries(values)) this.setExport(key, value);
      }, { context });
      cache.set(filename, mod);
      return mod;
    }
    const mod = new vm.SourceTextModule(transform(await readFile(filename, "utf8"), filename), { context, identifier: filename });
    cache.set(filename, mod);
    return mod;
  }
  const mod = await moduleFor(path.resolve(root, relative));
  await mod.link(async (specifier, parent) => {
      if (specifier.startsWith("node:") && !mocks[specifier]) mocks[specifier] = await import(specifier);
      if (specifier === "web-push" && !mocks[specifier]) mocks[specifier] = await import(specifier);
      if (["react", "prop-types"].includes(specifier) && !mocks[specifier]) mocks[specifier] = await import(specifier);
      if (mocks[specifier]) return moduleFor(specifier);
      let filename = path.resolve(path.dirname(parent.identifier), specifier);
      if (!/\.[cm]?[jt]sx?$/.test(filename)) filename += ".js";
      return moduleFor(filename);
  });
  await mod.evaluate();
  return mod.namespace;
}

export function fixture({ customerId = "42", used = 0, authError = false } = {}) {
  const state = { wishlists: [], items: [], analytics: [], locks: 0 };
  let sequence = 0;
  const matches = (row, where) => Object.entries(where).every(([key, value]) => row[key] === value);
  const include = row => row ? { ...row, items: state.items.filter(item => item.wishlistId === row.id) } : null;
  const tx = {
    $queryRaw: async () => { state.locks++; return []; },
    wishlist: {
      findFirst: async ({ where }) => include(state.wishlists.find(row => matches(row, where))),
      findUnique: async ({ where }) => include(state.wishlists.find(row => matches(row, where))),
      create: async ({ data }) => { const row = { id: `w${++sequence}`, ...data }; state.wishlists.push(row); return include(row); },
      update: async ({ where, data }) => { const row = state.wishlists.find(row => matches(row, where)); Object.assign(row, data); return include(row); },
      delete: async ({ where }) => { state.wishlists = state.wishlists.filter(row => row.id !== where.id); state.items = state.items.filter(item => item.wishlistId !== where.id); },
    },
    wishlistItem: {
      create: async ({ data }) => { const row = { id: `i${++sequence}`, ...data }; state.items.push(row); return row; },
      createManyAndReturn: async ({ data }) => data.map(entry => { const row = { id: `i${++sequence}`, ...entry }; state.items.push(row); return { id: row.id }; }),
      update: async ({ where, data }) => Object.assign(state.items.find(row => row.id === where.id), data),
      delete: async ({ where }) => { state.items = state.items.filter(row => row.id !== where.id); },
    },
    analytics: {
      count: async () => used + state.analytics.filter(row => row.eventType === "ADD").length,
      create: async ({ data }) => { state.analytics.push(data); return data; },
      createMany: async ({ data }) => { state.analytics.push(...data); return { count: data.length }; },
      updateMany: async ({ where, data }) => { for (const row of state.analytics.filter(row => matches(row, where))) Object.assign(row, data); },
    },
    plan: { findUnique: async () => null },
    settings: { findUnique: async () => null },
    savedList: { updateMany: async () => ({ count: 0 }) },
    savedListEntry: { updateMany: async () => ({ count: 0 }) },
    emailPreference: { findUnique: async () => null },
    campaignTouch: { updateMany: async () => ({ count: 0 }) },
  };
  let queue = Promise.resolve();
  const db = { ...tx, $transaction: operation => {
    const result = queue.then(async () => {
      const saved = structuredClone(state);
      try { return await operation(tx); } catch (error) { Object.assign(state, saved); throw error; }
    });
    queue = result.catch(() => {});
    return result;
  } };
  const admin = { graphql: async query => ({ json: async () => query.includes("WishlistVariants") ? { data: { nodes: [{ id: "gid://shopify/ProductVariant/22", title: "Small", price: "10.00", inventoryQuantity: 3, inventoryPolicy: "DENY", inventoryItem: { tracked: true }, product: { id: "gid://shopify/Product/11", title: "Dress", handle: "dress", tags: [], featuredImage: null } }] } } : { data: {} } }) };
  const mocks = {
    [path.join(root, "app/shopify.server.js")]: {
      authenticate: { public: { appProxy: async () => { if (authError) throw new Response("Invalid signature", { status: 400 }); return { session: { shop: "a.myshopify.com" }, admin }; } } },
      unauthenticated: { admin: async () => ({ admin }) },
    },
    [path.join(root, "app/db.server.js")]: { default: db },
    "react-router": { data: (data, options = {}) => ({ data, ...options }) },
  };
  const request = body => new Request(`https://app.test/api/wishlist?shop=a.myshopify.com&logged_in_customer_id=${customerId || ""}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: "guest_12345678901234567890", productId: "11", variantId: "22", status: "added", ...body }) });
  return { state, mocks, request, db, tx, admin };
}
