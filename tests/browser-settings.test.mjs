import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import ts from "typescript";
import { browserSettings } from "../app/utils/browser-settings.server.js";
import { load, root } from "./helpers/modules.mjs";

const settings = { shop: "a.myshopify.com", klaviyoPublicId: "fixture-public", emailLogoUrl: "https://example.test/logo.png", headerNav1Label: "Test nav", priceDropAlerts: true,
  klaviyoPrivateKey: "fixture-private-key", brevoApiKey: "fixture-brevo-key", mailchimpApiKey: "fixture-mailchimp-key", omnisendApiKey: "fixture-omnisend-key", twilioTokenEncrypted: "fixture-encrypted-token", twilioFrom: "+15005550006", twilioAccountSid: "fixture-account", futurePrivateValue: "fixture-future-secret" };
test("positive settings projection hides all current and future secret fields", () => {
  const result = browserSettings(settings);
  assert.equal(result.klaviyoConnected, true); assert.equal(result.emailLogoUrl, settings.emailLogoUrl); assert.equal(result.headerNav1Label, settings.headerNav1Label);
  for (const key of ["klaviyoPrivateKey", "brevoApiKey", "mailchimpApiKey", "omnisendApiKey", "twilioTokenEncrypted", "twilioFrom", "twilioAccountSid", "futurePrivateValue"]) assert.ok(!JSON.stringify(result).includes(settings[key]));
});
for (const route of ["app.settings", "app.template_customize"]) test(`${route} loader/action cannot serialize private provider fields`, async () => {
  const writes = [];
  const api = await load(`app/routes/${route}.jsx`, {
    react: { useState() {}, useEffect() {}, useCallback() {}, createElement() {} }, "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: Symbol.for("react.fragment") }, "react-router": { Form() {}, Link() {}, useActionData() {}, useLoaderData() {}, useNavigation() {}, useSubmit() {} }, "@shopify/app-bridge-react": { useAppBridge() {} }, "../styles/settings.css?url": { default: "settings.css" },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: settings.shop } }) } },
    [path.join(root, "app/db.server.js")]: { default: { settings: { findUnique: async () => settings, upsert: async query => { writes.push(query); return settings; } }, plan: { findUnique: async () => null } } },
    [path.join(root, "app/utils/planLimit.server.js")]: { requireIntegrationAccess: async () => {}, checkPlanLimit() {}, hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/marketing-emails.server.js")]: { ensureAutomations: async () => [], sendingStatus: () => ({ shared: true, ready: true }) },
  }, {}, { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } }).outputText : source });
  const result = await api.loader({ request: new Request("https://app.test") });
  assert.ok(!JSON.stringify(result).includes(settings.klaviyoPrivateKey)); assert.ok(!JSON.stringify(result).includes(settings.twilioTokenEncrypted)); assert.ok(!JSON.stringify(result).includes(settings.mailchimpApiKey));
  if (route === "app.settings") {
    const run = fields => api.action({ request: new Request("https://app.test/app/settings", { method: "POST", body: new URLSearchParams(fields) }) });
    const saved = await run({ klaviyoPrivateKey: "" }); assert.equal(saved.success, true); assert.equal(Object.hasOwn(writes.at(-1).update, "klaviyoPrivateKey"), false);
    assert.ok(!JSON.stringify(saved).includes(settings.klaviyoPrivateKey));
    await run({ klaviyoPrivateKey: "fixture-new-key" }); assert.equal(writes.at(-1).update.klaviyoPrivateKey, "fixture-new-key");
    await run({ clearKlaviyoKey: "on" }); assert.equal(writes.at(-1).update.klaviyoPrivateKey, null);
    assert.ok((await run({ klaviyoPrivateKey: "fixture-new-key", clearKlaviyoKey: "on" })).error);
  }
});
