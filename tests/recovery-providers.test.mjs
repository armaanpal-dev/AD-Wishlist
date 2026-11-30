import assert from "node:assert/strict";
import test from "node:test";
import { mailchimpConfigured, omnisendConfigured, sendRecoveryEvent } from "../app/utils/recovery-providers.server.js";
const settings = { mailchimpApiKey: "a".repeat(32) + "-us1", mailchimpAudienceId: "abc123", omnisendApiKey: "fixture_key_123456" };
const event = { email: "Test+Wishlist@EXAMPLE.test", properties: { recoveryHours: "72", productId: "11" }, jobId: "fixture-job", now: new Date("2026-10-27T00:00:00Z") };
test("provider configuration cannot inject destinations or headers", () => {
  assert.equal(mailchimpConfigured(settings.mailchimpApiKey, settings.mailchimpAudienceId), true); assert.equal(omnisendConfigured(settings.omnisendApiKey), true);
  for (const key of ["https://evil.test", "a".repeat(32) + "-us1.evil.test", "a".repeat(32) + "-us1\r\nX: secret"]) assert.equal(mailchimpConfigured(key, "abc123"), false);
  assert.equal(mailchimpConfigured(settings.mailchimpApiKey, "../members"), false); assert.equal(omnisendConfigured("x\r\nsecret"), false);
});
for (const provider of ["mailchimp", "omnisend"]) for (const mode of ["accepted", "unsubscribed", "missing", "outage", "post failure", "malformed", "wrong email"]) test(`${provider} recovery transport ${mode}`, async () => {
  const calls = []; let payloadReads = 0;
  const transport = async (url, options) => {
    calls.push({ url, options });
    if (mode === "outage") throw new Error("Do not expose credentials");
    if (options.method === "POST") return { ok: mode !== "post failure" };
    if (provider === "mailchimp") return { ok: mode !== "missing", status: mode === "missing" ? 404 : 200, json: async () => mode === "malformed" ? {} : { status: mode === "unsubscribed" ? "unsubscribed" : "subscribed", email_address: mode === "wrong email" ? "other@example.test" : event.email.toLowerCase() } };
    return { ok: true, json: async () => mode === "malformed" ? {} : { data: mode === "missing" ? [] : [{ identifiers: [{ type: "email", id: mode === "wrong email" ? "other@example.test" : event.email.toLowerCase(), channels: { email: { status: mode === "unsubscribed" ? "unsubscribed" : "subscribed" } } }] }] } };
  };
  assert.equal(await sendRecoveryEvent(settings, provider, { ...event, properties: async () => { payloadReads++; return event.properties; } }, transport), mode === "accepted" ? "accepted" : ["missing", "unsubscribed"].includes(mode) ? "skipped" : "retry");
  assert.equal(payloadReads, ["accepted", "post failure"].includes(mode) ? 1 : 0, "Offer creation must wait for the provider subscription check");
  const posts = calls.filter(call => call.options.method === "POST"); assert.equal(posts.length, ["accepted", "post failure"].includes(mode) ? 1 : 0);
  if (!posts.length) return;
  const body = JSON.parse(posts[0].options.body);
  assert.equal(body.properties.jobId, event.jobId); assert.equal(body.properties.recoveryHours, "72"); assert.equal(posts[0].options.redirect, "error");
  assert.ok(!posts[0].url.includes(settings.mailchimpApiKey));
  if (provider === "mailchimp") { assert.match(calls[0].url, /^https:\/\/us1\.api\.mailchimp\.com\/3\.0\/lists\/abc123\/members\/[a-f0-9]{32}$/); assert.equal(body.is_syncing, false); assert.equal(body.name, "wishlist_reminder"); assert.equal(typeof body.properties.productId, "string"); }
  else { assert.ok(calls[0].url.includes("test%2Bwishlist%40example.test")); assert.equal(body.contact.email, event.email.toLowerCase()); assert.equal(body.contact.optIns, undefined); assert.equal(body.eventName, "Wishlist Reminder"); assert.equal(posts[0].options.headers["Omnisend-Version"], "2026-03-15"); }
});
