import { randomUUID } from "node:crypto";
import db from "../db.server";
import { unauthenticated } from "../shopify.server";
import { withWishlistLock } from "./wishlist-store.server";
import { forecastWindow, salesForecastFromSeries } from "./sales-forecast.js";
import { loadForecastStock } from "./sales-forecast.server";

const ORDER_PAGE = `query BackgroundForecastOrders($query: String!, $after: String) {
  shop { createdAt }
  orders(first: 20, after: $after, query: $query, sortKey: CREATED_AT) {
    nodes { id createdAt updatedAt test cancelledAt displayFinancialStatus currentSubtotalPriceSet { shopMoney { amount currencyCode } } }
    pageInfo { hasNextPage endCursor }
  }
}`;
const LINE_PAGE = `query BackgroundForecastLines($id: ID!, $after: String) {
  order(id: $id) { id updatedAt test cancelledAt displayFinancialStatus currentSubtotalPriceSet { shopMoney { amount currencyCode } } lineItems(first: 100, after: $after) { nodes { id currentQuantity variant { id } } pageInfo { hasNextPage endCursor } } }
}`;
const active = status => ["queued", "running"].includes(status);
const initialState = () => ({ after: null, page: null, index: 0, lineAfter: null, lineCursors: [], lineIds: [] });
const qualified = order => !order.test && !order.cancelledAt && ["PAID", "PARTIALLY_REFUNDED"].includes(order.displayFinancialStatus);
const fail = () => { throw new Error("Forecast history could not be verified"); };

export async function queueForecast(shop, actor, now = new Date()) {
  return withWishlistLock(shop, async tx => {
    const existing = await tx.forecastJob.findUnique({ where: { shop } });
    if (existing && active(existing.status)) return existing;
    if (existing && now.getTime() - new Date(existing.requestedAt).getTime() < 60000) throw new Response("Wait one minute before starting another forecast.", { status: 429 });
    if (existing) {
      await tx.forecastSeries.deleteMany({ where: { jobId: existing.id } });
      await tx.forecastOrderSeen.deleteMany({ where: { jobId: existing.id } });
    }
    const { start, end } = forecastWindow(now);
    const values = { runKey: randomUUID(), status: "queued", windowStart: start, windowEnd: end, requestedAt: now, nextAttemptAt: now, completedAt: null, lockedUntil: null, lockToken: null, failures: 0, orders: 0, excludedOrders: 0, unassignedUnits: 0, message: null, state: initialState() };
    const job = await tx.forecastJob.upsert({ where: { shop }, create: { shop, ...values }, update: values });
    await tx.auditEntry.create({ data: { shop, actor: actor || "shop-admin", action: "forecast_requested", target: "forecasts", details: {} } });
    return job;
  });
}

export async function cancelForecast(shop) {
  return withWishlistLock(shop, async tx => {
    const row = await tx.forecastJob.findUnique({ where: { shop } });
    if (row && active(row.status)) {
      await tx.forecastJob.update({ where: { id: row.id }, data: { status: "cancelled", lockedUntil: null, lockToken: null, state: initialState(), message: "Cancelled. Partial history is not used for predictions." } });
      await tx.forecastSeries.deleteMany({ where: { jobId: row.id } });
      await tx.forecastOrderSeen.deleteMany({ where: { jobId: row.id } });
    }
  });
}

// Every network page becomes visible only when its aggregates and cursor commit
// together. A generation/lease check prevents stale workers after cancel/erasure.
async function commitStep(job, data, contributions = [], completedOrderId = null) {
  return withWishlistLock(job.shop, async tx => {
    const current = await tx.forecastJob.findUnique({ where: { shop: job.shop } });
    if (!current || current.runKey !== job.runKey || current.lockToken !== job.lockToken || current.status !== "running" || new Date(current.lockedUntil) <= new Date()) return null;
    if (completedOrderId) await tx.forecastOrderSeen.create({ data: { jobId: job.id, orderId: completedOrderId } });
    for (const row of contributions) {
      const where = { jobId_kind_key: { jobId: job.id, kind: row.kind, key: row.key } };
      const existing = await tx.forecastSeries.findUnique({ where });
      const days = existing ? [...existing.days] : Array(56).fill(0);
      if (days.length !== 56 || days.some(value => !Number.isFinite(value) || value < 0)) fail();
      days[row.day] += row.value;
      if (!Number.isFinite(days[row.day]) || days[row.day] > Number.MAX_SAFE_INTEGER) fail();
      await tx.forecastSeries.upsert({ where, create: { jobId: job.id, kind: row.kind, key: row.key, days }, update: { days } });
    }
    if (data.status === "completed") await tx.forecastOrderSeen.deleteMany({ where: { jobId: job.id } });
    return tx.forecastJob.update({ where: { id: job.id }, data: { message: null, failures: 0, ...data } });
  });
}

