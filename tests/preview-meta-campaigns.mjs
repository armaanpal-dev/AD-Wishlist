// Synthetic merchant/provider only. No Shopify credentials or real Meta requests.
import { createServer } from "node:http";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { metaCampaignFixture } from "./helpers/meta-campaign-fixture.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";
import { load, root } from "./helpers/modules.mjs";
const f = await metaCampaignFixture();
// Optional populated review journey, still entirely synthetic and read-only to Meta.
if (process.argv.includes("--review")) {
  const row = await f.create(); await f.publish(row.id);
  const clock = new Date(); f.advance(clock.getTime() - f.now().getTime());
  f.state.drafts[0].config.startAt = new Date(clock.getTime() - 86400000).toISOString();
  f.state.drafts[0].config.endAt = new Date(clock.getTime() + 7 * 86400000).toISOString();
  const reportTransport = (url, options) => new URL(url).pathname.endsWith("/insights")
    ? Promise.resolve(Response.json({ data: [{ account_currency: "USD", spend: "75.000001", impressions: "3000", clicks: "150", date_start: new Date(clock.getTime() - 29 * 86400000).toISOString().slice(0, 10), date_stop: new Date(clock.getTime() - 86400000).toISOString().slice(0, 10) }] }))
    : f.transport(url, options);
  await f.controls.controlMetaCampaign(f.context, row.id, "refresh", new URLSearchParams(), f.now(), reportTransport);
}
const route = await load("app/routes/app.ad-campaigns.jsx", {
  "react-router": { Form() {}, useActionData() {}, useLoaderData() {} }, "../styles/settings.css?url": { default: "settings.css" }, "../styles/ad-campaigns.css?url": { default: "ad-campaigns.css" }, "../styles/analytics.css?url": { default: "analytics.css" },
  [path.join(root, "app/db.server.js")]: { default: f.db },
  [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => f.context } },
  [path.join(root, "app/utils/rollout.server.js")]: { roadmapForShop: () => f.state.rollout },
  [path.join(root, "app/utils/meta-campaign-controls.server.js")]: { controlMetaCampaign: (context, id, intent, form) => f.controls.controlMetaCampaign(context, id, intent, form, f.now(), f.transport) },
  [path.join(root, "app/utils/meta-campaign-assets.server.js")]: { ...f.assets, listMetaCampaignImages: (context, form) => f.assets.listMetaCampaignImages(context, form, f.now(), f.transport), uploadMetaCampaignImage: (context, form) => f.assets.uploadMetaCampaignImage(context, form, f.now(), f.transport) },
  [path.join(root, "app/utils/ad-oauth.server.js")]: { adOAuthReady: () => true, adOAuthConfig: () => f.config },
  [path.join(root, "app/utils/ad-campaigns.server.js")]: { ...f.api, publishMetaCampaignDraft: (context, id) => f.api.publishMetaCampaignDraft(context, id, f.now(), f.transport), reconcileMetaCampaignDraft: (context, id, remoteId) => f.api.reconcileMetaCampaignDraft(context, id, remoteId, f.now(), f.transport) },
}, {}, { transform: source => source.slice(0, source.indexOf("export default function")) });
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost:4195");
    if (["/settings.css", "/analytics.css", "/ad-campaigns.css"].includes(url.pathname)) { res.setHeader("Content-Type", "text/css"); return res.end(await readFile(path.join(root, "app/styles", url.pathname.slice(1)))); }
    if (url.pathname === "/fixture-state") { res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ statuses: f.state.drafts.map(row => row.status), writes: f.state.calls.filter(row => row.write).length, activeWrites: f.state.calls.filter(row => row.write && row.body.status === "ACTIVE").length })); }
    const chunks = []; let size = 0;
    if (req.method === "POST") for await (const chunk of req) { size += chunk.length; if (size > 5 * 1024 * 1024) throw new Response("Synthetic request too large", { status: 413 }); chunks.push(chunk); }
    const request = new Request(url, { method: req.method, ...(req.method === "POST" ? { body: Buffer.concat(chunks), headers: { "Content-Type": req.headers["content-type"] || "application/x-www-form-urlencoded" } } : {}) });
    const actionData = req.method === "POST" ? await route.action({ request }) : null;
    const data = await route.loader({ request: new Request(url) });
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/settings.css"><link rel="stylesheet" href="/analytics.css"><link rel="stylesheet" href="/ad-campaigns.css"><style>body{font:16px Arial;background:#f1f1f1;margin:24px}s-page,s-section,s-banner{display:block}s-section{padding:20px;margin:16px 0;background:#fff}s-banner{padding:16px;background:#eaf4ff}</style><p>Local synthetic Meta campaign fixture. No real accounts or charges. Fixture date: 2026-11-30 UTC.</p>${await renderAdmin("app.ad-campaigns", data, actionData)}</html>`);
  } catch (error) { res.statusCode = error instanceof Response ? error.status : 500; res.end(error instanceof Response ? await error.text() : "Synthetic preview failed"); }
});
server.listen(4195, "127.0.0.1", () => console.log("Synthetic Meta campaigns: http://localhost:4195/app/ad-campaigns"));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.close());
