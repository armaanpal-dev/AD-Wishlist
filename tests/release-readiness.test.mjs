import test from "node:test";
import assert from "node:assert/strict";
import { releaseReadiness } from "../scripts/check-release-readiness.mjs";

const shop = "fixture.myshopify.com", now = new Date("2026-12-01T12:00:00Z");
const configured = { SHOPIFY_PARTNER_ID: "123", SHOPIFY_PARTNER_APP_ID: "456", SHOPIFY_PARTNER_API_ACCESS_TOKEN: "fixture-only", RECOVERY_CREDENTIAL_KEY: "A".repeat(43) + "=" };
function fixture() {
  const state = { queries: [], migrations: [{ migration_name: "one", finished_at: now, rolled_back_at: null }], session: { id: "offline_fixture", scope: "read_products,read_orders" }, settings: { recoveryEnabled: false, recoveryProvider: "shopify" }, connections: [] };
  const scoped = (query, result) => { assert.equal(query.where.shop, shop); state.queries.push(query); return result; };
  const client = {
    $queryRaw: async () => state.migrations,
    session: { findFirst: async query => scoped(query, state.session) },
    settings: { findUnique: async query => scoped(query, state.settings) },
    adConnection: { findMany: async query => scoped(query, state.connections) },
  };
  const inspect = (overrides = {}) => releaseReadiness({ client, shop, migrations: ["one"], environment: { ...configured, APP_ROADMAP_SHOPS: shop }, includeRoadmap: true, now, ...overrides });
  return { client, state, inspect };
}

test("release inspection reads exact-store prerequisites without claiming live journeys or selecting secrets", async () => {
  const f = fixture();
  f.state.connections = [{ provider: "meta", authMode: "meta_oauth", enabled: false, tokenExpiresAt: new Date("2026-11-01T00:00:00Z") }];
  const result = await f.inspect();
  assert.equal(result.configurationReady, true); assert.equal(result.liveVerified, false);
  assert.equal(result.checks.find(row => row.name === "meta_connection").detail.accessExpiryPassed, true);
  assert.equal(result.checks.find(row => row.name === "installed_journeys").state, "unknown");
  const selected = f.state.queries.flatMap(query => Object.keys(query.select));
  assert.ok(!selected.some(key => /token|email|key|secret|customer/i.test(key) && key !== "tokenExpiresAt"));
  assert.equal(f.state.queries[0].where.isOnline, false);
});

test("missing, failed and rolled-back migrations block prerequisite success and skip dependent tables", async () => {
  for (const rows of [[], [{ migration_name: "one", finished_at: null, rolled_back_at: null }], [{ migration_name: "one", finished_at: now, rolled_back_at: now }], [{ migration_name: "one", finished_at: now }, { migration_name: "two", finished_at: null }]]) {
    const f = fixture(); f.state.migrations = rows;
    const result = await f.inspect(); assert.equal(result.configurationReady, false); assert.equal(result.checks.find(row => row.name === "database_migrations").state, "blocked"); assert.equal(f.state.queries.length, 0);
  }
});

test("database failures are unknown and never expose raw errors or connection strings", async () => {
  const f = fixture(); f.client.$queryRaw = async () => { throw new Error("synthetic-private-error"); };
  const result = await f.inspect(); assert.equal(result.configurationReady, false); assert.equal(result.checks.find(row => row.name === "database_migrations").state, "unknown"); assert.doesNotMatch(JSON.stringify(result), /synthetic-private-error/); assert.equal(f.state.queries.length, 0);
});

test("missing installation, stored expiry, scope, disabled worker and exact rollout remain separate blockers", async () => {
  for (const mode of ["missing", "expired", "scope", "worker", "rollout"]) {
    const f = fixture();
    if (mode === "missing") f.state.session = null;
    if (mode === "expired") f.state.session.expires = new Date("2026-11-01T00:00:00Z");
    if (mode === "scope") f.state.session.scope = "read_products";
    const environment = { ...configured, APP_ROADMAP_SHOPS: mode === "rollout" ? "other.myshopify.com" : shop, APP_JOBS_DISABLED: mode === "worker" ? "true" : "false" };
    const report = await f.inspect({ environment }); assert.equal(report.configurationReady, false, mode); assert.equal(report.liveVerified, false);
  }
  const f = fixture(); await assert.rejects(f.inspect({ shop: "https://fixture.myshopify.com" })); assert.equal(f.state.queries.length, 0);
});
