import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { recoveryEmail, sendBrevoEmail } from "../app/utils/email.server.js";
import { load, root } from "./helpers/modules.mjs";
import { resolveEmailSettings } from "../app/utils/brevo-config.server.js";
import { brevoKey, sealBrevoKey } from "../app/utils/brevo-account.server.js";

const settings = { brevoApiKey: "test-only-key", emailSender: "sender@example.test", emailSenderName: "Fixture store" };
test("environment credentials apply only to the configured merchant and database keys take priority", () => {
  const environment = { BREVO_SHOP: "fixture.myshopify.com", BREVO_API_KEY: "test-env-key", BREVO_SENDER_EMAIL: "sender@example.test", BREVO_SENDER_NAME: "Fixture Brand" };
  assert.equal(resolveEmailSettings({}, "other.myshopify.com", environment).brevoApiKey, undefined);
  assert.equal(resolveEmailSettings({}, "fixture.myshopify.com", environment).brevoApiKey, "test-env-key");
  assert.equal(resolveEmailSettings({ brevoApiKey: "test-db-key" }, "fixture.myshopify.com", environment).brevoApiKey, "test-db-key");
  assert.equal(resolveEmailSettings({}, "fixture.myshopify.com", environment).emailSenderName, "Fixture Brand");
});
test("Brevo adapter sends plain-text content with credentials only in headers", async () => {
  let request;
  const ok = await sendBrevoEmail(settings, { to: "recipient@example.test", subject: "Wishlist reminder", text: "Product <script> content", uniqueId: "job-1" }, async (url, options) => { request = { url, ...options }; return { ok: true }; });
  assert.equal(ok, true); assert.equal(request.url, "https://api.brevo.com/v3/smtp/email"); assert.equal(request.headers["api-key"], settings.brevoApiKey);
  const body = JSON.parse(request.body); assert.equal(body.textContent, "Product <script> content"); assert.equal(body.headers.IdempotencyKey, "job-1"); assert.equal(body.htmlContent, undefined); assert.ok(!request.body.includes(settings.brevoApiKey));
});
test("invalid configuration never sends, and outages or quota failures return false", async () => {
  let calls = 0; const transport = async () => { calls++; return { ok: false }; };
  const message = { to: "recipient@example.test", subject: "Wishlist", text: "Saved product" };
  assert.equal(await sendBrevoEmail({}, message, transport), false); assert.equal(await sendBrevoEmail(settings, { ...message, to: "bad\naddress" }, transport), false); assert.equal(calls, 0);
  assert.equal(await sendBrevoEmail(settings, message, transport), false); assert.equal(await sendBrevoEmail(settings, message, async () => { throw new Error("offline"); }), false);
});
test("recovery emails include a shop-bound product link and unsubscribe link", () => {
  const result = recoveryEmail({ shop: "fixture.myshopify.com", item: { variantId: "22", variantItem: { product_title: "Dress", product_handle: "dress" } }, hours: 168, unsubscribeToken: "a".repeat(48) });
  assert.match(result.text, /https:\/\/fixture.myshopify.com\/products\/dress\?variant=22/); assert.match(result.text, /\/apps\/wishlist\/unsubscribe\?token=/); assert.match(result.subject, /Still thinking/);
});
test("unsubscribe is POST-only, token-bound, and isolated to the signed shop", async () => {
  let query;
  const api = await load("app/routes/api.unsubscribe.jsx", {
    [path.join(root, "app/db.server.js")]: { default: { emailPreference: { updateMany: async input => { query = input; } } } },
    [path.join(root, "app/utils/storefront.server.js")]: { authenticateStorefront: async () => ({ shop: "fixture.myshopify.com" }), privateHeaders: { "Cache-Control": "private, no-store" } },
  });
  const url = `https://app.test?token=${"a".repeat(48)}`;
  const page = await api.loader({ request: new Request(url) }); assert.equal(page.status, 200); assert.equal(query, undefined); assert.match(await page.text(), /method="post"/);
  const response = await api.action({ request: new Request(url, { method: "POST" }) }); assert.equal(response.status, 200); assert.equal(query.where.wishlist.shop, "fixture.myshopify.com"); assert.equal(query.data.subscribed, false);
  await assert.rejects(api.action({ request: new Request("https://app.test?token=bad", { method: "POST" }) }), error => error.status === 400);
});

test("a saved Brevo key is encrypted for one store, and older plain-text keys still work", () => {
  const before = process.env.RECOVERY_CREDENTIAL_KEY;
  try {
    process.env.RECOVERY_CREDENTIAL_KEY = Buffer.alloc(32, 7).toString("base64");
    const sealed = sealBrevoKey("xkeysib-fixture", "fixture.myshopify.com");
    assert.doesNotMatch(sealed, /xkeysib|fixture/);
    assert.equal(brevoKey({ shop: "fixture.myshopify.com", brevoApiKey: sealed }), "xkeysib-fixture");
    assert.equal(resolveEmailSettings({ brevoApiKey: sealed }, "fixture.myshopify.com", {}).brevoApiKey, "xkeysib-fixture", "recovery emails read it too");
    assert.equal(brevoKey({ shop: "other.myshopify.com", brevoApiKey: sealed }), "", "another store cannot use it");
    process.env.RECOVERY_CREDENTIAL_KEY = Buffer.alloc(32, 8).toString("base64");
    assert.equal(brevoKey({ shop: "fixture.myshopify.com", brevoApiKey: sealed }), "", "an unreadable key counts as not connected");
    assert.equal(brevoKey({ shop: "fixture.myshopify.com", brevoApiKey: "xkeysib-older" }), "xkeysib-older");
    assert.equal(brevoKey(null), "");
  } finally { if (before === undefined) delete process.env.RECOVERY_CREDENTIAL_KEY; else process.env.RECOVERY_CREDENTIAL_KEY = before; }
});
