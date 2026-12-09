import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { load, root } from "./helpers/modules.mjs";

// Production 2026-12-10: POST /webhooks/app/uninstalled failed with Prisma P2028 ("Transaction
// not found") after about 6 s. Prisma's interactive transactions default to a 5 s limit, and
// shop erasure runs about 35 sequential queries from Railway (Singapore) to Supabase (Tokyo),
// so the deletion was rolled back. Erasure transactions must allow much longer.
function anyTable() {
  return new Proxy({}, { get: (_, method) => async () => (/^find(Unique|First)/.test(String(method)) ? null : String(method).startsWith("find") ? [] : { count: 0 }) });
}
const tx = new Proxy({}, { get: () => anyTable() });

for (const [name, run] of [["redactShop", api => api.redactShop("a.myshopify.com")], ["redactCustomer", api => api.redactCustomer("a.myshopify.com", "42")]]) {
  test(`${name} gives its erasure transaction more than Prisma's 5 s default`, async () => {
    let options;
    const api = await load("app/utils/privacy.server.js", { [path.join(root, "app/db.server.js")]: { default: { $transaction: (operation, given) => { options = given; return operation(tx); } } } });
    await run(api);
    assert.ok(options, "transaction options are passed");
    assert.ok(options.timeout >= 30_000, `timeout ${options.timeout}`);
    assert.ok(options.maxWait >= 10_000, `maxWait ${options.maxWait}`);
  });
}
