import { finishTikTokOAuth, clearOAuthCookie, oauthHeaders } from "../utils/ad-oauth.server";
import { oauthFailureResponse } from "../utils/oauth-response.server";

export async function loader({ request }) {
  const headers = { ...oauthHeaders, "Set-Cookie": clearOAuthCookie("tiktok") };
  if (request.method !== "GET") return new Response(null, { status: 405, headers });
  try {
    return new Response(null, { status: 303, headers: { ...headers, Location: await finishTikTokOAuth(request) } });
  } catch (error) { return oauthFailureResponse(error, "TikTok", headers); }
}
