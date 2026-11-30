const DAY = 86400000;
const HORIZON_DAYS = 14;
const percent = (part, total) => total ? Math.round(part / total * 10000) / 100 : null;
const positivePaid = value => value != null && /^\d+(?:\.\d+)?$/.test(String(value)) && Number.isFinite(Number(value)) && Number(value) > 0;

// Cohorts start with a wishlist owner's first observed save in the chosen period.
// Raw event totals are not people, and unlinked views never become invented users.
export function summarizeCohorts(events, window, truncated = false) {
  if (truncated) return { available: false, reason: "The selected period exceeds 20,000 source events. Choose a shorter period; incomplete cohort figures are withheld." };
  const from = new Date(window.from).getTime(), to = new Date(window.to).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) return { available: false, reason: "The cohort period is invalid." };
  const owners = new Map(); let unlinkedEvents = 0, invalidEvents = 0, unknownFinancialEvents = 0;
  const order = { ADD: 0, VIEW: 1, ADD_TO_CART: 2, PURCHASE: 3, REMOVE: 4 };
  const rows = events.map(row => ({ ...row, time: new Date(row.createdAt).getTime() }))
    .filter(row => {
      if (!Number.isFinite(row.time)) { invalidEvents++; return false; }
      return row.time >= from && row.time <= to;
    }).sort((a, b) => a.time - b.time || (order[a.eventType] ?? 5) - (order[b.eventType] ?? 5));
  for (const row of rows) {
    if (typeof row.wishlistId !== "string" || !row.wishlistId) { unlinkedEvents++; continue; }
    if (row.eventType !== "ADD" || !row.variantId) continue;
    if (!owners.has(row.wishlistId)) owners.set(row.wishlistId, { firstSave: row.time, variants: new Map(), days: new Set(), carted: false, purchased: false });
  }
  for (const row of rows) {
    const owner = owners.get(row.wishlistId);
    if (!owner || row.time < owner.firstSave) continue;
    owner.days.add(Math.floor(row.time / DAY));
    if (row.time > owner.firstSave + HORIZON_DAYS * DAY || !row.variantId) continue;
    if (row.eventType === "ADD" && !owner.variants.has(row.variantId)) owner.variants.set(row.variantId, { saved: row.time, carted: null });
    const variant = owner.variants.get(row.variantId);
    if (!variant) continue;
    if (row.eventType === "ADD_TO_CART" && row.time >= variant.saved) {
      variant.carted ??= row.time; owner.carted = true;
    }
    if (row.eventType === "PURCHASE" && variant.carted != null && row.time >= variant.carted) {
      if (row.netRevenue == null || !/^\d+(?:\.\d+)?$/.test(String(row.netRevenue))) unknownFinancialEvents++;
      if (positivePaid(row.netRevenue)) owner.purchased = true;
    }
  }
  const counts = group => {
    const saved = group.length, carted = group.filter(row => row.carted).length, purchased = group.filter(row => row.purchased).length;
    return { saved, carted, purchased, saveToCart: percent(carted, saved), cartToPurchase: percent(purchased, carted), saveToPurchase: percent(purchased, saved), saveDropOff: percent(saved - carted, saved), cartDropOff: percent(carted - purchased, carted) };
  };
  const values = [...owners.values()], mature = values.filter(row => row.firstSave + HORIZON_DAYS * DAY <= to);
  const daily = new Map();
  for (const row of values) {
    const date = new Date(row.firstSave).toISOString().slice(0, 10);
    if (!daily.has(date)) daily.set(date, []);
    daily.get(date).push(row);
  }
  const asOfDay = Math.floor(to / DAY);
  const retention = [1, 7, 30].map(day => {
    const eligible = values.filter(row => Math.floor(row.firstSave / DAY) + day < asOfDay);
    const active = eligible.filter(row => row.days.has(Math.floor(row.firstSave / DAY) + day)).length;
    return { day, eligible: eligible.length, active, rate: percent(active, eligible.length) };
  });
  return { available: true, from: new Date(from).toISOString(), asOf: new Date(to).toISOString(), horizonDays: HORIZON_DAYS, observed: counts(values), mature: counts(mature), pendingOwners: values.length - mature.length,
    retention, unlinkedEvents, invalidEvents, unknownFinancialEvents,
    daily: [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([date, group]) => ({ date, ...counts(group) })) };
}

export function cohortRows(report) {
  if (!report?.available) throw new Response(report?.reason || "Cohort report unavailable", { status: 409 });
  return [["First save date (UTC)", "Wishlist owners", "Owners carted", "Owners purchased", "Save to cart %", "Cart to purchase %", "Save to purchase %", "Save drop-off %", "Cart drop-off %"],
    ...report.daily.map(row => [row.date, row.saved, row.carted, row.purchased, row.saveToCart ?? "", row.cartToPurchase ?? "", row.saveToPurchase ?? "", row.saveDropOff ?? "", row.cartDropOff ?? ""]),
    [], ["Period start (UTC)", report.from], ["As of (UTC)", report.asOf], ["Conversion window (days)", report.horizonDays],
    ["Definition", "First observed save in this period per wishlist owner; ordered same-variant save, cart, positive paid purchase. Not unique store visitors or incremental revenue."],
    ["Pending owners", report.pendingOwners], ["Fully observed owners", report.mature.saved], ["Fully observed owners purchased", report.mature.purchased], ["Fully observed save to purchase %", report.mature.saveToPurchase ?? ""],
    ["Unlinked events excluded", report.unlinkedEvents], ["Unknown matched purchase outcomes excluded", report.unknownFinancialEvents],
    [], ["Day after first save (UTC)", "Eligible owners", "Active owners", "Wishlist activity retention %"],
    ...report.retention.map(row => [row.day, row.eligible, row.active, row.rate ?? ""]),
    ["Retention definition", "Recorded wishlist activity on the exact UTC target day, after that complete day has elapsed; not all store visits."]];
}
