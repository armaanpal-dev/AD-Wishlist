import assert from "node:assert/strict";
import path from "node:path";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import PropTypes from "prop-types";
import { load, root } from "./helpers/modules.mjs";

async function renderRoute(route, data) {
  const api = await load(`app/routes/${route}.jsx`, {
    react: React,
    "react/jsx-runtime": jsx,
    "prop-types": { default: PropTypes },
    "react-router": {
      useLoaderData: () => data, useActionData: () => null, useNavigation: () => ({ state: "idle" }),
      Form: props => React.createElement("form", props), useSubmit: () => () => {},
      Link: ({ to, children }) => React.createElement("a", { href: to }, children),
    },
    "@shopify/app-bridge-react": { useAppBridge: () => ({ toast: { show() {} } }) },
    [path.join(root, "app/shopify.server.js")]: { authenticate: {} },
    [path.join(root, "app/db.server.js")]: { default: {} },
    [path.join(root, "app/utils/planLimit.server.js")]: { checkPlanLimit() {}, requireIntegrationAccess() {} },
    "../styles/settings.css?url": { default: "settings.css" },
  }, {}, { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText : source });
  return renderToStaticMarkup(React.createElement(api.default));
}

test("customizer renders an accessible reset modal and identified color editors", async () => {
  const schema = await readFile(path.join(root, "prisma/schema.prisma"), "utf8");
  const model = schema.split("model Customization {")[1].split("\n}")[0];
  const customization = Object.fromEntries([...model.matchAll(/^\s+(\w+)\s+\w+\s+@default\(("[^"]*"|\d+|true|false)\)/gm)].map(match => [match[1], JSON.parse(match[2])]));
  const html = await renderRoute("app.customization", { customization, editThemeUrl: "https://admin.shopify.com/test-theme" });
  const modal = html.match(/<s-modal\b[^>]*>/)[0];
  assert.match(modal, /heading="Reset Customizer Style\?"/);
  assert.match(modal, /accessibilityLabel="Reset customization styles to defaults"/);
  for (const tag of html.matchAll(/<input\b[^>]*class="premium-hex-input"[^>]*>/g)) {
    assert.match(tag[0], /id="[^"]+-hex"/);
    assert.match(tag[0], /aria-label="[^"]+ hex value"/);
  }
  assert.ok((html.match(/class="premium-hex-input"/g) || []).length > 5);
  assert.match(html, /id="preview-empty-wishlist"/);
  assert.match(html, /slot="secondary-actions"/);
});

test("integration switches have meaningful accessible names", async () => {
  const html = await renderRoute("app.settings", { isFreePlan: false, currentPlan: "Starter Monthly", limitStatus: null });
  for (const label of ["Enable price drop notifications", "Enable back-in-stock notifications", "Enable Shopify Flow triggers"]) assert.ok(html.includes(`aria-label="${label}"`));
});

test("email template code has an accessible name and field id", async () => {
  const html = await renderRoute("app.template_customize", { settings: {} });
  assert.match(html, /<textarea[^>]*id="email-template-html"[^>]*aria-label="Selected email template HTML"/);
});
