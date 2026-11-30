const DAY = 86400000;
export const FORECAST_DAYS = 56;
export function forecastWindow(now = new Date()) {
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return { start: new Date(end - FORECAST_DAYS * DAY), end: new Date(end) };
}
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const round = value => Math.round(value * 100) / 100;
const predict = (days, at, method) => method === "weekly" ? days[at - 7] : mean(days.slice(at - Number(method), at));
function error(days, method, start, end) {
  return mean(Array.from({ length: end - start }, (_, index) => Math.abs(days[start + index] - predict(days, start + index, method))));
}

// Choose on days 29-49, evaluate on untouched days 50-56, then refit for next week.
export function evaluateSalesSeries(days) {
  if (days.length !== 56 || days.some(value => !Number.isFinite(value) || value < 0)) return { available: false, reason: "Incomplete or invalid daily history." };
  if (days.filter(value => value > 0).length < 14) return { available: false, reason: "At least 14 days with paid sales are needed within the 56-day window." };
  const methods = ["weekly", "7", "14", "28"];
  const chosen = methods.reduce((best, method) => error(days, method, 28, 49) < error(days, best, 28, 49) ? method : best);
  const baselineMAE = error(days, "weekly", 49, 56), holdoutMAE = error(days, chosen, 49, 56);
  const metrics = { method: chosen === "weekly" ? "Previous weekday" : `Trailing ${chosen}-day mean`, holdoutDays: 7, holdoutMAE: round(holdoutMAE), baselineMAE: round(baselineMAE) };
  if (holdoutMAE > baselineMAE + 1e-9) return { available: false, ...metrics, reason: "The selected model performed worse than the previous-weekday baseline on the final seven days. Estimate withheld." };
  const next7 = chosen === "weekly" ? days.slice(-7).reduce((a, b) => a + b, 0) : mean(days.slice(-Number(chosen))) * 7;
  return { available: true, ...metrics, next7: round(next7), observed56: round(days.reduce((a, b) => a + b, 0)) };
}

export function summarizeSalesForecast(orders, inventory, now = new Date()) {
  const { start, end } = forecastWindow(now), units = new Map(), subtotals = new Map();
  let excludedOrders = 0, unassignedUnits = 0;
  for (const order of orders) {
    const time = new Date(order.createdAt).getTime(), index = Math.floor((time - start.getTime()) / DAY);
    if (!Number.isFinite(time) || index < 0 || index >= 56) throw new Error("Order outside requested history");
    if (order.test || order.cancelledAt || !["PAID", "PARTIALLY_REFUNDED"].includes(order.displayFinancialStatus)) { excludedOrders++; continue; }
    const money = order.currentSubtotalPriceSet?.shopMoney;
    if (!/^[A-Z]{3}$/.test(money?.currencyCode || "") || !/^\d{1,12}(\.\d{1,6})?$/.test(String(money?.amount ?? ""))) throw new Error("Unknown order subtotal");
    const values = subtotals.get(money.currencyCode) || Array(56).fill(0);
    values[index] += Number(money.amount); subtotals.set(money.currencyCode, values);
    if (order.lineItems?.pageInfo?.hasNextPage !== false || !Array.isArray(order.lineItems.nodes)) throw new Error("Incomplete order lines");
    for (const line of order.lineItems.nodes) {
      if (!Number.isSafeInteger(line.currentQuantity) || line.currentQuantity < 0) throw new Error("Unknown order quantity");
      if (!line.variant?.id) { unassignedUnits += line.currentQuantity; continue; }
      if (!/^gid:\/\/shopify\/ProductVariant\/[1-9]\d*$/.test(line.variant.id)) throw new Error("Invalid variant identity");
      const days = units.get(line.variant.id) || Array(56).fill(0);
      days[index] += line.currentQuantity; units.set(line.variant.id, days);
    }
  }
  return salesForecastFromSeries(units, subtotals, inventory, { start: start.toISOString(), end: end.toISOString(), asOf: now.toISOString(), orders: orders.length, excludedOrders, unassignedUnits });
}

export function salesForecastFromSeries(units, subtotals, inventory, metadata) {
  const variants = [...units].map(([id, days]) => {
    const stock = inventory.get(id), forecast = evaluateSalesSeries(days);
    const availableStock = stock?.inventoryItem?.tracked === true && Number.isSafeInteger(stock.inventoryQuantity) ? Math.max(0, stock.inventoryQuantity) : null;
    return { id, title: stock?.displayName || id, ...forecast, availableStock, coverageGap: forecast.available && availableStock !== null ? Math.max(0, Math.ceil(forecast.next7) - availableStock) : null, oversellingAllowed: stock?.inventoryPolicy === "CONTINUE" };
  }).sort((a, b) => (b.next7 || 0) - (a.next7 || 0) || a.id.localeCompare(b.id));
  return { available: true, ...metadata, variants, revenue: [...subtotals].sort(([a], [b]) => a.localeCompare(b)).map(([currency, days]) => ({ currency, ...evaluateSalesSeries(days) })) };
}
