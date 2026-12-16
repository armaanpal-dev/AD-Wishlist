import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { roadmapShops, roadmapEnabledForShop } from "../app/utils/launch-mode.js";
import { load, root } from "./helpers/modules.mjs";

test("roadmap rollout defaults off and accepts only exact configured permanent Shopify domains", () => {
  assert.equal(roadmapEnabledForShop("a.myshopify.com"), false);
  const environment = { APP_ROADMAP_SHOPS: " A.myshopify.com, b.myshopify.com,a.myshopify.com,*,https://other.myshopify.com,a.myshopify.com.evil.test" };
  assert.deepEqual(roadmapShops(environment), ["a.myshopify.com", "b.myshopify.com"]);
  assert.equal(roadmapEnabledForShop("a.myshopify.com", environment), true);
  assert.equal(roadmapEnabledForShop("aa.myshopify.com", environment), false);
  assert.equal(roadmapEnabledForShop(undefined, environment), false);
});

test("storefront rollout uses the authenticated store instead of a spoofed query parameter", async () => {
  const allowed = [];
  const api = await load("app/utils/storefront.server.js", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { public: { appProxy: async () => ({ session: { shop: "actual.myshopify.com" }, admin: {} }) } } },
    [path.join(root, "app/utils/rollout.server.js")]: { roadmapForShop: shop => allowed.includes(shop) },
  });
  const request = new Request("https://app.test/api/lists?shop=allowed.myshopify.com&logged_in_customer_id=42");
  allowed.push("allowed.myshopify.com"); await assert.rejects(api.authenticateStorefront(request), error => error.status === 404);
  allowed.push("actual.myshopify.com"); const context = await api.authenticateStorefront(request);
  assert.equal(context.shop, "actual.myshopify.com"); assert.equal(context.customerId, "42");
});

test("the storefront loyalty panel is open to every installed store, like the wishlist itself", async () => {
  const api = await load("app/utils/storefront.server.js", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { public: { appProxy: async () => ({ session: { shop: "any.myshopify.com" }, admin: {} }) } } },
    [path.join(root, "app/utils/rollout.server.js")]: { roadmapForShop: () => false },
  });
  const context = await api.authenticateStorefront(new Request("https://app.test/api/loyalty?logged_in_customer_id=42"));
  assert.equal(context.shop, "any.myshopify.com"); assert.equal(context.customerId, "42");
  assert.equal((await api.authenticateStorefront(new Request("https://app.test/api/email-updates?logged_in_customer_id=42"))).customerId, "42", "so is the email sign-up box");
  await assert.rejects(api.authenticateStorefront(new Request("https://app.test/api/lists")), error => error.status === 404, "roadmap paths stay closed");
});