async function nextStep(job, admin, now) {
  const state = structuredClone(job.state);
  if (!state.page) {
    const query = `created_at:>='${new Date(job.windowStart).toISOString()}' created_at:<'${new Date(job.windowEnd).toISOString()}'`;
    const json = await (await admin.graphql(ORDER_PAGE, { variables: { query, after: state.after } })).json();
    const page = json.data?.orders, created = new Date(json.data?.shop?.createdAt).getTime();
    if (json.errors?.length || !Number.isFinite(created) || created > new Date(job.windowStart).getTime() || !Array.isArray(page?.nodes) || page.nodes.length > 20 || typeof page.pageInfo?.hasNextPage !== "boolean") fail();
    if (page.pageInfo.hasNextPage && (!page.nodes.length || !page.pageInfo.endCursor || page.pageInfo.endCursor === state.after)) fail();
    const ids = new Set();
    for (const order of page.nodes) {
      if (!/^gid:\/\/shopify\/Order\/[1-9]\d*$/.test(order?.id || "") || ids.has(order.id) || !Number.isFinite(new Date(order.updatedAt).getTime()) || typeof order.test !== "boolean") fail();
      ids.add(order.id);
      const date = new Date(order.createdAt).getTime();
      if (!Number.isFinite(date) || date < new Date(job.windowStart).getTime() || date >= new Date(job.windowEnd).getTime()) fail();
    }
    if (!page.nodes.length) return commitStep(job, { status: "completed", state: initialState(), completedAt: now, lockedUntil: null, lockToken: null });
    state.page = page; state.index = 0; state.lineAfter = null; state.lineCursors = []; state.lineIds = [];
    return commitStep(job, { state });
  }
  let order = state.page.nodes[state.index];
  let unassigned = 0, contributions = [], finished = true;
  if (qualified(order)) {
    const day = Math.floor((new Date(order.createdAt) - new Date(job.windowStart)) / 86400000);
    const json = await (await admin.graphql(LINE_PAGE, { variables: { id: order.id, after: state.lineAfter } })).json();
    const actual = json.data?.order, page = actual?.lineItems;
    if (json.errors?.length || actual?.id !== order.id || !Array.isArray(page?.nodes) || page.nodes.length > 100 || typeof page.pageInfo?.hasNextPage !== "boolean") fail();
    if (actual.updatedAt !== order.updatedAt) {
      // The order was edited after its page was read. Until any of its lines are counted the
      // newer version simply replaces it; after that the totals would mix two versions.
      if (state.lineAfter || !(new Date(actual.updatedAt) > new Date(order.updatedAt)) || typeof actual.test !== "boolean") fail();
      order = { ...order, updatedAt: actual.updatedAt, test: actual.test, cancelledAt: actual.cancelledAt, displayFinancialStatus: actual.displayFinancialStatus, currentSubtotalPriceSet: actual.currentSubtotalPriceSet };
      state.page.nodes[state.index] = order;
    }
    if (qualified(order)) {
      const money = order.currentSubtotalPriceSet?.shopMoney;
      if (!/^[A-Z]{3}$/.test(money?.currencyCode || "") || !/^\d{1,12}(\.\d{1,6})?$/.test(String(money?.amount ?? ""))) fail();
      if (!state.lineAfter) contributions.push({ kind: "currency", key: money.currencyCode, day, value: Number(money.amount) });
      const lineIds = new Set(state.lineIds);
      for (const line of page.nodes) {
        if (!/^gid:\/\/shopify\/LineItem\/[1-9]\d*$/.test(line?.id || "") || lineIds.has(line.id) || lineIds.size >= 100000) fail();
        lineIds.add(line.id);
        if (!Number.isSafeInteger(line?.currentQuantity) || line.currentQuantity < 0) fail();
        if (!line.variant?.id) unassigned += line.currentQuantity;
        else {
          if (!/^gid:\/\/shopify\/ProductVariant\/[1-9]\d*$/.test(line.variant.id)) fail();
          contributions.push({ kind: "variant", key: line.variant.id, day, value: line.currentQuantity });
        }
      }
      state.lineIds = [...lineIds];
      // Combine repeated variants in a page before taking database locks.
      contributions = [...contributions.reduce((map, row) => { const key = `${row.kind}:${row.key}`; const saved = map.get(key); if (saved) saved.value += row.value; else map.set(key, row); return map; }, new Map()).values()];
      finished = !page.pageInfo.hasNextPage;
      if (!finished) {
        const after = page.pageInfo.endCursor;
        if (!page.nodes.length || !after || state.lineCursors.includes(after)) fail();
        state.lineCursors.push(after);
        state.lineAfter = after;
      }
    }
  }
  let completed = false;
  if (finished) {
    state.index++; state.lineAfter = null; state.lineCursors = []; state.lineIds = [];
    if (state.index >= state.page.nodes.length) {
      completed = !state.page.pageInfo.hasNextPage;
      state.after = state.page.pageInfo.endCursor; state.page = null; state.index = 0;
    }
  }
  return commitStep(job, { state: completed ? initialState() : state, orders: job.orders + (finished ? 1 : 0), excludedOrders: job.excludedOrders + (finished && !qualified(order) ? 1 : 0), unassignedUnits: job.unassignedUnits + unassigned, failures: 0, ...(completed ? { status: "completed", completedAt: now, lockedUntil: null, lockToken: null } : {}) }, contributions, finished ? order.id : null);
}

