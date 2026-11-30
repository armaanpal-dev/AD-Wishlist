import { authenticate } from "../shopify.server";
import { authorizeAdminContext } from "../utils/access.server";
import { beginPinterestOAuth, pinterestConnectionInput, oauthHeaders } from "../utils/ad-oauth.server";

export async function loader({ request }) {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: oauthHeaders });
  const context = await authenticate.admin(request);
  const authorization = new URL("/app/advertising", request.url);
  const verified = await authorizeAdminContext(context, new Request(authorization, { headers: request.headers }));
  const result = await beginPinterestOAuth(verified, pinterestConnectionInput(new URL(request.url).searchParams));
  return new Response(null, { status: 302, headers: { ...oauthHeaders, Location: result.url, "Set-Cookie": result.cookie } });
}
