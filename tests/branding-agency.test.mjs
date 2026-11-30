import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import ts from "typescript";
import { validateBranding, validPortalDomain, verifyPortalDomain, activePortal } from "../app/utils/branding.server.js";
import { load, root } from "./helpers/modules.mjs";

test("brand domains reject private hosts and unsafe styling/logo values", () => {
  for (const domain of ["localhost", "192.168.1.1", "share.internal", "store.myshopify.com", "https://share.brand.com", "share.brand.com/evil"]) assert.equal(validPortalDomain(domain), false);
  assert.equal(validPortalDomain("share.brand.com"), true);
  for (const fields of [{ name: "Brand", accent: "red;display:none" }, { name: "Brand", logoUrl: "javascript:alert(1)" }, { name: "Brand", logoUrl: "https://user:pass@brand.com/a.png" }, { name: "Bad\nname" }]) assert.throws(() => validateBranding(new URLSearchParams(fields)));
});
test("domain activation requires matching ownership TXT, CNAME and unexpired proof", async () => {
  const previous = process.env.WHITELABEL_CNAME_TARGET; process.env.WHITELABEL_CNAME_TARGET = "routing.brand.com";
  try {
    const row = { domain: "share.brand.com", challenge: "fixture-public-dns-proof", enabled: true, verifiedUntil: new Date("2026-10-28") };
    const dns = { resolveTxt: async host => { assert.equal(host, "_wishlist-growth.share.brand.com"); return [["wishlist-growth=fixture-public-dns-proof"]]; }, resolveCname: async () => ["routing.brand.com."] };
    assert.equal(await verifyPortalDomain(row, dns), true);
    assert.equal(await verifyPortalDomain(row, { ...dns, resolveCname: async () => ["foreign.brand.com"] }), false);
    assert.equal(await verifyPortalDomain({ ...row, challenge: "wrong" }, dns), false);
    assert.equal(activePortal(row, new Date("2026-10-27")), true); assert.equal(activePortal(row, new Date("2026-10-29")), false);
  } finally { if (previous === undefined) delete process.env.WHITELABEL_CNAME_TARGET; else process.env.WHITELABEL_CNAME_TARGET = previous; }
});
test("branded shared list lookup binds token to verified host and public shop without exposing ownership", async () => {
  const queries = [], state = { valid: true };
  const api = await load("app/routes/shared.$token.jsx", {
    "react-router": { useLoaderData() {} }, "react/jsx-runtime": { jsx() {}, jsxs() {} }, "../styles/settings.css?url": { default: "settings.css" },
    [path.join(root, "app/db.server.js")]: { default: { brandPortal: { findUnique: async query => { assert.equal(query.where.domain, "share.brand.com"); return state.valid ? { shop: "a.myshopify.com", domain: "share.brand.com", enabled: true, verifiedUntil: new Date("2027-01-01"), name: "Fixture brand", accent: "#123456", challenge: "private-config-not-for-public-response" } : null; } }, savedList: { findFirst: async query => { queries.push(query); return { name: "Favorites", kind: "favorites", entries: [{ id: "e1", desired: 1, giftPurchases: [], item: { variantId: "22", variantItem: { product_title: "Fixture", product_handle: "dress" } } }] }; } } } },
  }, {}, { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } }).outputText : source });
  const result = await api.loader({ request: new Request("https://share.brand.com/shared/" + "a".repeat(48)), params: { token: "a".repeat(48) } });
  assert.equal(queries[0].where.wishlist.shop, "a.myshopify.com"); assert.equal(queries[0].where.visibility, "public"); assert.ok(!JSON.stringify(result).includes("private-config")); assert.ok(!JSON.stringify(result).includes("customerId"));
  state.valid = false; await assert.rejects(api.loader({ request: new Request("https://share.brand.com"), params: { token: "a".repeat(48) } }), error => error.status === 404);
});
test("agency writes recheck target proof and enforce separate financial editing permission", async () => {
  const state = { proofs: 0, expire: false }, writes = [];
  const tx = { agencyClient: { findUnique: async () => null, count: async () => 0, upsert: async query => { writes.push(query); return { id: "client" }; } }, auditEntry: { create: async () => {} } };
  const api = await load("app/utils/agency.server.js", {
    [path.join(root, "app/utils/workspace-campaigns.server.js")]: { campaignStores: async () => ++state.proofs > 1 && state.expire ? [] : ["client.myshopify.com"] },
    [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (_shop, operation) => operation(tx) },
  });
  const context = { session: { shop: "agency.myshopify.com" }, access: { role: "marketing", staffId: "12" } }, form = new URLSearchParams({ targetShop: "client.myshopify.com", label: "Brand client", servicePlan: "Managed", active: "on" });
  await api.saveAgencyClient(tx, context, form); assert.equal(writes[0].create.shop, "agency.myshopify.com"); assert.equal(writes[0].create.targetShop, "client.myshopify.com");
  form.set("fee", "10"); form.set("currency", "USD"); await assert.rejects(api.saveAgencyClient(tx, context, form), error => error.status === 403);
  context.access.role = "owner"; await api.saveAgencyClient(tx, context, form); assert.equal(writes.at(-1).update.fee, "10.000000");
  state.proofs = 0; state.expire = true; await assert.rejects(api.saveAgencyClient(tx, context, form), error => error.status === 403);
});
