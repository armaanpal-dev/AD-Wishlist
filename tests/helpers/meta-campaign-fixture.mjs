import path from "node:path";
import { load, root } from "./modules.mjs";
export const campaignNow = new Date("2026-11-30T12:00:00Z");
export const campaignForm = values => new URLSearchParams({ name: "Synthetic reminder", headline: "Saved styles", message: "Your saved styles are waiting.", currency: "USD", dailyBudget: "10.25", spendCap: "100", pageId: "77", imageHash: "a".repeat(32), country: "US", startAt: "2026-12-01T12:00", endAt: "2026-12-08T12:00", terms: "on", ...values });
export async function metaCampaignFixture() {
  let clock = new Date(campaignNow);
  class ClockDate extends Date { constructor(...args) { super(...(args.length ? args : [clock.getTime()])); } static now() { return clock.getTime(); } }
  const shop = "fixture.myshopify.com", context = { session: { shop }, access: { role: "marketing", staffId: "42" } };
  const config = { provider: "meta", apiVersion: "v27.0", clientSecret: "synthetic-client-secret" };
  const state = { drafts: [], tracking: [], audits: [], remote: new Map(), calls: [], failStep: null, failMode: null, paid: true, failSave: null, connection: { shop, provider: "meta", accountId: "1234567890", audienceId: "22", authMode: "meta_oauth", apiVersion: "v27.0", tokenEncrypted: "synthetic-saved-credential" } };
  const match = (row, where) => Object.entries(where).every(([key, value]) => value && typeof value === "object" && !(value instanceof Date) ? Object.entries(value).every(([op, limit]) => op === "gt" ? row[key] > limit : false) : row[key] === value);
  const db = {
    adCampaignDraft: {
      count: async ({ where }) => state.drafts.filter(row => match(row, where)).length,
      create: async ({ data }) => { const row = { id: `draft${state.drafts.length + 1}`, status: "draft", pendingStep: null, lockedUntil: null, lockToken: null, createdAt: clock, ...structuredClone(data) }; state.drafts.push(row); return structuredClone(row); },
      findFirst: async ({ where }) => structuredClone(state.drafts.find(row => match(row, where)) || null),
      findMany: async ({ where }) => structuredClone(state.drafts.filter(row => match(row, where))),
      update: async ({ where, data }) => { const row = state.drafts.find(row => match(row, where)); Object.assign(row, structuredClone(data)); return structuredClone(row); },
      updateMany: async ({ where, data }) => {
        if (state.failSave && data.remote?.[state.failSave]) { state.failSave = null; throw new Error("Synthetic database write failure"); }
        const rows = state.drafts.filter(row => match(row, where)); rows.forEach(row => Object.assign(row, structuredClone(data))); return { count: rows.length };
      },
    },
    adConnection: { findUnique: async ({ where }) => where.shop_provider.shop === shop ? structuredClone(state.connection) : null },
    campaign: { create: async ({ data }) => { const row = { id: `tracking${state.tracking.length + 1}`, ...data }; state.tracking.push(row); return row; } },
    auditEntry: { create: async ({ data }) => { state.audits.push(data); } },
  };
  let queue = Promise.resolve();
  const lock = async (_shop, operation) => {
    const task = queue.then(async () => { const saved = structuredClone({ drafts: state.drafts, tracking: state.tracking, audits: state.audits }); try { return await operation(db); } catch (error) { Object.assign(state, saved); throw error; } }); queue = task.catch(() => {}); return task;
  };
  const api = await load("app/utils/ad-campaigns.server.js", {
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: lock },
    [path.join(root, "app/utils/planLimit.server.js")]: { requireIntegrationAccess: async () => { if (!state.paid) throw new Response("Paid plan required", { status: 403 }); } },
    [path.join(root, "app/utils/ad-oauth.server.js")]: { adOAuthConfig: () => config, adAccessToken: async () => "synthetic-access" },
  }, { Date: ClockDate, AbortSignal });
  const transport = async (url, options) => {
    const target = new URL(url), edge = target.pathname.split("/").at(-1), write = options.method === "POST";
    const body = write ? Object.fromEntries(new URLSearchParams(options.body)) : Object.fromEntries(target.searchParams);
    state.calls.push({ url, options, body, write });
    if (!write) {
      if (edge === "act_1234567890") return Response.json({ account_id: "1234567890", currency: "USD", account_status: 1 });
      if (edge === "22") return Response.json({ account_id: "1234567890" });
      if (edge === "adimages") return Response.json({ data: [{ hash: "a".repeat(32) }] });
      return Response.json(state.remote.get(edge) || {});
    }
    const step = { campaigns: "campaign", adsets: "adset", adcreatives: "creative", ads: "ad" }[edge];
    if (!step) throw new Error("Fixture does not allow arbitrary provider writes");
    if (state.failStep === step && state.failMode === "reject") return Response.json({ error: { code: 100, message: "private upstream diagnostic" } }, { status: 400 });
    const id = String(state.remote.size + 1000);
    state.remote.set(id, { id, name: body.name, account_id: "1234567890", status: body.status, campaign_id: body.campaign_id, adset_id: body.adset_id, ...(body.creative ? { creative: { id: JSON.parse(body.creative).creative_id } } : {}) });
    if (state.failStep === step && state.failMode === "timeout") throw new Error("Synthetic timeout after creation");
    return Response.json({ id });
  };
  return { api, db, config, context, state, transport, now: () => clock, advance: ms => { clock = new Date(clock.getTime() + ms); }, create: () => api.createMetaCampaignDraft(context, campaignForm(), clock), publish: id => api.publishMetaCampaignDraft(context, id, clock, transport) };
}
