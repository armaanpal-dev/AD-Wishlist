import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import path from "node:path";
import "@shopify/shopify-app-react-router/adapters/node";
import { shopifyApp, ApiVersion, AppDistribution } from "@shopify/shopify-app-react-router/server";
import { Session } from "@shopify/shopify-api";
import { load, root } from "./helpers/modules.mjs";
import { setup, input } from "./helpers/oauth-fixture.mjs";
import { launchAdvertisingOAuth } from "../app/utils/ad-oauth-launch.js";

test("installed Shopify SDK authenticates the POST handoff without embedded URL parameters", async () => {
  const shop = "fixture.myshopify.com", secret = "synthetic-sdk-secret", apiKey = "synthetic-sdk-key";
  const session = new Session({ id: `offline_${shop}`, shop, state: "synthetic", isOnline: false, accessToken: "synthetic-offline", scope: "read_products" });
  const app = shopifyApp({ apiKey, apiSecretKey: secret, apiVersion: ApiVersion.October25, appUrl: "https://app.test", scopes: ["read_products"], distribution: AppDistribution.AppStore, sessionStorage: { loadSession: async id => id === session.id ? session : undefined, storeSession: async () => true, deleteSession: async () => true, deleteSessions: async () => true, findSessionsByShop: async () => [session] }, logger: { level: 0 } });
  const now = Math.floor(Date.now() / 1000);
  const encoded = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encoded({ alg: "HS256", typ: "JWT" })}.${encoded({ aud: apiKey, iss: `https://${shop}/admin`, dest: `https://${shop}`, sub: "42", exp: now + 60, nbf: now - 5, iat: now, sid: "synthetic-session" })}`;
  const token = `${unsigned}.${createHmac("sha256", secret).update(unsigned).digest("base64url")}`;
  const f = await setup(); let authenticated = 0;
  const route = await load("app/routes/oauth.advertising.google.start.jsx", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async request => { const result = await app.authenticate.admin(request); assert.equal(result.session.shop, shop); assert.equal(result.sessionToken.sub, "42"); authenticated++; return result; } } },
    [path.join(root, "app/utils/access.server.js")]: { authorizeAdminContext: async result => ({ ...result, access: { role: "owner", staffId: "42" } }) },
    [path.join(root, "app/utils/ad-oauth.server.js")]: f.api,
  });
  const denied = await route.action({ request: new Request("https://app.test/oauth/advertising/google/start", { method: "POST", headers: { Origin: "https://app.test" }, body: new URLSearchParams({ ...input, sessionToken: `${unsigned}.invalid-signature` }) }) });
  assert.equal(denied.status, 401); assert.equal(authenticated, 0); assert.equal(f.state.attempts.size, 0);
  assert.equal(denied.headers.has("Set-Cookie"), false);
  const response = await route.action({ request: new Request("https://app.test/oauth/advertising/google/start", { method: "POST", headers: { Origin: "https://app.test" }, body: new URLSearchParams({ ...input, sessionToken: token }) }) });
  assert.equal(response.status, 302); assert.equal(authenticated, 1);
  assert.equal(new URL(response.headers.get("Location")).origin, "https://accounts.google.com");
  assert.doesNotMatch(response.headers.get("Location"), new RegExp(token.replaceAll(".", "\\.")));
});

for (const origin of [null, "null", "https://attacker.test"]) test(`OAuth launch rejects untrusted origin ${origin} before authentication`, async () => {
  const f = await setup(); let calls = 0;
  const route = await load("app/routes/oauth.advertising.google.start.jsx", {
    [path.join(root, "app/shopify.server.js")]: { authenticate: { admin: async () => { calls++; } } },
    [path.join(root, "app/utils/access.server.js")]: { authorizeAdminContext() {} },
    [path.join(root, "app/utils/ad-oauth.server.js")]: f.api,
  });
  const response = await route.action({ request: new Request("https://app.test/oauth/advertising/google/start", { method: "POST", headers: origin ? { Origin: origin } : {}, body: new URLSearchParams({ ...input, sessionToken: "fixture.session.jwt" }) }) });
  assert.equal(response.status, 403); assert.equal(calls, 0); assert.equal(f.state.attempts.size, 0);
  assert.equal(response.headers.has("Set-Cookie"), false);
});

test("browser handoff posts only allowed destination fields and removes the token form", async () => {
  const forms = [];
  const browser = { location: { origin: "https://app.test" }, document: { body: { append: form => forms.push(form) }, createElement: () => ({ children: [], append(input) { this.children.push(input); }, submit() { this.submitted = true; }, remove() { this.removed = true; } }) } };
  const bridge = { idToken: async () => "fixture.session.jwt" };
  await launchAdvertisingOAuth("/oauth/advertising/meta/start?accountId=1&audienceId=2&apiVersion=v27.0&shop=spoof&evil=x", bridge, browser);
  assert.equal(forms[0].method, "POST"); assert.equal(forms[0].target, "_top"); assert.equal(forms[0].action, "/oauth/advertising/meta/start");
  assert.deepEqual(forms[0].children.map(item => item.name), ["sessionToken", "accountId", "audienceId", "apiVersion"]);
  assert.ok(forms[0].submitted && forms[0].removed);
  await assert.rejects(launchAdvertisingOAuth("https://attacker.test/oauth/advertising/meta/start", bridge, browser));
  assert.equal(forms.length, 1);
});
