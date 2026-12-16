import { authenticate } from "../shopify.server";
import { authorizeAdminContext } from "./access.server";
import { adOAuthConfig, adOAuthConnectionInput, beginAdOAuth, oauthHeaders } from "./ad-oauth.server";
import { oauthFailureResponse } from "./oauth-response.server";

export const rejectOAuthGet = () => new Response(null, { status: 405, headers: { ...oauthHeaders, Allow: "POST" } });

// A top-level GET loses App Bridge authentication. Verify a fresh token supplied
// in a same-origin form body, then establish the first-party callback cookie.
export async function launchAdOAuth(provider, request) {
  if (request.method !== "POST") return rejectOAuthGet();
  try {
    const config = adOAuthConfig(provider);
    if (!config) throw new Response("Provider sign-in is not configured.", { status: 503 });
    // The Origin header is the cross-site check. request.url is not compared: behind the host's
    // TLS proxy the app itself is reached over http, so it never equals the https address.
    if (request.headers.get("Origin") !== config.origin) throw new Response("Start this connection from the app.", { status: 403 });
    if (request.headers.get("Content-Type")?.split(";")[0] !== "application/x-www-form-urlencoded") throw new Response("Invalid connection request.", { status: 400 });
    const form = await request.formData();
    const token = form.get("sessionToken");
    if (form.getAll("sessionToken").length !== 1 || typeof token !== "string" || token.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw new Response("Reopen the app and try again.", { status: 401 });
    const headers = new Headers(request.headers);
    headers.set("Authorization", `Bearer ${token}`);
    headers.delete("Content-Length");
    headers.delete("Content-Type");
    const authenticatedRequest = new Request(request.url, { method: "POST", headers });
    const context = await authenticate.admin(authenticatedRequest);
    const verified = await authorizeAdminContext(context, new Request(new URL("/app/advertising", config.origin), { method: "POST", headers }));
    const result = await beginAdOAuth(provider, verified, adOAuthConnectionInput(provider, form));
    return new Response(null, { status: 302, headers: { ...oauthHeaders, Location: result.url, "Set-Cookie": result.cookie } });
  } catch (error) { return oauthFailureResponse(error, "Advertising", oauthHeaders); }
}
