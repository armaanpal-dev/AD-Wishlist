# Advertising account connections

Audience membership and advertising campaign management are separate features.
This implementation connects existing Google Ads customer lists through Data
Manager, Pinterest, Meta and TikTok customer lists through provider sign-in. It
does not create, activate or pay for ads. Manual-token connections remain supported.

## Google operator setup

1. Apply all database migrations, including `20261130020000_google_ad_oauth`,
   regenerate Prisma Client, and publish the matching backend.
2. Configure a Google Cloud web OAuth client and enable Data Manager API. Register
   the exact callback `https://<app-host>/oauth/advertising/google/callback` using
   the same HTTPS origin as `SHOPIFY_APP_URL`. Subpaths, query parameters and
   non-HTTPS origins are rejected by the app.
3. Configure server-side `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET` and the
   existing `RECOVERY_CREDENTIAL_KEY` encryption key. Keep private values out of
   source, documentation and browser fields. The key must remain available to
   decrypt saved credentials. Changing OAuth client credentials may require
   merchants to reconnect.
4. Request only `https://www.googleapis.com/auth/datamanager` for this audience
   integration. Configure designated test users during development and complete
   Google's OAuth verification requirements before external production use.
   The authorizing Google user must have access to the selected Ads destination.
5. Enable the intended verification store through `APP_ROADMAP_SHOPS`. Retain
   existing plan, role, customer-data terms and customer consent checks.
6. Use `npm start` or the production service bootstrap. Both preload the request
   logger that omits query strings. Configure reverse-proxy, CDN, load-balancer,
   tracing and error-reporting logs to omit callback query parameters as well;
   the app cannot redact infrastructure logs recorded before it receives a request.
   Never enable raw request/body logging for token endpoints.

Google sign-in is unavailable in the admin screen until operator credentials and
encryption are configured. No operator configuration or live Google authorization
has been performed as part of the local implementation.

## Pinterest operator setup

Apply all migrations, including `20261130030000_ad_refresh_expiry`, regenerate
Prisma Client and publish the matching backend. Configure the Pinterest app's
`PINTEREST_ADS_CLIENT_ID` and `PINTEREST_ADS_CLIENT_SECRET` on the server, alongside
the existing encryption key and exact HTTPS `SHOPIFY_APP_URL` origin. Register
`https://<app-host>/oauth/advertising/pinterest/callback` as its redirect URI.
Obtain the provider approval and account permissions needed for customer-list
operations before testing with the designated advertiser and existing list.

The authorization request asks for `ads:read` and `ads:write`; it does not ask for
billing, boards, pins or catalog permissions. These are advertising permissions,
so the provider consent screen is broader than this app's current membership-only
operations. The app still does not create or activate ads. Pinterest documents
HTTP Basic client authentication for its token endpoint; credentials stay in the
server's outbound header. The shared state/browser/role checks remain in place.
Google retains its PKCE flow; Pinterest's documented confidential-client flow does
not advertise PKCE parameters, so this implementation does not claim Pinterest
PKCE support.

The code requests continuous refresh for compatibility with older Pinterest apps.
It stores both access and refresh deadlines, rotates encrypted tokens under a
lease, and renews within three days of a refresh deadline even if access remains
valid. An expired or missing refresh deadline requires reconnection. Where the
provider supplies absolute and relative refresh expiry, the earlier deadline
wins. A failed exchange never extends a deadline speculatively. As with other
rotating-token systems, a crash after provider rotation but before database
persistence may require reconnection; the app cannot atomically commit a provider
response and its own database. Keep the worker running for enabled accounts and
pending removals. A long-unused paused connection may need reconnection.

No Pinterest credentials were configured, no real app approval/authorization was
performed, and no existing live list was changed during local implementation.

## Meta and TikTok operator setup

Apply `20261130040000_meta_oauth_version` with the complete migration chain and
regenerate Prisma Client before publishing. Both providers require server-side
client credentials, encryption, an exact HTTPS app origin, provider app approval,
and permission for the selected existing advertiser/audience.

For Meta configure `META_ADS_CLIENT_ID`, `META_ADS_CLIENT_SECRET`,
`META_ADS_CONFIG_ID` (Facebook Login for Business configuration) and
`META_ADS_API_VERSION` (the approved supported `vNN.0` version). Register
`https://<app-host>/oauth/advertising/meta/callback`. The version is pinned in the
attempt and destination; changing it during consent requires restarting. Configure
`ads_management` through the business configuration. The server inspects tokens
for app identity, validity, permission and expiry, verifies the audience's account,
and supplies app-secret proof for audience operations. An expiring user token is
exchanged for long-lived access; a reported zero expiry requires a verified
business identity. Meta has no refresh-token loop here. Verified access/data-access
deadlines are enforced and shown to staff; reconnect after expiry or revocation.

