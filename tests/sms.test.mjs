import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { sealCredential, openCredential, credentialVaultReady } from "../app/utils/credential-vault.server.js";
import { sendRecoverySms, recoverySms } from "../app/utils/sms.server.js";
import { load, root } from "./helpers/modules.mjs";

const shop = "a.myshopify.com", token = "b".repeat(32);
test("credential encryption authenticates tenant, purpose, key and ciphertext", () => {
  const previous = process.env.RECOVERY_CREDENTIAL_KEY;
  try {
    delete process.env.RECOVERY_CREDENTIAL_KEY; assert.equal(credentialVaultReady(), false);
    assert.throws(() => sealCredential(token, shop, "twilio"));
    process.env.RECOVERY_CREDENTIAL_KEY = Buffer.alloc(32, 7).toString("base64");
    const encrypted = sealCredential(token, shop, "twilio");
    assert.ok(!encrypted.includes(token)); assert.notEqual(encrypted, sealCredential(token, shop, "twilio"));
    assert.equal(openCredential(encrypted, shop, "twilio"), token);
    for (const [value, tenant, purpose] of [[encrypted, "other.myshopify.com", "twilio"], [encrypted, shop, "other"], [encrypted.replace(/^v1\./, "v2."), shop, "twilio"], [encrypted.slice(0, -4), shop, "twilio"]]) assert.throws(() => openCredential(value, tenant, purpose), /reconnect/);
    process.env.RECOVERY_CREDENTIAL_KEY = Buffer.alloc(32, 8).toString("base64");
    assert.throws(() => openCredential(encrypted, shop, "twilio"), /reconnect/);
  } finally { if (previous === undefined) delete process.env.RECOVERY_CREDENTIAL_KEY; else process.env.RECOVERY_CREDENTIAL_KEY = previous; }
});
test("SMS transport stays on Twilio, encodes form data and never retries ambiguous requests", async () => {
  const previous = process.env.RECOVERY_CREDENTIAL_KEY;
  try {
    process.env.RECOVERY_CREDENTIAL_KEY = Buffer.alloc(32, 7).toString("base64");
    const settings = { twilioAccountSid: "AC" + "a".repeat(32), twilioFrom: "+15005550006", twilioTokenEncrypted: sealCredential(token, shop, "twilio") };
    for (const mode of ["accepted", "optout", "timeout", "malformed", "server", "failed status"]) {
      let calls = 0;
      const outcome = await sendRecoverySms(settings, shop, "+15005550009", "Fixture & only", async (url, options) => {
        calls++; assert.equal(url, `https://api.twilio.com/2010-04-01/Accounts/${settings.twilioAccountSid}/Messages.json`);
        assert.equal(options.redirect, "error"); assert.equal(new URLSearchParams(options.body).get("Body"), "Fixture & only");
        assert.equal(new URLSearchParams(options.body).get("To"), "+15005550009");
        if (mode === "timeout") throw new Error("timeout");
        return { ok: !["server", "optout"].includes(mode), json: async () => mode === "optout" ? { code: 21610 } : mode === "malformed" ? {} : { sid: "SM" + "c".repeat(32), status: mode === "failed status" ? "failed" : "queued" } };
      });
      assert.equal(calls, 1); assert.equal(outcome, mode === "accepted" ? "accepted" : mode === "optout" ? "skipped" : "failed");
    }
    assert.equal(await sendRecoverySms(settings, shop, "bad", "test", () => assert.fail("Invalid phone sent")), "failed");
    const body = recoverySms(shop, { variantId: "22", variantItem: { product_title: "Injected title", product_handle: "dress?x=y" } });
    assert.ok(body.includes("dress%3Fx%3Dy?variant=22")); assert.ok(body.includes("Reply STOP")); assert.ok(!body.includes("Injected"));
  } finally { if (previous === undefined) delete process.env.RECOVERY_CREDENTIAL_KEY; else process.env.RECOVERY_CREDENTIAL_KEY = previous; }
});

for (const mode of ["accepted", "unsubscribed", "email only", "missing phone", "failed", "skipped", "post-send database failure"]) test(`SMS recovery independent consent and terminal send marker: ${mode}`, async () => {
  const writes = [], sent = [], item = { id: "i1", variantId: "22", variantItem: { product_handle: "dress" }, wishlist: { id: "w1", customerId: "42" } };
  let failedFinalization = false;
  const db = { settings: { findUnique: async () => ({ recoveryEnabled: true, recoveryProvider: "twilio" }) }, recoveryJob: { findMany: async () => [{ id: "j1", itemId: "i1", hours: 24, attempts: 0, createdAt: new Date("2026-10-26") }], updateMany: async () => ({ count: 1 }), update: async query => { if (mode === "post-send database failure" && query.data.status === "sent" && !failedFinalization) { failedFinalization = true; throw new Error("Database timeout"); } writes.push(query.data); } }, wishlistItem: { findFirst: async () => item }, analytics: { findFirst: async () => null } };
  const api = await load("app/utils/recovery.server.js", {
    [path.join(root, "app/db.server.js")]: { default: db },
    [path.join(root, "app/shopify.server.js")]: { unauthenticated: { admin: async () => ({ admin: { graphql: async query => { assert.ok(query.includes("smsMarketingConsent")); assert.ok(!query.includes("emailMarketingConsent")); return { json: async () => ({ data: { customer: { phone: mode === "missing phone" ? null : "+15005550009", smsMarketingConsent: mode === "email only" ? null : { marketingState: mode === "unsubscribed" ? "UNSUBSCRIBED" : "SUBSCRIBED" }, emailMarketingConsent: { marketingState: "SUBSCRIBED" } } } }) }; } } }) } },
    [path.join(root, "app/utils/planLimit.server.js")]: { hasIntegrationAccess: async () => true },
    [path.join(root, "app/utils/channel-dispatch.server.js")]: { reserveChannelDispatch: async () => true },
    [path.join(root, "app/utils/sms.server.js")]: { smsConfigured: () => true, validSmsPhone: value => Boolean(value), recoverySms: () => "Fixture", sendRecoverySms: async () => { assert.equal(writes.at(-1).status, "failed"); sent.push(1); return ["failed", "skipped"].includes(mode) ? mode : "accepted"; } },
  });
  await api.runRecovery(shop, new Date("2026-10-27"));
  const excluded = ["unsubscribed", "email only", "missing phone"].includes(mode);
  assert.equal(sent.length, excluded ? 0 : 1);
  assert.equal(writes.at(-1).status, excluded || mode === "skipped" ? "skipped" : ["failed", "post-send database failure"].includes(mode) ? "failed" : "sent");
  assert.ok(!writes.some(row => row.status === "pending"));
});
