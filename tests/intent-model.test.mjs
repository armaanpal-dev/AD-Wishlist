import assert from "node:assert/strict";
import test from "node:test";
import { buildIntentCohorts, demandInsights, trainIntentModel } from "../app/utils/intent-model.js";
const DAY = 86400000, now = new Date("2026-10-27T12:00:00Z");
const event = (wishlistId, eventType, time, extra = {}) => ({ wishlistId, variantId: "22", productId: "11", eventType, createdAt: new Date(time), ...extra });
function history(signal = true) {
  const rows = [];
  for (let i = 0; i < 150; i++) {
    const start = now.getTime() - (50 - i / 10) * DAY, id = `fixture-${i}`;
    rows.push(event(id, "ADD", start));
    if (signal && i % 2 === 0) rows.push(event(id, "ADD_TO_CART", start + 3600000));
    if (i % 2 === 0) rows.push(event(id, "PURCHASE", start + 3 * DAY, { netRevenue: "10.000000" }));
  }
  rows.push(event("current", "ADD", now.getTime() - 3 * DAY), event("current", "ADD_TO_CART", now.getTime() - 3 * DAY + 3600000));
  return rows;
}
test("experimental model is validated on later data before exposing any scores", () => {
  const model = trainIntentModel(history(), now);
  assert.equal(model.available, true); assert.equal(model.samples, 150); assert.equal(model.holdout, 30);
  assert.ok(model.brier < model.baselineBrier); assert.equal(model.auc, 1);
  assert.equal(model.predictions.length, 1); assert.equal(model.predictions[0].wishlistId, "current"); assert.ok(model.predictions[0].probability > 70);
});
test("weak, sparse, and truncated data withhold purchase scores instead of inventing confidence", () => {
  assert.equal(trainIntentModel([], now).available, false);
  const weak = trainIntentModel(history(false), now); assert.equal(weak.available, false); assert.equal(weak.predictions, undefined);
  assert.equal(trainIntentModel(history(), now, true).available, false);
});
test("first-day features never include later cart behavior and unknown purchases are excluded", () => {
  const start = now.getTime() - 30 * DAY;
  const cohorts = buildIntentCohorts([event("a", "ADD", start), event("a", "ADD_TO_CART", start + 2 * DAY), event("b", "ADD", start), event("b", "PURCHASE", start + 3 * DAY, { netRevenue: null })], now);
  assert.equal(cohorts.training.length, 1); assert.equal(cohorts.training[0].x[2], 0); assert.equal(cohorts.training[0].y, 0);
  const future = buildIntentCohorts([event("future", "ADD", now.getTime() + DAY)], now); assert.equal(future.training.length, 0); assert.equal(future.candidates.length, 0);
});
test("save-demand forecast uses complete UTC days and exposes holdout error", () => {
  const rows = []; const end = Date.UTC(2026, 9, 27);
  for (let day = 1; day <= 56; day++) for (let i = 0; i < 2; i++) rows.push(event(`f-${day}-${i}`, "ADD", end - day * DAY + 3600000));
  rows.push(event("today", "ADD", end + 3600000));
  const result = demandInsights(rows, now)[0];
  assert.equal(result.recent, 28); assert.equal(result.prior, 28); assert.equal(result.growth, 0); assert.equal(result.next7SaveEvents, 14); assert.equal(result.backtestDailyMAE, 0);
});

test("save-demand error evaluates the same 14-day method displayed in the forecast", () => {
  const end = Date.UTC(2026, 9, 27), rows = [];
  for (let day = 0; day < 56; day++) for (let i = 0; i <= day; i++) rows.push(event(`trend-${day}-${i}`, "ADD", end - (56 - day) * DAY));
  rows.push(event("invalid", "ADD", "invalid"));
  assert.equal(demandInsights(rows, now)[0].backtestDailyMAE, 7.5);
});
