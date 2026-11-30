import { launchAdOAuth, rejectOAuthGet } from "../utils/ad-oauth-launch.server";

export const loader = rejectOAuthGet;
export const action = ({ request }) => launchAdOAuth("pinterest", request);
