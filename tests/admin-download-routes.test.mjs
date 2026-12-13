import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequestHandler } from "react-router";
import { load, root } from "./helpers/modules.mjs";
import { fetchAdminDownload } from "../app/utils/admin-download.js";

const pages = ["reports", "collection-reports", "customer-value", "campaigns", "campaign-profit", "segments", "agency", "data-requests", "customers"];
// Customer data pages are available to every store and readable by support staff.
const customerData = new Set(["data-requests", "customers"]);
function handler(page, module, pageLoader = () => { throw new Error("Resource requests must skip parent page loaders"); }) {
  return createRequestHandler({
    future: {}, ssr: true, routeDiscovery: { mode: "initial", manifestPath: "/__manifest" },
    entry: { module: { default: () => new Response("Rendered HTML", { headers: { "Content-Type": "text/html" } }) } },
    routes: {
      root: { id: "root", path: "", module: { default: () => null } },
      app: { id: "app", parentId: "root", path: "app", module: { default: () => null } },
      page: { id: "page", parentId: "app", path: page, module: { default: () => null, loader: pageLoader } },
      download: { id: "download", parentId: "page", path: "download", module },
    },
  }, "test");
}

test("resource URLs reject page data without an attachment and never cache privacy-list metadata", async () => {
  for (const page of pages) {
    const module = await load(`app/routes/app.${page}.download.jsx`, { [path.join(root, `app/routes/app.${page}.jsx`)]: { loader: async () => ({ requests: [{ requestId: "synthetic-export-id" }] }) } });
    const response = await handler(page, module)(new Request(`https://app.test/app/${page}/download`));
    assert.equal(response.status, 400, page);
    assert.match(response.headers.get("Cache-Control"), /private.*no-store/);
    assert.doesNotMatch(await response.text(), /synthetic-export-id/);
  }
});

test("the actual privacy export loader rejects a missing export ID at its resource URL", async () => {
  let authenticated = 0;
  const route = await load("app/routes/app.data-requests.jsx", {
    "react-router": { useLoaderData() {} },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => { authenticated++; return { session: { shop: "fixture.myshopify.com" } }; } } },
    [path.join(root, "app/db.server.js")]: { default: { dataRequest: {
      findMany: async ({ where }) => { assert.equal(where.shop, "fixture.myshopify.com"); return [{ id: "synthetic", requestId: "synthetic-export-id" }]; },
      findFirst: async ({ where }) => { assert.equal(where.shop, "fixture.myshopify.com"); return where.id === "synthetic" ? { requestId: "synthetic-export-id", data: { synthetic: true } } : null; },
    } } },
  }, {}, { transform: (source, filename) => filename.endsWith("app.data-requests.jsx") ? source.slice(0, source.indexOf("export default function")) : source });
  const module = await load("app/routes/app.data-requests.download.jsx", { [path.join(root, "app/routes/app.data-requests.jsx")]: { loader: route.loader } });
  const serve = handler("data-requests", module);
  const missing = await serve(new Request("https://app.test/app/data-requests/download"));
  assert.equal(missing.status, 400); assert.match(missing.headers.get("Cache-Control"), /private.*no-store/); assert.doesNotMatch(await missing.text(), /synthetic-export-id/);
  const valid = await serve(new Request("https://app.test/app/data-requests/download?id=synthetic"));
  assert.equal(valid.status, 200); assert.match(valid.headers.get("Cache-Control"), /private.*no-store/); assert.deepEqual(await valid.json(), { synthetic: true });
  const foreign = await serve(new Request("https://app.test/app/data-requests/download?id=foreign"));
  assert.equal(foreign.status, 404); assert.equal(authenticated, 3);
});

