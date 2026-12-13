// Display helpers shared by the Customers page (browser) and the server-side export.

export const MARKETING_LABELS = { SUBSCRIBED: "Subscribed", NOT_SUBSCRIBED: "Not subscribed", UNSUBSCRIBED: "Unsubscribed", PENDING: "Pending confirmation", REDACTED: "Redacted", INVALID: "Invalid email" };
export const marketingLabel = state => MARKETING_LABELS[state] || (state === "NO_EMAIL" ? "No email" : "Unknown");
export const MARKETING_TONES = { SUBSCRIBED: "success", UNSUBSCRIBED: "warning", PENDING: "info", INVALID: "critical", REDACTED: "critical" };

export function formatMoney(amount, currency) {
  const number = Number(amount);
  if (amount === null || amount === undefined || amount === "" || !Number.isFinite(number) || !currency) return null;
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(number); }
  catch { return `${currency} ${number.toFixed(2)}`; }
}
export const formatMoneyList = (list, fallback = "—") => list?.length ? list.map(row => formatMoney(row.amount, row.currency) || `${row.currency} ${row.amount}`).join(" · ") : fallback;

// UTC keeps the server render and the browser render identical.
export function formatDate(value) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—";
}
// "1 item", "2 items".
export const plural = (count, one, many = `${one}s`) => `${formatCount(count)} ${Number(count) === 1 ? one : many}`;

// Payment state of one wishlist purchase, from Shopify's order financial status.
export const UNPAID_STATUSES = ["pending", "authorized", "unpaid", "partially_paid"];
export function paymentLabel(status, refunded) {
  if (["voided", "refunded"].includes(status)) return "Cancelled or refunded";
  if (Number(refunded) > 0) return null;
  if (status === "partially_paid") return "Partly paid";
  if (UNPAID_STATUSES.includes(status)) return "Payment pending";
  return "Paid";
}
export const formatCount = value => Number.isFinite(Number(value)) ? Number(value).toLocaleString("en-US") : "—";
export const initials = name => String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join("") || "?";