export async function runForecastJob(shop, now = new Date(), options = {}) {
  const token = randomUUID();
  const claimed = await db.forecastJob.updateMany({ where: { shop, status: { in: ["queued", "running"] }, nextAttemptAt: { lte: now }, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] }, data: { status: "running", lockToken: token, lockedUntil: new Date(now.getTime() + 120000) } });
  if (!claimed.count) return { status: "busy_or_idle" };
  let job = await db.forecastJob.findUnique({ where: { shop } });
  if (job?.lockToken !== token) return { status: "changed" };
  try {
    if (forecastWindow(now).end.getTime() !== new Date(job.windowEnd).getTime()) throw new Error("History day changed");
    const admin = options.admin || (await unauthenticated.admin(shop)).admin;
    const deadline = Date.now() + 20000;
    for (let step = 0; step < (options.maxSteps || 20) && Date.now() < deadline; step++) {
      job = await nextStep(job, admin, new Date());
      if (!job || job.status !== "running") break;
    }
    return { status: job?.status || "changed", orders: job?.orders || 0 };
  } catch {
    await db.forecastJob.updateMany({ where: { shop, runKey: job.runKey, lockToken: token }, data: { failures: { increment: 1 }, status: job.failures >= 2 ? "failed" : "queued", nextAttemptAt: new Date(now.getTime() + 60000), message: "Shopify history changed, was unavailable, or could not be verified. Partial results are withheld. Retry the job or generate fresh history after the UTC day changes." } });
    return { status: "retry_or_failed" };
  } finally {
    await db.forecastJob.updateMany({ where: { shop, lockToken: token }, data: { lockedUntil: null, lockToken: null } });
  }
}

export async function loadBackgroundForecast(shop, admin, params, now = new Date()) {
  const after = params.get("after") || "";
  if (after && !/^gid:\/\/shopify\/ProductVariant\/[1-9]\d*$/.test(after)) throw new Response("Invalid forecast cursor", { status: 400 });
  const snapshot = await withWishlistLock(shop, async tx => {
    const job = await tx.forecastJob.findUnique({ where: { shop } });
    if (!job || job.status !== "completed" || new Date(job.windowEnd).getTime() !== forecastWindow(now).end.getTime()) return { job };
    const rows = await tx.forecastSeries.findMany({ where: { jobId: job.id, kind: "variant", ...(after ? { key: { gt: after } } : {}) }, orderBy: { key: "asc" }, take: 51 });
    const currencies = await tx.forecastSeries.findMany({ where: { jobId: job.id, kind: "currency" }, orderBy: { key: "asc" } });
    return { job, rows, currencies };
  });
  const { job } = snapshot;
  if (!job) return { job: null };
  const status = { status: job.status, orders: job.orders, requestedAt: job.requestedAt.toISOString(), completedAt: job.completedAt?.toISOString() || null, message: job.message };
  if (job.status !== "completed" || new Date(job.windowEnd).getTime() !== forecastWindow(now).end.getTime()) return { job: status, available: false, reason: job.status === "completed" ? "This completed history is from an earlier UTC day. Generate a fresh forecast." : "Background history is not complete. Refresh to check progress." };
  const { rows, currencies } = snapshot;
  const page = rows.slice(0, 50), inventory = await loadForecastStock(admin, page.map(row => row.key));
  return { ...salesForecastFromSeries(new Map(page.map(row => [row.key, row.days])), new Map(currencies.map(row => [row.key, row.days])), inventory, { start: job.windowStart.toISOString(), end: job.windowEnd.toISOString(), asOf: job.completedAt.toISOString(), orders: job.orders, excludedOrders: job.excludedOrders, unassignedUnits: job.unassignedUnits }), job: status, hasNext: rows.length > 50, next: rows.length > 50 ? page.at(-1).key : null, after };
}
