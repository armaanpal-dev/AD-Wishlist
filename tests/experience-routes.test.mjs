import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";
const dbPath = path.join(root, "app/db.server.js");
const shopifyPath = path.join(root, "app/shopify.server.js");

test("Shopify recovery can be enabled without external credentials and does not erase optional provider settings", async () => {
  let saved;
  const api = await load("app/routes/app.recovery.jsx", {
    "react-router": { Form() {}, useActionData() {}, useLoaderData() {}, useNavigation() {} },
    react: { useState() {} },
    "../styles/settings.css?url": { default: "settings.css" },
    [shopifyPath]: { authenticate: { admin: async () => ({ session: { shop: "a.myshopify.com" } }) } },
    [dbPath]: { default: { settings: { findUnique: async () => ({}), upsert: async query => { saved = query; } } } },
    [path.join(root, "app/utils/planLimit.server.js")]: { requireIntegrationAccess: async () => {} },
    [path.join(root, "app/utils/recovery.server.js")]: { runRecovery() {} },
    [path.join(root, "app/utils/product-alerts.server.js")]: { runProductAlerts() {} },
  }, {}, { transform: source => source.slice(0, source.indexOf("export default function")) });
  const result = await api.action({ request: new Request("https://app.test", { method: "POST", body: new URLSearchParams({ intent: "save", enabled: "on", provider: "shopify" }) }) });
  assert.equal(result.success, true); assert.equal(saved.where.shop, "a.myshopify.com"); assert.equal(saved.update.shopifyFlowEnabled, true); assert.equal(saved.update.recoveryProvider, "shopify"); assert.equal(saved.update.emailSender, undefined); assert.equal(saved.update.brevoApiKey, undefined);
});

test("experience saves are isolated to the authenticated merchant and preserve unrelated settings", async () => {
  let query;
  const api = await load("app/routes/app.experience.jsx", {
    "react-router": { Form() {}, useActionData() {}, useLoaderData() {}, useNavigation() {} },
    "../styles/settings.css?url": { default: "settings.css" },
    [shopifyPath]: { authenticate: { admin: async () => ({ session: { shop: "a.myshopify.com" } }) } },
    [dbPath]: { default: { customization: { upsert: async input => { query = input; } } } },
  }, {}, { transform: source => source.slice(0, source.indexOf("export default function")) });
  const request = fields => new Request("https://app.test?shop=other.myshopify.com", { method: "POST", body: new URLSearchParams(fields) });
  assert.equal((await api.action({ request: request({ floatingLauncher: "on", wishlistDrawer: "on", customCss: ".wishlist__title { color: purple; }" }) })).success, true);
  assert.equal(query.where.shop, "a.myshopify.com"); assert.equal(query.update.floatingLauncher, true); assert.equal(query.update.stickyMobile, false); assert.equal(query.update.cardIconColor, undefined);
  query = null;
  assert.match((await api.action({ request: request({ customCss: "x".repeat(20001) }) })).error, /20,000/); assert.equal(query, null);
});

for (const mode of ["valid", "bad ID", "mismatched product", "wrong method", "wrong content type"]) test(`product view route ${mode}`, async () => {
  const writes = [];
  const api = await load("app/routes/api.activity.jsx", {
    "react-router": { data: (data, options) => ({ data, ...options }) },
    [dbPath]: { default: { analytics: { create: async query => writes.push(query.data) } } },
    [path.join(root, "app/utils/storefront.server.js")]: { privateHeaders: { "Cache-Control": "private, no-store" }, authenticateStorefront: async () => ({ shop: "a.myshopify.com", admin: { graphql: async () => ({ json: async () => ({ data: { productVariant: { product: { id: mode === "mismatched product" ? "gid://shopify/Product/99" : "gid://shopify/Product/11" } } } }) }) } }) },
  });
  const response = await api.action({ request: new Request("https://app.test", { method: mode === "wrong method" ? "PUT" : "POST", headers: { "Content-Type": mode === "wrong content type" ? "text/plain" : "application/json" }, body: JSON.stringify({ productId: mode === "bad ID" ? "x" : "11", variantId: "22", shop: "other.myshopify.com" }) }) });
  if (mode === "valid") { assert.equal(response.data.success, true); assert.equal(writes[0].shop, "a.myshopify.com"); assert.equal(writes[0].eventType, "VIEW"); }
  else { assert.equal(response.status, { "bad ID": 400, "mismatched product": 404, "wrong method": 405, "wrong content type": 415 }[mode]); assert.equal(writes.length, 0); }
});
