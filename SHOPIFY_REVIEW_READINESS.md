# Shopify review readiness — 2026-12-17

**Recommendation from the initial 2026-12-17 audit: hold submission.** A live recheck on 2026-12-18 confirms the latest successful Railway deployment and active Shopify app version, valid Partner API access, the review store's active subscription, and a valid current app configuration. Keep the submission on hold until the review-store theme and interactive journeys described below are verified. This is an audit, not a Shopify approval or a claim that every bug has been found.

Reviewed local commit `2578d81` (`Subscription Setting`) plus the working tree. No application code, production configuration, customer data, plans, or deployments were changed. Existing untracked `.claude/` files were left alone.

## Local remediation status - 2026-12-18

The initial findings below are retained as the dated audit record. Live deployment/version evidence is recorded in the later recheck section. Interactive installed-store acceptance remains incomplete.

| Finding from initial audit | Local action and current evidence |
| --- | --- |
| Production dependency advisories | Updated React Router, Vite, Prisma support dependencies, GraphQL codegen and lint tooling. Full `npm audit --audit-level=moderate` reports zero vulnerabilities. CI now runs the full audit. |
| Billing entitlement fallback | Removed Admin API charge-state fallback. Effective entitlements now require the Partner API; absent/unknown results preserve the saved plan, and paid plan changes are disabled until configuration exists. Added periodic reconciliation through the authenticated worker and a readiness check. Production Partner API access now authenticates, and the review store returns its active Pro annual subscription. |
| Consent behavior | Replaced direct Shopify consent mutation with Shopify's native newsletter form, including explicit unticked consent and Shopify-managed confirmation/challenge behavior. Wishlist email preference can be enabled only after Shopify reports subscribed status. |
| Theme extension version validation | Fixed the signup detail's `{shop}` translation substitution so Shopify Liquid parses it; `shopify app build --no-input` now passes the theme extension check and builds both extensions. |
| Submission information and public pages | Added a reviewer walkthrough and accurate original-feature scope. `/privacy` links to the supplied canonical policy; support and AD Wishlist terms pages are app-owned. Public pages use approved values only and do not expose private environment configuration. Actual listing details still require dashboard inspection. |
| Unused scopes and callback | Removed order-write/metaobject scopes from the current requested scopes and corrected the OAuth callback path. Current Shopify config validation passes. The review store still has grants from an older install that are no longer requested. |

Final clean-install checks: `npm test` 965 passed, 0 failed; lint, typecheck, production build, GraphQL Codegen and the full npm audit all passed. The changed 11 Liquid/theme files passed Shopify Liquid validation with no warnings. `shopify app build --no-input` also passes after the Liquid fix. Production configuration and Shopify config validation are now confirmed; the recommendation remains **hold** until the test-store theme setup and interactive installed-store acceptance are complete.

## Checks actually completed

| Check | Observed result |
| --- | --- |
| Initial audit `npm test` | 966 passed; 0 failed, cancelled, or skipped. Approximately 177 seconds. Includes the PGlite PostgreSQL migration-chain test; does not prove production migration status. |
| Focused billing, privacy, email-consent and review-fix tests | 70 passed; 0 failed. Shopify interactions use fixtures. |
| Final clean-install `npm test` | 965 passed; 0 failed, cancelled, or skipped. Includes the PGlite PostgreSQL migration-chain test; does not prove production migration status. |
| `npm run lint`, `npm run typecheck`, `npm run build` | Final clean-install run: all exit 0. |
| Shopify GraphQL Codegen | Passed after naming the shared `GET_MAIN_THEME` operation. |
| Shopify Liquid toolkit | 11 changed theme files valid, with no warnings. |
| Final `npm audit --audit-level=moderate` | Exit 0; 0 vulnerabilities. |
| `npm run typecheck` | Exit 0, including the customer-account extension. |
| `npm run build` | Exit 0, client and server bundles. |
| Initial audit `npm audit --omit=dev --json` | Exit 1: 17 affected package entries: 1 critical, 6 high, 10 moderate. The final full dependency audit now reports zero vulnerabilities. |
| Shopify configuration validation | `shopify app config validate --json --no-input` failed with HTTP 403, “You are not a member of the requested organization.” Configuration and deployed extension versions remain unverified. |
| Canonical review checklist | Downloaded live through Shopify CLI `doc fetch` from the official self-review requirements URL. Installed CLI 4.9.4 does not accept `--json` on `doc fetch`; its documented `--output` option succeeded. |
| Live HTTPS and sign-in entry | App host answered HTTPS requests; `/auth/login` returned 200 with Shopify Admin instructions. |
| Live unsigned private endpoints | `/api/wishlist` returned 400; customer-account wishlist returned 410 without a token. These refusals do not test valid signed access. |
| Live compliance authentication | All three compliance endpoints returned 401 for dummy requests with an invalid HMAC. Requests missing required webhook headers returned 400. No valid webhook or customer mutation was sent. |
| Public policy paths (live, before these local routes were added) | `/privacy`, `/privacy-policy`, and `/terms` returned 404 on the deployed app host. Local `/privacy` now redirects to the supplied canonical policy, and local support/terms routes were added; these changes remain unverified live until deployment. |

