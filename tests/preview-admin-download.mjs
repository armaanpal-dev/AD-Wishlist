// Synthetic session bridge and export endpoints. Never contacts Shopify.
import { createServer } from "node:http";
import { build } from "esbuild";
import { spreadsheet } from "../app/utils/spreadsheet.server.js";
const bundle = await build({
  stdin: { contents: `import React from 'react'; import { createRoot } from 'react-dom/client'; import { AdminDownload } from './app/components/AdminDownload.js';
    const originalFetch = window.fetch.bind(window);
    window.fetch = (url, options = {}) => originalFetch(url, { ...options, headers: { ...Object.fromEntries(new Headers(options.headers)), 'X-Synthetic-Session': 'fixture' } });
    createRoot(document.getElementById('root')).render(React.createElement('main', null,
      React.createElement('h1', null, 'Synthetic authenticated downloads'),
      ...['csv', 'xlsx', 'json', 'html', 'forbidden'].map(format => React.createElement('p', {key:format}, React.createElement(AdminDownload, {href:'?download='+format}, 'Download '+format)))));`, resolveDir: process.cwd(), loader: "js" },
  bundle: true, write: false, platform: "browser", format: "esm", define: { "process.env.NODE_ENV": '"production"' },
});
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:4196");
  if (url.pathname === "/fixture.js") { res.setHeader("Content-Type", "text/javascript"); return res.end(bundle.outputFiles[0].contents); }
  const format = url.searchParams.get("download");
  if (format) {
    if (url.pathname !== "/app/reports/download") { res.setHeader("Content-Type", "text/html"); return res.end("<h1>Page routes render documents</h1>"); }
    if (req.headers["x-synthetic-session"] !== "fixture" || format === "forbidden") { res.statusCode = 403; return res.end("Synthetic private diagnostic"); }
    if (format === "html") { res.setHeader("Content-Type", "text/html"); return res.end("<h1>Log in</h1>"); }
    const type = { csv: "text/csv", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", json: "application/json" }[format];
    if (!type) { res.statusCode = 400; return res.end(); }
    res.setHeader("Content-Type", type); res.setHeader("Content-Disposition", `attachment; filename="synthetic.${format}"`);
    return res.end(format === "xlsx" ? spreadsheet([["Synthetic"], ["1"]]) : format === "json" ? '{"synthetic":true}' : "Synthetic\n1");
  }
  res.setHeader("Content-Type", "text/html");
  res.end('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Synthetic download verification</title><div id="root"></div><script type="module" src="/fixture.js"></script></html>');
});
server.listen(4196, "127.0.0.1", () => console.log("Synthetic downloads: http://127.0.0.1:4196/app/reports"));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.close());
