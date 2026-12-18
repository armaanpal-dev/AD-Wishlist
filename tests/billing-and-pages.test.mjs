import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";

const dbPath = path.join(root, "app/db.server.js");
const shopifyPath = path.join(root, "app/shopify.server.js");
const storefrontPath = path.join(root, "app/utils/storefront.server.js");
const request = new Request("https://app.test", { method: "POST" });
test("login HEAD health probes do not enter Shopify form handling", async () => {
  let calls = 0;
  const api = await load("app/routes/auth.login/route.jsx", {
    [shopifyPath]: { login: async () => { calls++; return { shop: "missing" }; } },
    "./error.server": { loginErrorMessage: errors => errors },
    "@shopify/shopify-app-react-router/react": { AppProvider() {} },
    react: { useState() {} },
    "react-router": { Form() {}, useActionData() {}, useLoaderData() {} },
  }, {}, { transform: source => source.slice(0, source.indexOf("export default function")) });
  assert.deepEqual(Object.keys((await api.loader({ request: new Request("https://app.test/auth/login", { method: "HEAD" }) })).errors), []);
  assert.equal(calls, 0);
  assert.equal((await api.loader({ request: new Request("https://app.test/auth/login") })).errors.shop, "missing");
  assert.equal(calls, 1);
});
const pricingPath = path.join(root, "app/utils/app-pricing.server.js");
for (const [name, fails] of [["re-reads the plan from Shopify", false], ["asks Shopify to retry when the plan cannot be verified", true]]) {
  test(`subscription webhook ${name}`, async () => {
    const calls = [];
    const admin = { graphql() {} };
    const api = await load("app/routes/webhooks.app.subscriptions_update.jsx", {
      [shopifyPath]: { authenticate: { webhook: async () => ({ shop: "a.myshopify.com", admin }) } },
      [pricingPath]: { syncShopPlan: async input => { calls.push(input); if (fails) throw new Error("Throttled"); return { planName: "Pro Monthly" }; } },
    });
    if (fails) await assert.rejects(api.action({ request }), error => error.status === 503);
    else assert.equal((await api.action({ request })).status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].shop, "a.myshopify.com");
    assert.equal(calls[0].admin, admin);
  });
}
test("subscription webhook after uninstall skips the plan check", async () => {
  const api = await load("app/routes/webhooks.app.subscriptions_update.jsx", {
    [shopifyPath]: { authenticate: { webhook: async () => ({ shop: "a.myshopify.com" }) } },
    [pricingPath]: { syncShopPlan: async () => assert.fail("Unexpected plan check") },
  });
  assert.equal((await api.action({ request })).status, 200);
});

