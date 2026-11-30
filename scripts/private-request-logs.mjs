import morgan from "morgan";

// OAuth codes, signatures, customer search and bearer links can occur in queries.
// Preserve route/status/timing diagnostics without logging query strings.
export function requestLogPath(request) {
  return String(request.originalUrl || request.url || "/").split(/[?#]/, 1)[0].replace(/[\r\n]/g, "");
}
morgan.token("url", requestLogPath);
