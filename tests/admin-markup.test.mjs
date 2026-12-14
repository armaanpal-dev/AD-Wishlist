import assert from "node:assert/strict";
import path from "node:path";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { summarizeReports } from "../app/utils/reports.js";
import { summarizeCohorts } from "../app/utils/cohorts.js";
import { summarizeCustomerValue } from "../app/utils/customer-value.server.js";
import { root } from "./helpers/modules.mjs";
import { renderAdmin as renderRoute } from "./helpers/render-admin.mjs";

test("Google connection uses a native named submit button and a token-authenticated consent control", async () => {
  const data = { connections: [], canConnect: true, canManage: true, vaultReady: true, googleOAuthReady: true };
  const html = await renderRoute("app.advertising", data, { oauthStartUrl: "/oauth/advertising/google/start?shop=fixture.myshopify.com" });
  assert.match(html, /<button[^>]*name="connectGoogle"[^>]*value="on"[^>]*>Connect with Google<\/button>/);
  assert.match(html, /<button[^>]*data-oauth-start="\/oauth\/advertising\/google\/start/);
  assert.match(html, /sync stays paused for new connections/);
  const analyst = await renderRoute("app.advertising", { ...data, canConnect: false });
  assert.doesNotMatch(analyst, /name="connectGoogle"|name="token"/);
});

test("Pinterest connection exposes a native button only to credential managers and labels its consent link", async () => {
  const data = { connections: [], canConnect: true, canManage: true, vaultReady: true, pinterestOAuthReady: true };
  const html = await renderRoute("app.advertising", data, { oauthProvider: "pinterest", oauthStartUrl: "/oauth/advertising/pinterest/start?shop=fixture.myshopify.com" });
  assert.match(html, /<button[^>]*name="connectPinterest"[^>]*value="on"[^>]*>Connect with Pinterest<\/button>/);
  assert.match(html, /Continue to Pinterest/);
  const disabled = await renderRoute("app.advertising", { ...data, pinterestOAuthReady: false });
  assert.match(disabled, /name="connectPinterest"[^>]*disabled/);
  const analyst = await renderRoute("app.advertising", { ...data, canConnect: false });
  assert.doesNotMatch(analyst, /name="connectPinterest"/);
});

for (const [provider, label, flag] of [["meta", "Meta", "metaOAuthReady"], ["tiktok", "TikTok", "tiktokOAuthReady"]]) test(`${label} connection has its own native control, provider label and role gate`, async () => {
  const data = { connections: [], canConnect: true, canManage: true, vaultReady: true, [flag]: true, metaApiVersion: "v27.0" };
  const html = await renderRoute("app.advertising", data, { oauthProvider: provider, oauthStartUrl: `/oauth/advertising/${provider}/start?shop=fixture.myshopify.com` });
  assert.match(html, new RegExp(`<button[^>]*name="connect${label}"[^>]*value="on"[^>]*>Connect with ${label}<`));
  assert.match(html, new RegExp(`Continue to ${label}`));
  const analyst = await renderRoute("app.advertising", { ...data, canConnect: false }); assert.doesNotMatch(analyst, new RegExp(`name="connect${label}"`));
});

test("Meta expiry status distinguishes a verified deadline from no scheduled expiry and stays readable to analysts", async () => {
  const connection = { provider: "meta", accountId: "1234567890", audienceId: "22", authMode: "meta_oauth", enabled: false, _count: { members: 0 }, tokenExpiresAt: "2026-12-10T07:00:00Z" };
  const data = { connections: [connection], canConnect: false, canManage: false };
  const html = await renderRoute("app.advertising", data);
  assert.match(html, /Meta access expires at 2026-12-10T07:00:00.000Z \(UTC\)/); assert.doesNotMatch(html, /name="token"/);
  const timeless = await renderRoute("app.advertising", { ...data, connections: [{ ...connection, tokenExpiresAt: null }] });
  assert.match(timeless, /Meta reported no scheduled access expiry/);
  const unknown = await renderRoute("app.advertising", { ...data, connections: [{ ...connection, tokenExpiresAt: "invalid" }] });
  assert.match(unknown, /Meta access expiry is unavailable/);
});

test("cohort reports explain pending observations, retention and incomplete source data", async () => {
  const report = { ...summarizeReports([], [], 30), days: 30, asOf: "2026-11-30T12:00:00.000Z", cohorts: summarizeCohorts([], { from: "2026-11-01", to: "2026-11-30" }) };
  const html = await renderRoute("app.reports", report);
  assert.match(html, /Unique wishlist-owner cohorts/);
  assert.match(html, /Observed save to cart: Not yet available/);
  assert.doesNotMatch(html, /Not yet available%|NaN|Infinity/);
  assert.match(html, /Wishlist activity retention/);
  assert.match(html, /download=cohorts&amp;format=xlsx/);
  assert.match(html, /asOf=2026-11-30T12%3A00%3A00.000Z/);
  const unavailable = await renderRoute("app.reports", { ...report, cohorts: { available: false, reason: "Incomplete source withheld" } });
  assert.match(unavailable, /Incomplete source withheld/);
  assert.doesNotMatch(unavailable, /Export cohort|Owners purchased/);
});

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
  const html = await renderRoute("app.settings", { isFreePlan: false, currentPlan: "Starter Monthly", limitStatus: null,
    alerts: { price_drop: { active: false }, low_stock: { active: false }, back_in_stock: { active: false }, priceDropMinPercent: 10, lowStockThreshold: 5, sendingReady: true, paid: true } });
  for (const label of ["Price drop emails", "Low stock emails", "Back in stock emails", "Send price-drop events", "Send stock events", "Send Shopify Flow triggers"]) assert.ok(html.includes(`aria-label="${label}"`), label);
});

