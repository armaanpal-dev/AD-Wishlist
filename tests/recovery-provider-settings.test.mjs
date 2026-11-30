import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import ts from "typescript";
import { load, root } from "./helpers/modules.mjs";
for (const provider of ["mailchimp", "omnisend"]) test(`${provider} settings are shop scoped, secrets stay private and clearing requires disabled recovery`, async () => {
  const settings = { mailchimpApiKey: "a".repeat(32) + "-us1", mailchimpAudienceId: "abc123", omnisendApiKey: "fixture_key_123456" };
  const writes = [];
  const api = await load("app/routes/app.recovery.jsx", {
    react: { useState() {} }, "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: Symbol.for("react.fragment") }, "react-router": { Form() {}, useActionData() {}, useLoaderData() {}, useNavigation() {} }, "../styles/settings.css?url": { default: "settings.css" },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: "a.myshopify.com" } }) } },
    [path.join(root, "app/db.server.js")]: { default: { settings: { findUnique: async query => { assert.equal(query.where.shop, "a.myshopify.com"); return settings; }, upsert: async query => writes.push(query) }, recoveryJob: { groupBy: async () => [] } } },
    [path.join(root, "app/utils/brevo-config.server.js")]: { resolveEmailSettings: saved => saved || {} },
    [path.join(root, "app/utils/planLimit.server.js")]: { requireIntegrationAccess: async () => {} },
    [path.join(root, "app/utils/recovery.server.js")]: { runRecovery() {} },
    [path.join(root, "app/utils/product-alerts.server.js")]: { runProductAlerts() {} },
  }, {}, { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } }).outputText : source });
  const run = fields => api.action({ request: new Request("https://app.test/app/recovery", { method: "POST", body: new URLSearchParams({ intent: "save", provider, mailchimpAudienceId: "abc123", ...fields }) }) });
  assert.equal((await run({ enabled: "on" })).success, true); assert.equal(writes[0].where.shop, "a.myshopify.com"); assert.equal(writes[0].update[provider + "ApiKey"], settings[provider + "ApiKey"]);
  const data = await api.loader({ request: new Request("https://app.test/app/recovery") });
  assert.ok(!JSON.stringify(data).includes(settings.mailchimpApiKey)); assert.ok(!JSON.stringify(data).includes(settings.omnisendApiKey));
  assert.ok((await run({ enabled: "on", clearProviderKey: "on" })).error); assert.equal(writes.length, 1);
  assert.equal((await run({ clearProviderKey: "on" })).success, true); assert.equal(writes.at(-1).update[provider + "ApiKey"], null);
});

test("SMS configuration encrypts credentials, binds account changes and keeps loader responses private", async () => {
  const settings = {}, writes = [], env = { RECOVERY_CREDENTIAL_KEY: Buffer.alloc(32, 7).toString("base64") };
  const api = await load("app/routes/app.recovery.jsx", {
    react: { useState() {} }, "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: Symbol.for("react.fragment") }, "react-router": { Form() {}, useActionData() {}, useLoaderData() {}, useNavigation() {} }, "../styles/settings.css?url": { default: "settings.css" },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: "a.myshopify.com" } }) } },
    [path.join(root, "app/db.server.js")]: { default: { settings: { findUnique: async () => settings, upsert: async query => { assert.equal(query.where.shop, "a.myshopify.com"); writes.push(query); Object.assign(settings, query.update); } }, recoveryJob: { groupBy: async () => [] } } },
    [path.join(root, "app/utils/brevo-config.server.js")]: { resolveEmailSettings: saved => saved || {} },
    [path.join(root, "app/utils/planLimit.server.js")]: { requireIntegrationAccess: async () => {} },
    [path.join(root, "app/utils/recovery.server.js")]: { runRecovery() {} },
    [path.join(root, "app/utils/product-alerts.server.js")]: { runProductAlerts() {} },
  }, { process: { env } }, { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } }).outputText : source });
  const run = fields => api.action({ request: new Request("https://app.test/app/recovery", { method: "POST", body: new URLSearchParams({ intent: "save", provider: "twilio", ...fields }) }) });
  assert.ok((await run({ enabled: "on" })).error);
  assert.equal((await run({ enabled: "on", twilioAccountSid: "AC" + "a".repeat(32), twilioFrom: "+15005550006", twilioToken: "b".repeat(32) })).success, true);
  assert.match(settings.twilioTokenEncrypted, /^v1\./); assert.ok(!JSON.stringify(writes).includes("b".repeat(32)));
  const ciphertext = settings.twilioTokenEncrypted;
  assert.equal((await run({ enabled: "on" })).success, true); assert.equal(settings.twilioTokenEncrypted, ciphertext);
  assert.ok((await run({ enabled: "on", twilioAccountSid: "AC" + "c".repeat(32) })).error);
  assert.ok((await run({ enabled: "on", clearProviderKey: "on" })).error);
  const result = await api.loader({ request: new Request("https://app.test/app/recovery") });
  assert.equal(result.smsConnected, true); assert.ok(!JSON.stringify(result).includes(ciphertext)); assert.ok(!JSON.stringify(result).includes("AC" + "a".repeat(32))); assert.ok(!JSON.stringify(result).includes("+15005550006"));
  delete env.RECOVERY_CREDENTIAL_KEY;
  assert.ok((await run({ enabled: "on" })).error);
  assert.equal((await run({ clearProviderKey: "on" })).success, true);
  assert.equal(settings.twilioTokenEncrypted, null); assert.equal(settings.twilioAccountSid, null);
});
