import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";
import { permissionForPath, canRole } from "../app/utils/roles.js";

const shop = "dashboard.myshopify.com";
async function dashboard({ role = "owner", fails = false } = {}) {
  const scopes = [];
  let checked = false;
  const api = await load("app/routes/app._index.jsx", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ admin: {}, session: { shop }, access: { role, configured: true } }) } },
    [path.join(root, "app/utils/app-pricing.server.js")]: { syncShopPlan: async input => { assert.equal(input.shop, shop); checked = true; if (fails) throw new Error("Unavailable"); } },
    [path.join(root, "app/utils/plan-record.server.js")]: { ensurePlanRecord: async input => { assert.equal(input, shop); return { planName: "Starter Monthly" }; } },
    [path.join(root, "app/utils/planLimit.server.js")]: { checkPlanLimit: async () => { assert.ok(checked); return { planName: "Starter Monthly", used: 23, limit: 1500 }; } },
    [path.join(root, "app/utils/rollout.server.js")]: { roadmapForShop: () => false },
    [path.join(root, "app/db.server.js")]: { default: {
      wishlist: { count: async query => { scopes.push(query); return query.where.customerId === null ? 2 : 5; } },
      wishlistItem: { count: async query => { scopes.push(query); return 12; } },
      analytics: { count: async query => { scopes.push(query); return query.where.eventType === "ADD" ? 30 : 4; } },
    } },
    "react-router": { Link() {}, useLoaderData() {} },
  }, {}, { transform: (source, filename) => filename.endsWith("app._index.jsx") ? source.slice(0, source.indexOf("export default function")).replace(/import styles from [^\n]*\n/, 'const styles = "";\n') : source });
  return { data: await api.loader({ request: new Request("https://app.test/app?shop=foreign.myshopify.com") }), scopes };
}

test("dashboard refreshes billing on return and scopes all overview counts to the authenticated shop", async () => {
  const { data, scopes } = await dashboard();
  assert.deepEqual({ ...data.stats }, { wishlists: 5, items: 12, guests: 2, saves: 30, purchases: 4 });
  assert.equal(data.currentPlan, "Starter Monthly");
  assert.equal(data.subscriptionVerified, true);
  assert.equal(scopes.length, 5);
  for (const query of scopes) assert.equal(query.where.shop || query.where.wishlist?.shop, shop);
  assert.ok(data.pages.some(page => page.href === "/app/pricing"));
  assert.ok(!data.pages.some(page => page.href === "/app/recovery"));
});

test("dashboard keeps saved access and reports verification failure if Shopify cannot be reached", async () => {
  const { data } = await dashboard({ fails: true });
  assert.equal(data.subscriptionVerified, false);
  assert.equal(data.currentPlan, "Starter Monthly");
});

test("support and unassigned staff can land on Home without reading restricted analytics", async () => {
  for (const role of ["support", "unassigned"]) {
    const { data, scopes } = await dashboard({ role });
    assert.equal(data.stats, null);
    assert.equal(scopes.length, 0);
    assert.ok(!data.pages.some(page => page.href === "/app/analytics"));
    assert.equal(permissionForPath("/app/pricing"), "pricing.read");
    assert.equal(canRole(role, permissionForPath("/app/pricing", "POST")), false);
  }
});

test("empty dashboard offers setup and billing; restricted staff only see authorized destinations", async () => {
  const { data } = await dashboard();
  const html = await renderAdmin("app._index", { ...data, stats: { wishlists: 0, items: 0, guests: 0 } });
  assert.match(html, /heading="Dashboard"/);
  assert.match(html, /href="\/app\/pricing"/);
  assert.match(html, /href="\/app\/customization"/);
  assert.match(html, /Your wishlist activity will appear here/);
  assert.match(html, /aria-label="Wishlist analytics summary"/);
  assert.match(html, /href="\/app\/analytics">View analytics/);
  assert.match(html, /value="2" max="100"/);
  const restricted = await dashboard({ role: "unassigned" });
  // Home uses the same design system as Customers and Email marketing.
  assert.match(html, /class="adw-page"/); assert.match(html, /class="adw-stats"/);
  assert.doesNotMatch(html, /class="[^"]*\bdashboard-/);
  assert.match(html, /href="\/app\/settings"[^>]*>[\s\S]*?wishlist alerts/i);
  assert.match(html, /href="\/app\/loyalty"/);
  const restrictedHtml = await renderAdmin("app._index", restricted.data);
  assert.doesNotMatch(restrictedHtml, /Wishlist overview|href="\/app\/customization"|href="\/app\/analytics"/);
  assert.match(restrictedHtml, /href="\/app\/pricing"/);
});