test("email template code has an accessible name and field id", async () => {
  const html = await renderRoute("app.template_customize", { settings: {} });
  assert.match(html, /<textarea[^>]*id="email-template-html"[^>]*aria-label="Selected email template HTML"/);
});

test("analytics usage names the actual quota window and shows its numeric allowance", async () => {
  const data = { stats: { totalWishlists: 0, guestSessions: 0, conversion: 0 }, topProducts: [], recentActivity: [], revenue: null, roadmapFeaturesEnabled: false };
  const monthly = await renderRoute("app.analytics", { ...data, limitStatus: { used: 20, type: "monthly", limit: 1500 } });
  assert.match(monthly, /Current-cycle Actions/); assert.match(monthly, /20 \/ 1500/); assert.doesNotMatch(monthly, /Lifetime Actions|20 \/ Monthly/);
  const lifetime = await renderRoute("app.analytics", { ...data, limitStatus: { used: 20, type: "lifetime", limit: 500 } });
  assert.match(lifetime, /Lifetime Actions/); assert.match(lifetime, /20 \/ 500/);
});

test("baseline analytics hides roadmap revenue totals", async () => {
  const html = await renderRoute("app.analytics", {
    stats: { totalWishlists: 1, guestSessions: 0, conversion: 50 },
    topProducts: [], recentActivity: [], limitStatus: { used: 2, type: "lifetime", limit: 500 },
    revenue: { totals: [{ currency: "USD", amount: "12.34" }, { currency: "EUR", amount: "5" }], unpricedPurchases: 3 },
  });
  assert.match(html, /Performance Insights/);
  assert.match(html, /Total Wishlists/);
  assert.doesNotMatch(html, /Wishlist attributed order value|USD 12.34|EUR 5/);
});

test("baseline analytics has no roadmap revenue empty state", async () => {
  const html = await renderRoute("app.analytics", {
    stats: { totalWishlists: 0, guestSessions: 0, conversion: 0 },
    topProducts: [], recentActivity: [], limitStatus: { used: 0, type: "lifetime", limit: 500 },
    revenue: { totals: [], unpricedPurchases: 0 },
  });
  assert.doesNotMatch(html, /No priced wishlist purchases recorded yet/);
  assert.doesNotMatch(html, /purchase events have no recorded amount/);
});

