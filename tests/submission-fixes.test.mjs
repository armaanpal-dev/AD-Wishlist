import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { readdir } from "node:fs/promises";
import routes from "../app/routes.js";
import { publicInfo } from "../app/utils/public-info.server.js";
import { load, root } from "./helpers/modules.mjs";

test("the explicit route map covers every route file and preserves nested downloads and auth", async () => {
  const records = [];
  const visit = (entries, parent = "") => { for (const route of entries) { records.push({ ...route, url: route.index ? parent : `${parent}/${route.path || ""}` }); visit(route.children || [], records.at(-1).url); } };
  visit(routes);
  const files = new Set(records.map(route => route.file));
  for (const entry of await readdir(path.join(root, "app/routes"), { withFileTypes: true })) {
    const file = entry.isDirectory() ? `routes/${entry.name}/route.jsx` : `routes/${entry.name}`;
    assert.ok(files.has(file), file);
  }
  assert.equal(files.size, records.length, "no duplicate files");
  const find = id => records.find(route => route.id === id);
  assert.equal(find("routes/app.reports.download").url, "/app/reports/download");
  assert.equal(find("routes/auth.$").url, "/auth/*");
  assert.equal(find("routes/internal.billing").url, "/internal/billing");
  const app = find("routes/app");
  assert.ok(app.children.some(route => route.id === "routes/app._index" && route.index));
});

test("public contact configuration returns only approved public fields", () => {
  const result = publicInfo({ APP_SUPPORT_EMAIL: "help@example.test", APP_BUSINESS_NAME: "Example", APP_BUSINESS_ADDRESS: "Public office", SHOPIFY_API_SECRET: "never-return-this" });
  assert.equal(result.supportEmail, "help@example.test");
  assert.equal(result.supportUrl, "https://anotherdev.in/support");
  assert.doesNotMatch(JSON.stringify(result), /never-return-this|SHOPIFY_API_SECRET/);
  assert.equal(publicInfo({ APP_SUPPORT_EMAIL: "bad\r\naddress@example.test" }).supportEmail, "");
});

test("billing worker authenticates and verifies installation before querying or writing entitlement", async () => {
  const shop = "fixture.myshopify.com", secret = "x".repeat(40);
  let installed = true, unavailable = false, writes = 0;
  const api = await load("app/routes/internal.billing.jsx", {
    "node:process": { env: { RECOVERY_CRON_SECRET: secret } },
    [path.join(root, "app/db.server.js")]: { default: { session: { findFirst: async query => { assert.equal(query.where.shop, shop); return installed ? { id: "offline" } : null; } } } },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async value => { assert.equal(value, shop); return { admin: {} }; } } },
    [path.join(root, "app/utils/app-pricing.server.js")]: { syncShopPlan: async () => { if (unavailable) throw new Error("private-provider-error"); writes++; } },
  });
  const send = (key = secret, body = { shop }) => api.action({ request: new Request("https://app.test/internal/billing", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify(body) }) });
  assert.equal((await send("wrong")).status, 401);
  assert.equal((await send(secret, { shop: "foreign.invalid" })).status, 400);
  installed = false; assert.equal((await send()).status, 404); assert.equal(writes, 0);
  installed = true; unavailable = true;
  const failed = await send(); assert.equal(failed.status, 503); assert.doesNotMatch(await failed.text(), /private-provider-error/); assert.equal(writes, 0);
  unavailable = false; assert.equal((await send()).status, 200); assert.equal(writes, 1);
});
