# AD Wishlist: Shopify reviewer instructions

This document describes the generally available app. It is a preparation guide, not a claim that the listed journeys have been verified live.

## Submission details

- App: AD Wishlist, developed by AnotherDev.
- Review development store supplied by the owner: `another-shpyfy-store.myshopify.com`.
- Privacy policy: <https://anotherdev.in/privacy/wishlist>.
- Developer contact: <https://anotherdev.in/support>.
- In-app help: `/support`; AD Wishlist service terms: `/terms` on the app host.
- Installation must start on a Shopify-owned surface. No separate app account is required.
- Do not include credentials, real customer exports or private configuration in the review notes. Use Shopify's private review fields for any required test access.

## What the listing can advertise

Free: wishlist hearts on product/collection pages, guest wishlists, signed-in customer wishlists, customer-account display, sharing, add to cart and wishlist analytics. The Free plan allows 49 wishlist saves per calendar month; removing an item does not refund a save.

Starter: 1,500 saves per month, wishlist reminders, price-drop/low-stock/back-in-stock emails, store-owned Brevo delivery, loyalty rewards, Klaviyo and Shopify Flow events. Pro includes Starter features and unlimited wishlist saves. Current source prices are Starter USD 21/month or USD 217/year, Pro USD 49/month or USD 506/year, with a 3-day trial. Verify those exact values on Shopify's hosted pricing page before submitting; source copy does not configure Shopify's plans.

Brevo requires the merchant's own account and a verified sender. Its plan, fees, limits and account approval are separate. Klaviyo and Shopify Flow require their respective setup. Do not imply these external accounts are included in the app subscription.

Do not claim general availability for operator-gated advertising, forecasts, advanced reports, enterprise workspaces, SMS or browser push. Reviewers should be able to use every advertised feature on a normal installation without a hidden store allowlist.

## Reviewer walkthrough

1. Install from the Shopify review/install surface. Open the app and confirm Dashboard loads. Open all visible navigation destinations and return through direct links. Repeat with third-party cookies blocked in Chrome incognito.
2. Open Storefront → Appearance. Enable Wishlist App Embed, enable Wishlist Auto-Inject in the theme editor, then Save. Set up `/pages/wishlist` and add the Wishlist Page app block to its page template. Save and add a store navigation link.
3. Open a product and save a specific variant. Visit the wishlist, reload, remove the item and add it again. Verify product/variant names, prices, currency, images and saved counts. Test a phone viewport and an unmodified supported theme.
4. Repeat as a guest, then sign in. Confirm guest items merge into that customer's wishlist without duplicate variants. Sign out and confirm the next shopper does not see the previous signed-in customer's cached wishlist.
5. Share a wishlist and open the link in another browser. Add a saved product to the cart and continue through Shopify's checkout. Test sold-out and removed products and failed network requests.
6. In Shopify's customer-account editor, add the AD Wishlist block to Profile and the loyalty block to Orders. Save. Sign in as a test customer; verify the correct wishlist and loyalty data, links and currency. Verify another customer cannot see that data.
7. Open Plans → Plans & billing. Approve Starter, then Pro. Exercise declined approval, monthly/yearly changes, scheduled downgrade and cancellation. Confirm access follows the effective subscription until the paid cycle ends. Reinstall and confirm Shopify's effective subscription is recognized.
8. Connect a dedicated store-owned Brevo account and choose a verified sender in Marketing → Email marketing. Design a reminder and send a test to a controlled inbox. Turn it on, have a subscribed test customer save a fresh product, and verify actual inbox receipt after its configured delay. Verify skipped reasons for unsubscribed customers and provider failures. Test alert emails after controlled stock/price changes.
9. For a shopper who has not subscribed, submit the native newsletter form. Test both single and double opt-in store settings and any Shopify CAPTCHA challenge. A pending subscriber must not receive marketing emails before confirmation. An already-subscribed shopper can independently stop or resume wishlist emails. Test the email unsubscribe link.
10. Enable loyalty with the requested optional discount scopes, then exercise earning points from a paid test order, redemption, failed redemption recovery and refunds. Test Klaviyo/Flow delivery only if claimed in the final listing and configured on the review store.
11. Request a test customer's data through Shopify. Confirm the Data requests page appears and provides a complete export for that customer and store. Exercise valid customer redaction and uninstall/shop cleanup in a disposable store. Invalid signatures must be refused; do not send fake signed requests to a real customer.
12. Uninstall and reinstall. Confirm fresh authentication, no stale app-owned customer data and no residual emails from the uninstalled store.

## Operator release prerequisites

1. Configure all three Partner API variables: `SHOPIFY_PARTNER_ID`, `SHOPIFY_PARTNER_APP_ID`, `SHOPIFY_PARTNER_API_ACCESS_TOKEN`, with the app/subscription access required by Shopify. The token is private. The Admin API charge state is never an entitlement fallback. Unknown results preserve saved access; paid plan approval is unavailable when billing configuration is missing.
2. Set a stable `RECOVERY_CREDENTIAL_KEY` for provider encryption. Keep `APP_JOBS_DISABLED` unset or false. The worker runs original-app marketing, loyalty expiry and billing reconciliation for all installed stores; no roadmap allowlist is required.
3. Keep the deployed access scopes aligned with `shopify.app.toml`. Order-write and metaobject scopes have been removed. The OAuth callback is `/auth/callback`, covered by the app's `/auth/*` route.
4. Run `npm ci`, generate Prisma Client, lint, typecheck, tests, production build and dependency audit. CI runs the build and production dependency audit as well as the earlier checks.
5. Deploy the backend and existing pending migrations, including `20261217090000_ask_shoppers_to_subscribe`, before releasing the Shopify extension/config version. The review fixes themselves add no database migration. The customer-account extension now targets API 2026-10.
6. In the configured app environment run `npm run review:check -- --shop another-shpyfy-store.myshopify.com`. This reads database/configuration prerequisites and never sends messages or claims live journeys passed. Confirm the Shopify CLI account can validate the app configuration. Record the observed backend run, migration status and released Shopify app version.
7. Complete Shopify's protected customer data request accurately. The app processes customer identifiers/names/email, marketing permission and relevant order/refund data; optional SMS/advertising/provider features must be declared if enabled. Do not request unused customer address fields or scopes. App review approval and protected-data approval cannot be established by local tests.
8. Add accurate screenshots, a short screencast following the walkthrough, public support/privacy links, plan details, third-party costs and testing instructions to the actual listing. Check the external legal pages cover AD Wishlist; the website's generic `/terms` was observed to describe a different app, so the app links to its own AD Wishlist terms instead.

## Record verification only after observation

| Evidence | Status |
| --- | --- |
| Backend deployment commit/run | Pending |
| Database migration status | Pending |
| Released Shopify config/extension version | Pending |
| Fresh install/incognito/reinstall | Pending |
| Theme/account blocks and mobile | Pending |
| Guest merge/share/cart and quota | Pending |
| Effective billing and charge history | Pending |
| Actual Brevo inbox receipt and unsubscribe | Pending |
| Native signup with double opt-in | Pending |
| Loyalty and claimed provider delivery | Pending |
| Valid privacy exports/redaction/uninstall | Pending |
| Listing, screencast and protected-data approvals | Pending |
