// Local synthetic UI journey: no Shopify session, customer or external request.
import { createServer } from "node:http";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { forecastWindow } from "../app/utils/sales-forecast.js";
import { loadSalesForecast } from "../app/utils/sales-forecast.server.js";
import { renderAdmin } from "./helpers/render-admin.mjs";
import { load, root } from "./helpers/modules.mjs";
const now = new Date("2026-11-30T12:00:00Z"), variant = "gid://shopify/ProductVariant/22";
const rows = Array.from({ length: 56 }, (_, day) => ({ id: `gid://shopify/Order/${day + 1}`, createdAt: new Date(forecastWindow(now).start.getTime() + day * 86400000).toISOString(), test: false, cancelledAt: null, displayFinancialStatus: "PAID", currentSubtotalPriceSet: { shopMoney: { currencyCode: "USD", amount: "20" } }, lineItems: { nodes: [{ currentQuantity: 2, variant: { id: variant } }], pageInfo: { hasNextPage: false } } }));
const admin = { graphql: async (query, { variables }) => {
  const offset = Number(variables.after || 0);
  return { json: async () => ({ data: query.includes("ForecastStock") ? { nodes: [{ id: variant, displayName: "Synthetic dress / Small", inventoryQuantity: 3, inventoryItem: { tracked: true }, inventoryPolicy: "DENY" }] } : { shop: { createdAt: "2020-01-01T00:00:00Z" }, orders: { nodes: rows.slice(offset, offset + 5), pageInfo: { hasNextPage: offset + 5 < rows.length, endCursor: String(offset + 5) } } } }) };
} };
const route = await load("app/routes/app.forecasts.jsx", {
  "react-router": { Form() {}, useLoaderData() {} }, "../styles/analytics.css?url": { default: "analytics.css" },
  [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => ({ admin }) } },
  [path.join(root, "app/utils/sales-forecast.server.js")]: { loadSalesForecast: client => loadSalesForecast(client, now) },
}, {}, { transform: source => source.slice(0, source.indexOf("export default function")) });
const server = createServer(async (req, res) => {
  try {
    if (req.url === "/analytics.css") { res.setHeader("Content-Type", "text/css"); return res.end(await readFile(path.join(root, "app/styles/analytics.css"))); }
    const request = new Request(new URL(req.url, "http://localhost:4194"));
    const data = await route.loader({ request });
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/analytics.css"><style>body{font:16px Arial;background:#f1f1f1;margin:24px}s-page,s-banner{display:block}s-banner{padding:16px;background:#eaf4ff;margin:16px 0}</style><p>Local synthetic forecast fixture. No real Shopify requests.</p>${await renderAdmin("app.forecasts", data)}</html>`);
  } catch { res.statusCode = 500; res.end("Synthetic preview failed"); }
});
server.listen(4194, "127.0.0.1", () => console.log("Synthetic forecast: http://localhost:4194/app/forecasts"));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.close());
