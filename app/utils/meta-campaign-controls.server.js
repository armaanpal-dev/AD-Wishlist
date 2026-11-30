import { randomUUID } from "node:crypto";
import db from "../db.server";
import { withWishlistLock } from "./wishlist-store.server";
import { canRole } from "./roles";
import { roadmapForShop } from "./rollout.server";
import { requireIntegrationAccess } from "./planLimit.server";
import { adOAuthConfig, adAccessToken } from "./ad-oauth.server";
import { metaBudget } from "./meta-campaigns.js";
import { metaCampaignApi, MetaCampaignError } from "./meta-campaign-api.server.js";
import { parseMetaCampaignMetrics } from "./meta-campaign-metrics.js";

const id = value => typeof value === "string" && /^[1-9]\d{0,31}$/.test(value);
const zero = value => value === 0 || value === false;
const sameDate = (a, b) => Number.isFinite(new Date(a).getTime()) && new Date(a).getTime() === new Date(b).getTime();
const allObjects = row => ["campaign", "adset", "creative", "ad"].every(key => id(row.remote?.[key]));
const configuredStatus = snapshot => snapshot.campaign.status === "PAUSED" ? "paused" : snapshot.campaign.status === "ACTIVE" && snapshot.adset?.status === "ACTIVE" && snapshot.ad?.status === "ACTIVE" ? "active" : "control_uncertain";

async function readOwned(api, row, full = true) {
  const campaign = await api(row.remote.campaign, { fields: "id,account_id,status,effective_status,objective,spend_cap,is_adset_budget_sharing_enabled" });
  if (String(campaign.id) !== row.remote.campaign || String(campaign.account_id) !== row.accountId || !/^[A-Z_]{1,64}$/.test(campaign.status || "")) throw new MetaCampaignError();
  if (!full) return { campaign };
  const adset = await api(row.remote.adset, { fields: "id,account_id,campaign_id,status,effective_status,daily_budget,start_time,end_time,targeting,optimization_goal,billing_event,destination_type,bid_strategy" });
  const ad = await api(row.remote.ad, { fields: "id,account_id,adset_id,status,effective_status,creative{id}" });
  if (String(adset.id) !== row.remote.adset || String(adset.account_id) !== row.accountId || String(adset.campaign_id) !== row.remote.campaign || String(ad.id) !== row.remote.ad || String(ad.account_id) !== row.accountId || String(ad.adset_id) !== row.remote.adset || String(ad.creative?.id) !== row.remote.creative || !/^[A-Z_]{1,64}$/.test(adset.status || "") || !/^[A-Z_]{1,64}$/.test(ad.status || "")) throw new MetaCampaignError();
  return { campaign, adset, ad };
}
function observation(snapshot, now) {
  return { asOf: now.toISOString(), campaign: { status: snapshot.campaign.status, effectiveStatus: snapshot.campaign.effective_status || null, spendCap: snapshot.campaign.spend_cap || null }, ...(snapshot.adset ? { adset: { status: snapshot.adset.status, effectiveStatus: snapshot.adset.effective_status || null, dailyBudget: snapshot.adset.daily_budget || null, startAt: snapshot.adset.start_time || null, endAt: snapshot.adset.end_time || null }, ad: { status: snapshot.ad.status, effectiveStatus: snapshot.ad.effective_status || null } } : {}) };
}
async function verifyActivation(api, row, snapshot) {
  const config = row.config, targeting = snapshot.adset.targeting, story = (await api(row.remote.creative, { fields: "id,account_id,object_story_spec" }));
  const account = await api(`act_${row.accountId}`, { fields: "account_id,currency,account_status" });
  const audience = await api(row.audienceId, { fields: "account_id,subtype" });
  if (String(account.account_id) !== row.accountId || account.currency !== config.currency || account.account_status !== 1 || String(audience.account_id) !== row.accountId || audience.subtype !== "CUSTOM") throw new MetaCampaignError();
  if (snapshot.campaign.status !== "PAUSED" || snapshot.campaign.objective !== "OUTCOME_TRAFFIC" || String(snapshot.campaign.spend_cap) !== config.spendCap || snapshot.campaign.is_adset_budget_sharing_enabled !== false || String(snapshot.adset.daily_budget) !== config.dailyBudget || !sameDate(snapshot.adset.start_time, config.startAt) || !sameDate(snapshot.adset.end_time, config.endAt) || snapshot.adset.optimization_goal !== "LINK_CLICKS" || snapshot.adset.billing_event !== "IMPRESSIONS" || snapshot.adset.destination_type !== "WEBSITE" || snapshot.adset.bid_strategy !== "LOWEST_COST_WITHOUT_CAP") throw new Response("Meta budgets, schedule or objective differ from this review. Pause and reconcile before activating.", { status: 409 });
  if (!targeting || targeting.age_min !== 18 || targeting.geo_locations?.countries?.length !== 1 || targeting.geo_locations.countries[0] !== config.country || ["cities", "regions", "zips", "country_groups"].some(key => targeting.geo_locations[key]?.length) || targeting.custom_audiences?.length !== 1 || String(targeting.custom_audiences[0].id) !== row.audienceId || !zero(targeting.targeting_automation?.advantage_audience) || !zero(targeting.targeting_relaxation_types?.custom_audience) || !zero(targeting.targeting_relaxation_types?.lookalike)) throw new Response("Meta targeting cannot be verified as the reviewed audience without expansion. Activation is withheld.", { status: 409 });
  const spec = story.object_story_spec, link = spec?.link_data;
  if (String(story.id) !== row.remote.creative || String(story.account_id) !== row.accountId || String(spec?.page_id) !== config.pageId || link?.image_hash !== config.imageHash || link.link !== row.linkUrl || link.name !== config.headline || link.message !== config.message || link.call_to_action?.type !== "SHOP_NOW" || link.call_to_action.value?.link !== row.linkUrl) throw new Response("The Meta creative differs from the reviewed draft.", { status: 409 });
  const sets = await api(`${row.remote.campaign}/adsets`, { fields: "id", limit: 2 });
  const ads = await api(`${row.remote.adset}/ads`, { fields: "id", limit: 2 });
  if (sets.paging?.next || sets.data?.length !== 1 || String(sets.data[0].id) !== row.remote.adset || ads.paging?.next || ads.data?.length !== 1 || String(ads.data[0].id) !== row.remote.ad) throw new Response("Additional or unknown delivery objects exist in Meta. Review them before activation.", { status: 409 });
}

