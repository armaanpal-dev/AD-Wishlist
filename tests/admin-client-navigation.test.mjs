import test from "node:test";
import assert from "node:assert/strict";
import { renderAdmin } from "./helpers/render-admin.mjs";

test("roadmap page navigation uses the real client router while downloads retain document requests", async () => {
  const cases = [
    ["app.organization", { stores: [], writable: ["fixture.myshopify.com"], operationId: "fixture" }, ["Start another campaign"]],
    ["app.agency", { rows: [], writable: [], canBill: false }, ["Portfolio analytics and cross-store campaign links", "Custom branding and domain"]],
    ["app.campaigns", { days: 30, campaigns: [], shop: "fixture.myshopify.com", canManage: false }, ["Review campaign costs, profit and ROI"]],
    ["app.campaign-profit", { campaigns: [], campaignId: "fixture", currency: "USD", days: 30, from: "2026-11-01T00:00:00Z", asOf: "2026-12-01T00:00:00Z", reviews: [{ id: "review1", currency: "USD", days: 7, asOf: "2026-11-30T00:00:00Z" }], report: null }, ["Keep this exact reporting period", "USD, 7 days ending 2026-11-30T00:00:00Z"]],
    ["app.customer-value", { rows: [], spendTotals: [], incomplete: false, after: "opaque", hasNext: true, next: "next/page?&" }, ["First page", "Next 50 wishlist owners"]],
    ["app.audit", { entries: [], page: 2, action: "forecast_requested", hasNext: true }, ["Previous", "Next"]],
    ["app.analytics", { stats: { totalWishlists: 0, guestSessions: 0, conversion: 0 }, topProducts: [], recentActivity: [], revenue: { totals: [] }, limitStatus: { isExceeded: true, planName: "Free", used: 500, limit: 500, type: "lifetime" } }, ["Upgrade Plan"]],
    ["app.creators", { creators: [{ id: "creator1", publicName: "Synthetic creator", active: false, balances: [] }], lists: [], canManage: true, canPay: true, operationId: "synthetic" }, ["Start a new payment record"]],
  ];
  for (const [route, data, labels] of cases) {
    const html = await renderAdmin(route, data, null, { clientLinks: true });
    const anchors = [...html.matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)];
    for (const label of labels) {
      const anchor = anchors.find(row => row[2] === label);
      assert.ok(anchor, `${route}: ${label}`);
      assert.match(anchor[1], /data-discover="true"/, `${route}: ${label} must use React Router navigation`);
    }
    for (const anchor of anchors.filter(row => row[2].startsWith("Export"))) assert.doesNotMatch(anchor[1], /data-discover/, `${route}: downloads must remain document requests`);
    if (route === "app.audit") assert.match(html, /href="\/app\/audit\?page=3&amp;action=forecast_requested"/);
    if (route === "app.customer-value") assert.match(html, /after=next%2Fpage%3F%26/);
  }
});
