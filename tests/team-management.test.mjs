import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import ts from "typescript";
import { load, root } from "./helpers/modules.mjs";
for (const scenario of [
  { actor: "owner", previous: "owner", next: "support", owners: 1, status: 400 },
  { actor: "owner", previous: "owner", next: "", owners: 1, intent: "remove", status: 400 },
  { actor: "admin", previous: "owner", next: "support", status: 403 },
  { actor: "admin", previous: null, next: "admin", status: 403 },
  { actor: "marketing", previous: null, next: "support", status: 403 },
  { actor: "owner", previous: "owner", next: "support", owners: 2, status: 200 },
  { actor: "admin", previous: null, next: "support", status: 200 },
]) test(`team role mutation ${JSON.stringify(scenario)}`, async () => {
  const writes = [];
  const tx = { teamMember: {
    findUnique: async ({ where }) => { assert.equal(where.shop_staffId.shop, "fixture.myshopify.com"); return scenario.previous ? { role: scenario.previous } : null; },
    count: async ({ where }) => where.role === "owner" ? scenario.owners : 1,
    upsert: async query => writes.push(query), deleteMany: async query => writes.push(query),
  }, auditEntry: { create: async query => writes.push(query) } };
  const api = await load("app/routes/app.team.jsx", {
    "react-router": { Form() {}, useActionData() {}, useLoaderData() {} }, "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: Symbol.for("react.fragment") },
    "../styles/settings.css?url": { default: "settings.css" },
    [path.join(root, "app/db.server.js")]: { default: {} },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: "fixture.myshopify.com" }, access: { configured: true, role: scenario.actor, staffId: "123" } }) } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (shop, callback) => { assert.equal(shop, "fixture.myshopify.com"); return callback(tx); } },
  }, {}, { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } }).outputText : source });
  const run = () => api.action({ request: new Request("https://example.test/app/team", { method: "POST", body: new URLSearchParams({ staffId: "456", intent: scenario.intent || "save", role: scenario.next }) }) });
  if (scenario.status === 200) { assert.equal((await run()).success, true); assert.equal(writes.length, 2); }
  else { await assert.rejects(run(), error => error.status === scenario.status); assert.equal(writes.length, 0); }
});
