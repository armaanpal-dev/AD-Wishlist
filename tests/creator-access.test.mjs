import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { load, root } from "./helpers/modules.mjs";
import { creatorFields, creatorSummaries } from "../app/utils/affiliates.server.js";
test("creator inputs validate public names and exact basis points", () => {
  assert.deepEqual(creatorFields(new URLSearchParams({ publicName: " Style Studio ", commissionBps: "1250" })), { publicName: "Style Studio", commissionBps: 1250 });
  for (const fields of [{ publicName: "", commissionBps: "10" }, { publicName: "Name", commissionBps: "5001" }, { publicName: "Name", commissionBps: "1.5" }]) assert.throws(() => creatorFields(new URLSearchParams(fields)), error => error.status === 400);
});
test("creator summaries aggregate only owned rows without contact or payout-reference disclosure", async () => {
  const calls = [];
  const client = { creator: { findMany: async query => { calls.push(query); return [{ id: "creator1", publicName: "Style Studio", commissionBps: 1000, active: true, campaign: { active: true, linkToken: "a".repeat(48) }, list: { visibility: "public", shareToken: "b".repeat(48) }, customerId: "42" }]; } }, affiliateEarning: { groupBy: async query => { calls.push(query); return [{ creatorId: "creator1", currency: "USD", _sum: { commission: "5.000001" }, _count: { _all: 2, commission: 1 } }]; } }, affiliatePayout: { groupBy: async query => { calls.push(query); return [{ creatorId: "creator1", currency: "USD", _sum: { amount: "2" } }]; } } };
  const rows = await creatorSummaries(client, "a.myshopify.com", "42");
  assert.ok(calls.every(query => query.where.shop === "a.myshopify.com")); assert.deepEqual(calls[0].where.customerId.in, ["42", "gid://shopify/Customer/42"]);
  assert.equal(rows[0].balances[0].balance, "3.000001"); assert.equal(rows[0].balances[0].held, true); assert.equal(rows[0].customerId, undefined); assert.equal(rows[0].payouts, undefined);
});
for (const signed of [false, true]) test(`creator earnings API uses signed customer identity: ${signed}`, async () => {
  const api = await load("app/routes/api.creator-earnings.jsx", {
    "react-router": { data: (data, options) => ({ data, ...options }) },
    [path.join(root, "app/db.server.js")]: { default: {} },
    [path.join(root, "app/utils/storefront.server.js")]: { authenticateStorefront: async () => ({ shop: "a.myshopify.com", customerId: signed ? "42" : null }), privateHeaders: { "Cache-Control": "private, no-store" } },
    [path.join(root, "app/utils/affiliates.server.js")]: { creatorSummaries: async (_db, shop, customerId) => { assert.equal(shop, "a.myshopify.com"); assert.equal(customerId, "42"); return [{ publicName: "Style Studio", balances: [] }]; } },
  });
  const result = await api.loader({ request: new Request("https://app.test?customerId=999&shop=other.myshopify.com") });
  assert.equal(result.headers["Cache-Control"], "private, no-store"); assert.equal(result.status || 200, signed ? 200 : 401);
});
for (const [role, intent, status] of [["analyst", "create", 403], ["marketing", "record_payment", 403], ["owner", "create", 200], ["owner", "record_payment", 200]]) test(`creator ${intent} permission for ${role}`, async () => {
  const writes = [], payments = [];
  const tx = { savedList: { findFirst: async query => { assert.equal(query.where.wishlist.shop, "a.myshopify.com"); assert.equal(query.where.visibility, "public"); return { id: "list1", wishlist: { customerId: "99" } }; } }, creator: { count: async () => 0, create: async ({ data }) => writes.push(data) }, campaign: { count: async () => 0, create: async ({ data }) => { writes.push(data); return { id: "campaign1" }; } }, auditEntry: { create: async () => {} } };
  const api = await load("app/routes/app.creators.jsx", {
    "react-router": { Form() {}, Link() {}, useActionData() {}, useLoaderData() {} }, "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: Symbol.for("react.fragment") }, "../styles/analytics.css?url": { default: "analytics.css" }, "../styles/settings.css?url": { default: "settings.css" },
    [path.join(root, "app/db.server.js")]: { default: {} },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: "a.myshopify.com" }, access: { role, staffId: "42" } }) } },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (shop, fn) => { assert.equal(shop, "a.myshopify.com"); return fn(tx); } },
    [path.join(root, "app/utils/affiliates.server.js")]: { creatorFields, creatorSummaries() {}, recordAffiliatePayout: async (_tx, shop, creatorId) => payments.push({ shop, creatorId }) },
  }, {}, { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } }).outputText : source });
  const run = () => api.action({ request: new Request("https://app.test/app/creators", { method: "POST", body: new URLSearchParams({ intent, publicName: "Style Studio", commissionBps: "1000", listId: "list1", customerId: "spoofed", creatorId: "creator1" }) }) });
  if (status !== 200) { await assert.rejects(run(), error => error.status === status); assert.equal(writes.length + payments.length, 0); }
  else { assert.equal((await run()).success, true); if (intent === "create") { assert.equal(writes[1].customerId, "99"); assert.equal(writes[1].active, false); } else assert.equal(payments[0].shop, "a.myshopify.com"); }
});
