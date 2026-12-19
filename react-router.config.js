import { readFileSync } from "node:fs";
import process from "node:process";

// React Router (7.18+) rejects a form POST when the browser's Origin differs from the URL
// the server sees. Railway ends HTTPS at its proxy and react-router-serve does not trust
// forwarded headers, so the server sees http:// and every admin Save failed with
// "Bad Request". The app's own public domain is therefore an allowed action origin.
// It comes from shopify.app.toml (application_url), plus SHOPIFY_APP_URL when the build
// has it, so a domain change in either place keeps forms working.
const hostOf = value => {
  try { return value ? new URL(value).host : null; } catch { return null; }
};

let tomlUrl = null;
try {
  tomlUrl = /^\s*application_url\s*=\s*"([^"]+)"/m.exec(readFileSync(new URL("./shopify.app.toml", import.meta.url), "utf8"))?.[1] ?? null;
} catch { /* The toml is always present in the repository and Docker build. */ }

const allowedActionOrigins = [...new Set([hostOf(tomlUrl), hostOf(process.env.SHOPIFY_APP_URL)].filter(Boolean))];

/** @type {import("@react-router/dev/config").Config} */
export default {
  allowedActionOrigins,
};
