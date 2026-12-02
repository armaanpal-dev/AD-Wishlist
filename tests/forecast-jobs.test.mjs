import test from "node:test";
import assert from "node:assert/strict";
import { forecastFixture } from "./helpers/forecast-job-fixture.mjs";

test("forecast queue creates an audit receipt satisfying the real Prisma required fields", async () => {
  const f = await forecastFixture();
  const job = await f.api.queueForecast(f.shop, "42", f.now());
  assert.equal(job.status, "queued"); assert.equal(f.state.audits.length, 1);
  assert.equal(f.state.audits[0].action, "forecast_requested"); assert.deepEqual(Object.keys(f.state.audits[0].details), []);
});

test("forecast audit write failure rolls back the queued job", async () => {
  const f = await forecastFixture(); f.state.failAudit = true;
  await assert.rejects(f.api.queueForecast(f.shop, "42", f.now()), /Synthetic audit write failure/);
  assert.equal(f.state.jobs.length, 0); assert.equal(f.state.audits.length, 0);
});

test("background forecasts resume beyond interactive order/variant limits and paginate completed results", async () => {
  const f = await forecastFixture(560);
  for (let i = 0; i < 220; i++) f.rows[i].lines = [{ id: `gid://shopify/LineItem/${i + 1}`, currentQuantity: 2, variant: { id: `gid://shopify/ProductVariant/${100 + i}` } }];
  await f.api.queueForecast(f.shop, "42", f.now());
  await f.run({ maxSteps: 1 }); assert.equal(f.state.jobs[0].orders, 0);
  const pending = await f.api.loadBackgroundForecast(f.shop, f.admin, new URLSearchParams(), f.now()); assert.equal(pending.available, false);
  await f.finish(); assert.equal(f.state.jobs[0].orders, 560); assert.equal(f.state.seen.length, 0); assert.equal(f.state.series.filter(row => row.kind === "variant").length, 221);
  const first = await f.api.loadBackgroundForecast(f.shop, f.admin, new URLSearchParams(), f.now());
  assert.equal(first.available, true); assert.equal(first.revenue[0].next7, 1400); assert.equal(first.variants.length, 50); assert.equal(first.hasNext, true);
  const second = await f.api.loadBackgroundForecast(f.shop, f.admin, new URLSearchParams({ after: first.next }), f.now());
  assert.equal(second.variants.length, 50); assert.ok(!second.variants.some(row => first.variants.some(old => old.id === row.id)));
  assert.equal((await f.api.loadBackgroundForecast("other.myshopify.com", f.admin, new URLSearchParams(), f.now())).job, null);
});

test("large line-item orders commit pages once and subtotal once across worker resumptions", async () => {
  const f = await forecastFixture(1);
  f.rows[0].lines = Array.from({ length: 205 }, (_, i) => ({ id: `gid://shopify/LineItem/${i + 1}`, currentQuantity: 1, variant: { id: "gid://shopify/ProductVariant/22" } }));
  await f.api.queueForecast(f.shop, "42", f.now());
  await f.run({ maxSteps: 2 }); assert.equal(f.state.jobs[0].orders, 0);
  assert.equal(f.state.series.find(row => row.kind === "variant").days.reduce((a, b) => a + b), 100);
  await f.finish(); assert.equal(f.state.jobs[0].orders, 1);
  assert.equal(f.state.series.find(row => row.kind === "variant").days.reduce((a, b) => a + b), 205);
  assert.equal(f.state.series.find(row => row.kind === "currency").days.reduce((a, b) => a + b), 20);
});

test("larger synthetic catalog resumes 1,120 orders and traverses every page of 2,240 variants without gaps", async () => {
  const f = await forecastFixture(1120);
  for (let i = 0; i < f.rows.length; i++) f.rows[i].lines = [1, 2].map((quantity, part) => ({
    id: `gid://shopify/LineItem/${i * 2 + part + 1}`, currentQuantity: quantity,
    variant: { id: `gid://shopify/ProductVariant/${i * 2 + part + 1}` },
  }));
  await f.api.queueForecast(f.shop, "42", f.now());
  await f.run({ maxSteps: 11 });
  assert.equal(f.state.jobs[0].status, "running"); assert.ok(f.state.jobs[0].orders < 1120);
  await f.finish(); assert.equal(f.state.jobs[0].orders, 1120); assert.equal(f.state.seen.length, 0);
  assert.equal(f.state.series.filter(row => row.kind === "variant").reduce((sum, row) => sum + row.days.reduce((total, count) => total + count, 0), 0), 3360);
  const variants = new Set(); let after = "", pages = 0;
  do {
    const report = await f.api.loadBackgroundForecast(f.shop, f.admin, new URLSearchParams(after ? { after } : {}), f.now());
    assert.equal(report.available, true); assert.equal(report.revenue[0].next7, 2800);
    for (const row of report.variants) { assert.ok(!variants.has(row.id), "A variant must appear on exactly one page"); variants.add(row.id); }
    after = report.hasNext ? report.next : ""; pages++;
    assert.ok(pages <= 45, "Pagination must finish at the expected catalog size");
  } while (after);
  assert.equal(pages, 45); assert.equal(variants.size, 2240);
  for (let i = 1; i <= 2240; i++) assert.ok(variants.has(`gid://shopify/ProductVariant/${i}`));
});