function pricingPage({ sync = async () => {}, planUrl = () => "https://admin.shopify.com/store/a/charges/ad-wishlist/pricing_plans", saved = null, calls = [] } = {}) {
  return load("app/routes/app.pricing.jsx", {
    [shopifyPath]: { authenticate: { admin: async () => ({ admin: {}, session: { shop: "a.myshopify.com" } }) } },
    [pricingPath]: { syncShopPlan: sync, planSelectionPageUrl: planUrl, partnerApiSettings() {} },
    [path.join(root, "app/utils/planLimit.server.js")]: { checkPlanLimit: async () => ({ isVip: false, planName: saved?.planName || "Free" }) },
    [dbPath]: { default: { plan: { findUnique: async () => saved, createMany: async input => { calls.push(input); saved = { ...input.data[0] }; return { count: 1 }; } } } },
    "react-router": { useLoaderData() {} },
    react: { useState() {}, useEffect() {} },
  }, {}, { transform: (source, filename) => !filename.endsWith("app.pricing.jsx") ? source
    : source.slice(0, source.indexOf("// ─── Component")).replace(/import styles from [^\n]*\n/, "const styles = \"\";\n") });
}
test("pricing loader provides a direct Shopify plan URL for top-level navigation", async () => {
  const inputs = [];
  const api = await pricingPage({ planUrl: async input => { inputs.push(input); return "https://admin.shopify.com/store/a/charges/ad-wishlist/pricing_plans"; } });
  const result = await api.loader({ request: new Request("https://app.test/app") });
  assert.equal(inputs[0].shop, "a.myshopify.com");
  assert.ok(inputs[0].admin);
  assert.equal(result.planPageUrl, "https://admin.shopify.com/store/a/charges/ad-wishlist/pricing_plans");
});
test("pricing loader keeps the app available when Shopify cannot resolve the plan URL", async () => {
  const api = await pricingPage({ planUrl: async () => { throw new Error("Unable to read the app installation from Shopify"); } });
  const result = await api.loader({ request: new Request("https://app.test/app") });
  assert.equal(result.planPageUrl, null);
});
test("pricing page keeps the saved plan when Shopify's answer is unknown", async () => {
  const calls = [];
  const api = await pricingPage({ sync: async () => { throw new Error("Throttled"); }, saved: { planName: "Pro Monthly", status: "ACTIVE" }, calls });
  const result = await api.loader({ request: new Request("https://app.test/app") });
  assert.equal(result.currentPlan, "Pro Monthly");
  assert.equal(calls.length, 0);
});
test("pricing page starts a new store on Free", async () => {
  const calls = [];
  const api = await pricingPage({ calls });
  const result = await api.loader({ request: new Request("https://app.test/app") });
  assert.equal(result.currentPlan, "Free");
  assert.equal(calls[0].data[0].planName, "Free");
  assert.equal(calls[0].skipDuplicates, true);
});

for (const mode of ["existing local", "recover remote", "create", "verify error", "search error", "mutation error", "mutation missing"]) {
  test(`wishlist page provisioning ${mode}`, async () => {
    const calls = [];
    const remote = { id: "page-a", title: "My Wishlist", handle: "wishlist" };
    const local = mode.startsWith("existing") || mode === "verify error" ? { ...remote, pageId: "page-a" } : null;
    const admin = { graphql: async (query, options) => {
      calls.push(["graphql", query, options]);
      if (query.includes("PageShow")) return { json: async () => mode === "verify error" ? { errors: [{}] } : { data: { page: remote } } };
      if (query.includes("pages(first")) return { json: async () => mode === "search error" ? { errors: [{}] } : { data: { pages: { nodes: mode === "recover remote" ? [remote] : [] } } } };
      return { json: async () => ({ data: { pageCreate: { page: mode === "mutation missing" ? null : remote, userErrors: mode === "mutation error" ? [{ message: "Denied" }] : [] } } }) };
    } };
    const api = await load("app/routes/api.handle.wishlist.page.jsx", {
      [storefrontPath]: { authenticateStorefront: async () => ({ shop: "a.myshopify.com", admin }), privateHeaders: { "Cache-Control": "private, no-store" } },
      [dbPath]: { default: { wishlistPage: { findUnique: async input => { assert.equal(input.where.shop_pageHandle.shop, "a.myshopify.com"); return local; }, upsert: async input => { calls.push(["upsert", input]); return input.create; } } } },
      "react-router": { data: (data, options = {}) => ({ data, ...options }) },
    });
    const result = await api.action({ request: new Request("https://app.test?handle=attacker-page", { method: "POST" }) });
    if (mode.includes("error") || mode === "mutation missing") {
      assert.equal(result.status, 502);
      assert.equal(calls.filter(([name]) => name === "upsert").length, 0);
    } else {
      assert.equal(result.data.success, true);
      const upsert = calls.find(([name]) => name === "upsert");
      if (upsert) assert.equal(upsert[1].where.shop_pageHandle.pageHandle, "wishlist");
      const mutations = calls.filter(([name, query]) => name === "graphql" && query.includes("mutation"));
      assert.equal(mutations.length, mode === "create" ? 1 : 0);
      if (mutations.length) assert.equal(mutations[0][2].variables.page.handle, "wishlist");
    }
  });
}
