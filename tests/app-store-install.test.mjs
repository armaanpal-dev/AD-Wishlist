import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { load, root } from "./helpers/modules.mjs";

// App Store requirement 2.3.1: installation starts on a Shopify-owned surface, so the
// app must never ask a merchant to type a myshopify.com address.
const transform = (source, filename) => filename.endsWith(".jsx")
  ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
  : source;
const redirect = to => ({ redirectTo: to });

async function loadLogin(loaderData = { errors: {} }) {
  return load("app/routes/auth.login/route.jsx", {
    react: React, "react/jsx-runtime": jsx,
    [path.join(root, "app/shopify.server.js")]: { login: async () => ({}) },
    "./error.server": { loginErrorMessage: errors => errors },
    "@shopify/shopify-app-react-router/react": { AppProvider: ({ children }) => React.createElement(React.Fragment, null, children) },
    "react-router": { Form: props => React.createElement("form", props), useActionData: () => undefined, useLoaderData: () => loaderData },
  }, {}, { transform });
}

test("login page does not ask for a shop domain", async () => {
  const markup = renderToStaticMarkup(React.createElement((await loadLogin()).default));
  assert.doesNotMatch(markup, /name="shop"/);
  assert.doesNotMatch(markup, /myshopify\.com/i);
  assert.match(markup, /Shopify admin/);
  assert.match(markup, /Shopify App Store/);
});

test("login route no longer accepts a typed shop domain", async () => {
  assert.equal((await loadLogin()).action, undefined);
});

test("login page explains an invalid shop link without offering a typing field", async () => {
  const markup = renderToStaticMarkup(React.createElement((await loadLogin({ errors: { shop: "This store link isn't valid." } })).default));
  assert.match(markup, /This store link isn&#x27;t valid\./);
  assert.doesNotMatch(markup, /name="shop"/);
});

test("login error messages never ask the merchant to type a shop domain", async () => {
  const LoginErrorType = { MissingShop: "MISSING_SHOP", InvalidShop: "INVALID_SHOP" };
  const { loginErrorMessage } = await load("app/routes/auth.login/error.server.jsx", {
    "@shopify/shopify-app-react-router/server": { LoginErrorType },
  });
  for (const shop of Object.values(LoginErrorType)) {
    const message = loginErrorMessage({ shop }).shop;
    assert.ok(message, shop);
    assert.doesNotMatch(message, /enter/i);
    assert.match(message, /Shopify admin/);
  }
  assert.deepEqual(Object.keys(loginErrorMessage({})), []);
});

async function loadEntry() {
  return load("app/routes/_index/route.jsx", {
    react: React, "react/jsx-runtime": jsx,
    "./styles.module.css": { default: {} },
    "react-router": { redirect, Form: props => React.createElement("form", props), useLoaderData: () => ({}) },
  }, {}, { transform });
}

test("app entry has no template landing page or shop-domain form", async () => {
  assert.equal((await loadEntry()).default, undefined);
});

test("app entry still forwards Shopify's launch parameters into the app", async () => {
  const { loader } = await loadEntry();
  await assert.rejects(loader({ request: new Request("https://app.test/?shop=a.myshopify.com&host=abc") }),
    error => error.redirectTo === "/app?shop=a.myshopify.com&host=abc");
  assert.equal((await loader({ request: new Request("https://app.test/") })).redirectTo, "/app");
});
