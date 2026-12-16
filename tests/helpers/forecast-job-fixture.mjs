import path from "node:path";
import { load, root } from "./modules.mjs";
import { forecastWindow } from "../../app/utils/sales-forecast.js";
import { Prisma } from "@prisma/client";

export async function forecastFixture(count = 56) {
  let clock = new Date("2026-11-30T12:00:00Z");
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [clock.getTime()])); }
    static now() { return clock.getTime(); }
  }
  const shop = "fixture.myshopify.com", window = forecastWindow(clock);
  const rows = Array.from({ length: count }, (_, index) => ({ id: `gid://shopify/Order/${index + 1}`, createdAt: new Date(window.start.getTime() + Math.floor(index * 56 / count) * 86400000).toISOString(), updatedAt: clock.toISOString(), test: false, cancelledAt: null, displayFinancialStatus: "PAID", currentSubtotalPriceSet: { shopMoney: { amount: "20", currencyCode: "USD" } } }));
  const state = { jobs: [], series: [], seen: [], audits: [], calls: [], failWrite: false, failAudit: false };
  const match = (row, where) => Object.entries(where).every(([key, value]) => {
    if (key === "OR") return value.some(clause => match(row, clause));
    if (value && typeof value === "object" && !(value instanceof Date)) return Object.entries(value).every(([op, limit]) => op === "in" ? limit.includes(row[key]) : op === "lte" ? row[key] <= limit : op === "gt" ? row[key] > limit : false);
    return row[key] === value;
  });
  const update = (row, values) => { for (const [key, value] of Object.entries(values)) row[key] = value && typeof value === "object" && Object.hasOwn(value, "increment") ? row[key] + value.increment : structuredClone(value); return structuredClone(row); };
  const db = {
    forecastJob: {
      findUnique: async ({ where }) => structuredClone(state.jobs.find(row => match(row, where)) || null),
      upsert: async ({ where, create, update: values }) => { const old = state.jobs.find(row => match(row, where)); if (old) return update(old, values); const row = { id: `job-${state.jobs.length + 1}`, ...structuredClone(create) }; state.jobs.push(row); return structuredClone(row); },
      update: async ({ where, data }) => update(state.jobs.find(row => match(row, where)), data),
      updateMany: async ({ where, data }) => { const rows = state.jobs.filter(row => match(row, where)); rows.forEach(row => update(row, data)); return { count: rows.length }; },
      deleteMany: async ({ where }) => { const ids = state.jobs.filter(row => match(row, where)).map(row => row.id); state.jobs = state.jobs.filter(row => !ids.includes(row.id)); state.series = state.series.filter(row => !ids.includes(row.jobId)); state.seen = state.seen.filter(row => !ids.includes(row.jobId)); },
    },
    forecastSeries: {
      findUnique: async ({ where }) => structuredClone(state.series.find(row => match(row, where.jobId_kind_key)) || null),
      upsert: async ({ where, create, update: values }) => { if (state.failWrite) { state.failWrite = false; throw new Error("Synthetic write failure"); } const old = state.series.find(row => match(row, where.jobId_kind_key)); if (old) return update(old, values); const row = { id: `series-${state.series.length}`, ...structuredClone(create) }; state.series.push(row); return structuredClone(row); },
      findMany: async ({ where, take }) => structuredClone(state.series.filter(row => match(row, where)).sort((a, b) => a.key.localeCompare(b.key)).slice(0, take)),
      deleteMany: async ({ where }) => { state.series = state.series.filter(row => !match(row, where)); },
    },
    forecastOrderSeen: {
      create: async ({ data }) => { if (state.seen.some(row => row.jobId === data.jobId && row.orderId === data.orderId)) throw new Error("Unique order"); state.seen.push({ ...data }); },
      deleteMany: async ({ where }) => { state.seen = state.seen.filter(row => !match(row, where)); },
    },
    auditEntry: { create: async ({ data }) => {
      const required = Prisma.dmmf.datamodel.models.find(model => model.name === "AuditEntry").fields.filter(field => field.kind !== "object" && field.isRequired && !field.hasDefaultValue && !field.isUpdatedAt);
      for (const field of required) if (data[field.name] == null) throw new Error(`Missing required AuditEntry.${field.name}`);
      if (state.failAudit) throw new Error("Synthetic audit write failure");
      state.audits.push(structuredClone(data));
    } },
  };
  let queue = Promise.resolve();
  const lock = (_shop, operation) => {
    const task = queue.then(async () => {
      const saved = structuredClone({ jobs: state.jobs, series: state.series, seen: state.seen, audits: state.audits });
      try { return await operation(db); } catch (error) { Object.assign(state, saved); throw error; }
    }); queue = task.catch(() => {}); return task;
  };
  const admin = { graphql: async (query, { variables }) => {
    state.calls.push({ query, variables });
    if (query.includes("BackgroundForecastOrders")) {
      const offset = Number(variables.after || 0);
      return { json: async () => ({ data: { shop: { createdAt: "2020-01-01T00:00:00Z" }, orders: { nodes: rows.slice(offset, offset + 20), pageInfo: { hasNextPage: offset + 20 < rows.length, endCursor: String(offset + 20) } } } }) };
    }
    if (query.includes("BackgroundForecastLines")) {
      const row = rows.find(row => row.id === variables.id);
      const lines = row.lines || [{ id: `gid://shopify/LineItem/${row.id.split("/").at(-1)}`, currentQuantity: 2, variant: { id: "gid://shopify/ProductVariant/22" } }];
      const offset = Number(variables.after || 0);
      return { json: async () => ({ data: { order: { id: row.id, updatedAt: row.updatedAt, test: row.test, cancelledAt: row.cancelledAt, displayFinancialStatus: row.displayFinancialStatus, currentSubtotalPriceSet: row.currentSubtotalPriceSet, lineItems: { nodes: lines.slice(offset, offset + 100), pageInfo: { hasNextPage: offset + 100 < lines.length, endCursor: String(offset + 100) } } } } }) };
    }
    return { json: async () => ({ data: { nodes: variables.ids.map(id => ({ id, displayName: "Fixture variant", inventoryQuantity: 3, inventoryItem: { tracked: true }, inventoryPolicy: "DENY" })) } }) };
  } };
  const api = await load("app/utils/forecast-jobs.server.js", {
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async actual => { if (actual !== shop) throw new Error("Wrong shop"); return { admin }; } } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: lock },
  }, { structuredClone, Date: ClockDate });
  const run = (options = {}) => api.runForecastJob(shop, clock, { admin, ...options });
  const finish = async () => { for (let i = 0; i < count * 3 + 20; i++) { const result = await run(); if (["completed", "failed"].includes(state.jobs[0]?.status)) return result; if (result.status === "retry_or_failed") clock = new Date(clock.getTime() + 60000); } throw new Error("Fixture did not complete"); };
  return { api, db, state, rows, admin, shop, now: () => clock, advance: ms => { clock = new Date(clock.getTime() + ms); }, run, finish };
}