export async function controlMetaCampaign(context, draftId, intent, form, now = new Date(), transport) {
  if (!canRole(context.access?.role || "legacy", "marketing.manage")) throw new Response("Marketing access required", { status: 403 });
  if (!["activate", "pause", "budget", "refresh"].includes(intent)) throw new Response("Unknown campaign control", { status: 400 });
  const shop = context.session.shop, financial = ["activate", "budget"].includes(intent);
  if (financial) {
    if (!roadmapForShop(shop)) throw new Response("Campaign activation and budget changes are disabled for this store.", { status: 404 });
    await requireIntegrationAccess(shop);
    if (form.get(intent === "activate" ? "confirmSpend" : "confirmBudget") !== "on") throw new Response("Confirm the displayed spending authorization before continuing.", { status: 400 });
  }
  const row = await withWishlistLock(shop, async tx => {
    const current = await tx.adCampaignDraft.findFirst({ where: { id: draftId, shop } });
    if (!current || !id(current.remote?.campaign)) throw new Response("Published campaign not found", { status: 404 });
    if (current.lockedUntil && new Date(current.lockedUntil) > now) throw new Response("Another operation is running. Refresh before retrying; use Meta for an immediate pause if necessary.", { status: 409 });
    if (financial && (!allObjects(current) || current.pendingStep || String(current.controlRevision) !== String(form.get("revision")))) throw new Response("Campaign review is stale or publication is incomplete. Refresh and review it again.", { status: 409 });
    if (intent === "activate" && (!['paused'].includes(current.status) || Object.keys(current.control || {}).length)) throw new Response("Pause and resolve pending controls before activating.", { status: 409 });
    if (intent === "activate" && new Date(current.config.endAt) <= now) throw new Response("The campaign schedule has ended. Create a fresh scheduled draft.", { status: 409 });
    if (intent === "activate" && await tx.metaCampaignStop.findFirst({ where: { shop }, select: { id: true } })) throw new Response("Campaign stop cleanup is pending. Wait for verified completion before activating.", { status: 409 });
    const budgets = intent === "budget" ? { dailyBudget: metaBudget(form.get("dailyBudget"), current.config.currency), spendCap: metaBudget(form.get("spendCap"), current.config.currency) } : null;
    if (budgets && Number(budgets.spendCap) < Number(budgets.dailyBudget)) throw new Response("Campaign limit must cover at least one daily budget.", { status: 400 });
    return tx.adCampaignDraft.update({ where: { id: current.id }, data: { status: "controlling", controlRevision: { increment: 1 }, lockToken: randomUUID(), lockedUntil: new Date(now.getTime() + 120000), control: intent === "refresh" ? current.control || undefined : { intent, requestedAt: now.toISOString(), budgets }, message: null } });
  });
  let api, wrote = false;
  const save = async values => {
    const result = await db.adCampaignDraft.updateMany({ where: { shop, id: row.id, lockToken: row.lockToken, status: "controlling", lockedUntil: { gt: new Date() } }, data: values });
    if (result.count !== 1) throw new MetaCampaignError(true);
  };
  const write = async (resource, values) => {
    if (values.status === "ACTIVE") {
      if (!roadmapForShop(shop)) throw new Response("Activation was disabled before completion.", { status: 409 });
      await requireIntegrationAccess(shop);
    }
    await save({ control: { ...(row.control || {}), step: resource } });
    wrote = true;
    const result = await api(resource, values, true);
    if (result?.success !== true) throw new MetaCampaignError(true);
  };
  try {
    const connection = await db.adConnection.findUnique({ where: { shop_provider: { shop, provider: "meta" } } }), config = adOAuthConfig("meta");
    if (!connection || connection.eraseRequestedAt || connection.authMode !== "meta_oauth" || connection.accountId !== row.accountId || !config || connection.apiVersion !== config.apiVersion || financial && row.apiVersion !== config.apiVersion) throw new Response("Reconnect the original Meta account before controlling this campaign.", { status: 409 });
    api = metaCampaignApi(config, await adAccessToken(connection, now), transport);
    const complete = allObjects(row), snapshot = await readOwned(api, row, intent !== "pause" && complete);
    let observed, metrics, newConfig;
    if (intent === "pause") {
      await write(row.remote.campaign, { status: "PAUSED" });
      const paused = await readOwned(api, row, false);
      if (paused.campaign.status !== "PAUSED") throw new MetaCampaignError(true);
      observed = observation(paused, new Date());
    } else if (intent === "activate") {
      await verifyActivation(api, row, snapshot);
      // Children first, parent last. The parent stays paused until the final
      // explicitly authorized request that can start provider spending.
      await write(row.remote.adset, { status: "ACTIVE" });
      await write(row.remote.ad, { status: "ACTIVE" });
      const beforeStart = await readOwned(api, row);
      if (beforeStart.campaign.status !== "PAUSED") throw new MetaCampaignError(true);
      await verifyActivation(api, row, beforeStart);
      await write(row.remote.campaign, { status: "ACTIVE" });
      const activated = await readOwned(api, row);
      if (configuredStatus(activated) !== "active") throw new MetaCampaignError(true);
      observed = observation(activated, new Date());
    } else if (intent === "budget") {
      const account = await api(`act_${row.accountId}`, { fields: "account_id,currency" });
      if (String(account.account_id) !== row.accountId || account.currency !== row.config.currency) throw new MetaCampaignError();
      await write(row.remote.campaign, { status: "PAUSED" });
      if ((await readOwned(api, row, false)).campaign.status !== "PAUSED") throw new MetaCampaignError(true);
      await write(row.remote.adset, { daily_budget: row.control.budgets.dailyBudget });
      await write(row.remote.campaign, { spend_cap: row.control.budgets.spendCap });
      const updated = await readOwned(api, row);
      if (updated.campaign.status !== "PAUSED" || String(updated.campaign.spend_cap) !== row.control.budgets.spendCap || String(updated.adset.daily_budget) !== row.control.budgets.dailyBudget) throw new MetaCampaignError(true);
      newConfig = { ...row.config, ...row.control.budgets }; observed = observation(updated, new Date());
    } else {
      observed = observation(snapshot, new Date());
      try { metrics = parseMetaCampaignMetrics(await api(`${row.remote.campaign}/insights`, { fields: "account_currency,spend,impressions,clicks,actions,action_values,purchase_roas,date_start,date_stop", date_preset: "last_30d", action_attribution_windows: ["7d_click", "1d_view"], action_report_time: "conversion", limit: 2 }), row.config.currency, new Date()); }
      catch { metrics = { available: false, asOf: new Date().toISOString(), reason: "Meta reporting is unavailable or incomplete. No spend or ROAS is inferred." }; }
      if (row.control?.intent === "budget" && row.control.budgets && String(snapshot.campaign.spend_cap) === row.control.budgets.spendCap && String(snapshot.adset?.daily_budget) === row.control.budgets.dailyBudget) newConfig = { ...row.config, ...row.control.budgets };
    }
    const budgetUnresolved = intent === "refresh" && row.control?.intent === "budget" && !newConfig;
    const status = row.pendingStep || !complete ? row.pendingStep ? "uncertain" : "partial" : budgetUnresolved ? "control_uncertain" : observed.campaign.status === "PAUSED" ? "paused" : observed.campaign.status === "ACTIVE" && observed.adset?.status === "ACTIVE" && observed.ad?.status === "ACTIVE" ? "active" : "control_uncertain";
    await withWishlistLock(shop, async tx => {
      const updated = await tx.adCampaignDraft.updateMany({ where: { shop, id: row.id, lockToken: row.lockToken, status: "controlling", lockedUntil: { gt: new Date() } }, data: { status, observed, ...(metrics ? { metrics } : {}), ...(newConfig ? { config: newConfig } : {}), ...(!budgetUnresolved ? { control: {} } : {}), message: budgetUnresolved ? "Budget changes are only partly reflected in Meta. Keep the campaign paused and explicitly retry or resolve the budget update." : status === "active" ? "Meta configured status is active. Actual delivery depends on review, eligibility and effective status." : "Meta status refreshed. Review its timestamp and effective status.", lockToken: null, lockedUntil: null } });
      if (updated.count !== 1) throw new MetaCampaignError(true);
      await tx.auditEntry.create({ data: { shop, actor: context.access?.staffId || "shop-admin", action: `meta_campaign_${intent}`, target: "ad-campaigns", details: { id: row.id } } });
    });
    return { success: true };
  } catch (error) {
    let paused = null;
    if (intent === "activate" && wrote && api) try {
      await api(row.remote.campaign, { status: "PAUSED" }, true);
      const result = await readOwned(api, row, false);
      if (result.campaign.status === "PAUSED") paused = observation(result, new Date());
    } catch { /* The status remains unknown until a successful provider read. */ }
    const reason = error instanceof Response ? await error.text() : error instanceof MetaCampaignError ? error.message : "The control result could not be saved or verified.";
    await db.adCampaignDraft.updateMany({ where: { shop, id: row.id, lockToken: row.lockToken }, data: { status: paused ? "paused" : "control_uncertain", ...(paused ? { observed: paused, control: {} } : {}), message: `${reason} ${paused ? "The parent was subsequently verified paused." : "Delivery may still be active. Refresh status or check Meta directly; no automatic spending retry occurs."}`, lockToken: null, lockedUntil: null } });
    return { error: reason };
  }
}
