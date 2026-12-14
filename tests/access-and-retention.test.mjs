import assert from "node:assert/strict";
import test from "node:test";
import { canRole, permissionForPath } from "../app/utils/roles.js";
import { load, root } from "./helpers/modules.mjs";
import path from "node:path";
import { createRequestHandler } from "react-router";

async function accessModule() { return load("app/utils/access.server.js", { [path.join(root, "app/db.server.js")]: { default: {} } }); }
const context = { session: { shop: "a.myshopify.com", isOnline: false, userId: "999" }, sessionToken: { sub: "42" } };

test("role matrix grants explicit privileges and rejects inherited object names", () => {
  assert.equal(canRole("support", "customers.read"), true); assert.equal(canRole("support", "marketing.manage"), false);
  assert.equal(canRole("analyst", "reports.read"), true); assert.equal(canRole("analyst", "team.manage"), false);
  assert.equal(canRole("marketing", "marketing.manage"), true); assert.equal(canRole("marketing", "billing.manage"), false);
  for (const role of ["constructor", "toString", "__proto__", "unassigned"]) assert.equal(canRole(role, "reports.read"), false);
  assert.equal(permissionForPath("/app", "POST"), "billing.manage"); assert.equal(permissionForPath("/app/new-route"), "app.manage");
  assert.equal(permissionForPath("/app/campaigns", "GET"), "reports.read"); assert.equal(permissionForPath("/app/campaigns", "POST"), "marketing.manage"); assert.equal(permissionForPath("/app/collection-reports"), "reports.read");
  assert.equal(permissionForPath("/app/customer-value"), "reports.read");
  assert.equal(permissionForPath("/app/organization", "POST"), "marketing.manage");
  // Customers stay readable for support staff; imports and list changes need marketing access.
  assert.equal(permissionForPath("/app/customers", "GET"), "customers.read"); assert.equal(permissionForPath("/app/customers/download"), "customers.read");
  assert.equal(permissionForPath("/app/customers", "POST"), "marketing.manage");
  for (const path of ["/app/marketing", "/app/email-editor", "/app/customer-lists"]) for (const method of ["GET", "POST"]) assert.equal(permissionForPath(path, method), "marketing.manage", path);
});
test("offline installer IDs never impersonate the current Shopify staff member", async () => {
  const api = await accessModule();
  assert.equal(api.staffIdentity(context), "42");
  assert.equal(api.staffIdentity({ session: context.session }), null);
  assert.equal(api.staffIdentity({ session: { isOnline: true, onlineAccessInfo: { associated_user: { id: 7 } } } }), "7");
});
test("roadmap admin pages reject direct requests while original pages stay available", async () => {
  const api = await accessModule();
  const db = { teamMember: { count: async () => 0 }, auditEntry: { create: async () => {} }, adCampaignDraft: { findFirst: async () => null } };
  // Agency, creator-commission and ad-spend pages stay hidden from App Store reviewers'
  // stores (App Store requirement 1.1.14 and paid-feature review exposure).
  for (const path of ["/app/reports", "/app/recovery", "/app/campaigns", "/app/team", "/app/customer-value", "/app/branding", "/app/agency", "/app/agency/download", "/app/creators", "/app/ad-campaigns", "/app/advertising"]) {
    await assert.rejects(api.authorizeAdminContext(context, new Request(`https://app.test${path}`), db, {}), error => error.status === 404);
  }
  for (const path of ["/app", "/app/pricing", "/app/analytics", "/app/customers", "/app/settings", "/app/customization", "/app/template_customize", "/app/data-requests"]) {
    const allowed = await api.authorizeAdminContext(context, new Request(`https://app.test${path}`), db, {});
    assert.equal(allowed.access.role, "legacy");
  }
});

test("pricing remains readable but plan changes require a billing role in original launch mode", async () => {
  const api = await accessModule();
  for (const role of ["support", "unassigned", "owner"]) {
    const db = { teamMember: { count: async () => 1, findUnique: async () => ({ role }) }, auditEntry: { create: async () => {} } };
    for (const route of ["/app", "/app/pricing"]) assert.equal((await api.authorizeAdminContext(context, new Request(`https://app.test${route}`), db, {})).access.role, role);
    const request = new Request("https://app.test/app/pricing", { method: "POST" });
    if (role === "owner") assert.equal((await api.authorizeAdminContext(context, request, db, {})).access.role, role);
    else await assert.rejects(api.authorizeAdminContext(context, request, db, {}), error => error.status === 403);
  }
});

test("store-specific rollout opens authenticated routes while preserving role restrictions", async () => {
  const api = await accessModule();
  const db = { teamMember: { count: async () => 0 }, auditEntry: { create: async () => {} } };
  const request = new Request("https://app.test/app/reports?shop=spoof.myshopify.com");
  const environment = { APP_ROADMAP_SHOPS: "a.myshopify.com" };
  assert.equal((await api.authorizeAdminContext(context, request, db, environment)).access.role, "legacy");
  await assert.rejects(api.authorizeAdminContext(context, request, db, { APP_ROADMAP_SHOPS: "spoof.myshopify.com" }), error => error.status === 404);
  db.teamMember = { count: async () => 1, findUnique: async () => ({ role: "support" }) };
  await assert.rejects(api.authorizeAdminContext(context, request, db, environment), error => error.status === 403);
});

