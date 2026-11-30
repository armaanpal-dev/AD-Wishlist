import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { load, root } from "./helpers/modules.mjs";

for (const mode of ["allowed", "day cap", "customer cap", "disabled", "changed channel", "foreign job", "retry"]) test(`notification reservation: ${mode}`, async () => {
  const writes = [], now = new Date("2026-10-27T15:00:00Z"), shop = "a.myshopify.com";
  const tx = {
    settings: { findUnique: async () => ({ recoveryEnabled: mode !== "disabled", recoveryProvider: mode === "changed channel" ? "shopify" : "twilio" }) },
    recoveryJob: { findFirst: async query => { assert.equal(query.where.shop, shop); assert.equal(query.where.status, "sending"); assert.equal(query.where.item.wishlist.customerId, "42"); return mode === "foreign job" ? null : { id: "j1" }; }, update: async query => writes.push(["terminal", query]) },
    channelDispatch: { findUnique: async () => mode === "retry" ? { id: "existing" } : null, count: async query => { assert.equal(query.where.shop, shop); if (query.where.customerId) { assert.equal(query.where.customerId, "42"); assert.equal(query.where.createdAt.gte.toISOString(), "2026-10-26T15:00:00.000Z"); return mode === "customer cap" ? 1 : 0; } assert.equal(query.where.createdAt.gte.toISOString(), "2026-10-27T00:00:00.000Z"); return mode === "day cap" ? 10 : 0; }, deleteMany: async query => { assert.equal(query.where.shop, shop); }, create: async query => writes.push(["reservation", query]) },
  };
  const api = await load("app/utils/channel-dispatch.server.js", { [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (tenant, operation) => { assert.equal(tenant, shop); return operation(tx); } } });
  assert.equal(await api.reserveChannelDispatch(shop, { id: "j1", itemId: "i1" }, "42", "twilio", now), mode === "allowed");
  assert.equal(writes.length, mode === "allowed" ? 2 : 0);
  if (writes.length) { assert.equal(writes[0][1].data.channel, "twilio"); assert.equal(writes[1][1].data.status, "failed"); }
});
