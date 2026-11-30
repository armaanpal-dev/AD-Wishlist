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
for (const [name, result, expected] of [
  ["active subscription", { data: { currentAppInstallation: { activeSubscriptions: [{ id: "new", name: "Pro Monthly", currentPeriodEnd: "2026-11-20T00:00:00Z" }] } } }, "upsert"],
  ["cancelled subscription", { data: { currentAppInstallation: { activeSubscriptions: [] } } }, "updateMany"],
  ["GraphQL failure", { errors: [{ message: "Throttled" }] }, "retry"],
  ["missing installation", { data: {} }, "retry"],
]) {
  test(`subscription webhook ${name}`, async () => {
    const calls = [];
    const api = await load("app/routes/webhooks.app.subscriptions_update.jsx", {
      [shopifyPath]: { authenticate: { webhook: async () => ({ shop: "a.myshopify.com", admin: { graphql: async () => ({ json: async () => result }) } }) } },
      [dbPath]: { default: { plan: { upsert: async input => calls.push(["upsert", input]), updateMany: async input => calls.push(["updateMany", input]) } } },
    });
    if (expected === "retry") {
      await assert.rejects(api.action({ request }), error => error.status === 503);
      assert.equal(calls.length, 0);
    } else {
      assert.equal((await api.action({ request })).status, 200);
      assert.equal(calls[0][0], expected);
      assert.equal(calls[0][1].where.shop, "a.myshopify.com");
      if (expected === "upsert") {
        assert.equal(calls[0][1].update.subscriptionId, "new");
        assert.equal(calls[0][1].update.currentPeriodEnd.toISOString(), "2026-11-20T00:00:00.000Z");
      } else {
        assert.equal(calls[0][1].data.subscriptionId, null);
        assert.equal(calls[0][1].data.planName, "Free");
        assert.ok(calls[0][1].where.planName.notIn.includes("Custom Free"));
      }
    }
  });
}
test("subscription webhook after uninstall skips database writes", async () => {
  const api = await load("app/routes/webhooks.app.subscriptions_update.jsx", { [shopifyPath]: { authenticate: { webhook: async () => ({ shop: "a.myshopify.com" }) } }, [dbPath]: { default: {} } });
  assert.equal((await api.action({ request })).status, 200);
});
for (const mode of ["GET", "absent", "success", "cancel failure", "check failure"]) {
  test(`billing cancellation ${mode}`, async () => {
    const calls = [];
    const billing = {
      check: async () => { if (mode === "check failure") throw new Error("check failed"); return { appSubscriptions: mode === "absent" ? [] : [{ id: "sub-1" }] }; },
      cancel: async input => { calls.push(["cancel", input]); if (mode === "cancel failure") throw new Error("cancel failed"); },
    };
    const api = await load("app/routes/app.cancel.jsx", {
      [shopifyPath]: { authenticate: { admin: async () => ({ session: { shop: "a.myshopify.com" }, billing }) } },
      [dbPath]: { default: { plan: { upsert: async input => calls.push(["plan", input]) } } },
      [path.join(root, "app/utils/billing.server.js")]: { isTestBilling: () => false },
      "react-router": { redirect: location => ({ location }) },
    });
    if (mode === "GET") {
      assert.equal((await api.loader({ request })).status, 405);
      assert.equal(calls.length, 0);
    } else if (mode.endsWith("failure")) {
      await assert.rejects(api.action({ request }));
      assert.equal(calls.filter(([type]) => type === "plan").length, 0);
    } else {
      assert.equal((await api.action({ request })).location, "/app");
      if (mode === "success") {
        assert.equal(calls[0][1].subscriptionId, "sub-1");
        assert.equal(calls[0][1].isTest, false);
        assert.equal(calls[1][1].update.currentPeriodEnd, null);
      } else assert.equal(calls.length, 0);
    }
  });
}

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
