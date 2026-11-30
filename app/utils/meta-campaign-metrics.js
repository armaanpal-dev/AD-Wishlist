const amount = value => typeof value === "string" && /^\d{1,14}(\.\d{1,6})?$/.test(value);
const count = value => typeof value === "string" && /^\d{1,20}$/.test(value);
const date = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
function actionRows(values) {
  if (values == null) return [];
  if (!Array.isArray(values) || values.length > 500) throw new Error("Invalid Meta metric");
  const seen = new Set();
  return values.map(row => {
    if (!/^[a-zA-Z0-9_.:-]{1,128}$/.test(row?.action_type || "") || !amount(row.value) || seen.has(row.action_type)) throw new Error("Invalid Meta metric");
    seen.add(row.action_type); return { type: row.action_type, value: row.value };
  });
}
export function parseMetaCampaignMetrics(result, currency, now = new Date()) {
  const base = { asOf: now.toISOString(), preset: "last_30d", clickWindow: "7d_click", viewWindow: "1d_view", reportTime: "conversion" };
  if (!Array.isArray(result?.data) || result.data.length > 1 || result.paging?.next) throw new Error("Incomplete Meta metrics");
  if (!result.data.length) return { ...base, available: false, reason: "Meta returned no report rows for this preset. Spend and conversions are unknown." };
  const row = result.data[0];
  if (row.account_currency !== currency || !amount(row.spend) || !count(row.impressions) || !count(row.clicks) || !date(row.date_start) || !date(row.date_stop) || row.date_stop < row.date_start) throw new Error("Invalid Meta metrics");
  return { ...base, available: true, currency, start: row.date_start, end: row.date_stop, spend: row.spend, impressions: row.impressions, clicks: row.clicks, actions: actionRows(row.actions), values: actionRows(row.action_values), roas: actionRows(row.purchase_roas) };
}