test("the framework returns every download as a resource attachment without rendering a page", async () => {
  for (const page of pages) {
    let calls = 0;
    const loader = ({ request }) => {
      calls++; assert.equal(new URL(request.url).pathname, `/app/${page}/download`);
      return new Response("Synthetic\n1", { headers: { "Content-Type": "text/csv", "Content-Disposition": 'attachment; filename="synthetic.csv"', "Cache-Control": "private, no-store" } });
    };
    const module = await load(`app/routes/app.${page}.download.jsx`, { [path.join(root, `app/routes/app.${page}.jsx`)]: { loader } });
    assert.equal(module.default, undefined); assert.equal(module.ErrorBoundary, undefined);
    const serve = handler(page, module);
    const file = await fetchAdminDownload("?download=cohorts&asOf=2026-12-02T00%3A00%3A00Z", {
      baseUrl: `https://app.test/app/${page}`, fetchImpl: (url, options) => serve(new Request(url, options)),
    });
    assert.equal(calls, 1); assert.equal(file.filename, "synthetic.csv"); assert.equal(await file.blob.text(), "Synthetic\n1");
  }
});

test("resource routing preserves real report-loader CSV and Excel responses through the framework", async () => {
  const route = await load("app/routes/app.reports.jsx", {
    "react-router": { Form() {}, useLoaderData() {} }, "../styles/analytics.css?url": { default: "analytics.css" },
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ session: { shop: "fixture.myshopify.com" } }) } },
    [path.join(root, "app/db.server.js")]: { default: { analytics: { groupBy: async () => [], findMany: async () => [] }, wishlistItem: { groupBy: async () => [], findMany: async () => [] } } },
  }, { Buffer }, { transform: (source, filename) => filename.endsWith("app.reports.jsx") ? source.slice(0, source.indexOf("export default function")) : source });
  const module = await load("app/routes/app.reports.download.jsx", { [path.join(root, "app/routes/app.reports.jsx")]: { loader: route.loader } });
  const serve = handler("reports", module, route.loader);
  for (const format of ["csv", "xlsx"]) {
    const response = await serve(new Request(`https://app.test/app/reports/download?download=cohorts&format=${format}`));
    assert.equal(response.status, 200); assert.match(response.headers.get("Content-Disposition"), new RegExp(`\\.${format}"$`));
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    if (format === "csv") assert.match(await response.text(), /Wishlist activity retention/);
    else assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 2).toString(), "PK");
  }
  // A file-returning loader on a component route still goes through document rendering.
  const document = await serve(new Request("https://app.test/app/reports?download=cohorts"));
  assert.equal(document.headers.get("Content-Type"), "text/html");
});

test("download resources preserve shop roles and keep original privacy exports available without roadmap rollout", async () => {
  const auth = await load("app/utils/access.server.js", { [path.join(root, "app/db.server.js")]: { default: {} } });
  const context = { session: { shop: "fixture.myshopify.com" }, sessionToken: { sub: "42" } };
  for (const page of pages) for (const role of ["analyst", "support"]) {
    const client = { teamMember: { count: async () => 1, findUnique: async () => ({ role }) }, auditEntry: { create: async () => {} } };
    const environment = { APP_ROADMAP_SHOPS: "fixture.myshopify.com" };
    const loader = async ({ request }) => { await auth.authorizeAdminContext(context, request, client, environment); return new Response("synthetic", { headers: { "Content-Disposition": 'attachment; filename="synthetic.csv"' } }); };
    const module = await load(`app/routes/app.${page}.download.jsx`, { [path.join(root, `app/routes/app.${page}.jsx`)]: { loader } });
    const serve = handler(page, module);
    const response = await serve(new Request(`https://app.test/app/${page}/download?download=1&shop=foreign.myshopify.com`));
    assert.equal(response.status, customerData.has(page) === (role === "support") ? 200 : 403, `${page}: ${role}`);
    delete environment.APP_ROADMAP_SHOPS;
    const disabled = await serve(new Request(`https://app.test/app/${page}/download?download=1`));
    assert.equal(disabled.status, customerData.has(page) ? role === "support" ? 200 : 403 : 404);
  }
});
