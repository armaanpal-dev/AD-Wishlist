// Entirely local synthetic merchant/provider. Never calls Shopify or a real provider.
import { createServer } from "node:http";
import path from "node:path";
import ts from "typescript";
import { setup, context, environment } from "./helpers/oauth-fixture.mjs";
import { load, root } from "./helpers/modules.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";
import { readFile } from "node:fs/promises";

const oauthProvider = process.argv[2] || "google";
if (!["google", "pinterest", "meta", "tiktok"].includes(oauthProvider)) throw new Error("Choose google, pinterest, meta or tiktok for the synthetic fixture");
const providerName = { google: "Google", pinterest: "Pinterest", meta: "Meta", tiktok: "TikTok" }[oauthProvider];
const fixture = await setup(oauthProvider);
const mocks = {
  react: { useState() {} }, "@shopify/app-bridge-react": { useAppBridge() {} },
  "react-router": { Form() {}, useActionData() {}, useLoaderData() {} }, "react/jsx-runtime": { jsx() {}, jsxs() {}, Fragment: Symbol.for("react.fragment") },
  "../styles/settings.css?url": { default: "settings.css" },
  [path.join(root, "app/db.server.js")]: { default: fixture.db },
  [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => context } },
  [path.join(root, "app/utils/access.server.js")]: { authorizeAdminContext: async actual => actual },
  [path.join(root, "app/utils/ad-oauth.server.js")]: { ...fixture.api, finishGoogleOAuth: request => fixture.api.finishGoogleOAuth(request, new Date(), fixture.provider), finishPinterestOAuth: request => fixture.api.finishPinterestOAuth(request, new Date(), fixture.provider), finishMetaOAuth: request => fixture.api.finishMetaOAuth(request, new Date(), fixture.provider), finishTikTokOAuth: request => fixture.api.finishTikTokOAuth(request, new Date(), fixture.provider) },
  [path.join(root, "app/utils/ad-sync.server.js")]: { runAudienceSync: () => { throw new Error("Fixture cannot synchronize real audiences"); } },
  [path.join(root, "app/utils/planLimit.server.js")]: { requireIntegrationAccess() {} },
  [path.join(root, "app/utils/wishlist-store.server.js")]: { withWishlistLock: async (_shop, operation) => operation(fixture.db) },
};
const transform = (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } }).outputText : source;
const globals = { process: { env: environment }, Buffer, AbortSignal };
const [advertising, start, callback] = await Promise.all(["app.advertising", `oauth.advertising.${oauthProvider}.start`, `oauth.advertising.${oauthProvider}.callback`].map(route => load(`app/routes/${route}.jsx`, { ...mocks }, globals, { transform })));
async function page(actionData) {
  const row = fixture.state.connection;
  const connections = row ? [{ provider: row.provider, accountId: row.accountId, audienceId: row.audienceId, apiVersion: row.apiVersion, tokenExpiresAt: row.tokenExpiresAt, enabled: row.enabled, segment: row.segment, authMode: row.authMode, _count: { members: 0 }, lastStatus: "not_run" }] : [];
  const markup = await renderAdmin("app.advertising", { connections, canConnect: true, canManage: true, vaultReady: true, googleOAuthReady: oauthProvider === "google", pinterestOAuthReady: oauthProvider === "pinterest", metaOAuthReady: oauthProvider === "meta", tiktokOAuthReady: oauthProvider === "tiktok", metaApiVersion: "v27.0" }, actionData);
  return '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/settings.css"><style>body{font:16px Arial;margin:24px} s-page,s-section,s-banner{display:block} s-section{padding:20px;margin:16px 0;background:#fafafa} s-banner{padding:20px;background:#eaf4ff}</style><p>Local synthetic OAuth fixture. No real accounts or provider requests.</p>' + markup + '<script type="module">import {launchAdvertisingOAuth} from "/fixture-launch.js"; document.querySelector("[data-oauth-start]")?.addEventListener("click", event => launchAdvertisingOAuth(event.target.dataset.oauthStart, {idToken: async () => "fixture.session.jwt"}));</script></html>';
}
async function send(res, response) {
  res.statusCode = response.status;
  for (const [name, value] of response.headers) {
    if (name === "location") {
      const location = new URL(value, "https://app.test");
      if (["https://accounts.google.com", "https://www.pinterest.com", "https://www.facebook.com", "https://business-api.tiktok.com"].includes(location.origin)) { location.protocol = "http:"; location.host = "127.0.0.1:4193"; location.pathname = "/authorize"; }
      else if (location.origin === "https://app.test") { location.protocol = "http:"; location.host = "localhost:4192"; }
      res.setHeader(name, location.href);
    } else res.setHeader(name, value);
  }
  res.end(Buffer.from(await response.arrayBuffer()));
}
const merchant = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "https://app.test");
    if (url.pathname === "/fixture-launch.js") { res.setHeader("Content-Type", "text/javascript"); return res.end(await readFile(path.join(root, "app/utils/ad-oauth-launch.js"))); }
    if (url.pathname === "/settings.css") { res.setHeader("Content-Type", "text/css"); return res.end(await readFile(path.join(root, "app/styles/settings.css"))); }
    if (url.pathname === "/fixture-state") { res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ connected: Boolean(fixture.state.connection), enabled: fixture.state.connection?.enabled ?? false, authMode: fixture.state.connection?.authMode || null, pending: fixture.state.attempts.size })); }
    let body = ""; for await (const chunk of req) body += chunk;
    const headers = { ...req.headers };
    if (headers.origin === "http://localhost:4192") headers.origin = "https://app.test"; // fixture-only origin mapping
    const request = new Request(url, { method: req.method, headers, ...(req.method === "POST" ? { body: new URLSearchParams(body) } : {}) });
    if (url.pathname.endsWith("/start")) return send(res, await (req.method === "POST" ? start.action : start.loader)({ request }));
    if (url.pathname.endsWith("/callback")) return send(res, await callback.loader({ request }));
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(await page(req.method === "POST" ? await advertising.action({ request }) : undefined));
  } catch (error) { res.statusCode = error instanceof Response ? error.status : 500; res.end(error instanceof Response ? await error.text() : "Fixture failed"); }
});
const provider = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:4193"), state = url.searchParams.get("state");
  if (url.pathname === "/favicon.ico") { res.statusCode = 204; return res.end(); }
  if (!/^[A-Za-z0-9_-]{43}$/.test(state || "")) { res.statusCode = 400; return res.end("Missing fixture state"); }
  if (req.method === "POST") {
    let body = ""; for await (const chunk of req) body += chunk;
    const denied = new URLSearchParams(body).get("decision") !== "approve";
    const target = new URL(`http://localhost:4192/oauth/advertising/${oauthProvider}/callback`);
    target.search = new URLSearchParams({ state, ...(denied ? { error: "access_denied" } : (oauthProvider === "tiktok" ? { auth_code: "synthetic-code", code: "ignored-tiktok-code" } : { code: "synthetic-code" })) });
    res.writeHead(303, { Location: target.href }); return res.end();
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(`<!doctype html><html lang="en"><h1>Synthetic ${providerName} authorization</h1><p>This local fixture simulates consent only. It does not contact any provider or create ads.</p><form method="post"><button name="decision" value="approve">Approve fixture audience access</button><button name="decision" value="deny">Cancel fixture access</button></form></html>`);
});
merchant.listen(4192, "127.0.0.1"); provider.listen(4193, "127.0.0.1");
console.log(`Synthetic ${providerName} OAuth: http://localhost:4192/app/advertising`);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { merchant.close(); provider.close(); });
