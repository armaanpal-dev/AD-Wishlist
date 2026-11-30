const DAY = 86400000;
const sigmoid = value => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, value))));
const features = rows => [1, Math.log1p(rows.filter(row => row.eventType === "ADD").length), Math.log1p(rows.filter(row => row.eventType === "ADD_TO_CART").length)];
const score = (weights, x) => sigmoid(weights.reduce((sum, weight, i) => sum + weight * x[i], 0));

export function buildIntentCohorts(events, now = new Date()) {
  const groups = new Map();
  for (const event of events) {
    if (!event.wishlistId) continue;
    if (!Number.isFinite(new Date(event.createdAt).getTime()) || new Date(event.createdAt) > now) continue;
    const key = JSON.stringify([event.wishlistId, event.variantId]);
    const rows = groups.get(key) || []; rows.push(event); groups.set(key, rows);
  }
  const training = [], candidates = [];
  for (const rows of groups.values()) {
    rows.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const first = rows.find(row => row.eventType === "ADD"); if (!first) continue;
    const started = new Date(first.createdAt).getTime(), featureEnd = started + DAY, outcomeEnd = started + 14 * DAY;
    const purchases = rows.filter(row => row.eventType === "PURCHASE");
    const windowPurchases = purchases.filter(row => new Date(row.createdAt).getTime() <= outcomeEnd);
    // Avoid training on unknown financial outcomes or already-converted observations.
    if (windowPurchases.some(row => row.netRevenue == null || !Number.isFinite(Number(row.netRevenue)) || Number(row.netRevenue) < 0 || new Date(row.createdAt).getTime() < featureEnd)) continue;
    const x = features(rows.filter(row => new Date(row.createdAt).getTime() <= featureEnd));
    const example = { wishlistId: first.wishlistId, variantId: first.variantId, productId: first.productId, started, x };
    if (outcomeEnd <= now.getTime()) training.push({ ...example, y: windowPurchases.some(row => Number(row.netRevenue) > 0) ? 1 : 0 });
    else if (featureEnd <= now.getTime() && !purchases.length) candidates.push(example);
  }
  return { training: training.sort((a, b) => a.started - b.started), candidates };
}

function auc(rows) {
  let pairs = 0, wins = 0;
  const positives = rows.filter(row => row.y === 1), negatives = rows.filter(row => row.y === 0);
  for (const positive of positives) for (const negative of negatives) { pairs++; wins += positive.p > negative.p ? 1 : positive.p === negative.p ? 0.5 : 0; }
  return pairs ? wins / pairs : null;
}
export function trainIntentModel(events, now = new Date(), truncated = false) {
  if (truncated) return { available: false, reason: "History exceeds the interactive training limit; no model was fitted." };
  const { training, candidates } = buildIntentCohorts(events, now);
  if (training.length < 100) return { available: false, samples: training.length, reason: "At least 100 mature 14-day wishlist/variant cohorts are needed." };
  const split = Math.floor(training.length * 0.8), train = training.slice(0, split), holdout = training.slice(split);
  const positives = train.filter(row => row.y).length;
  if (positives < 20 || train.length - positives < 20 || !holdout.some(row => row.y) || !holdout.some(row => !row.y)) return { available: false, samples: training.length, reason: "More paid and non-converting outcomes are needed in training and later holdout data." };
  const baseline = positives / train.length, weights = [Math.log(baseline / (1 - baseline)), 0, 0];
  for (let iteration = 0; iteration < 400; iteration++) {
    const gradient = [0, 0, 0];
    for (const row of train) { const error = score(weights, row.x) - row.y; row.x.forEach((value, i) => { gradient[i] += error * value; }); }
    weights.forEach((weight, i) => { weights[i] -= 0.2 * (gradient[i] / train.length + (i ? 0.001 * weight : 0)); });
  }
  const evaluated = holdout.map(row => ({ y: row.y, p: score(weights, row.x) }));
  const brier = evaluated.reduce((sum, row) => sum + (row.p - row.y) ** 2, 0) / holdout.length;
  const baselineBrier = evaluated.reduce((sum, row) => sum + (baseline - row.y) ** 2, 0) / holdout.length;
  const area = auc(evaluated);
  const metrics = { samples: training.length, holdout: holdout.length, brier, baselineBrier, auc: area };
  if (!(brier < baselineBrier * 0.98 && area >= 0.6)) return { available: false, ...metrics, reason: "The fitted model did not beat the baseline on later holdout data. Individual scores are withheld." };
  return { available: true, ...metrics, predictions: candidates.map(row => ({ wishlistId: row.wishlistId, variantId: row.variantId, productId: row.productId, probability: Math.round(score(weights, row.x) * 1000) / 10 })).sort((a, b) => b.probability - a.probability).slice(0, 20) };
}

export function demandInsights(events, now = new Date()) {
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const products = new Map();
  for (const row of events) {
    if (row.eventType !== "ADD") continue;
    const time = new Date(row.createdAt).getTime(), index = Math.floor((time - (end - 56 * DAY)) / DAY);
    if (!Number.isFinite(index) || index < 0 || index >= 56) continue;
    const product = products.get(row.productId) || { productId: row.productId, days: Array(56).fill(0), lastSaved: 0 };
    product.days[index]++; product.lastSaved = Math.max(product.lastSaved, time); products.set(row.productId, product);
  }
  return [...products.values()].map(row => {
    const recent = row.days.slice(-14).reduce((a, b) => a + b, 0), prior = row.days.slice(-28, -14).reduce((a, b) => a + b, 0);
    let error = 0;
    for (let i = 42; i < 56; i++) error += Math.abs(row.days[i] - row.days.slice(i - 14, i).reduce((a, b) => a + b, 0) / 14);
    return { productId: row.productId, recent, prior, growth: prior ? Math.round((recent - prior) / prior * 1000) / 10 : null, next7SaveEvents: Math.round(recent / 2 * 10) / 10, backtestDailyMAE: Math.round(error / 14 * 100) / 100, lastSaved: new Date(row.lastSaved).toISOString() };
  }).sort((a, b) => b.recent - a.recent || a.productId.localeCompare(b.productId));
}
