import test from "node:test";
import assert from "node:assert/strict";
import { metaCampaignFixture } from "./helpers/meta-campaign-fixture.mjs";
import { renderAdmin } from "./helpers/render-admin.mjs";

const hash = "a".repeat(32);
const form = values => new URLSearchParams({ accountId: "1234567890", ...values });
const imageForm = (type = "image/png", bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])) => {
  const fields = new FormData(); fields.set("accountId", "1234567890"); fields.set("confirmImageRights", "on"); fields.set("image", new Blob([bytes], { type }), "synthetic.png"); return fields;
};

test("Meta image library reads only connected account and returns bounded names/hashes and opaque cursor", async () => {
  const f = await metaCampaignFixture();
  const calls = [];
  const transport = async (url, options) => {
    calls.push({ url: new URL(url), options });
    if (url.includes("/adimages?")) return Response.json({ data: [{ hash, name: "Synthetic image", url: "https://untrusted.test/ignored" }], paging: { next: "https://untrusted.test/never-follow", cursors: { after: "opaque_cursor==" } } });
    return f.transport(url, options);
  };
  const result = await f.assets.listMetaCampaignImages(f.context, form({ after: "previous_cursor" }), f.now(), transport);
  assert.equal(result.assets.accountId, "1234567890"); assert.equal(result.assets.images[0].hash, hash); assert.equal(result.assets.images[0].url, undefined); assert.equal(result.assets.after, "opaque_cursor==");
  assert.equal(calls.length, 2); assert.ok(calls.every(call => call.options.method === "GET" && call.url.hostname === "graph.facebook.com"));
  assert.equal(calls[1].url.searchParams.get("after"), "previous_cursor"); assert.equal(calls[1].url.searchParams.get("limit"), "50");
  await assert.rejects(f.assets.listMetaCampaignImages(f.context, form({ after: "https://attacker.test" }), f.now(), transport), error => error.status === 400);
});

test("image access rejects roles, rollout, unpaid plans and changed or erased connections before provider calls", async () => {
  for (const mode of ["role", "rollout", "paid", "account", "erased", "version", "foreign shop"]) {
    const f = await metaCampaignFixture();
    if (mode === "role") f.context.access.role = "analyst";
    if (mode === "rollout") f.state.rollout = false;
    if (mode === "paid") f.state.paid = false;
    if (mode === "account") f.state.connection.accountId = "999";
    if (mode === "erased") f.state.connection.eraseRequestedAt = f.now();
    if (mode === "version") f.state.connection.apiVersion = "v26.0";
    if (mode === "foreign shop") f.context.session.shop = "other.myshopify.com";
    await assert.rejects(f.assets.listMetaCampaignImages(f.context, form(), f.now(), f.transport), error => error instanceof Response);
    await assert.rejects(f.assets.uploadMetaCampaignImage(f.context, imageForm(), f.now(), f.transport), error => error instanceof Response);
    assert.equal(f.state.calls.length, 0, mode);
  }
});

test("image library refuses malformed results and never follows provider paging URLs", async () => {
  for (const payload of [{}, { data: [{ hash: "invalid" }] }, { data: Array(51).fill({ hash }) }, { data: [], paging: { next: "https://attacker.test", cursors: { after: "invalid/cursor" } } }]) {
    const f = await metaCampaignFixture();
    await assert.rejects(f.assets.listMetaCampaignImages(f.context, form(), f.now(), (url, options) => url.includes("/adimages?") ? Response.json(payload) : f.transport(url, options)));
  }
});

test("image upload sends bytes only to connected Meta account, audits identifier, creates no campaign", async () => {
  const f = await metaCampaignFixture(); let uploads = 0;
  const result = await f.assets.uploadMetaCampaignImage(f.context, imageForm(), f.now(), async (url, options) => {
    if (options.method !== "POST") return f.transport(url, options);
    uploads++; assert.equal(new URL(url).pathname, "/v27.0/act_1234567890/adimages");
    const body = new URLSearchParams(options.body); assert.equal(Buffer.from(body.get("bytes"), "base64").length, 12); assert.ok(body.get("appsecret_proof")); assert.equal(body.has("filename"), false);
    return Response.json({ images: { bytes: { hash, url: "https://untrusted.test/ignored" } } });
  });
  assert.equal(uploads, 1); assert.equal(result.uploadedImage.hash, hash); assert.equal(result.uploadedImage.accountId, "1234567890"); assert.equal(f.state.drafts.length, 0); assert.equal(f.state.remote.size, 0);
  assert.equal(f.state.audits[0].action, "meta_image_uploaded"); assert.deepEqual(Object.keys(f.state.audits[0].details).sort(), ["accountId", "hash"]);
});

