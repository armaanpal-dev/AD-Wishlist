import assert from "node:assert/strict";
import path from "node:path";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { summarizeReports } from "../app/utils/reports.js";
import { root } from "./helpers/modules.mjs";
import { renderAdmin as renderRoute } from "./helpers/render-admin.mjs";

test("customizer renders an accessible reset modal and identified color editors", async () => {
  const schema = await readFile(path.join(root, "prisma/schema.prisma"), "utf8");
  const model = schema.split("model Customization {")[1].split("\n}")[0];
  const customization = Object.fromEntries([...model.matchAll(/^\s+(\w+)\s+\w+\s+@default\(("[^"]*"|\d+|true|false)\)/gm)].map(match => [match[1], JSON.parse(match[2])]));
  const html = await renderRoute("app.customization", { customization, editThemeUrl: "https://admin.shopify.com/test-theme" });
  const modal = html.match(/<s-modal\b[^>]*>/)[0];
  assert.match(modal, /heading="Reset Customizer Style\?"/);
  assert.match(modal, /accessibilityLabel="Reset customization styles to defaults"/);
  for (const tag of html.matchAll(/<input\b[^>]*class="premium-hex-input"[^>]*>/g)) {
    assert.match(tag[0], /id="[^"]+-hex"/);
    assert.match(tag[0], /aria-label="[^"]+ hex value"/);
  }
  assert.ok((html.match(/class="premium-hex-input"/g) || []).length > 5);
  assert.match(html, /id="preview-empty-wishlist"/);
  assert.match(html, /slot="secondary-actions"/);
});

test("integration switches have meaningful accessible names", async () => {
  const html = await renderRoute("app.settings", { isFreePlan: false, currentPlan: "Starter Monthly", limitStatus: null });
  for (const label of ["Enable price drop notifications", "Enable back-in-stock notifications", "Enable Shopify Flow triggers"]) assert.ok(html.includes(`aria-label="${label}"`));
});

test("email template code has an accessible name and field id", async () => {
  const html = await renderRoute("app.template_customize", { settings: {} });
  assert.match(html, /<textarea[^>]*id="email-template-html"[^>]*aria-label="Selected email template HTML"/);
});

test("analytics shows separate currency totals and warns about excluded historical purchases", async () => {
  const html = await renderRoute("app.analytics", {
    stats: { totalWishlists: 1, guestSessions: 0, conversion: 50 },
    topProducts: [], recentActivity: [], limitStatus: { used: 2, type: "lifetime", limit: 500 },
    revenue: { totals: [{ currency: "USD", amount: "12.34" }, { currency: "EUR", amount: "5" }], unpricedPurchases: 3 },
  });
  assert.match(html, /USD 12.34/);
  assert.match(html, /EUR 5/);
  assert.match(html, /3 purchase events have no recorded amount/);
  assert.match(html, /does not subtract later refunds or cancellations/);
});

test("analytics empty revenue state does not invent historical revenue", async () => {
  const html = await renderRoute("app.analytics", {
    stats: { totalWishlists: 0, guestSessions: 0, conversion: 0 },
    topProducts: [], recentActivity: [], limitStatus: { used: 0, type: "lifetime", limit: 500 },
    revenue: { totals: [], unpricedPurchases: 0 },
  });
  assert.match(html, /No priced wishlist purchases recorded yet/);
  assert.doesNotMatch(html, /purchase events have no recorded amount/);
});

test("analytics differentiates captured and reconciled paid totals", async () => {
  const html = await renderRoute("app.analytics", {
    stats: { totalWishlists: 1, guestSessions: 0, conversion: 50 }, topProducts: [], recentActivity: [], limitStatus: { used: 2, type: "lifetime", limit: 500 },
    revenue: { totals: [{ currency: "USD", amount: "18" }], unpricedPurchases: 0, reconciled: [{ currency: "USD", amount: "9" }], unreconciledPurchases: 2 },
  });
  assert.match(html, /USD 18/); assert.match(html, /USD 9/); assert.match(html, /Paid item value after recorded refunds/); assert.match(html, /2 purchase events need reconciliation/); assert.match(html, /not a cash settlement report/);
});

test("new admin screens reuse the existing design classes and named controls", async () => {
  const reports = await renderRoute("app.reports", { ...summarizeReports([], [], 30), days: 30 });
  assert.match(reports, /class="analytics-dashboard"/); assert.match(reports, /class="luxury-table"/); assert.match(reports, /id="report-days"/); assert.match(reports, /Export CSV/); assert.match(reports, /No activity in this period/);
  const experience = await renderRoute("app.experience", {});
  assert.match(experience, /class="settings-dashboard-container"/); assert.match(experience, /id="wishlist-custom-css"/); assert.match(experience, /name="floatingLauncher"/);
  const recovery = await renderRoute("app.recovery", { enabled: false, connected: false, jobs: [] });
  assert.match(recovery, /class="settings-dashboard-container"/); assert.match(recovery, /name="enabled"/); assert.match(recovery, /1 hour, 24 hours, 3 days, and 7 days/);
  assert.match(recovery, /Shopify Messaging \+ Flow/); assert.doesNotMatch(recovery, /id="brevo-key"/); assert.match(recovery, /No separate email API key is required/);
});

test("team, retention and schedule forms retain the settings layout and labelled inputs", async () => {
  const team = await renderRoute("app.team", { configured: true, members: [], access: { role: "owner" } });
  assert.match(team, /class="settings-dashboard-container"/); assert.match(team, /for="team-staff"/); assert.match(team, /for="team-role"/);
  const security = await renderRoute("app.security", { policy: {} });
  assert.match(security, /for="retention-guestDays"/); assert.match(security, /ADD and PURCHASE records remain/);
  const schedules = await renderRoute("app.report-schedules", { schedules: [], flowEnabled: false, nextDefault: "2026-10-28T12:00" });
  assert.match(schedules, /for="schedule-first"/); assert.match(schedules, /No report schedules yet/); assert.match(schedules, /Downloads require Shopify authentication/);
});

test("audit, workspace and insights render honest empty states using dashboard tables", async () => {
  for (const [route, data, empty] of [
    ["app.audit", { entries: [], page: 1, action: "", hasNext: false }, "No audit records match"],
    ["app.organization", { stores: [] }, "No verified installed stores"],
    ["app.segments", { segment: "wishlist", rows: [], total: 0, truncated: false, counts: {} }, "No wishlists match"],
    ["app.insights", { demand: [], model: { available: false, reason: "Insufficient history" }, truncated: false }, "Insufficient history"],
  ]) { const html = await renderRoute(route, data); assert.match(html, /class="analytics-dashboard"/); assert.match(html, /class="luxury-table"/); assert.ok(html.includes(empty)); }
});

test("collection and campaign reports retain dashboard styling and expose attribution limitations", async () => {
  const collections = await renderRoute("app.collection-reports", { days: 30, collections: [], incomplete: true, mapped: 1, requested: 2 });
  assert.match(collections, /class="analytics-dashboard"/); assert.match(collections, /id="collection-days"/); assert.match(collections, /Export is disabled/); assert.doesNotMatch(collections, /class="quick-link-btn"/);
  const campaigns = await renderRoute("app.campaigns", { days: 30, campaigns: [], shop: "fixture.myshopify.com", canManage: true });
  assert.match(campaigns, /class="luxury-table"/); assert.match(campaigns, /id="campaign-name"/); assert.match(campaigns, /id="campaign-provider"/); assert.match(campaigns, /seven-day proof/); assert.match(campaigns, /not ad-platform verified revenue/);
  const analyst = await renderRoute("app.campaigns", { days: 30, campaigns: [], shop: "fixture.myshopify.com", canManage: false });
  assert.doesNotMatch(analyst, /Create tracking link/);
});
