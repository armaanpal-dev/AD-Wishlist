import assert from "node:assert/strict";
import test from "node:test";
import { summarizeCohorts, cohortRows } from "../app/utils/cohorts.js";

const window = { from: new Date("2026-10-01T00:00:00Z"), to: new Date("2026-11-30T12:00:00Z") };
const event = (owner, variant, type, date, extra = {}) => ({ wishlistId: owner, variantId: variant, eventType: type, createdAt: `${date}T12:00:00Z`, ...extra });

test("cohort funnel deduplicates owners and requires ordered same-variant stages", () => {
  const rows = [
    event("a", "11", "ADD", "2026-10-01"), event("a", "11", "ADD", "2026-10-01"),
    event("a", "11", "ADD_TO_CART", "2026-10-02"), event("a", "11", "ADD_TO_CART", "2026-10-02"),
    event("a", "11", "PURCHASE", "2026-10-03", { netRevenue: "10.000001" }), event("a", "11", "PURCHASE", "2026-10-03", { netRevenue: "10.000001" }),
    event("a", "12", "ADD", "2026-10-02"), event("a", "12", "ADD_TO_CART", "2026-10-03"),
    event("b", "21", "ADD", "2026-10-01"), event("b", "22", "ADD_TO_CART", "2026-10-02"), event("b", "21", "PURCHASE", "2026-10-03", { netRevenue: "5" }),
    event("c", "31", "ADD_TO_CART", "2026-10-01"), event("c", "31", "ADD", "2026-10-02"),
    event(null, "41", "VIEW", "2026-10-01"),
  ];
  const report = summarizeCohorts(rows.reverse(), window);
  assert.equal(report.observed.saved, 3); assert.equal(report.observed.carted, 1); assert.equal(report.observed.purchased, 1);
  assert.equal(report.observed.saveToPurchase, 33.33); assert.equal(report.observed.cartToPurchase, 100);
  assert.equal(report.observed.saveDropOff, 66.67); assert.equal(report.unlinkedEvents, 1);
  assert.equal(report.daily[0].saved, 2);
});

test("cohorts exclude late, refunded and unknown purchases and show pending owners", () => {
  const rows = [];
  for (const [owner, value, purchase] of [["paid", "0.000001", "2026-10-03"], ["refunded", "0", "2026-10-03"], ["unknown", null, "2026-10-03"], ["late", "20", "2026-10-20"]]) {
    rows.push(event(owner, "11", "ADD", "2026-10-01"), event(owner, "11", "ADD_TO_CART", "2026-10-02"), event(owner, "11", "PURCHASE", purchase, { netRevenue: value }));
  }
  rows.push(event("pending", "11", "ADD", "2026-11-29"));
  const report = summarizeCohorts(rows, window);
  assert.equal(report.observed.saved, 5); assert.equal(report.observed.carted, 4); assert.equal(report.observed.purchased, 1);
  assert.equal(report.pendingOwners, 1); assert.equal(report.mature.saved, 4); assert.equal(report.mature.saveToPurchase, 25);
  assert.equal(report.unknownFinancialEvents, 1);
});

test("retention uses complete UTC target days and does not count repeated activity twice", () => {
  const report = summarizeCohorts([
    event("a", "11", "ADD", "2026-10-01"), event("a", "11", "VIEW", "2026-10-02"), event("a", "11", "REMOVE", "2026-10-02"),
    event("a", "11", "VIEW", "2026-10-08"), event("a", "11", "VIEW", "2026-10-31"),
    event("b", "11", "ADD", "2026-10-01"), event("recent", "11", "ADD", "2026-11-29"),
    event("recent", "11", "VIEW", "2026-11-30"),
  ], window);
  assert.deepEqual(report.retention, [1, 7, 30].map(day => ({ day, eligible: 2, active: 1, rate: 50 })));
});

test("cohorts enforce reporting boundaries and withhold truncated exports", () => {
  const report = summarizeCohorts([
    event("old", "11", "ADD", "2026-09-30"), event("old", "11", "ADD_TO_CART", "2026-10-02"),
    event("future", "11", "ADD", "2026-12-01"), { ...event("bad", "11", "ADD", "2026-10-01"), createdAt: "bad" },
  ], window);
  assert.equal(report.observed.saved, 0); assert.equal(report.observed.saveToPurchase, null); assert.equal(report.invalidEvents, 1);
  const rows = cohortRows(report);
  assert.deepEqual(rows.find(row => row[0] === "Fully observed owners"), ["Fully observed owners", 0]);
  assert.deepEqual(rows.find(row => row[0] === "Fully observed save to purchase %"), ["Fully observed save to purchase %", ""]);
  assert.deepEqual(rows.find(row => row[0] === 30), [30, 0, 0, ""]);
  assert.equal(rows.find(row => row[0] === "As of (UTC)")[1], window.to.toISOString());
  const unavailable = summarizeCohorts([], window, true);
  assert.equal(unavailable.available, false); assert.throws(() => cohortRows(unavailable), error => error.status === 409);
});