test("upload requires rights and validates size, MIME and signature before provider access", async () => {
  const f = await metaCampaignFixture(), missingRights = imageForm(); missingRights.delete("confirmImageRights");
  const oversized = imageForm("image/png", Buffer.alloc(f.assets.META_IMAGE_BYTES + 1));
  for (const fields of [missingRights, oversized, imageForm("image/svg+xml"), imageForm("image/png", Buffer.alloc(12)), imageForm("image/jpeg"), imageForm("image/png", Buffer.alloc(2))]) {
    await assert.rejects(f.assets.uploadMetaCampaignImage(f.context, fields, f.now(), f.transport), error => error.status === 400);
  }
  assert.equal(f.state.calls.length, 0);
});

test("lost or malformed upload receipts and failed local audit require library review before retry", async () => {
  for (const mode of ["timeout", "malformed", "audit"]) {
    const f = await metaCampaignFixture();
    if (mode === "audit") f.db.auditEntry.create = async () => { throw new Error("Synthetic database failure"); };
    await assert.rejects(f.assets.uploadMetaCampaignImage(f.context, imageForm(), f.now(), async (url, options) => {
      if (options.method !== "POST") return f.transport(url, options);
      if (mode === "timeout") throw new Error("Synthetic lost response");
      return Response.json(mode === "malformed" ? {} : { images: { bytes: { hash } } });
    }), error => error.status === 409);
    assert.equal(f.state.drafts.length, 0);
  }
});

test("campaign form parser bounds streamed bodies before multipart parsing and accepts valid upload", async () => {
  const f = await metaCampaignFixture();
  const parsed = await f.assets.readMetaCampaignForm(new Request("https://app.test", { method: "POST", body: imageForm() }));
  assert.equal(parsed.get("image").size, 12);
  await assert.rejects(f.assets.readMetaCampaignForm(new Request("https://app.test", { method: "POST", headers: { "Content-Length": "999999999" }, body: "tiny" })), error => error.status === 413);
  let cancelled = false;
  const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(f.assets.META_IMAGE_BYTES + 65537)); }, cancel() { cancelled = true; } });
  await assert.rejects(f.assets.readMetaCampaignForm(new Request("https://app.test", { method: "POST", body, duplex: "half" })), error => error.status === 413);
  assert.equal(cancelled, true);
  await assert.rejects(f.assets.readMetaCampaignForm(new Request("https://app.test", { method: "POST", headers: { "Content-Type": "multipart/form-data" }, body: "broken" })), error => error.status === 400);
});

test("campaign screen exposes account image picker and rights-confirmed upload only to enabled managers", async () => {
  const f = await metaCampaignFixture(), data = { drafts: [], canManage: true, ready: true, rolloutEnabled: true, connection: f.state.connection };
  const html = await renderAdmin("app.ad-campaigns", data, { assets: { accountId: "1234567890", images: [{ hash, name: "Synthetic <name>" }], after: "next" } });
  assert.match(html, /name="intent" value="uploadImage"/); assert.match(html, /enctype="multipart\/form-data"/i); assert.match(html, /name="confirmImageRights" required/); assert.match(html, /Synthetic &lt;name&gt;/); assert.match(html, /<datalist id="ad-account-images">/);
  const uploaded = await renderAdmin("app.ad-campaigns", data, { uploadedImage: { accountId: "1234567890", hash }, assetMessage: "Uploaded" });
  assert.match(uploaded, new RegExp(`id="ad-imageHash"[^>]*value="${hash}"`));
  for (const overrides of [{ canManage: false }, { rolloutEnabled: false }, { ready: false }]) {
    const blocked = await renderAdmin("app.ad-campaigns", { ...data, ...overrides }); assert.doesNotMatch(blocked, /name="intent" value="uploadImage"/);
  }
});