For TikTok configure `TIKTOK_ADS_CLIENT_ID` and `TIKTOK_ADS_CLIENT_SECRET` and
register `https://<app-host>/oauth/advertising/tiktok/callback`. Configure the
published Marketing API app permissions and authorized advertisers with TikTok.
The callback uses `auth_code`, not the separate `code`. The v2.0 confidential
exchange requests short-term tokens and advertiser IDs; the chosen advertiser
must be authorized. Access/refresh grants rotate with verified deadlines. Renewal
starts within two hours of access expiry because TikTok's refresh endpoint also
requires the old access token. Run the hourly worker; an expired old token or
revoked grant can require reconnection. Rotation cannot be atomic across TikTok
and this database, so a crash after upstream rotation may require reconnecting.
Neither provider has been configured or verified with a real account here.

## Merchant flow

Enter the provider account ID, an existing audience/list ID and the desired
segment. Google Ads requires a ten-digit account ID; the other providers accept
numeric account IDs. Choose the provider's **Connect** button, then **Continue**.
Continue obtains a fresh App Bridge session token and submits a same-origin form
POST into the full browser window. The token stays in the body, never the URL.
The server requires the exact app Origin, verifies the token through Shopify's
SDK and checks the current app role before issuing a ten-minute single-use
attempt and first-party cookie. GET/HEAD starts return 405. A bare top-level GET
cannot carry App Bridge authentication and previously bounced into Shopify Admin.

After provider consent, the callback verifies the first-party secure cookie, hashed
state, the provider-specific exchange, current app role, installed shop and rollout status. It stores tokens
encrypted for that store. New connections remain paused; separately confirm the
destination's customer-data terms and enable membership sync when ready.
Account/list eligibility is enforced by the provider during requests; an OAuth success
does not claim an audience was matched or an ad was delivered.

Reconnecting the same destination preserves existing segment and sync settings.
If the destination or saved credentials changed while authorization was open,
the callback refuses to overwrite them. Remove known memberships and delete an
empty connection before choosing another destination. Supplying a replacement manual token clears OAuth
refresh metadata; leaving that field blank retains the existing authentication.
Cancellation and invalid/expired attempts give a return link without changing
credentials. Starting another attempt for the same provider in the same browser
replaces that provider's nonce; finish the most recent attempt for each provider.

Google, Pinterest and TikTok access is renewed using an encrypted refresh token and a short
database lease. Revoked grants, provider outages and concurrent replacements fail
without replacing newer credentials. Pending removals can still use renewal after
sync is paused. Deleting an empty local connection removes its saved credentials;
it does not revoke the user's entire provider app grant across other stores. Users
can manage that grant in their provider account. Shop erasure invalidates pending
OAuth attempts and retains only credentials needed for existing bounded audience
cleanup before deleting the connection.

## Local verification

Run `node --experimental-vm-modules tests/preview-ad-oauth.mjs` for Google, or add
`pinterest`, `meta` or `tiktok` after the filename for that provider, and open
`http://localhost:4192/app/advertising`. Ports 4192/4193 simulate the merchant and
provider using the actual authorization service, route handlers and admin markup.
No Shopify session or provider account is used, and no external request is sent.
The authorization page in this fixture is clearly labelled synthetic.
Approval/cancellation, single-use state, browser-cookie binding, encryption,
permission changes, renewal and concurrent replacement are also covered by
`tests/ad-oauth.test.mjs`, `tests/pinterest-oauth.test.mjs` and
`tests/business-ad-oauth.test.mjs`. `tests/ad-oauth-launch.test.mjs` additionally
uses the installed Shopify SDK with a signed synthetic session and stored offline
session; it checks the POST handoff and foreign-origin rejection. The built-server
smoke checks rejection of all four provider callbacks and
query redaction in the actual production request logger. These tests do not prove
installed-store authentication, provider app approval, account eligibility or actual
provider delivery; those require the configured authorized test environment.

## Primary references

- [Google web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Data Manager API access and scope](https://developers.google.com/data-manager/api/devguides/quickstart/set-up-access)
- [Data Manager OAuth verification](https://developers.google.com/data-manager/api/devguides/concepts/oauth-verification)
- [Pinterest authentication and continuous refresh](https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/)
- [Pinterest audiences and required scopes](https://developers.pinterest.com/docs/work-with-targets-and-audiences/create-audiences/)

- [Meta Login for Business](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)
- [Meta token inspection](https://developers.facebook.com/docs/graph-api/reference/debug_token/)
- [Meta long-lived access](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived)
- [TikTok v2 advertiser token exchange](https://business-api.tiktok.com/portal/docs/obtain-an-advertiser-access-token/v2.0)
- [TikTok v2 refresh](https://business-api.tiktok.com/portal/docs/refresh-a-short-term-advertiser-access-token/v2.0)
