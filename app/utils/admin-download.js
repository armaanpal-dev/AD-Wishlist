/* global globalThis */
const MAX_BYTES = 25 * 1024 * 1024;
const exportPages = new Set(["reports", "collection-reports", "customer-value", "campaigns", "campaign-profit", "segments", "agency", "data-requests", "customers"].map(page => `/app/${page}`));
const extensions = new Map([
  ["text/csv", "csv"],
  ["application/json", "json"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"],
]);
const fail = () => { throw new Error("Download unavailable. Refresh the app and try again. If it continues, check your access and the report's data limits."); };

// App Bridge adds the current session token to this same-origin fetch. A normal
// document link cannot send it and can save a login page in place of an export.
export async function fetchAdminDownload(href, { fetchImpl = globalThis.fetch, baseUrl = globalThis.location.href } = {}) {
  const base = new URL(baseUrl), url = new URL(href, base);
  const page = url.pathname.replace(/\/$/, "");
  if (url.origin !== base.origin || !exportPages.has(page) || url.username || url.password) fail();
  // Page routes render documents even when their loaders return attachments.
  // The matching component-free resource route returns the file response intact.
  url.pathname = `${page}/download`;
  const response = await fetchImpl(url.href, { credentials: "same-origin", redirect: "error", signal: AbortSignal.timeout(45000), headers: { Accept: [...extensions.keys()].join(", ") } });
  if (response.status !== 200 || response.redirected) fail();
  const type = (response.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  const disposition = response.headers.get("Content-Disposition") || "";
  const filename = /^attachment\s*;\s*filename="([a-zA-Z0-9_.-]{1,160})"\s*$/i.exec(disposition)?.[1];
  if (!extensions.has(type) || !filename || !filename.endsWith(`.${extensions.get(type)}`)) fail();
  const length = response.headers.get("Content-Length");
  if (length != null && (!/^\d+$/.test(length) || Number(length) > MAX_BYTES)) fail();
  if (!response.body) fail();
  const reader = response.body.getReader(), chunks = []; let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); fail(); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return { filename, blob: new Blob(chunks, { type }) };
}

export function saveAdminDownload({ filename, blob }, { document = globalThis.document, urls = globalThis.URL, schedule = globalThis.setTimeout } = {}) {
  const objectUrl = urls.createObjectURL(blob), anchor = document.createElement("a");
  try {
    anchor.href = objectUrl; anchor.download = filename; anchor.hidden = true;
    document.body.append(anchor); anchor.click();
  } finally {
    anchor.remove();
    // Keep the blob alive while the browser starts its download.
    schedule(() => urls.revokeObjectURL(objectUrl), 60000);
  }
}
