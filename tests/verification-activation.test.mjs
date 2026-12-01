import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { checkVerificationActivation, verificationShop } from "../scripts/check-verification-activation.mjs";

function fixture() {
  const state = { settings: { recoveryEnabled: false, guestRecoveryEnabled: false }, policy: null, reports: 0, audiences: 0, stops: 0, campaigns: 0, migrations: [{ migration_name: "one", finished_at: new Date(), rolled_back_at: null }] };
  const scope = query => assert.equal(query.where.shop, verificationShop);
  const count = key => ({ count: async query => { scope(query); return state[key]; } });
  const client = {
    $queryRaw: async () => state.migrations,
    session: { findFirst: async query => { scope(query); return { id: "offline_synthetic", scope: "read_orders" }; } },
    settings: { findUnique: async query => { scope(query); return state.settings; } },
    dataPolicy: { findUnique: async query => { scope(query); return state.policy; } },
    reportSchedule: count("reports"), metaCampaignStop: count("stops"), adCampaignDraft: count("campaigns"),
    adConnection: { ...count("audiences"), findMany: async query => { scope(query); return []; } },
  };
  return { state, client };
}

test("verification activation requires applied migrations and rejects every enabled automation before changing runtime", async () => {
  const f = fixture(); assert.equal((await checkVerificationActivation(f.client, ["one"], {})).safeForVerification, true);
  for (const mode of ["recovery", "guest", "policy", "reports", "audiences", "stops", "campaigns", "migrations"]) {
    const f = fixture();
    if (mode === "recovery") f.state.settings.recoveryEnabled = true;
    else if (mode === "guest") f.state.settings.guestRecoveryEnabled = true;
    else if (mode === "policy") f.state.policy = { enabled: true };
    else if (mode === "migrations") f.state.migrations = [];
    else f.state[mode] = 1;
    await assert.rejects(checkVerificationActivation(f.client, ["one"], {}));
  }
});

function rewrite(source) {
  const code = "import importlib.util,json,sys;spec=importlib.util.spec_from_file_location('rollout',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);print(json.dumps(m.updated_environment(sys.stdin.read())))";
  return JSON.parse(execFileSync(process.platform === "win32" ? "python" : "python3", ["-B", "-c", code, path.resolve("scripts/verification-rollout-env.py")], { input: source, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }));
}

test("rollout environment editing preserves unrelated fields and stores, is idempotent, and refuses broader worker activation", () => {
  const original = "# synthetic environment\nUNRELATED=synthetic=value\nAPP_ROADMAP_SHOPS=other.myshopify.com\nAPP_JOBS_DISABLED=false\n";
  const result = rewrite(original);
  assert.match(result, /UNRELATED=synthetic=value/);
  assert.match(result, /APP_ROADMAP_SHOPS=other.myshopify.com,collection-filter-pro.myshopify.com/);
  assert.equal(rewrite(result), result);
  assert.match(rewrite("APP_JOBS_DISABLED=true\n"), /APP_JOBS_DISABLED=false/);
  for (const source of ["APP_JOBS_DISABLED=true\nAPP_ROADMAP_SHOPS=other.myshopify.com\n", "APP_ROADMAP_SHOPS=*\n", "APP_ROADMAP_SHOPS=one.myshopify.com\nAPP_ROADMAP_SHOPS=two.myshopify.com\n", "APP_JOBS_DISABLED=maybe\n"]) assert.throws(() => rewrite(source));
});
