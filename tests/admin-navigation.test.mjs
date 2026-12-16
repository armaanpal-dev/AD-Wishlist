import test from "node:test";
import assert from "node:assert/strict";
import { adminNavigation, activeAdminGroup, adminGroupHref } from "../app/utils/admin-navigation.js";
import { canRole, permissionForPath } from "../app/utils/roles.js";
import { isOriginalAdminPath } from "../app/utils/launch-mode.js";
import { renderAdmin } from "./helpers/render-admin.mjs";

const full = { hasPlan: true, roadmapFeaturesEnabled: true, hasDataRequests: true, access: { role: "owner", configured: true } };
const pages = groups => groups.flatMap(group => group.pages.map(item => item.href));

test("all existing admin destinations remain reachable through nine categories without duplicate pages", () => {
  const groups = adminNavigation(full), hrefs = pages(groups);
  assert.equal(groups.length, 9); assert.equal(hrefs.length, 32); assert.equal(new Set(hrefs).size, hrefs.length);
  for (const href of ["/app/marketing", "/app/customer-lists", "/app/pricing", "/app/data-requests", "/app/analytics", "/app/reports", "/app/collection-reports", "/app/campaigns", "/app/campaign-profit", "/app/customer-value", "/app/creators", "/app/insights", "/app/forecasts", "/app/segments", "/app/advertising", "/app/ad-campaigns", "/app/organization", "/app/agency", "/app/experience", "/app/recovery", "/app/offers", "/app/report-schedules", "/app/settings", "/app/customers", "/app/customization", "/app/template_customize", "/app/team", "/app/security", "/app/connections", "/app/branding", "/app/audit", "/app/loyalty"]) assert.ok(hrefs.includes(href), href);
});

test("data requests stay out of the menu until a customer asks for their data", () => {
  for (const roadmapFeaturesEnabled of [true, false]) {
    const quiet = adminNavigation({ ...full, roadmapFeaturesEnabled, hasDataRequests: false });
    assert.ok(!pages(quiet).includes("/app/data-requests")); assert.ok(pages(quiet).includes("/app/customers"));
    assert.ok(pages(adminNavigation({ ...full, roadmapFeaturesEnabled })).includes("/app/data-requests"));
  }
  assert.ok(isOriginalAdminPath("/app/data-requests"), "the page itself still opens");
  assert.ok(!pages(adminNavigation({ ...full, access: { role: "marketing", configured: true } })).includes("/app/data-requests"), "a request never widens a staff role");
});

test("category entry points and secondary pages obey each staff role rather than routing to a forbidden first page", () => {
  for (const role of ["owner", "admin", "marketing", "analyst", "support", "unassigned", "constructor"]) {
    const groups = adminNavigation({ ...full, access: { role, configured: true } });
    assert.ok(groups.length <= 9);
    for (const group of groups) {
      assert.ok(group.pages.length);
      const permitted = href => permissionForPath(href) === "pricing.read" || canRole(role, permissionForPath(href));
      assert.ok(permitted(adminGroupHref(group, "/app/unknown")));
      for (const page of group.pages) assert.ok(permitted(page.href), `${role}: ${page.href}`);
    }
  }
  const analyst = adminNavigation({ ...full, access: { role: "analyst", configured: true } });
  assert.equal(analyst.find(group => group.id === "marketing").pages[0].href, "/app/segments");
  assert.ok(!pages(analyst).includes("/app/recovery")); assert.ok(!pages(analyst).includes("/app/report-schedules"));
  assert.deepEqual(pages(adminNavigation({ ...full, access: { role: "unassigned", configured: true } })), ["/app/pricing"]);
});

test("disabled rollout hides every roadmap destination while preserving original pages, billing and team bootstrap visibility", () => {
  const original = adminNavigation({ ...full, roadmapFeaturesEnabled: false });
  assert.ok(pages(original).every(isOriginalAdminPath));
  assert.deepEqual(new Set(pages(original)), new Set(["/app/pricing", "/app/analytics", "/app/customers", "/app/settings", "/app/customization", "/app/template_customize", "/app/data-requests", "/app/marketing", "/app/customer-lists", "/app/loyalty"]));
  assert.equal(original.find(group => group.id === "marketing").pages[0].href, "/app/marketing");
  assert.ok(isOriginalAdminPath("/app/email-editor") && isOriginalAdminPath("/app/customers/download"));
  const noPlan = pages(adminNavigation({ ...full, hasPlan: false }));
  assert.ok(noPlan.includes("/app/pricing")); assert.ok(noPlan.includes("/app/data-requests")); assert.ok(!noPlan.includes("/app/reports")); assert.ok(!noPlan.includes("/app/customization"));
  assert.ok(pages(adminNavigation({ ...full, access: { role: "legacy", configured: false } })).includes("/app/team"));
});

test("direct page URLs resolve their category and keep the active sidebar destination matched to the leaf", () => {
  const groups = adminNavigation(full);
  assert.equal(activeAdminGroup(groups, "/app/forecasts/").id, "overview");
  assert.equal(activeAdminGroup(groups, "/app/campaign-profit").id, "reports");
  assert.equal(activeAdminGroup(groups, "/app/pricing").id, "plans", "plans are their own sidebar destination, not part of Settings");
  assert.equal(activeAdminGroup(groups, "/app/loyalty").id, "loyalty");
  assert.ok(!activeAdminGroup(groups, "/app/settings").pages.some(item => item.href === "/app/pricing"));
  assert.equal(activeAdminGroup(groups, "/app"), null);
  assert.equal(activeAdminGroup(groups, "/app/cancel"), null);
  assert.equal(adminGroupHref(groups[0], "/app/forecasts"), "/app/forecasts");
  assert.equal(adminGroupHref(groups[0], "/app/recovery"), "/app/analytics");
  assert.equal(activeAdminGroup(groups, "/app/unknown"), null);
  assert.equal(activeAdminGroup(groups, "/app/email-editor").id, "marketing", "the email editor highlights Email marketing");
  assert.equal(adminGroupHref(activeAdminGroup(groups, "/app/email-editor"), "/app/email-editor"), "/app/marketing");
});

test("admin layout renders category links and an accessible current-page subnavigation, with Plans and Loyalty in the sidebar", async () => {
  const html = await renderAdmin("app", { ...full, apiKey: "synthetic", pathname: "/app/forecasts" });
  const sidebar = html.match(/<s-app-nav>(.*?)<\/s-app-nav>/s)[1];
  assert.equal((sidebar.match(/<s-link/g) || []).length, 10); assert.match(sidebar, /href="\/app" rel="home"/);
  assert.match(sidebar, /href="\/app\/pricing">Plans</); assert.match(sidebar, /href="\/app\/loyalty">Loyalty</);
  assert.match(sidebar, /href="\/app\/forecasts">Analytics/);
  assert.doesNotMatch(sidebar, />Recovery offers<|>Campaign attribution<|>Audit history</);
  assert.match(html, /aria-label="Analytics pages"/); assert.match(html, /aria-current="page" href="\/app\/forecasts">Sales forecasts/);
  const pricing = await renderAdmin("app", { ...full, apiKey: "synthetic", pathname: "/app/pricing" });
  assert.doesNotMatch(pricing, /aria-label="Settings pages"/);
});