test("failed atomic page write retries from its old cursor without duplicated aggregates", async () => {
  const f = await forecastFixture(1); await f.api.queueForecast(f.shop, "42", f.now());
  await f.run({ maxSteps: 1 }); f.state.failWrite = true;
  assert.equal((await f.run()).status, "retry_or_failed"); assert.equal(f.state.series.length, 0); assert.equal(f.state.seen.length, 0); assert.equal(f.state.jobs[0].orders, 0);
  f.advance(60000); await f.finish(); assert.equal(f.state.jobs[0].status, "completed");
  assert.equal(f.state.series.find(row => row.kind === "variant").days.reduce((a, b) => a + b), 2);
});

test("cancel and new generation stop old workers and clear partial history", async () => {
  const f = await forecastFixture(1); await f.api.queueForecast(f.shop, "42", f.now());
  await f.run({ maxSteps: 1 });
  const transport = f.admin.graphql;
  f.admin.graphql = async (...args) => { const response = await transport(...args); await f.api.cancelForecast(f.shop); return response; };
  assert.equal((await f.run()).status, "changed"); assert.equal(f.state.jobs[0].status, "cancelled"); assert.equal(f.state.series.length, 0);
  await assert.rejects(f.api.queueForecast(f.shop, "42", f.now()), error => error.status === 429);
  f.advance(60000); f.admin.graphql = transport; await f.api.queueForecast(f.shop, "42", f.now()); await f.finish(); assert.equal(f.state.jobs[0].status, "completed");
});

test("leased worker is skipped and erased jobs cannot be recreated by in-flight responses", async () => {
  const f = await forecastFixture(1); await f.api.queueForecast(f.shop, "42", f.now());
  f.state.jobs[0].lockedUntil = new Date(f.now().getTime() + 120000); assert.equal((await f.run()).status, "busy_or_idle");
  f.advance(120000); await f.run({ maxSteps: 1 });
  const transport = f.admin.graphql;
  f.admin.graphql = async (...args) => { const response = await transport(...args); await f.db.forecastJob.deleteMany({ where: { shop: f.shop } }); return response; };
  assert.equal((await f.run()).status, "changed"); assert.equal(f.state.jobs.length, 0); assert.equal(f.state.series.length, 0);
});

for (const mode of ["edited order", "duplicate lines", "duplicate orders", "bad cursor", "permission"]) test(`background history withholds results: ${mode}`, async () => {
  const f = await forecastFixture(21), transport = f.admin.graphql;
  f.admin.graphql = async (query, options) => {
    const response = await transport(query, options), data = await response.json();
    if (mode === "permission") return { json: async () => ({ errors: [{ message: "private provider diagnostic" }] }) };
    if (mode === "edited order" && data.data.order) data.data.order.updatedAt = "2020-01-01T00:00:00Z";
    if (mode === "duplicate lines" && data.data.order) data.data.order.lineItems.nodes.push(data.data.order.lineItems.nodes[0]);
    if (mode === "duplicate orders" && data.data.orders && options.variables.after) data.data.orders.nodes = [f.rows[0]];
    if (mode === "bad cursor" && data.data.orders) data.data.orders.pageInfo.endCursor = null;
    return { json: async () => data };
  };
  await f.api.queueForecast(f.shop, "42", f.now()); await f.finish(); assert.equal(f.state.jobs[0].status, "failed");
  const report = await f.api.loadBackgroundForecast(f.shop, f.admin, new URLSearchParams(), f.now()); assert.equal(report.available, false); assert.equal(report.variants, undefined); assert.doesNotMatch(JSON.stringify(report), /private provider/);
});

test("stale UTC-day results are not presented as a new next-week forecast", async () => {
  const f = await forecastFixture(56); await f.api.queueForecast(f.shop, "42", f.now()); await f.finish(); f.advance(86400000);
  const report = await f.api.loadBackgroundForecast(f.shop, f.admin, new URLSearchParams(), f.now()); assert.equal(report.available, false); assert.match(report.reason, /earlier UTC day/);
});
