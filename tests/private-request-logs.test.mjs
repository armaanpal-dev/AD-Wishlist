import assert from "node:assert/strict";
import test from "node:test";
import morgan from "morgan";
import { requestLogPath } from "../scripts/private-request-logs.mjs";

test("production request logger keeps route diagnostics while omitting OAuth codes and customer queries", () => {
  for (const originalUrl of ["/oauth/advertising/google/callback?code=synthetic-secret&state=synthetic-state", "/app/customers?search=synthetic-contact", "/apps/wishlist?signature=synthetic-signature"]) {
    const req = { method: "GET", originalUrl };
    assert.equal(requestLogPath(req), originalUrl.split("?")[0]);
    const log = morgan.compile(":method :url")(morgan, req, {});
    assert.equal(log, `GET ${originalUrl.split("?")[0]}`); assert.doesNotMatch(log, /synthetic/);
  }
});
