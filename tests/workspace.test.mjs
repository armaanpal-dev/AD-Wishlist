import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";
test("workspace restricts every data source to recently verified reporting memberships and installed stores", async () => {
  const calls = [];
  const db = {
    teamMember: { findMany: async query => { assert.equal(query.where.staffId, "42"); assert.ok(query.where.verifiedUntil.gt); assert.ok(!query.where.role.in.includes("support")); return [{ shop: "b.myshopify.com" }]; } },
    session: { findMany: async query => { assert.equal(query.where.isOnline, false); assert.deepEqual(Array.from(query.where.shop.in), ["a.myshopify.com", "b.myshopify.com"]); return [{ shop: "a.myshopify.com" }, { shop: "b.myshopify.com" }]; } },
    analytics: { groupBy: async query => { calls.push(query); return [{ shop: "b.myshopify.com", eventType: "PURCHASE", currency: "USD", _count: { _all: 2 }, _sum: { netRevenue: "12.000001" } }]; } },
    wishlist: { groupBy: async query => { calls.push(query); return [{ shop: "a.myshopify.com", _count: { _all: 3 } }]; } },
  };
  const api = await load("app/utils/workspace.server.js", { [path.join(root, "app/db.server.js")]: { default: {} } });
  const stores = await api.loadWorkspace(db, { session: { shop: "a.myshopify.com" }, access: { staffId: "42", role: "analyst" } });
  assert.equal(stores.length, 2); assert.equal(stores[0].wishlists, 3); assert.equal(stores[1].paid[0].amount, "12.000001");
  for (const query of calls) assert.deepEqual(Array.from(query.where.shop.in), ["a.myshopify.com", "b.myshopify.com"]);
});
