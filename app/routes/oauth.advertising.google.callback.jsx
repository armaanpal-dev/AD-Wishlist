import { finishGoogleOAuth, clearOAuthCookie, oauthHeaders } from "../utils/ad-oauth.server";

export async function loader({ request }) {
  const headers = { ...oauthHeaders, "Set-Cookie": clearOAuthCookie() };
  if (request.method !== "GET") return new Response(null, { status: 405, headers });
  try {
    return new Response(null, { status: 303, headers: { ...headers, Location: await finishGoogleOAuth(request) } });
  } catch (error) {
    // Never return provider payloads or reflect the request URL/code into HTML.
    const message = error instanceof Response ? await error.text() : "Connection failed. Return to Advertising and reconnect.";
    const escaped = message.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
    return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Google connection</title><main><h1>Google connection was not completed</h1><p>${escaped}</p><p><a href="/app/advertising">Return to Wishlist Growth advertising</a></p></main></html>`, { status: error instanceof Response ? error.status : 500, headers: { ...headers, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'" } });
  }
}
