import { finishGoogleOAuth, clearOAuthCookie, oauthHeaders } from "../utils/ad-oauth.server";
import { oauthFailureResponse } from "../utils/oauth-response.server";

export async function loader({ request }) {
  const headers = { ...oauthHeaders, "Set-Cookie": clearOAuthCookie() };
  if (request.method !== "GET") return new Response(null, { status: 405, headers });
  try {
    return new Response(null, { status: 303, headers: { ...headers, Location: await finishGoogleOAuth(request) } });
  } catch (error) {
    // Never return provider payloads or reflect the request URL/code into HTML.
    return oauthFailureResponse(error, "Google", headers);
  }
}
