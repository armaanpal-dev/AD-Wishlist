import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { load, root } from "./helpers/modules.mjs";
import ts from "typescript";

test("guest capture settings persist per authenticated shop and default to disabled", async () => {
  const writes = [];
  const api = await load("app/routes/app.experience.jsx", {
    "react-router": { Form() {}, useActionData() {}, useLoaderData() {}, useNavigation() {} },
    "react/jsx-runtime": { jsx() {}, jsxs() {} },
    "../styles/settings.css?url": { default: "settings.css" },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: "fixture.myshopify.com" } }) } },
    [path.join(root, "app/db.server.js")]: { default: { customization: { upsert: async query => writes.push(query) } } },
  }, {}, { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } }).outputText : source });
  for (const enabled of [true, false]) {
    await api.action({ request: new Request("https://example.test/app/experience", { method: "POST", body: new URLSearchParams(enabled ? { guestCaptureEnabled: "on" } : {}) }) });
    assert.equal(writes.at(-1).where.shop, "fixture.myshopify.com"); assert.equal(writes.at(-1).update.guestCaptureEnabled, enabled);
  }
});

test("newsletter consent uses native Shopify form and saved prompt follows server acceptance", async () => {
  const form = await readFile(path.join(root, "extensions/theme-extension/snippets/wishlist-guest-capture.liquid"), "utf8");
  assert.match(form, /form 'customer'/); assert.match(form, /type="email" name="contact\[email\]"/); assert.match(form, /type="checkbox"[^>]*required/); assert.match(form, /unless customer/);
  const source = await readFile(path.join(root, "extensions/theme-extension/snippets/wishlistIconInProducts.liquid"), "utf8");
  const saved = source.indexOf("new CustomEvent('wishlist:saved')");
  assert.ok(saved > source.indexOf('if (!response.ok || data.error) throw'));
});
