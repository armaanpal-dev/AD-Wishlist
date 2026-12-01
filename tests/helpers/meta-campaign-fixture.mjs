import path from "node:path";
import { load, root } from "./modules.mjs";
export const campaignNow = new Date("2026-11-30T12:00:00Z");
export const campaignForm = values => new URLSearchParams({ name: "Synthetic reminder", headline: "Saved styles", message: "Your saved styles are waiting.", currency: "USD", dailyBudget: "10.25", spendCap: "100", pageId: "77", imageHash: "a".repeat(32), country: "US", startAt: "2026-12-01T12:00", endAt: "2026-12-08T12:00", terms: "on", ...values });
export async function metaCampaignFixture() {
  let clock = new Date(campaignNow);
  class ClockDate extends Date { constructor(...args) { super(...(args.length ? args : [clock.getTime()])); } static now() { return clock.getTime(); } }
  const shop = "fixture.myshopify.com", context = { session: { shop }, access: { role: "marketing", staffId: "42" } };
  const config = { provider: "meta", apiVersion: "v27.0", clientSecret: "synthetic-client-secret" };
  const state = { drafts: [], tracking: [], audits: [], remote: new Map(), calls: [], failStep: null, failMode: null, paid: true, rollout: true, stopJobs: [], failControl: null, failSave: null, connection: { shop, provider: "meta", accountId: "1234567890", audienceId: "22", authMode: "meta_oauth", apiVersion: "v27.0", tokenEncrypted: "synthetic-saved-credential" } };
  const match = (row, where) => Object.entries(where).every(([key, value]) => {
    if (value instanceof Date) return row[key] instanceof Date && row[key].getTime() === value.getTime();
    if (key === "OR") return value.some(clause => match(row, clause));
    if (key === "remote" && value.path) return row.remote?.[value.path[0]] === value.equals;
    if (value && typeof value === "object" && !(value instanceof Date)) return Object.entries(value).every(([op, limit]) => op === "gt" ? row[key] > limit : op === "lte" ? row[key] <= limit : op === "in" ? limit.includes(row[key]) : false);
    return row[key] === value;
  });
  const update = (row, data) => { for (const [key, value] of Object.entries(data)) { if (value === undefined) continue; row[key] = value && typeof value === "object" && Object.hasOwn(value, "increment") ? (row[key] || 0) + value.increment : structuredClone(value); } row.updatedAt = new Date(clock); return structuredClone(row); };
  const db = {
    adCampaignDraft: {
      count: async ({ where }) => state.drafts.filter(row => match(row, where)).length,
      create: async ({ data }) => { const row = { id: `draft${state.drafts.length + 1}`, status: "draft", pendingStep: null, lockedUntil: null, lockToken: null, createdAt: clock, updatedAt: clock, controlRevision: 0, control: {}, observed: null, metrics: null, ...structuredClone(data) }; state.drafts.push(row); return structuredClone(row); },
      findFirst: async ({ where }) => structuredClone(state.drafts.find(row => match(row, where)) || null),
      findMany: async ({ where }) => structuredClone(state.drafts.filter(row => match(row, where))),
      update: async ({ where, data }) => { const row = state.drafts.find(row => match(row, where)); return update(row, data); },
      updateMany: async ({ where, data }) => {
        if (state.failSave && data.remote?.[state.failSave]) { state.failSave = null; throw new Error("Synthetic database write failure"); }
        const rows = state.drafts.filter(row => match(row, where)); rows.forEach(row => update(row, data)); return { count: rows.length };
      },
    },
    adConnection: { findUnique: async ({ where }) => where.shop_provider.shop === shop ? structuredClone(state.connection) : null },
    campaign: { create: async ({ data }) => { const row = { id: `tracking${state.tracking.length + 1}`, ...data }; state.tracking.push(row); return row; } },
    metaCampaignStop: {
      findFirst: async ({ where }) => structuredClone(state.stopJobs.find(row => match(row, where)) || null),
      findMany: async ({ where, take }) => structuredClone(state.stopJobs.filter(row => match(row, where)).slice(0, take)),
      upsert: async ({ where, create, update: values }) => { const existing = state.stopJobs.find(row => match(row, where.shop_campaignId)); if (existing) return update(existing, values); const row = { id: `stop${state.stopJobs.length + 1}`, lockedUntil: null, confirmations: 0, ...structuredClone(create) }; state.stopJobs.push(row); return structuredClone(row); },
      updateMany: async ({ where, data }) => { const rows = state.stopJobs.filter(row => match(row, where)); rows.forEach(row => update(row, data)); return { count: rows.length }; },
      deleteMany: async ({ where }) => { state.stopJobs = state.stopJobs.filter(row => !match(row, where)); },
    },
    auditEntry: { create: async ({ data }) => { state.audits.push(data); } },
  };
  let queue = Promise.resolve();
  const lock = async (_shop, operation) => {
    const task = queue.then(async () => { const saved = structuredClone({ drafts: state.drafts, tracking: state.tracking, audits: state.audits, stopJobs: state.stopJobs }); try { return await operation(db); } catch (error) { Object.assign(state, saved); throw error; } }); queue = task.catch(() => {}); return task;
  };
  const mocks = {
    [path.join(root, "app/utils/rollout.server.js")]: { roadmapForShop: () => state.rollout },
    [path.join(root, "app/utils/credential-vault.server.js")]: { openCredential: () => "synthetic-access" },
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: lock },
    [path.join(root, "app/utils/planLimit.server.js")]: { requireIntegrationAccess: async () => { if (!state.paid) throw new Response("Paid plan required", { status: 403 }); } },
    [path.join(root, "app/utils/ad-oauth.server.js")]: { adOAuthConfig: () => config, adAccessToken: async () => "synthetic-access" },
  };
  const globals = { Date: ClockDate, AbortSignal };
  const api = await load("app/utils/ad-campaigns.server.js", { ...mocks }, globals);
  const controls = await load("app/utils/meta-campaign-controls.server.js", { ...mocks }, globals);
  const stops = await load("app/utils/meta-campaign-stops.server.js", { ...mocks }, globals);
  const assets = await load("app/utils/meta-campaign-assets.server.js", { ...mocks }, globals);
  const transport = async (url, options) => {
    const target = new URL(url), edge = target.pathname.split("/").at(-1), write = options.method === "POST";
    const body = write ? Object.fromEntries(new URLSearchParams(options.body)) : Object.fromEntries(target.searchParams);
    state.calls.push({ url, options, body, write });
    if (!write) {
      if (edge === "act_1234567890") return Response.json({ account_id: "1234567890", currency: "USD", account_status: 1 });
      if (edge === "22") return Response.json({ account_id: "1234567890", subtype: "CUSTOM" });
      if (edge === "adimages") return Response.json({ data: [{ hash: "a".repeat(32) }] });
      if (edge === "adsets" || edge === "ads") {
        const parent = target.pathname.split("/").at(-2), key = edge === "adsets" ? "campaign_id" : "adset_id";
        return Response.json({ data: [...state.remote.values()].filter(row => row[key] === parent).map(row => ({ id: row.id })) });
      }
      if (edge === "insights") return Response.json({ data: [{ account_currency: "USD", spend: "12.50", impressions: "1000", clicks: "25", actions: [{ action_type: "purchase", value: "2" }], action_values: [{ action_type: "purchase", value: "50" }], purchase_roas: [{ action_type: "omni_purchase", value: "4" }], date_start: "2026-11-01", date_stop: "2026-11-30" }] });
      return Response.json(state.remote.get(edge) || {});
    }
    if (state.remote.has(edge)) {
      if (state.failControl === "reject") return Response.json({ error: { code: 100 } }, { status: 400 });
      const value = state.remote.get(edge);
      for (const [key, item] of Object.entries(body)) if (key !== "appsecret_proof") value[key] = item;
      if (body.status) value.effective_status = body.status;
      if (state.failControl === "timeout" && body.status === "ACTIVE") throw new Error("Synthetic status reply lost");
      return Response.json({ success: true });
    }
    if (edge === "adimages" && body.bytes) return Response.json({ images: { bytes: { hash: "a".repeat(32) } } });
    const step = { campaigns: "campaign", adsets: "adset", adcreatives: "creative", ads: "ad" }[edge];
    if (!step) throw new Error("Fixture does not allow arbitrary provider writes");
    if (state.failStep === step && state.failMode === "reject") return Response.json({ error: { code: 100, message: "private upstream diagnostic" } }, { status: 400 });
    const id = String(state.remote.size + 1000);
    const parsed = Object.fromEntries(Object.entries(body).filter(([key]) => key !== "appsecret_proof").map(([key, value]) => [key, ["targeting", "object_story_spec"].includes(key) ? JSON.parse(value) : key === "is_adset_budget_sharing_enabled" ? value === "true" : value]));
    state.remote.set(id, { ...parsed, effective_status: body.status, id, name: body.name, account_id: "1234567890", status: body.status, campaign_id: body.campaign_id, adset_id: body.adset_id, ...(body.creative ? { creative: { id: JSON.parse(body.creative).creative_id } } : {}) });
    if (state.failStep === step && state.failMode === "timeout") throw new Error("Synthetic timeout after creation");
    return Response.json({ id });
  };
  return { api, controls, stops, assets, db, config, context, state, transport, now: () => clock, advance: ms => { clock = new Date(clock.getTime() + ms); }, create: () => api.createMetaCampaignDraft(context, campaignForm(), clock), publish: id => api.publishMetaCampaignDraft(context, id, clock, transport) };
}
