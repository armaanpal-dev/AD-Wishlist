/* global BigInt */
// Merchant review policy, not an estimated causal effect or an automatic bidder.
const DAY = 86400000;
const decimal = value => {
  if (typeof value !== "string" || !/^\d{1,14}(\.\d{1,6})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"));
};
const integer = value => typeof value === "string" && /^\d{1,20}$/.test(value) ? BigInt(value) : null;
const fixed = (numerator, denominator, places) => {
  if (!denominator) return null;
  const scale = 10n ** BigInt(places), rounded = (numerator * scale + denominator / 2n) / denominator;
  return `${rounded / scale}.${String(rounded % scale).padStart(places, "0")}`;
};
const date = value => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : NaN;
};

export function reviewCampaign(draft, targetCpc, now = new Date()) {
  const unavailable = reason => ({ available: false, reason });
  const target = decimal(targetCpc);
  if (target === null || target === 0n) return unavailable("Enter a positive target cost per click in the campaign currency, using at most six decimal places.");
  const metrics = draft?.metrics, observed = draft?.observed, config = draft?.config;
  if (!metrics?.available) return unavailable("Refresh the Meta report before reviewing performance.");
  if (!config || metrics.currency !== config.currency || metrics.preset !== "last_30d" || metrics.clickWindow !== "7d_click" || metrics.viewWindow !== "1d_view" || metrics.reportTime !== "conversion") return unavailable("The report currency or reporting settings do not match this campaign.");
  const current = now.getTime(), readAt = Date.parse(metrics.asOf), statusAt = Date.parse(observed?.asOf);
  if (![current, readAt, statusAt].every(Number.isFinite) || readAt > current || statusAt > current || current - readAt > DAY || current - statusAt > DAY || readAt < statusAt) return unavailable("Refresh Meta status and report together. The review needs a snapshot from the last 24 hours, after the latest control change.");
  const start = date(metrics.start), end = date(metrics.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 30 * DAY || end > readAt || readAt - end > 2 * DAY) return unavailable("The reporting dates are invalid or too old for a current performance review.");
  if (!["active", "paused"].includes(draft.status) || draft.pendingStep || Object.keys(draft.control || {}).length || !["campaign", "adset", "creative", "ad"].every(key => draft.remote?.[key])) return unavailable("Resolve incomplete publication or pending campaign controls before reviewing performance.");
  const expected = draft.status.toUpperCase();
  if (observed.campaign?.status !== expected || !observed.adset || !observed.ad || draft.status === "active" && (observed.adset.status !== "ACTIVE" || observed.ad.status !== "ACTIVE")) return unavailable("Campaign and child statuses need a fresh, consistent Meta read.");
  if (observed.campaign.spendCap !== config.spendCap || observed.adset.dailyBudget !== config.dailyBudget) return unavailable("Meta budgets differ from the saved review. Resolve the budget settings first.");
  const campaignEnd = Date.parse(config.endAt), campaignStart = Date.parse(config.startAt);
  if (!Number.isFinite(campaignEnd) || !Number.isFinite(campaignStart) || campaignEnd <= current || campaignStart > current) return unavailable("Review a campaign within its current scheduled run.");
  const spend = decimal(metrics.spend), clicks = integer(metrics.clicks), impressions = integer(metrics.impressions);
  if (spend === null || clicks === null || impressions === null) return unavailable("Spend, clicks or impressions are missing or invalid.");
  const facts = {
    currency: metrics.currency, asOf: metrics.asOf, start: metrics.start, end: metrics.end,
    spend: metrics.spend, clicks: metrics.clicks, impressions: metrics.impressions, targetCpc,
    cpc: fixed(spend, clicks * 1000000n, 6), ctr: fixed(clicks * 100n, impressions, 2),
    cpm: fixed(spend * 1000n, impressions * 1000000n, 6),
  };
  if (clicks < 100n || impressions < 1000n || spend === 0n) return { ...facts, available: false, reason: "Insufficient evidence: this review requires at least 100 reported clicks, 1,000 impressions and positive spend. These are app review thresholds, not proof of statistical significance." };
  // Compare unrounded amounts so a displayed tie cannot change the decision.
  const overTarget = spend > target * clicks;
  return {
    ...facts, available: true, decision: overTarget ? "review-cost" : "within-target",
    reason: overTarget
      ? "Reported cost per click exceeds your target. Review the creative and destination, and consider pausing or reducing the budget using the confirmed controls below."
      : "Reported cost per click is within your target. Keep monitoring delivery and purchase quality before considering a budget change.",
  };
}
