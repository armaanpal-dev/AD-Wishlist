// Read-only compatibility check against Shopify's public schema, never a shop.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { buildClientSchema, getIntrospectionQuery, parse, validate } from "graphql";

const version = process.argv[2] || "2026-04";
if (!/^20\d{2}-(01|04|07|10)$/.test(version)) throw new Error("Choose a stable Shopify API version");
const response = await fetch(`https://shopify.dev/admin-graphql-direct-proxy/${version}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: getIntrospectionQuery() }), signal: AbortSignal.timeout(30000), redirect: "error" });
if (!response.ok) throw new Error(`Public schema fetch failed: HTTP ${response.status}`);
const json = await response.json();
if (json.errors?.length || !json.data?.__schema) throw new Error("Public schema was incomplete");
const schema = buildClientSchema(json.data);
let checked = 0, failed = 0, dynamic = 0;
async function inspect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) { await inspect(filename); continue; }
    if (!/\.[jt]sx?$/.test(filename)) continue;
    const source = ts.createSourceFile(filename, await readFile(filename, "utf8"), ts.ScriptTarget.Latest, true, filename.endsWith("x") ? ts.ScriptKind.JSX : ts.ScriptKind.JS);
    const visit = node => {
      if (ts.isTemplateExpression(node) && /^\s*(?:#graphql\s*)?(query|mutation)\b/.test(node.head.text)) dynamic++;
      if ((ts.isNoSubstitutionTemplateLiteral(node) || ts.isStringLiteral(node)) && /^\s*(?:#graphql\s*)?(query|mutation)\b/.test(node.text)) {
        checked++;
        try {
          const errors = validate(schema, parse(node.text));
          if (errors.length) { failed++; console.error(`${filename}: ${errors.map(error => error.message).join("; ")}`); }
        } catch { failed++; console.error(`${filename}: document could not be parsed`); }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
}
await inspect(path.resolve("app"));
console.log(`Admin ${version}: ${checked} static documents checked, ${failed} failed, ${dynamic} dynamic documents require runtime verification. Variable values, permissions and live behavior are not checked.`);
if (!checked || failed) process.exitCode = 1;
