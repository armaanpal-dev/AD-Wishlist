// Meta currency offsets are API-specific, including some three-decimal currencies.
export const META_CURRENCIES = "AED ARS AUD BDT BGN BHD BOB BRL CAD CHF CLP CNY COP CRC CZK DKK DZD EGP EUR GBP FBZ GTQ HKD HNL HRK HUF IDR ILS INR ISK JOD JPY KES KRW LTL LVL MOP MXN MYR NGN NIO NOK NZD PEN PHP PKR PLN PYG QAR RON RSD RUB SAR SEK SGD SKK THB TRY TWD UAH USD UYU VEF VES VND ZAR".split(" ");
const wholeCurrencies = new Set("CLP COP CRC HUF IDR ISK JPY KRW PYG TWD VND".split(" "));
export const metaCurrencyOffset = currency => META_CURRENCIES.includes(currency) ? wholeCurrencies.has(currency) ? 1 : 100 : null;
export function metaBudget(value, currency) {
  const offset = metaCurrencyOffset(currency), text = String(value || "");
  if (!offset || !(offset === 1 ? /^\d{1,9}$/ : /^\d{1,9}(\.\d{1,2})?$/).test(text)) throw new Response("Enter a supported account currency and a positive budget with valid decimal places.", { status: 400 });
  const [whole, fraction = ""] = text.split("."), amount = Number(whole) * offset + (offset === 100 ? Number(fraction.padEnd(2, "0")) : 0);
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000 * offset) throw new Response("Enter a positive budget no greater than 100,000,000 in the account currency.", { status: 400 });
  return String(amount);
}
export const displayMetaBudget = (amount, currency) => (Number(amount) / metaCurrencyOffset(currency)).toFixed(metaCurrencyOffset(currency) === 1 ? 0 : 2);

export function validateMetaCampaign(form, now = new Date()) {
  const text = (key, limit) => { const value = String(form.get(key) || "").trim(); if (!value || value.length > limit || [...value].some(char => char.charCodeAt(0) < 32 && ![9, 10, 13].includes(char.charCodeAt(0)))) throw new Response(`Enter valid ${key}.`, { status: 400 }); return value; };
  const currency = text("currency", 3), dailyBudget = metaBudget(form.get("dailyBudget"), currency), spendCap = metaBudget(form.get("spendCap"), currency);
  if (Number(spendCap) < Number(dailyBudget)) throw new Response("The campaign spending limit must cover at least one daily budget.", { status: 400 });
  const pageId = text("pageId", 32), imageHash = text("imageHash", 32), country = text("country", 2).toUpperCase();
  if (!/^[1-9]\d{0,31}$/.test(pageId) || !/^[a-f0-9]{32}$/i.test(imageHash) || !/^[A-Z]{2}$/.test(country)) throw new Response("Enter a valid Facebook Page ID, account image hash and two-letter target country.", { status: 400 });
  const time = key => {
    const value = text(key, 16); if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Response("Enter a UTC schedule.", { status: 400 });
    const date = new Date(value + ":00Z"); if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 16) !== value) throw new Response("Enter a valid UTC schedule.", { status: 400 }); return date;
  };
  const startAt = time("startAt"), endAt = time("endAt");
  if (startAt.getTime() < now.getTime() + 600000 || endAt <= startAt || endAt.getTime() - startAt.getTime() > 30 * 86400000) throw new Response("Start at least ten minutes ahead; the end must follow within 30 days.", { status: 400 });
  if (form.get("terms") !== "on") throw new Response("Confirm asset rights, customer-data terms and that this ad needs no special advertising category.", { status: 400 });
  return { name: text("name", 80), headline: text("headline", 80), message: text("message", 1000), currency, dailyBudget, spendCap, pageId, imageHash: imageHash.toLowerCase(), country, startAt: startAt.toISOString(), endAt: endAt.toISOString() };
}

export function metaCampaignStep(draft, step) {
  const config = draft.config, refs = draft.remote || {}, name = `${config.name} [wg:${draft.operationKey}]`;
  if (step === "campaign") return { edge: "campaigns", body: { name, objective: "OUTCOME_TRAFFIC", status: "PAUSED", special_ad_categories: [], is_adset_budget_sharing_enabled: false, spend_cap: config.spendCap } };
  if (step === "adset" && refs.campaign) return { edge: "adsets", body: { name, campaign_id: refs.campaign, status: "PAUSED", daily_budget: config.dailyBudget, billing_event: "IMPRESSIONS", optimization_goal: "LINK_CLICKS", bid_strategy: "LOWEST_COST_WITHOUT_CAP", destination_type: "WEBSITE", start_time: config.startAt, end_time: config.endAt, targeting: { age_min: 18, geo_locations: { countries: [config.country] }, custom_audiences: [{ id: draft.audienceId }], targeting_automation: { advantage_audience: 0 }, targeting_relaxation_types: { custom_audience: 0, lookalike: 0 } } } };
  if (step === "creative") return { edge: "adcreatives", body: { name, object_story_spec: { page_id: config.pageId, link_data: { image_hash: config.imageHash, link: draft.linkUrl, name: config.headline, message: config.message, call_to_action: { type: "SHOP_NOW", value: { link: draft.linkUrl } } } } } };
  if (step === "ad" && refs.adset && refs.creative) return { edge: "ads", body: { name, adset_id: refs.adset, creative: { creative_id: refs.creative }, status: "PAUSED" } };
  throw new Response("Campaign publication prerequisites are missing.", { status: 409 });
}
export const META_CAMPAIGN_STEPS = ["campaign", "adset", "creative", "ad"];
