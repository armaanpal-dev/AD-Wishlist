import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";

const dbPath = path.join(root, "app/db.server.js");
const shopifyPath = path.join(root, "app/shopify.server.js");
const shop = "a.myshopify.com";

// A Plan table with a unique `shop` column. Each call yields to the event loop, so
// concurrent callers interleave the way two parallel route loaders do on a store's first
// visit. `upsert` reads and then inserts, as Prisma does when it cannot use the database's
// own upsert, so two concurrent upserts for a new shop hit the unique constraint (P2002),
// which is the production error from 2026-12-10.
function racingDb() {
  const rows = new Map();
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const duplicate = () => Object.assign(new Error("Unique constraint failed on the fields: (`shop`)"), { code: "P2002" });
  const insert = data => {
    if (rows.has(data.shop)) throw duplicate();
    rows.set(data.shop, { id: `plan-${rows.size + 1}`, ...data });
  };
  return {
    rows,
    plan: {
      findUnique: async ({ where }) => { await tick(); return rows.get(where.shop) ?? null; },
      create: async ({ data }) => { await tick(); insert(data); return rows.get(data.shop); },
      createMany: async ({ data, skipDuplicates }) => {
        await tick();
        let count = 0;
        for (const row of data) {
          if (rows.has(row.shop) && skipDuplicates) continue;
          insert(row);
          count++;
        }
        return { count };
      },
      upsert: async ({ where, create, update }) => {
        const existed = rows.has(where.shop);
        await tick();
        if (existed) return Object.assign(rows.get(where.shop), update);
        insert(create);
        return rows.get(where.shop);
      },
    },
  };
}

function appLayout(db) {
  return load("app/routes/app.jsx", {
    [shopifyPath]: { authenticate: { admin: async () => ({ session: { shop }, access: {} }) } },
    [dbPath]: { default: db },
    [path.join(root, "app/utils/admin-navigation.js")]: { adminNavigation() {}, activeAdminGroup() {}, adminGroupHref() {} },
    [path.join(root, "app/utils/rollout.server.js")]: { roadmapForShop: () => false },
    "../styles/admin-ui.css?url": { default: "admin-ui.css" },
    "../styles/admin-navigation.css?url": { default: "admin-navigation.css" },
    "react-router": { Link() {}, Outlet() {}, useLoaderData() {}, useLocation() {}, useRouteError() {} },
    "@shopify/shopify-app-react-router/server": { boundary: {} },
    "@shopify/shopify-app-react-router/react": { AppProvider() {} },
  }, { process: { env: {} } }, { transform: (source, filename) => !filename.endsWith("app.jsx") ? source
    : source.slice(0, source.indexOf("export default function App")).replace(/import navigationStyles from [^\n]*\n/, "const navigationStyles = \"\";\n") });
}

function homePage(db) {
  return load("app/routes/app._index.jsx", {
    [shopifyPath]: { authenticate: { admin: async () => ({ admin: {}, session: { shop }, access: { role: "unassigned" } }) } },
    [path.join(root, "app/utils/app-pricing.server.js")]: { syncShopPlan: async () => {}, planSelectionPageUrl: async () => "" },
    [path.join(root, "app/utils/planLimit.server.js")]: { checkPlanLimit: async () => ({ isVip: false, planName: "Free" }) },
    [dbPath]: { default: db },
    [path.join(root, "app/utils/rollout.server.js")]: { roadmapForShop: () => false },
    "react-router": { Link() {}, useLoaderData() {} },
    react: { useState() {}, useEffect() {}, createElement() {} },
  }, {}, { transform: (source, filename) => !filename.endsWith("app._index.jsx") ? source
    : source.slice(0, source.indexOf("export default function")).replace(/import styles from [^\n]*\n/, "const styles = \"\";\n") });
}

test("first visit: the app layout and home loaders run together without a duplicate plan error", async () => {
  const db = racingDb();
  const [layout, home] = await Promise.all([appLayout(db), homePage(db)]);
  const request = new Request("https://app.test/app");
  const [layoutData, homeData] = await Promise.all([layout.loader({ request }), home.loader({ request })]);
  assert.equal(layoutData.currentPlan, "Free");
  assert.equal(layoutData.hasPlan, true);
  assert.equal(homeData.currentPlan, "Free");
  assert.equal(db.rows.size, 1);
  assert.equal(db.rows.get(shop).planName, "Free");
});

test("ensurePlanRecord creates one Free plan when called concurrently", async () => {
  const db = racingDb();
  const { ensurePlanRecord } = await load("app/utils/plan-record.server.js", { [dbPath]: { default: db } });
  const results = await Promise.all([ensurePlanRecord(shop), ensurePlanRecord(shop), ensurePlanRecord(shop)]);
  for (const row of results) assert.deepEqual({ shop: row.shop, planName: row.planName, status: row.status }, { shop, planName: "Free", status: "ACTIVE" });
  assert.equal(db.rows.size, 1);
});

test("ensurePlanRecord returns an existing plan without writing", async () => {
  const db = racingDb();
  db.rows.set(shop, { id: "plan-1", shop, planName: "Pro Monthly", status: "ACTIVE" });
  db.plan.createMany = async () => assert.fail("Unexpected write");
  const { ensurePlanRecord } = await load("app/utils/plan-record.server.js", { [dbPath]: { default: db } });
  assert.equal((await ensurePlanRecord(shop)).planName, "Pro Monthly");
});

test("the app menu asks only about this store's data requests, and shows the page if that check fails", async () => {
  const request = new Request("https://app.test/app");
  const flag = async findFirst => {
    const db = racingDb(); db.dataRequest = { findFirst };
    return (await (await appLayout(db)).loader({ request })).hasDataRequests;
  };
  assert.equal(await flag(async ({ where }) => { assert.equal(where.shop, shop); return null; }), false);
  assert.equal(await flag(async () => ({ id: "r1" })), true);
  assert.equal(await flag(async () => { throw new Error("database down"); }), true);
});
