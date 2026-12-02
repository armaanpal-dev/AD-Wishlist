import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fetchAdminDownload, saveAdminDownload } from "../app/utils/admin-download.js";
import { load, root } from "./helpers/modules.mjs";

const baseUrl = "https://app.test/app/reports?days=30";
const headers = { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="wishlist-cohorts-30d.csv"' };
test("admin exports use the session-aware fetch and preserve the exact report query and bytes", async () => {
  let call;
  const file = await fetchAdminDownload("?download=cohorts&asOf=2026-12-02T00%3A00%3A00Z", { baseUrl, fetchImpl: async (...args) => { call = args; return new Response("header\n1", { headers }); } });
  assert.equal(new URL(call[0]).origin, "https://app.test"); assert.equal(new URL(call[0]).pathname, "/app/reports/download"); assert.equal(new URL(call[0]).searchParams.get("asOf"), "2026-12-02T00:00:00Z");
  assert.equal(call[1].credentials, "same-origin"); assert.equal(call[1].redirect, "error");
  assert.equal(file.filename, "wishlist-cohorts-30d.csv"); assert.equal(await file.blob.text(), "header\n1");
  for (const [type, extension] of [["application/json", "json"], ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"]]) {
    const result = await fetchAdminDownload("?download=1", { baseUrl, fetchImpl: async () => new Response(new Uint8Array([0, 1, 255]), { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="synthetic.${extension}"` } }) });
    assert.deepEqual([...new Uint8Array(await result.blob.arrayBuffer())], [0, 1, 255]);
  }
});

test("exports reject foreign URLs, login pages, failed responses and unsafe or mismatched filenames", async () => {
  let calls = 0;
  for (const href of ["https://other.test/app/reports", "//other.test/app/reports", "javascript:alert(1)", "/auth/login", "/app/team", "https://user:password@app.test/app/reports"]) {
    await assert.rejects(fetchAdminDownload(href, { baseUrl, fetchImpl: () => { calls++; } }));
  }
  assert.equal(calls, 0);
  const cases = [
    new Response("private diagnostic", { status: 403, headers }),
    new Response("Log in", { headers: { "Content-Type": "text/html" } }),
    new Response("{}", { headers: { "Content-Type": "application/json" } }),
    new Response("partial", { status: 206, headers }),
    new Response("bad", { headers: { ...headers, "Content-Disposition": 'attachment; filename="../../other.csv"' } }),
    new Response("bad", { headers: { ...headers, "Content-Disposition": 'attachment; filename="other.html"' } }),
    new Response("bad", { headers: { ...headers, "Content-Length": String(26 * 1024 * 1024) } }),
  ];
  for (const response of cases) await assert.rejects(fetchAdminDownload("?download=cohorts", { baseUrl, fetchImpl: async () => response }), error => !/private diagnostic|password|<html>/.test(error.message));
});

test("chunked oversized exports cancel their stream before a browser file is created", async () => {
  let cancelled = false;
  const stream = new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)); }, cancel() { cancelled = true; } });
  await assert.rejects(fetchAdminDownload("?download=cohorts", { baseUrl, fetchImpl: async () => new Response(stream, { headers }) }));
  assert.equal(cancelled, true);
});

test("browser saving uses only the downloaded blob and cleans up its temporary link and URL", () => {
  const events = [], anchor = { click() { events.push("click"); }, remove() { events.push("remove"); } };
  saveAdminDownload({ filename: "synthetic.csv", blob: new Blob(["synthetic"]) }, {
    document: { createElement: () => anchor, body: { append() { events.push("append"); } } },
    urls: { createObjectURL: () => "blob:synthetic", revokeObjectURL(url) { events.push(url); } },
    schedule(callback, delay) { assert.equal(delay, 60000); callback(); },
  });
  assert.equal(anchor.href, "blob:synthetic"); assert.equal(anchor.download, "synthetic.csv");
  assert.deepEqual(events, ["append", "click", "remove", "blob:synthetic"]);
});

test("download control intercepts document navigation and never displays a private transport error", async () => {
  const states = []; let fail = false, saved = 0, prevented = 0;
  const api = await load("app/components/AdminDownload.js", {
    react: { createElement: (type, props, ...children) => ({ type, props, children }), useState: value => [value, next => states.push(next)] },
    [path.join(root, "app/utils/admin-download.js")]: { fetchAdminDownload: async () => { if (fail) throw new Error("private provider diagnostic"); return { filename: "synthetic.csv" }; }, saveAdminDownload: () => { saved++; } },
  });
  const event = { preventDefault() { prevented++; } };
  const component = api.AdminDownload({ href: "?download=cohorts", children: "Export CSV" });
  await component.children[0].props.onClick(event); assert.equal(prevented, 1); assert.equal(saved, 1);
  fail = true; await component.children[0].props.onClick(event);
  assert.equal(saved, 1); assert.equal(states.at(-1), false);
  assert.ok(states.some(value => typeof value === "string" && value.includes("Download unavailable")));
  assert.ok(!states.some(value => String(value).includes("private provider diagnostic")));
});