Local runtime was Node 24.14.1; Docker and CI use Node 22. npm warned about the unsupported `shamefully-hoist` project setting. An authenticated Shopify Admin session was unavailable in the browser; the Chrome connector was unavailable and the separate Playwright browser had no signed-in store.

## Initial findings from 2026-12-17 (superseded by the status above where noted)

### 1. Security dependencies (initial finding; resolved locally)

The locked Vite build observed here is 6.4.5. npm reports a **critical network-exposed development-server remote code execution advisory**, affecting versions below 6.4.6: [GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7). This describes development-server exposure; the production command uses React Router's server, so the finding does not establish production RCE. Vite remains in the production dependency graph through build tooling despite being declared as a development dependency.

The audit also flags the runtime `react-router` package for high-severity issues, including SSR route-manifest expansion denial of service and deserializer prototype pollution. See [GHSA-2rq8-3rm6-2w8f](https://github.com/advisories/GHSA-2rq8-3rm6-2w8f) and [GHSA-qhgm-jj2j-75wj](https://github.com/advisories/GHSA-qhgm-jj2j-75wj). The audit lists fixes beyond the affected ranges, including 7.18.5 for these two advisories. Some other Router advisories concern RSC mode; this app's normal SSR build does not establish that those particular paths are reachable.

Additional high entries come from Prisma's configuration dependencies (`effect`, `deepmerge-ts`) and parent packages, including the Shopify Prisma session adapter. Some suggested fixes involve major-version changes or an adapter downgrade; do not apply `npm audit fix --force` without compatibility review. Upgrade compatible dependency families, review remaining advisory applicability, then rerun lint, types, tests and build. Verify the deployed version separately.

**Affected files:** `package.json`, `package-lock.json`, `Dockerfile`, `.github/workflows/ci.yml`. Admin, storefront and customer-account users all depend on a healthy backend; no exploit was attempted.

### 2. Billing entitlement timing (initial defect fixed locally; live setup pending)

At the time of the initial audit, `app/utils/app-pricing.server.js` used an Admin API fallback that followed subscription charges rather than the merchant's effective billing entitlement. The local fix removes that fallback; only Partner API effective subscriptions now control entitlements. With no Partner API configuration, a downgrade scheduled for cycle end can immediately map to the lower plan, and scheduled cancellation can map to Free before the paid period ends. `syncShopPlan` persists that result; home, pricing and the subscription webhook call it. `app/utils/planLimit.server.js` then applies quotas and paid-feature access using the saved plan.

**Production use of the required Partner API path is not verified.** Configure and verify it before relying on billing for paid merchants. Exercise upgrade, declined approval, cancellation, scheduled downgrade, renewal, uninstall and reinstall in a review store. Local tests confirm implementation behavior, not correct Partner Dashboard plans or real charge history.

**Affected files:** `app/utils/app-pricing.server.js`, `app/utils/planLimit.server.js`, `app/routes/app._index.jsx`, `app/routes/app.pricing.jsx`, `app/routes/webhooks.app.subscriptions_update.jsx`.

### 3. Review submission and protected-data evidence is incomplete — submission gate

The actual App Store listing, review screencast, test instructions, configured plan prices, and protected customer data approvals were unavailable to inspect. The owner has since supplied the canonical privacy policy and the public support destination was observed reachable. The app uses customer identity/contact data, orders and marketing consent, so confirm the matching protected-data permissions and declarations in Shopify's dashboard. This is an evidence gap, not proof that those materials or approvals do not exist.

The initial audit found no app-owned privacy-policy route and observed 404s on the deployed host. Local `/privacy` now redirects to the supplied canonical policy, and app-owned support and AD Wishlist terms pages have been added. These local routes require deployment and installed-store verification. A policy hosted elsewhere is acceptable if the listing links to it. Ensure it accurately covers wishlist data, retention/deletion, Brevo and any other enabled processors; verify support contact and any third-party account costs in the listing.

Required scopes also need a justification pass. `write_customers`, product metafields, page creation, order reads and theme reads have identifiable uses. No order-write or metaobject create/update implementation was found for `write_orders`, `write_metaobjects`, or `write_metaobject_definitions`. Remove unnecessary permissions or identify a current feature that actually needs each one. Do not mistake product metafields for metaobjects.

**Affected configuration:** `shopify.app.toml`, Partner/Dev Dashboard listing, pricing and protected-data settings. The CLI organization-access failure prevented remote confirmation.

### 4. Fresh-install and installed-store behavior needs a recorded acceptance run

Run on a fresh store with the exact submission backend, extension and config versions:

1. Install from Shopify, authenticate, open every visible admin page, repeat in Chrome incognito, then uninstall and reinstall. Confirm permission updates and session recovery.
2. Follow Appearance's setup instructions, enable and save the app embed, create the wishlist page and add its block. Test a standard unmodified theme at desktop and phone widths.
3. Save as a guest, reload, log in and merge, change variants, remove, share, and add to cart. Test sold-out/deleted products, failed requests and the Free quota boundary. Confirm cart and checkout remain Shopify-native.
4. Add both customer-account blocks and verify token-authenticated data, prices/currency, loyalty balance and links for the correct customer only.
5. Choose each paid plan through Shopify, decline a charge, downgrade/cancel and verify entitlement timing. Confirm annual/monthly prices and trials match the listing and hosted plans.
6. Connect a store-owned Brevo account and verified sender; confirm real reminder, stock/price alert, unsubscribe and failure states. Verify worker runs and queued jobs. Provider acceptance alone is not inbox delivery.
7. Deliver a valid signed data request and verify the export; exercise customer erasure and shop erasure in a disposable store. Invalid-HMAC rejection alone does not prove deletion/export behavior or webhook timing at scale. Erasure is synchronous and permits a 60-second database transaction; large-store webhook response timing needs observation.

**Feature scope matters:** `app/utils/launch-mode.js`, `access.server.js`, `storefront.server.js` and `admin-navigation.js` deliberately hide advanced reports, advertising, forecasting, recovery settings and enterprise pages unless a store is operator-enabled. Current in-app plan copy mostly advertises generally available features, which is appropriate. Do not advertise gated roadmap functionality in the submitted listing as universally available, or require reviewers to guess how to unlock it.

### 5. Email consent (initial behavior fixed locally; live acceptance pending)

At the time of the initial audit, `app/utils/email-updates.server.js` directly wrote `SINGLE_OPT_IN` and `SUBSCRIBED` on opt-in. The local fix now uses Shopify's native newsletter form and only enables wishlist mail after Shopify reports subscribed status. `Settings.marketingAskShoppers` defaults to true. The box is unticked initially, explains broader store news/offers, and is hidden without a paid plan, wishlist, enabled email and configured sender; those are positive protections.

Merchants can still disable the shopper prompt. Unticking the wishlist-email preference stops this app's wishlist emails; it does not globally unsubscribe the customer in Shopify. Confirm that distinction is clear in the installed storefront. This is a behavior/configuration concern, not a legal determination or an automatic Shopify rejection finding.

**Affected files:** `app/utils/email-updates.server.js`, `app/routes/api.email-updates.jsx`, `app/routes/app.marketing.jsx`, `extensions/theme-extension/assets/email-updates.js`, `prisma/schema.prisma`, migration `20261217090000_ask_shoppers_to_subscribe`.

## Canonical local self-review results

**Initial audit score (2026-12-17): likely passing 31; likely failing 0; needs review 3; groups skipped 9.** Local billing changes address the source defect, but live setup and effective-subscription timing remain unverified.

This covers Shopify's selected locally checkable requirements, not every App Store requirement. A local “likely passing” result is positive source evidence, not a completed browser acceptance test. Missing submission evidence and installed-store acceptance above still justify holding submission.

| Requirement IDs | Status | Source evidence / limit |
| --- | --- | --- |
| 1.1.1 Session-token authentication | Needs review | Official embedded AppProvider/authenticate.admin and customer-account session tokens are present. Chrome incognito/blocked-cookie behavior was not verified. Storefront guest localStorage is separate from admin authentication. |
| 1.1.2, 1.1.3 | Likely passing (2) | Shopify cart flows; no alternate checkout or theme distribution found. |
| 1.1.4 Factual information | Needs review | Dashboard uses stored counts and qualifies purchase attribution; plan copy omits gated roadmap claims. Actual listing/screenshots were unavailable. |
| 1.1.6, 1.1.7, 1.1.8, 1.1.9, 1.1.10, 1.1.13, 1.1.14, 1.1.15, 1.1.16 | Likely passing (9) | No marketplace sellers, payment gateway, external POS, optional buyer charges, shipping manipulation, unauthorized product copying, agency-for-hire marketplace, alternate refund processing, or lending found. Agency screens manage merchant reporting; creator payments are external-payment bookkeeping. |
| 1.2.1, 1.2.3 | Likely passing (2) | Shopify-hosted pricing URL and subscription reads; plan management does not require contacting support or reinstalling. Remote pricing setup remains unverified. |
| 1.2.2 Correct billing | Needs review | The Admin API fallback defect was removed locally. Production Partner API setup and real approval, cancellation, downgrade and reinstall journeys remain unverified. |
| 2.2.1, 2.2.3, 2.2.4, 2.2.6, 2.2.7 | Likely passing (5) | Shopify API integration, official App Bridge v4/AppProvider, GraphQL operations; no admin-extension advertising or automatic Max modal found. |
| 2.3.1, 2.3.2, 2.3.3, 2.3.4 | Likely passing (4) | Shopify-first sign-in without a typed shop-domain form; official auth/session framework; uninstall removes sessions. Fresh install/callback/reinstall still needs live verification. |
| 3.1.1 | Likely passing (1) | Public application host successfully answered HTTPS requests without certificate bypass. |
| 3.2.1, 3.2.2, 3.2.3, 3.2.4, 3.2.5 | Likely passing (5) | None of the five specially restricted scopes in these criteria are declared. This does not justify every other requested scope. |
| 5.1.1, 5.1.3, 5.1.5 | Likely passing (3) | Theme app extension; Appearance has explicit embed/page/account-block setup steps and theme-editor links; customer data visible in app admin and customer metafields. Actual theme activation is unverified. |

**Requirements needing review:** 1.1.1 needs an incognito installed-store run; 1.1.4 needs actual listing/claim comparison; 1.2.2 needs billing configuration confirmation and entitlement-timing tests. No unambiguous violation of the narrower canonical local criteria was established independently of configuration.

**Skipped groups:** 5.2 Payment (no payment extension/gateway scope); 5.3 Payment facilitator (opt-in not requested); 5.4 Purchase option (no customer-payment/subscription-contract/mandate scopes); 5.5 Product sourcing (opt-in not requested); 5.6 Checkout customization (no checkout targets); 5.7 Sales channel (no channel_config extension); 5.8 Post purchase (no checkout_post_purchase extension); 5.9 Mobile app builders (opt-in not requested); 5.10 Donation (opt-in not requested). Customer-account profile/order-index targets do not make this a checkout customization app.

## Release evidence and surface effects

### Initial read-only production configuration check - 2026-12-18 (superseded below)

The readiness command was run using the linked Railway `AD-Wishlist` production environment and connected successfully to the Supabase database for `another-shpyfy-store.myshopify.com`. The database reported no pending or failed migrations, and the configured `RECOVERY_CREDENTIAL_KEY` passed its format check. Worker configuration passed its static readiness check.

The owner supplied Partner organization ID `3420039`, app ID `457214296065` and a Partner API token. These were added to Railway production variables without triggering a deployment. An initial read-only Partner API identity query returned HTTP 200 and confirmed the matching app. At that time no unexpired offline session existed. A later recheck below found the review store installed and verified its active subscription. Recovery and advertising integrations are unconfigured; those are informational for the original wishlist review.

The initial Supabase check and Partner identity query were read-only. The Partner organization ID, app ID and token were added to Railway variables without triggering a deployment. Do not rotate the recovery key: it is already configured and must remain stable to decrypt existing provider credentials. See the [initial production readiness investigation](WORK_LOG.md#2026-12-18---read-only-live-release-readiness-check) in the work log.

### Live release and review-store recheck - 2026-12-18

Railway reports successful production deployment `409b374e-762b-4eae-b40f-b7e440bfa3e9`, commit `b07689d1db34b8e7ff4942cbe482334c6cc6a31b`. Shopify CLI reports app version `ad-wishlist-20` (`gid://shopify/Version/1301944500225`) active. The deployed commit contains the parser-safe `{shop}` capture fix. `shopify app config validate --json --no-input` returns `valid: true` with no issues.

The production readiness command now reports `configurationReady: true`, with billing variables, recovery-key format, migrations and the review-store offline installation passing. Read-only Admin API authentication succeeds for `another-shpyfy-store.myshopify.com`; current requested scopes include all six required by this source. The Partner API `activeSubscription` query succeeds and returns Pro annual. The store's existing installation still has grants for `write_orders`, metaobject and discount scopes that the current app does not request. No grant was revoked.

Public `/support` and `/terms` return 200, `/privacy` redirects to the supplied policy, and the app root redirects to sign-in. Browser inspection confirms the review store's Dawn storefront and `/pages/wishlist` render the live Wishlist extension: `ad-wishlist-20` assets load, the home page has wishlist controls, and the wishlist page shows a saved variant, price, remove control and Add to Cart. There were no browser console errors on the wishlist page. An earlier check for specific theme settings filenames falsely reported missing activation; the browser evidence supersedes that heuristic. The authenticated Shopify App Store listing is still Draft and reports one blocker: the required App testing information `Screencast URL` is blank. Customer-account blocks, complete wishlist interactions, consent and actual email delivery, and valid privacy webhooks still need acceptance testing. The readiness script deliberately retains `liveVerified: false` until those journeys are observed.

These checks were read-only; no theme settings, scopes, customers, plans, listing fields, messages, or deployments were changed. The public screencast still needs to be supplied in the Partner listing. The remaining manual acceptance steps are documented in [SHOPIFY_REVIEW_TESTING.md](SHOPIFY_REVIEW_TESTING.md). See the [latest live investigation](WORK_LOG.md#2026-12-18---browser-confirmation-of-the-live-wishlist-and-listing-blocker) in the work log.

At the time of the initial audit, no commit, push, deployment, extension release or installed-store verification had been observed. The later release and live-store evidence above supersedes that snapshot.

The migration and active Shopify app version are now observed. Record the interactive storefront, account, billing, email and privacy acceptance evidence before marking the review store fully verified.

## Resources

- [Canonical local self-review requirements](https://shopify.dev/docs/apps/launch/app-store-review/app-store-ai-self-review-requirements)
- [App Store requirements](https://shopify.dev/docs/apps/launch/shopify-app-store/app-store-requirements)
- [Best practices for apps](https://shopify.dev/docs/apps/launch/shopify-app-store/best-practices)
- [Billing](https://shopify.dev/docs/apps/launch/billing)
- [Shopify App Pricing](https://shopify.dev/docs/apps/launch/billing/shopify-app-pricing)
- [Privacy requirements](https://shopify.dev/docs/apps/launch/privacy-requirements)
- [Submit for review](https://shopify.dev/docs/apps/launch/app-store-review/submit-app-for-review)
