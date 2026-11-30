import { authenticate } from "../shopify.server";
import { authorizeAdminContext } from "../utils/access.server";
import { beginGoogleOAuth, googleConnectionInput, oauthHeaders } from "../utils/ad-oauth.server";

// Top-level entry avoids depending on third-party cookies inside Shopify's iframe.
export async function loader({ request }) {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: oauthHeaders });
  const context = await authenticate.admin(request);
  const authorization = new URL("/app/advertising", request.url);
  const verified = await authorizeAdminContext(context, new Request(authorization, { headers: request.headers }));
  const result = await beginGoogleOAuth(verified, googleConnectionInput(new URL(request.url).searchParams));
  return new Response(null, { status: 302, headers: { ...oauthHeaders, Location: result.url, "Set-Cookie": result.cookie } });
}