test("analytics initial dates match across server and browser time zones", async () => {
  const originalTimeZone = process.env.TZ;
  try {
    const pages = [];
    for (const timeZone of ["UTC", "Asia/Kolkata", "America/Los_Angeles"]) {
      process.env.TZ = timeZone;
      pages.push(await renderRoute("app.analytics", {
        stats: { totalWishlists: 1, guestSessions: 0, conversion: 0 }, topProducts: [],
        recentActivity: [{ id: "fixture-event", productId: "1234", eventType: "ADD", createdAt: "2026-11-30T00:15:00.000Z" }],
        limitStatus: { used: 1500, type: "monthly", limit: 1500, isExceeded: true, planName: "Starter Monthly", resetDate: "2026-12-01T00:15:00.000Z" },
      }));
    }
    assert.match(pages[0], /00:15:00 UTC/);
    assert.match(pages[0], /2026-12-01/);
    assert.equal(pages[1], pages[0]);
    assert.equal(pages[2], pages[0]);
  } finally {
    if (originalTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimeZone;
  }
});

test("baseline analytics hides roadmap reconciliation totals", async () => {
  const html = await renderRoute("app.analytics", {
    stats: { totalWishlists: 1, guestSessions: 0, conversion: 50 }, topProducts: [], recentActivity: [], limitStatus: { used: 2, type: "lifetime", limit: 500 },
    revenue: { totals: [{ currency: "USD", amount: "18" }], unpricedPurchases: 0, reconciled: [{ currency: "USD", amount: "9" }], unreconciledPurchases: 2 },
  });
  assert.match(html, /Performance Insights/); assert.doesNotMatch(html, /USD 18|USD 9|Paid item value after recorded refunds|purchase events need reconciliation/);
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
  assert.match(schedules, /for="schedule-first"/); assert.match(schedules, /No report schedules yet/); assert.match(schedules, /Shopify authentication and app permissions are required/); assert.match(schedules, /choose Export CSV or Export Excel/);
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

test("customer value screen distinguishes lifetime history, per-page export and unknown values", async () => {
  const data = { ...summarizeCustomerValue([], [], []), incomplete: false, after: "", hasNext: false };
  const html = await renderRoute("app.customer-value", data);
  assert.match(html, /class="analytics-dashboard"/); assert.match(html, /class="luxury-table"/); assert.match(html, /Export this page CSV/); assert.match(html, /not predicted future customer value/); assert.match(html, /No signed-in wishlist customers/);
  const unavailable = await renderRoute("app.customer-value", { ...data, incomplete: true });
  assert.match(unavailable, /Export is disabled/); assert.doesNotMatch(unavailable, /Export this page CSV/);
});

test("optional recovery providers expose labelled empty secret inputs and cross-store campaigns reuse dashboard UI", async () => {
  for (const provider of ["mailchimp", "omnisend"]) {
    const html = await renderRoute("app.recovery", { provider, enabled: false, jobs: [], mailchimpAudienceId: "abc123" });
    assert.match(html, new RegExp(`id="${provider}-key"`)); assert.match(html, /type="password"/); assert.match(html, /No customer is automatically subscribed/);
  }
  const html = await renderRoute("app.organization", { stores: [], writable: ["a.myshopify.com"], operationId: "fixture" });
  assert.match(html, /Create registered links/); assert.match(html, /for="workspace-campaign-name"/); assert.match(html, /for="workspace-campaign-provider"/);
});

test("recovery offers remain opt-in with labelled limits and a separate permission request", async () => {
  const html = await renderRoute("app.offers", { enabled: false, percent: 10, hours: 24, cap: 10, access: false, grants: 0 });
  assert.match(html, /Grant discount access/); assert.match(html, /name="enabled"/); assert.doesNotMatch(html, /name="enabled"[^>]*checked/);
  for (const id of ["recoveryOfferPercent", "recoveryOfferLifetimeHours", "recoveryOfferDailyCap"]) assert.ok(html.includes(`for="${id}"`));
  assert.match(html, /ordinary reminder continues without an offer/); assert.match(html, /already created codes remain valid until expiry/);
});

test("SMS recovery uses existing dashboard styles, labelled blank credentials and explicit channel limits", async () => {
  const html = await renderRoute("app.recovery", { provider: "twilio", enabled: false, jobs: [], smsConnected: true, smsVaultReady: true });
  for (const id of ["twilio-account", "twilio-token", "twilio-from"]) assert.ok(html.includes(`for="${id}"`));
  assert.match(html, /class="settings-dashboard-container"/); assert.match(html, /SMS replaces the email recovery sequence/); assert.match(html, /not automatically retried/);
  assert.doesNotMatch(html, /value="AC[a-f0-9]{32}"/);
});

test("browser recovery explains explicit opt-in, consent expiry and unsupported live checks", async () => {
  const html = await renderRoute("app.recovery", { provider: "push", enabled: false, jobs: [], pushReady: false });
  assert.match(html, /class="settings-dashboard-container"/); assert.match(html, /three browsers/); assert.match(html, /90 days/); assert.match(html, /service worker registration must be verified/);
});

test("ecosystem connections preserve dashboard style and explain trusted customer identity", async () => {
  const html = await renderRoute("app.connections", { shop: "a.myshopify.com", headlessEnabled: false });
  assert.match(html, /class="settings-dashboard-container"/); assert.match(html, /verified Shopify customer-account session/); assert.doesNotMatch(html, /POS|pos-users/);
});

test("advertising UI distinguishes membership acceptance and hides credential forms from analysts", async () => {
  const html = await renderRoute("app.advertising", { connections: [], canConnect: false, canManage: false, vaultReady: false });
  assert.match(html, /class="settings-dashboard-container"/); assert.match(html, /Email permission alone is insufficient/); assert.match(html, /No ads are created/); assert.doesNotMatch(html, /name="token"/);
});

test("brand and agency screens reuse settings styles and distinguish domain proof and fee records", async () => {
  const brand = await renderRoute("app.branding", { portal: null, target: null });
  assert.match(brand, /class="settings-dashboard-container"/); assert.match(brand, /hosting operator must configure routing and HTTPS/); assert.match(brand, /for="brand-domain"/);
  const agency = await renderRoute("app.agency", { rows: [], writable: ["fixture.myshopify.com"], canBill: false });
  assert.match(agency, /class="settings-dashboard-container"/); assert.match(agency, /do not grant store access/); assert.doesNotMatch(agency, /name="fee"/);
});

test("creator screens explain external payment bookkeeping and hide financial mutations from analysts", async () => {
  const html = await renderRoute("app.creators", { creators: [], lists: [], canManage: false, canPay: false, operationId: "fixture" });
  assert.match(html, /does not transfer funds/); assert.match(html, /No creator programs approved/); assert.doesNotMatch(html, /Approve collection/); assert.doesNotMatch(html, /Record external payment/);
  const manager = await renderRoute("app.creators", { creators: [], lists: [], canManage: true, canPay: true, operationId: "fixture" });
  assert.match(manager, /for="creator-name"/); assert.match(manager, /for="creator-list"/); assert.match(manager, /for="creator-rate"/);
});