test("real client data navigation normalizes route URLs and preserves analyst/support permissions", async () => {
  const api = await accessModule();
  for (const role of ["analyst", "support"]) for (const page of ["reports", "customers"]) {
    let loaderPath;
    const client = { teamMember: { count: async () => 1, findUnique: async () => ({ role }) }, auditEntry: { create: async () => {} } };
    const loader = async ({ request }) => {
      loaderPath = new URL(request.url).pathname;
      await api.authorizeAdminContext(context, request, client, { APP_ROADMAP_SHOPS: context.session.shop });
      return { available: true };
    };
    const serve = createRequestHandler({ future: {}, ssr: true, routeDiscovery: { mode: "initial", manifestPath: "/__manifest" }, entry: { module: { default: () => new Response("HTML") } }, routes: {
      root: { id: "root", path: "", module: { default: () => null } },
      app: { id: "app", parentId: "root", path: "app", module: { default: () => null } },
      page: { id: "page", parentId: "app", path: page, module: { loader, default: () => null } },
    } }, "test");
    const response = await serve(new Request(`https://app.test/app/${page}.data?shop=foreign.myshopify.com`));
    assert.equal(loaderPath, `/app/${page}`);
    assert.equal(response.status, (role === "analyst") === (page === "reports") ? 200 : 403, `${role}: ${page}`);
  }
});
for (const path of ["/app/settings", "/APP/SETTINGS", "/%61pp/settings", "/app/%73ettings", "/app//settings"]) test(`role checks cannot be bypassed through path spelling: ${path}`, async () => {
  const api = await accessModule(); const audits = [];
  const db = { teamMember: { count: async () => 1, findUnique: async query => { assert.equal(query.where.shop_staffId.shop, "a.myshopify.com"); return { role: "analyst" }; } }, auditEntry: { create: async query => audits.push(query.data) } };
  await assert.rejects(api.authorizeAdminContext(context, new Request(`https://app.test${path}`), db, {}), error => error.status === 403);
  assert.equal(audits[0].action, "access_denied"); assert.equal(audits[0].actor, "42");
});
test("owner bootstrap is operator-bound and no first visitor is promoted", async () => {
  const api = await accessModule(); let seeded = false;
  const db = { teamMember: { count: async () => 0, upsert: async query => { assert.equal(query.create.staffId, "42"); seeded = true; }, findUnique: async () => ({ role: "owner" }) }, auditEntry: { create: async () => {} } };
  const request = new Request("https://app.test/app/settings");
  const legacy = await api.authorizeAdminContext(context, request, db, {}); assert.equal(legacy.access.role, "legacy"); assert.equal(seeded, false);
  const owner = await api.authorizeAdminContext(context, request, db, { APP_TEAM_OWNER_SHOP: "a.myshopify.com", APP_TEAM_OWNER_STAFF_ID: "42" });
  assert.equal(seeded, true); assert.equal(owner.access.role, "owner");
});
test("audit attempts omit query strings, request bodies and secret credentials", async () => {
  const api = await accessModule(); let row;
  const db = { teamMember: { count: async () => 1, findUnique: async () => ({ role: "admin" }) }, auditEntry: { create: async input => { row = input.data; } } };
  await api.authorizeAdminContext(context, new Request("https://app.test/app/settings?private=test-query-secret", { method: "POST", body: "apiKey=test-body-secret" }), db, {});
  assert.equal(row.action, "admin_request_attempt"); assert.ok(!JSON.stringify(row).includes("test-query-secret")); assert.ok(!JSON.stringify(row).includes("test-body-secret"));
});
test("retention protects quota/purchase events and scopes all deletions to reviewed records and shop", async () => {
  const calls = [];
  const capture = name => async query => { calls.push([name, query]); return { count: 1 }; };
  const tx = { analytics: { findMany: async query => { assert.deepEqual(Array.from(query.where.eventType.in), ["VIEW", "REMOVE", "ADD_TO_CART"]); return [{ id: "old-event" }]; }, deleteMany: capture("activity") }, wishlist: { findMany: async query => { assert.equal(query.where.customerId, null); assert.ok(query.where.items.none.createdAt.gte); return [{ id: "old-guest" }]; }, deleteMany: capture("guest") }, auditEntry: { findMany: async () => [{ id: "old-audit" }], deleteMany: capture("audit"), create: async () => {} } };
  const db = { dataPolicy: { findUnique: async () => ({ enabled: true, activityDays: 90, guestDays: 365, auditDays: 90 }) }, $transaction: fn => fn(tx) };
  const api = await load("app/utils/retention.server.js", { [path.join(root, "app/db.server.js")]: { default: db } });
  const result = await api.applyRetention("a.myshopify.com", db, new Date("2026-10-27"));
  assert.equal(result.activity, 1); for (const [, query] of calls) { assert.equal(query.where.shop, "a.myshopify.com"); assert.equal(query.where.id.in.length, 1); }
  assert.equal(calls[0][1].where.eventType.in.includes("ADD"), false); assert.equal(calls[0][1].where.eventType.in.includes("PURCHASE"), false);
});
test("disabled retention is inert and invalid periods are rejected", async () => {
  const api = await load("app/utils/retention.server.js", { [path.join(root, "app/db.server.js")]: { default: {} } });
  assert.equal((await api.applyRetention("a.myshopify.com", { dataPolicy: { findUnique: async () => null } })).disabled, true);
  for (const days of ["0", "-1", "731", "30.5", "bad"]) assert.throws(() => api.validatePolicy(new URLSearchParams({ activityDays: days, guestDays: "365", auditDays: "365" })), error => error.status === 400);
});
