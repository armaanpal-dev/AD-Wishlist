# Wishlist Growth: project guide and work log

Guide and manual history last reviewed: 2026-10-27. Local timezone: Asia/Kolkata
(IST, UTC+05:30). Automatic push records below have their own timestamps; they do not
automatically mark the guide's explanations or a production release as verified.

Start here if you want to operate, test, or change Wishlist Growth. This guide explains
which file owns each screen and behavior, how the pieces communicate, and how to publish
a change. The dated work history below records findings, fixes, verification, and releases.
It is not a verbatim chat transcript or an automatic server log.
Never add credentials, session tokens, API keys, private keys, customer exports, or
customer personal information to this file.

## Find the answer quickly

- [What this project is](#what-this-project-is)
- [I want to change something: find the right file](#i-want-to-change-something-find-the-right-file)
- [How the main features work](#how-the-main-features-work)
- [File-by-file project map](#file-by-file-project-map)
- [Database guide](#database-guide)
- [Common change recipes](#common-change-recipes)
- [Setup, testing, and deployment](#setup-testing-and-deployment)
- [Troubleshooting](#troubleshooting)
- [How this document stays up to date](#how-this-document-stays-up-to-date)
- [Automatically recorded pushes](#automatically-recorded-pushes)
- [Current verified production state](#current-state)
- [Dated findings and work history](#2026-10-26-initial-code-and-feature-review)
- [Unresolved work](#open-items-and-next-checks)

## What this project is

Wishlist Growth is a Shopify app. Shoppers save product variants, such as a particular
dress color and size, to a wishlist. Store staff manage appearance, plans, reports,
integrations, and customer privacy requests inside Shopify Admin.

There are **two different frontends**. Editing one does not necessarily change the other:

| Part | Who uses it | Where it appears | Main folder |
| --- | --- | --- | --- |
| Admin frontend | Store staff | Shopify Admin -> Apps -> Wishlist Growth | `app/routes/app.*.jsx` and `app/styles/` |
| Storefront frontend | Shoppers | Hearts on product cards, product-page buttons, header counter, and wishlist page | `extensions/theme-extension/` |
| Customer account frontend | Signed-in shoppers | Customer account profile block | `extensions/customer-account-ui/` |
| Backend | The app and Shopify | Runs on the production server; verifies requests and saves data | Server functions in `app/routes/` and `app/utils/` |
| Database | The backend | PostgreSQL storage; not a webpage | Structure in `prisma/schema.prisma` |
| Automations | Store staff and subscribed customers | Shopify Flow and Klaviyo | `extensions/wishlist-*`, event handlers, and integration utilities |

### Small glossary

| Word | Plain-language meaning |
| --- | --- |
| Frontend | The screens, buttons, styles, and interactions a person sees |
| Backend / server | The part that checks permissions, applies rules, and reads/writes stored data |
| Route | A file responsible for a particular page or URL |
| Loader | A route's function that gets the information needed to display a page |
| Action | A route's function that handles a submitted change, such as Save or Add |
| API | A URL that exchanges data instead of displaying a normal page |
| App proxy | Shopify's signed bridge between a storefront URL and the app server |
| Webhook | A notification Shopify sends the server after an event, such as a product update |
| GraphQL | The request format the server uses to ask Shopify for information or make changes |
| Prisma | The code tool used to read/write PostgreSQL and manage its structure |
| Schema | The definition of database tables and fields |
| Migration | A versioned instruction that changes the database structure or existing stored data |
| Variant | A specific product option, such as Black / Small |
| Session | The server's stored authorization for a Shopify store; not the same as a shopper's wishlist |
| Deploy | Publish a new version so real users receive it |
| Build | Turn source files into files the server/browser can run; a build is not a deployment |
| Commit / push | Save a version in Git / send that version to GitHub |

## I want to change something: find the right file

**Use this table before searching the whole repository.** The "publish" column tells
you which delivery path is needed. Backend/admin changes and Shopify extensions have
separate delivery paths; see the deployment section before publishing.

### Change what store staff see inside Shopify Admin

| I want to change... | Main file(s) to check | Also check | Publish and test |
| --- | --- | --- | --- |
| Admin navigation/sidebar links | `app/routes/app.jsx` | Its `s-app-nav` section defines the app links; Shopify renders the surrounding sidebar | Backend release; visit every link |
| Admin first render and plan status | `app/routes/app.jsx`, `app/routes/app._index.jsx` | Parent reads stored plan; pricing checks Shopify live; `webhooks.app.subscriptions_update.jsx` synchronizes subscription changes | Backend release; compare billing states and measure admin LCP |
| Which features are visible during the original-app launch | `app/utils/launch-mode.js`, `app/routes/app.jsx`, `app/utils/access.server.js`, `app/utils/storefront.server.js`, theme blocks, `scripts/start-services.mjs` | Roadmap features are hidden; original admin and signed storefront routes stay available | Backend and theme-extension release; check navigation, direct URLs, wishlist add/remove and worker state |
| Pricing page layout, tabs, buttons, banners | `app/routes/app._index.jsx`, `app/styles/pricing.css` | `app/billingPlanText/text.js` for plan descriptions | Backend release; view Free, monthly, annual, and active-plan states |
| Plan feature wording | `app/billingPlanText/text.js` | Wording does not itself enforce a restriction | Backend release; compare displayed features with server rules |
| Plan price actually sent to Shopify | `app/billingPlanText/planDetails.js`, `app/shopify.server.js` | `text.js` also displays prices; keep all three consistent | Backend release; test using Shopify test billing |
| Free/Starter/Pro action limits | `app/billingPlanText/planLimits.js` | `app/utils/planLimit.server.js` counts usage; `api.wishlist.jsx` enforces it | Backend release; test the last available slot and the next rejected addition |
| Analytics page layout and cards | `app/routes/app.analytics.jsx`, `app/styles/analytics.css` | The same route's loader calculates the values | Backend release; compare figures against known test activity |
| Product/customer intent/inventory reports and CSV/Excel downloads | `app/routes/app.reports.jsx`, `app/utils/reports.js`, `app/utils/spreadsheet.server.js` | Existing analytics stylesheet; reports use event counts and separate currency totals | Backend release; controlled events, export safety, reporting windows, empty states |
| Current collection revenue/conversion reports | `app/routes/app.collection-reports.jsx`, `app/utils/collection-reports.server.js` | Authenticated Shopify product collection membership, exact report amounts, bounded pagination and incomplete export blocking | Backend release; Shopify read_products, overlapping/deleted products, current-vs-historical membership, mobile table scrolling |
| Campaign links and assisted-purchase attribution | `app/routes/app.campaigns.jsx`, `api.campaign.jsx`, `app/utils/campaigns.server.js`, `campaigns.js` | Campaign/Touch models, campaign.js theme asset, cart markers, signed order create/reconciliation, consent and privacy | Migrate/release backend/theme; eligible browser consent, exact owner/shop/date checks, refunds, missing/mixed proof, source-label disclosure |
| Audience definitions and sample/export limits | `app/routes/app.segments.jsx`, `app/utils/segments.js` | Current item counts, 90-day app events, role/audit wrapper; membership is not consent | Backend release; paid/unknown outcomes, UTC days, shop isolation, truncated-export rejection |
| Team roles and current staff verification | `app/routes/app.team.jsx`, `app/utils/access.server.js`, `app/utils/roles.js`, `app/shopify.server.js` | TeamMember; operator-verified owner bootstrap; never use offline installer identity | Migrate/release; verify owner staff ID, last-owner protection and role boundaries |
| Audit history and data retention | `app/routes/app.audit.jsx`, `app/routes/app.security.jsx`, `app/utils/retention.server.js` | AuditEntry/DataPolicy, parent activity timestamps, automatic jobs | Migrate/release; opt-in retention, preserve quota/financial events, test deletion boundaries |
| Cross-store portfolio | `app/routes/app.organization.jsx`, `app/utils/workspace.server.js` | Same verified staff identity, reporting role, installed session and unexpired proof in each store | Migrate/release; authenticate each store; isolation and expiry |
| Evaluated intent model and save-demand estimates | `app/routes/app.insights.jsx`, `app/utils/intent-model.js` | Bounded shop events, temporal holdout, baseline/quality gates | Backend release; cold starts, leakage and quality rejection; never label save estimates sales forecasts |
| Scheduled report links and automatic jobs | `app/routes/app.report-schedules.jsx`, `app/utils/report-schedules.server.js`, `scripts/start-services.mjs`, `scripts/scheduled-jobs.mjs` | ReportSchedule, internal.jobs route, wishlist-report-ready Flow extension, Docker start command | Migrate/release backend/extensions; publish staff Flow workflow; verify actual delivery |
| Mobile drawer, launcher, sticky controls, custom CSS | `app/routes/app.experience.jsx`, `extensions/theme-extension/assets/experience.js`, `experience.css` | New Customization fields and theme embed/page blocks | Migrate, release backend and theme extension; desktop/mobile browser checks |
| Recovery sequence, provider, credentials, and queue | `app/routes/app.recovery.jsx`, `app/utils/recovery.server.js`, `email.server.js`, `brevo-config.server.js`, `recovery-schedule.js` | `RecoveryJob`, `EmailPreference`, Settings, `internal.recovery.jsx`, `scripts/run-recovery.mjs` | Migrate/release backend; configure worker and provider; verify consent, suppression, unsubscribe, and actual test inbox delivery |
| How conversion/top-product statistics are calculated | Loader in `app/routes/app.analytics.jsx` | `Analytics` model and purchase/add event writers | Backend release; create controlled test events |
| Attributed order amounts and currency totals | `app/utils/revenue.server.js`, `app/routes/webhooks.order_create.jsx`, `app/routes/app.analytics.jsx` | Nullable quantity/currency/revenue fields in `Analytics`; `20261027000000_purchase_revenue` migration | Migrate before backend release; check discounted multi-line orders, retries, currencies, and historical exclusions |
| Paid/refunded/cancelled item values | `app/utils/order-reconciliation.server.js`, `app/routes/webhooks.orders_updated.jsx`, `app/utils/revenue.server.js` | Analytics net/refund/status fields, OrderReconciliation guard, create handler, both Shopify app TOMLs | Migrate then release backend and webhook configuration; test partial refunds, stale/conflicting snapshots, currency changes, and privacy cleanup |
| Shopify-native recovery email trigger | `extensions/wishlist-reminder-ready/shopify.extension.toml`, `app/utils/recovery.server.js`, `app/routes/app.recovery.jsx` | Settings default provider; existing Flow helper and customer consent | Release/register Flow trigger and backend, publish store workflows with Shopify Messaging emails, configure queue worker; verify actual runs/inbox |
| Customer list, search, pagination, or details dialog | `app/routes/app.customers.jsx`, `app/styles/analytics.css` | `app/graphQl/query.js` loads Shopify customer details | Backend release; search, paginate, open and close details with mouse/keyboard |
| Integration settings screen or toggles | `app/routes/app.settings.jsx`, `app/styles/settings.css` | `Settings` database model and server plan checks | Backend release; save/reload and check enabled/disabled states |
| Customization editor controls or preview | `app/routes/app.customization.jsx` | Much of this screen's styling is the `PremiumStyles` block inside that same file | Backend release; check preview, reset/cancel, Save, and reload |
| Which customization fields are saved | Action and loader in `app/routes/app.customization.jsx` | `Customization` model and storefront consumption of each field | Backend release; database migration too if a new stored field is added |
| Email template editor screen | `app/routes/app.template_customize.jsx`, `app/styles/settings.css` | `app/constants/emailTemplates.js` contains the template HTML | Backend release; choose a template, inspect/copy HTML, save settings |
| Email HTML structure/content | `app/constants/emailTemplates.js` | Flow `.flow` templates and customer metafields used for actual delivery | Backend release plus update the installed Flow/email setup when needed; send a test email |
| Customer data requests page or export links | `app/routes/app.data-requests.jsx` | `webhooks.customers.data_request.jsx` creates records; `privacy.server.js` gathers the data | Backend release; use a test privacy request and download its export |
| Login page or login error wording | `app/routes/auth.login/route.jsx`, `app/routes/auth.login/error.server.jsx` | `app/shopify.server.js` owns Shopify authentication setup | Backend release; test a valid store and an invalid store name |
| App's privacy policy page | `app/routes/privacy.jsx` | Ensure wording matches what the app actually stores and does | Backend release; open `/privacy` |
| App-wide HTML/head tags, fonts, or metadata | `app/root.jsx` | Page-level metadata may also be exported by an individual route | Backend release; inspect several admin pages |

### Change what shoppers see on the website

| I want to change... | Main file(s) to check | Also check | Publish and test |
| --- | --- | --- | --- |
| Heart placement on product cards | `extensions/theme-extension/snippets/wishlistIconInProducts.liquid` | `injectElements` / card-injection code; position settings from admin | Shopify extension release; test home, collection, search, and dynamically loaded cards |
| Product-page Add to Wishlist button | Same snippet | Selected-variant detection and `getCurrentlySelectedVariantId` | Extension release; change size/color before saving |
| Header heart, count badge, and wishlist-page navigation | Same snippet, especially `createWishlistLink`, `injectHeaderIcon`, and `updateUI` | `api.handle.wishlist.page.jsx` provisions the fixed wishlist page | Extension release; click the header icon and refresh after saving/removing |
| What happens when a product heart is clicked | Same snippet's delegated click handler | `/api/wishlist` backend must accept the request | Extension release for browser behavior; backend release too if server behavior changes |
| Wishlist page cards, price rendering, Remove, Share, or Add to Cart | `extensions/theme-extension/assets/wishlist.js` | `renderWishlist`, `removeFromWishlist`, `handleShare`, `toggleCart` | Extension release; test populated/empty lists, stock states, sharing, and cart actions |
| Named/gift lists, privacy, channel sharing, comparison, recently viewed, cart save-for-later | `extensions/theme-extension/assets/experience.js`, `experience.css`, `app/routes/api.lists.jsx`, `app/utils/saved-lists.server.js` | SavedList/Entry relations, canonical wishlist merge and removal, experience preferences | Migrate; backend + extension releases; cross-customer/store isolation, link revocation, cart failure handling |
| Purchase-aware registry quantities | `app/utils/gifts.server.js`, `experience.js`, `api.lists.jsx`, signed order handlers | GiftOrder/GiftPurchase, exact registry-entry/variant marker, privacy order IDs | Migrate/release; paid/refund/stale/conflicting states; concurrent checkouts are not reservations |
| Optional product recommendations | `app/routes/api.recommendations.jsx`, `app/utils/recommendations.js`, `experience.js` | Opt-in Experience setting; Shopify related/complementary recommendations; aggregate threshold | Migrate/release backend/theme; sold-out exclusion, shop identity, no peer data exposure |
| Guest email consent and verified account capture | `app/routes/app.experience.jsx`, `extensions/theme-extension/snippets/wishlist-guest-capture.liquid`, `experience.js`, heart snippet | guestCaptureEnabled, native customer form and Shopify account login; guest merge after verified login | Migrate/release theme/backend; enable embed/customer accounts; test confirmation, login return and merge on installed store |
| Wishlist page spacing, borders, colors, typography, image layout | `extensions/theme-extension/assets/wishlist.css` | The JS/snippet applies saved CSS variables and some inline styles | Extension release; test phone/tablet/desktop widths |
| Which HTML container loads on the wishlist page | `extensions/theme-extension/blocks/wishlist_page.liquid` | Includes assets and exposes Shopify shop/customer/currency information | Extension release; confirm the Wishlist Page block is installed in the theme |
| How the app embed starts | `extensions/theme-extension/blocks/wishlist_in_products.liquid` | It renders the `wishlistIconInProducts` snippet | Extension release; enable the app embed in the theme editor |
| Toast text, empty-state text, button labels, ordinary appearance | First try **Admin -> Customization** | For defaults/code: `app.customization.jsx`, schema defaults, snippet, `wishlist.js`, and locale files | Existing settings need only Save; code changes may need both backend and extension releases |
| Translations | `extensions/theme-extension/locales/*.json` | Snippet and JS translation lookups; custom labels can also come from saved settings | Extension release; change store language and verify visible text |
| Retail/wholesale display rules, tags, guest price hiding | `wishlist.js` and the snippet | Saved `storeType`, `allowCustomer`, `hidePriceGuest` fields | Extension/backend releases as applicable; test guest, allowed, and disallowed customers |
| Customer account wishlist block | `extensions/customer-account-ui/src/OrderStatusBlock.jsx` | Account API route, extension configuration, and locale files | Customer-account extension release; test a signed-in customer's profile |
| Store theme header/menu outside app-owned elements | The merchant's Shopify theme, not this app repository | The app injects hearts but does not own the whole theme | Use the theme editor or theme repository |
| `[CFP-IS]` messages or Collection Filter Pro search UI | The **Collection Filter Pro / AI Smart Search Filter project** | `instantSearch.js` belongs to that other app | Changes here will not update that other app |
| Store favicon | Shopify theme settings/theme code | `public/favicon.ico` here is the app server's file, not automatically the storefront favicon | Publish the relevant theme setting/change |

### Change backend behavior or stored data

| I want to change... | Start with | Follow the change into | Publish and test |
| --- | --- | --- | --- |
| Save/remove a wishlist item or bulk import | `app/routes/api.wishlist.jsx` | Input rules, transaction helper, quota checks, and analytics | Backend release; single/bulk saves, removal, failure rollback |
| Identity/security for storefront requests | `app/utils/storefront.server.js` | `app/shopify.server.js`, Shopify proxy config | Backend/config releases; signed and unsigned requests, two accounts/stores |
| Guest-to-customer merge behavior | `app/utils/wishlist-store.server.js` | `api.wishlist.jsx`, `Wishlist` / `WishlistItem` / `Analytics` models | Backend release; overlaps, empty guests, and login/logout |
| Duplicate prevention / transaction boundaries | Same helper and `prisma/schema.prisma` | Existing uniqueness migration | Backend + migration when needed; real database concurrency test |
| Required input, accepted IDs, import size | `app/utils/wishlist-rules.js` | Frontend payloads in snippet and JS | Backend release; malformed, boundary, and valid inputs |
| Fetch saved appearance or usage | `api.customization.jsx`, `api.plan-status.jsx` | `Customization`, `planLimit.server.js` | Backend release; compare response with admin settings |
| Create/find the Wishlist page | `api.handle.wishlist.page.jsx` | `CREATE_PAGE` and `GET_WISHLIST_PAGE` in GraphQL files; `WishlistPage` table | Backend release; existing page, missing page, two stores |
| Read wishlist in customer accounts | `api.customer.profile.wishlist.jsx` | Customer account extension session token | Backend release; signed-in, empty list, and missing token |
| Check wishlist membership in Flow | `api.flow.check-wishlist.jsx` | `extensions/check-item-in-wishlist/shopify.extension.toml` | Backend/extension release; exact variant, product-only, other shop |
| Detect price changes, out/low/back-in-stock | `webhooks.products_update.jsx`, `wishlist-rules.js` | `WishlistItem` price/inventory baseline, Settings, configured Klaviyo key or Flow, integration helpers | Backend release; known stock transitions, missing provider configuration, and repeated deliveries |
| Klaviyo request format or delivery | `app/utils/klaviyo.server.js` | Wishlist/product-event call sites and saved Settings | Backend release; test credentials and event arrival |
| Shopify Flow event format or delivery | `app/utils/flow.server.js` | Trigger definitions in `extensions/` and event call sites | Backend + extension releases if fields change; test an installed workflow |
| Purchase attribution | `webhooks.order_create.jsx` | Cart properties added in `wishlist.js`, `Analytics` records | Backend/extension release as applicable; test purchase and duplicate webhook |
| Shopify subscription updates | `webhooks.app.subscriptions_update.jsx` | `Plan`, pricing page/layout loaders | Backend/config release; cancelled and replaced test subscriptions |
| Customer export contents | `app/utils/privacy.server.js` -> `exportCustomer` | Data-request webhook and download route | Backend release; test shop/customer isolation and exported content |
| Customer/shop deletion or uninstall cleanup | `privacy.server.js`, redaction/uninstall webhook routes | Related database tables and deletion order | Backend release; disposable test data only |
| Add/rename/remove a database field or table | `prisma/schema.prisma` | Create a **new** migration; update every reader/writer and affected UI | Migration + backend release; back up first and test against staging data |
| Connect to a different database | Runtime `DATABASE_URL` and `app/db.server.js` | Deployment environment, not a hardcoded password in source | Environment/deployment change; verify intended database before migrating |
| App permissions, proxy mapping, webhook subscriptions | `shopify.app.toml` | Separate staging TOML, backend handlers, server configuration | `shopify app deploy`; reauthorize when Shopify asks |
| Which API version the server uses | `app/shopify.server.js`, `.graphqlrc.js` | TOML webhook version, queries/mutations, customer-account extension's own version | Backend/config/extension releases as applicable; verify against each API |
| Build/runtime, deployment, or startup failures | `Dockerfile`, `package.json`, `.github/workflows/docker-image.yml` | Dependency lockfile, Prisma migration output, EC2 startup logs | CI + Docker build + HTTP startup + installed-store verification |
| Server log volume | `app/shopify.server.js`, runtime request logger, repeated handlers | Docker logging settings in deployment workflow / server configuration | Measure first; changing JS logging alone does not set disk rotation limits |

### One route can contain both frontend and backend

For example, `app/routes/app.customization.jsx` contains:

- `loader`: gets saved settings and the theme-editor link from the server.
- `action`: handles Save and writes settings to the database.
- `Customization`: draws the editor and preview in the browser.
- `PremiumStyles`: styles this editor screen.

Changing the JSX labels changes the admin editor. It does **not** automatically change
the storefront renderer. Changing a database field requires following it from the schema,
through Save, through the API response, to the snippet/JS that draws it for shoppers.

## How the main features work

### Saving an item from a product card or product page

1. The enabled theme app embed loads `wishlistIconInProducts.liquid`.
2. The snippet finds product cards/forms and adds heart buttons. It also observes newly
   inserted cards so filters, quick views, and dynamic sections can receive buttons.
3. A click resolves the chosen variant. The heart and counter update immediately.
4. The browser sends the action through `/apps/wishlist/wishlist` on the store domain.
5. Shopify forwards it to the backend `/api/wishlist` and signs the shop/customer identity.
6. `storefront.server.js` verifies that identity. The server does not trust a customer ID
   merely because the browser included it.
7. `api.wishlist.jsx` validates input, obtains authoritative variant details from Shopify,
   checks quota, and saves the item and analytics together inside a transaction.
8. The response supplies the saved state. Eligible customer integrations may receive an event.
9. A rejected request rolls back the optimistic heart/counter instead of pretending it saved.

The local browser cache makes the UI responsive. PostgreSQL is the server-side record
used to confirm persistence. A red heart alone is insufficient proof of a successful save.

### Guests, login, and merging

A guest uses a browser-generated session identifier. A signed-in shopper uses Shopify's
verified customer identity. On login, the backend can move or merge that guest wishlist
into the customer's list. Duplicate variants are removed and analytics are preserved.
Logout/account-switch handling clears the previous user's browser cache. Each shop's
records remain separate.

### Opening the wishlist page and adding to cart

The header link points to `/pages/wishlist`. The provisioning endpoint can create/find the
fixed page, but the theme still needs a suitable template with the app's Wishlist Page block.
`wishlist_page.liquid` loads the JS/CSS. The JS fetches saved items, refreshes product data,
and renders cards, share controls, price/availability, and action buttons.

The Add to Cart action uses Shopify's cart API. It adds private attribution properties so
an eventual order webhook can record a wishlist purchase. Adding to cart is not a purchase;
the purchase event is recorded when Shopify sends the order-created webhook.

### Sharing

The Share button creates a link containing a wishlist identifier. A shared list can be
read through a shop-scoped lookup and imported into the current user's list. Imported
items still pass server validation and usage limits. Treat shared URLs as information
intended for the people who receive them; do not publish customer identifiers in reports.

### Appearance settings

Admin -> Customization saves settings in the `Customization` table. The storefront
fetches them through `api.customization.jsx` and applies colors, labels, layout values,
toast settings, and supported display restrictions. Schema defaults, admin fallback
defaults, and storefront fallback defaults should agree when you add a new setting.

The admin preview is a simulation. Test the real product cards, product pages, wishlist
page, customer account block, and different viewport sizes too.

### Plans, usage, and billing

Pricing text is in `text.js`; Shopify charge details are in `planDetails.js` and
`shopify.server.js`; limits are in `planLimits.js`; counting/enforcement is server-side.

Current source settings, not a promise that these prices/limits will never change:

| Plan | Displayed charge | Action allowance |
| --- | --- | --- |
| Free | USD 0 | 500 ADD events over the store's lifetime |
| Starter Monthly | USD 15 per billing interval | 1,500 ADD events per usage period |
| Starter Annual | USD 150 per year | 1,500 ADD events per month |
| Pro Monthly | USD 39 per billing interval | Marketed as unlimited; implementation uses a high numeric cap |
| Pro Annual | USD 390 per year | Marketed as unlimited; implementation uses a high numeric cap |
| Custom Free / explicit VIP overrides | Special configuration | Check `planLimits.js` and `planLimit.server.js`; do not assume ordinary paid billing |

Usage counts additions recorded in analytics, not merely the number of items currently
in a list. Removing an item does not undo a previous ADD event. Paid access also affects
integration settings. The current implementation uses 30-day monthly billing windows,
or the current UTC month for annual-plan monthly quotas.

Shopify collects subscription approval and charges; the local `Plan` table is synchronized
by subscription webhooks and a live check on the pricing page. Other admin pages read
the stored plan without waiting for a billing API request on every load.
Cancellation must succeed at Shopify before local
paid access is removed. `SHOPIFY_BILLING_TEST=true` explicitly enables test billing;
otherwise billing is live.

### Product updates and notifications

Shopify sends `products/update` -> `webhooks.products_update.jsx`. The handler compares
the current variant against saved price/inventory baselines, updates saved state, and
may emit eligible Klaviyo/Flow events. Out-of-stock, low-stock, and back-in-stock mean
different transitions; see `stockTransitions` and its tests.
Klaviyo calls require a saved private key. Without a key or enabled Flow,
the handler still updates the saved baseline without looking up customer email.

Definitions in `extensions/added-to-wishlist`, `wishlist-item-to-cart`, and the stock/price
trigger folders tell Shopify what events/fields exist. Flow-template folders provide
installable workflows, including delayed recovery reminders. Having a template file in
the repository does not mean a merchant has installed and activated that workflow.
Settings, plan eligibility, customer identity/email, and the external service all affect delivery.

The email-template editor stores branding/navigation choices in `Settings`. Actual
delivery uses configured external automations and relevant metafields/templates; changing
an editor preview alone does not prove the next external email will use the new design.

### Analytics and customer details

`Analytics` records ADD, REMOVE, ADD_TO_CART, and attributed PURCHASE events. Analytics
and Customers pages combine those records with current Shopify product/customer data.
Deleted variants or missing customer access can affect enrichment without erasing the
underlying wishlist records. Check source counts and Shopify response errors separately.

### Privacy exports and deletion

Customer data requests is an export-request queue. It is not the customer list. A signed
`customers/data_request` webhook creates an export record; the merchant downloads it and
delivers it through the verified support process. An empty queue can be normal when no
requests are stored for that shop.

Customer/shop redaction and app uninstall use deletion handlers. These are real data
changes. Test them on disposable test data and back up production before data migrations.
Removing the app is not a routine troubleshooting step for a missing session, because
the uninstall handler deletes the store's saved app records.

## File-by-file project map

### Root files and configuration

| File | Responsibility |
| --- | --- |
| `WORK_LOG.md` | This guide, change lookup, verification history, automatic push records, and open issues |
| `README.md` | Shorter setup/deployment entry point; links to this guide |
| `AGENTS.md` | Instructions for coding assistants to read/update this guide alongside changes |
| `CHANGELOG.md` | Upstream Shopify template change history; not the project work diary |
| `package.json` | Commands, package dependencies, supported Node runtime, and extension workspaces |
| `package-lock.json` | Exact resolved package versions; commit it when dependencies change |
| `Dockerfile` | Builds the production container, prunes development packages, and starts setup/server |
| `.dockerignore` | Keeps local/generated files and credentials out of the Docker build context |
| `.github/workflows/docker-image.yml` | Validates a push to `main`, builds/publishes the container, deploys EC2, checks HTTP startup |
| `.github/workflows/update-work-log.yml` | Records branch pushes in the automatic history section and commits the update to that same branch |
| `scripts/update-work-log.mjs` | Generates the factual push entry; does not invent feature explanations or test results |
| `shopify.app.toml` | Main Shopify app URL, permissions, app proxy, and webhook subscriptions |
| `shopify.app.wishlist-growth-stagging.toml` | Separate staging app configuration; select it deliberately, not by assuming its values match production |
| `shopify.web.toml` | Commands Shopify CLI runs for local server development |
| `vite.config.js` | Development server/bundler configuration, hosts, and hot reload |
| `tsconfig.json` | Root typecheck configuration |
| `.eslintrc.cjs`, `.eslintignore` | Code-quality rules and generated-file exclusions |
| `.editorconfig`, `.prettierignore` | Editor/formatting conventions and exclusions |
| `.graphqlrc.js` | GraphQL editor/code-generation project setup and API version |
| `.gitignore` | Files Git should not commit, including environment files and generated reports |
| `.npmrc` | Package-manager installation behavior |
| `.mcp.json` | Development-tool connection configuration; review before sharing; not app business logic |
| `public/favicon.ico` | Favicon served by the app backend; not automatically the merchant storefront's favicon |

### App foundations and shared logic

| File | Responsibility |
| --- | --- |
| `app/root.jsx` | Root HTML, document head, global links, scripts, and nested page outlet |
| `app/entry.server.jsx` | Server rendering of pages, response headers, render errors, and render timeout |
| `app/routes.js` | Builds URL routes from the files in `app/routes/` |
| `app/shopify.server.js` | Shopify SDK/authentication/session storage, API version, and configured billing plans |
| `app/db.server.js` | Creates/reuses the Prisma database client |
| `app/graphQl/query.js` | Shopify read requests for pages, variants, customers, subscriptions, and themes |
| `app/graphQl/mutations.js` | Shopify write requests, including page creation, subscriptions, and metafields |
| `app/constants/emailTemplates.js` | Email HTML templates shown in the editor |
| `app/billingPlanText/planNames.js` | Exact internal plan-name constants |
| `app/billingPlanText/text.js` | Displayed plan descriptions, prices, and feature lists |
| `app/billingPlanText/planDetails.js` | Recurring charge details and billing return URL |
| `app/billingPlanText/planLimits.js` | Numeric usage allowances and lifetime/monthly types |
| `app/utils/billing.server.js` | Reads the explicit test-billing switch |
| `app/utils/planLimit.server.js` | Resolves plan/overrides, counts actions, and enforces integration eligibility |
| `app/utils/storefront.server.js` | Verifies Shopify app proxy context and derives trusted shop/customer identity |
| `app/utils/wishlist-rules.js` | Input/identifier rules, bulk-import checks, stock-transition rules |
| `app/utils/wishlist-store.server.js` | Database lock/transaction helper and guest/customer merging |
| `app/utils/klaviyo.server.js` | Sends Klaviyo events and reports delivery failure |
| `app/utils/flow.server.js` | Sends Shopify Flow trigger events and validates mutation results |
| `app/utils/privacy.server.js` | Builds customer exports and deletes customer/shop records in order |
| `app/utils/revenue.server.js` | Exact discounted order-value arithmetic, marked variant aggregation, and shop-scoped currency totals |
| `app/utils/order-reconciliation.server.js` | Exact recorded refund arithmetic and ordered, shop-scoped payment/cancellation reconciliation; ambiguous states stay unknown |
| `app/utils/collection-reports.server.js`, `app/routes/app.collection-reports.jsx` | Bounded live current collection mapping and precise overlapping revenue/event rollups; incomplete membership disables exports |
| `app/utils/campaigns.server.js`, `campaigns.js`, `app/routes/app.campaigns.jsx`, `api.campaign.jsx` | Source-label configuration, registered campaign links, seven-day consent-gated owner proofs and assisted-purchase reports |
| `extensions/theme-extension/assets/campaign.js` | Browser Shopify analytics+marketing permission checks, bounded-wait proof retrieval and consent withdrawal revocation; never sets consent |
| `app/utils/access.server.js`, `roles.js`, `app/routes/app.team.jsx` | Verified-current-staff role enforcement and protected owner/admin management |
| `app/utils/launch-mode.js` | Original-app route allowlist and current roadmap visibility setting |
| `app/utils/retention.server.js`, `app/routes/app.security.jsx`, `app.audit.jsx` | Bounded opt-in data cleanup, policy management and paginated administrative audit history |
| `app/utils/workspace.server.js`, `app/routes/app.organization.jsx` | Read-only cross-store summaries with short-lived per-store verified proof |
| `app/utils/recommendations.js`, `app/routes/api.recommendations.jsx` | Signed-shop aggregate saved-together/similarity suggestions with a minimum three-peer threshold |
| `app/utils/intent-model.js`, `app/routes/app.insights.jsx` | Evaluated experimental logistic propensity model and backtested save-event demand estimates |
| `app/utils/segments.js`, `app/routes/app.segments.jsx` | Seven explicit app-intent audience definitions and bounded, formula-safe ID exports |
| `app/utils/gifts.server.js` | Paid registry quantity reconciliation, refund uncertainty and timestamp/replay guards |
| `app/utils/report-schedules.server.js`, `app/routes/app.report-schedules.jsx` | Protected staff report links, validated schedules and leased Flow dispatch |
| `app/utils/job-auth.server.js`, `app/routes/internal.jobs.jsx` | Byte-safe private worker authentication and installed-shop task dispatch |
| `scripts/start-services.mjs`, `scripts/scheduled-jobs.mjs` | Web lifecycle and optional roadmap worker; current launch mode starts only the web service |
| `extensions/wishlist-report-ready/shopify.extension.toml` | Flow trigger for authenticated scheduled report links; merchant publishes fixed staff-recipient workflow |
| `extensions/theme-extension/snippets/wishlist-guest-capture.liquid` | Native Shopify newsletter consent form, separate from verified wishlist ownership |
| `app/routes/webhooks.orders_updated.jsx` | Signed orders/updated, orders/paid, and orders/cancelled handler with the existing shop transaction lock |
| `extensions/wishlist-reminder-ready/shopify.extension.toml` | Shopify Flow trigger for each due, consented recovery stage; merchant workflows select/publish the actual marketing emails |
| `app/utils/reports.js` | Shared report window/row/CSV routines and server-invoked shop-scoped report aggregation |
| `app/utils/spreadsheet.server.js` | OOXML Excel export with exact values stored as non-executable text |
| `app/utils/saved-lists.server.js` | Validates named-list actions, enforces ownership/limits, and rotates sharing tokens |
| `app/utils/recovery-schedule.js` | Pure 1/24/72/168-hour reminder schedule |
| `app/utils/recovery.server.js` | Leased reminder processing, consent checks, purchase/opt-out suppression, retries, and provider selection |
| `app/utils/email.server.js` | Brevo direct email transport and plain-text recovery messages |
| `app/utils/brevo-config.server.js` | Optional ignored local env loading and exact-shop credential fallback; credentials never go to the storefront |
| `app/routes/app.reports.jsx` | Authenticated Reports admin screen and CSV/XLSX downloads |
| `app/routes/app.experience.jsx` | Authenticated storefront experience controls |
| `app/routes/app.recovery.jsx` | Authenticated recovery configuration, connection-presence indicators, queue counts, manual processing |
| `app/routes/api.lists.jsx` | Signed storefront list management and public token read endpoints |
| `app/routes/api.activity.jsx` | Signed, Shopify-validated product-view event writes |
| `app/routes/api.unsubscribe.jsx` | Shop-bound email opt-out confirmation and POST mutation |
| `app/routes/internal.recovery.jsx` | Installed-shop, secret-authenticated cron endpoint; rejects missing/short secrets |
| `scripts/run-recovery.mjs` | Runs one bounded recovery batch through the HTTPS cron endpoint |
| `extensions/theme-extension/assets/experience.js` | DOM-safe named/gift-list dialog, channel links, comparison, recent views, cart save-for-later, and view tracking |
| `extensions/theme-extension/assets/experience.css` | Theme-variable-based drawer/controls and mobile sticky-button styles |

### Every route and its URL

Route filenames use dots to separate URL sections. `app._index.jsx` is the app home
page, and `auth.$.jsx` handles authentication subpaths. A route with no visual component
usually returns data or processes an event instead of drawing a screen.

| File under `app/routes/` | URL / trigger | Responsibility |
| --- | --- | --- |
| `_index/route.jsx` | `/` | Entry redirect into the app; retains template landing component code |
| `_index/styles.module.css` | Landing component styling | Styles for that retained entry component |
| `auth.login/route.jsx` | `/auth/login` | Store login form and authentication start |
| `auth.login/error.server.jsx` | Used by login route | Converts login errors into display messages |
| `auth.$.jsx` | `/auth/*` | Shopify authentication callback/subpaths and required response headers |
| `app.jsx` | `/app` layout | Authenticated shared wrapper, navigation, subscription sync, nested pages |
| `app._index.jsx` | `/app` | Pricing screen, plan selection, subscription approval, Free-plan selection |
| `app.cancel.jsx` | `/app/cancel` | Explicit POST cancellation; GET does not cancel |
| `app.analytics.jsx` | `/app/analytics` | Metrics, popular variants, recent activity |
| `app.customers.jsx` | `/app/customers` | Customer lookup/search/pagination and wishlist/purchase details |
| `app.customization.jsx` | `/app/customization` | Appearance editor, preview, reset, settings load/save |
| `app.settings.jsx` | `/app/settings` | Klaviyo/Flow preferences and integration settings |
| `app.template_customize.jsx` | `/app/template_customize` | Email HTML preview/copy and branding/navigation settings |
| `app.data-requests.jsx` | `/app/data-requests` | Lists the shop's privacy exports; `?id=...` downloads a record |
| `privacy.jsx` | `/privacy` | Public privacy policy page |
| `api.wishlist.jsx` | `/api/wishlist` | Read/shared-read, add, remove, cart event, bulk import, merge, metadata sync |
| `api.customization.jsx` | `/api/customization` | Read storefront appearance settings through signed proxy |
| `api.plan-status.jsx` | `/api/plan-status` | Read usage/plan state through signed proxy |
| `api.handle.wishlist.page.jsx` | `/api/handle/wishlist/page` | Read/provision the fixed wishlist page |
| `api.customer.profile.wishlist.jsx` | `/api/customer/profile/wishlist` | Customer-account token-authenticated list read |
| `api.flow.check-wishlist.jsx` | `/api/flow/check-wishlist` | Authenticated Flow membership check |
| `webhooks.products_update.jsx` | `products/update` | Refresh product baselines and trigger eligible stock/price notifications |
| `webhooks.order_create.jsx` | `orders/create` | Record attributed wishlist purchases, with replay protection |
| `webhooks.app.subscriptions_update.jsx` | `app_subscriptions/update` | Synchronize active/cancelled subscription state |
| `webhooks.app.scopes_update.jsx` | `app/scopes_update` | Update stored session permissions after scope changes |
| `webhooks.app.uninstalled.jsx` | `app/uninstalled` | Delete the store's app records through privacy cleanup helper |
| `webhooks.customers.data_request.jsx` | `customers/data_request` | Create/update a privacy export request |
| `webhooks.customers.redact.jsx` | `customers/redact` | Delete the specified customer's stored records |
| `webhooks.shop.redact.jsx` | `shop/redact` | Delete the specified shop's stored records |

The storefront uses `/apps/wishlist/...`; Shopify forwards that to `/api/...` at the
backend. Example: `/apps/wishlist/customization` -> `/api/customization`.
An unsigned direct call to the backend is not equivalent to a signed storefront call.

### Styling, extensions, translations, and Flow files

| File / folder | Responsibility |
| --- | --- |
| `app/styles/pricing.css` | Pricing admin screen styles |
| `app/styles/analytics.css` | Analytics and customer admin screen styles |
| `app/styles/settings.css` | Integration and email-template admin screen styles |
| `extensions/theme-extension/shopify.extension.toml` | Registers the theme app extension |
| `extensions/theme-extension/blocks/wishlist_in_products.liquid` | App embed that renders the original heart injection snippet; roadmap assets are omitted |
| `extensions/theme-extension/blocks/wishlist_page.liquid` | Dedicated original wishlist page block and Shopify context; roadmap assets are omitted |
| `extensions/theme-extension/snippets/wishlistIconInProducts.liquid` | Product/header hearts, card/PDP injection, selected variants, cache/session sync, toasts, click handling |
| `extensions/theme-extension/assets/wishlist.js` | Dedicated wishlist page rendering, live product enrichment, share/import, Remove, cart/drawer interaction |
| `extensions/theme-extension/assets/wishlist.css` | Dedicated wishlist page/card presentation |
| `extensions/theme-extension/assets/thumbs-up.png` | Static image asset; search references before replacing/removing it |
| `extensions/theme-extension/locales/en.default.json` | Default storefront translations |
| `extensions/theme-extension/locales/de.json`, `es.json`, `fr.json`, `it.json`, `pt.json` | Corresponding German, Spanish, French, Italian, and Portuguese translations |
| `extensions/customer-account-ui/src/OrderStatusBlock.jsx` | Customer profile wishlist cards and navigation; the filename does not change its configured profile target |
| `extensions/customer-account-ui/shopify.extension.toml` | Profile-block target, module, API version, capabilities |
| `extensions/customer-account-ui/package.json` | Preact/Shopify UI extension dependencies |
| `extensions/customer-account-ui/tsconfig.json` | Checks extension source and excludes generated output |
| `extensions/customer-account-ui/shopify.d.ts` | Shopify CLI-generated declarations; may be regenerated |
| `extensions/customer-account-ui/locales/en.default.json`, `fr.json` | Customer-account extension translation resources |
| `extensions/customer-account-ui/README.md` | Upstream extension-specific setup reference |
| `extensions/added-to-wishlist/` | Flow trigger definition for a saved item |
| `extensions/wishlist-item-to-cart/` | Flow trigger definition for moving an item to cart |
| `extensions/check-item-in-wishlist/` | Flow action definition pointing to the membership-check backend |
| `extensions/wishlist-price-drop/`, `wishlist-back-in-stock/`, `wishlist-low-stock/`, `wishlist-out-of-stock/` | Price/stock Flow trigger definitions |
| `extensions/wishlist-price-drop-alert/`, `wishlist-back-in-stock-alert/`, `wishlist-low-stock-alert/`, `wishlist-out-of-stock-alert/` | Installable Flow alert templates and their localized descriptions |
| `extensions/wishlist-24-hour-recovery/`, `wishlist-3-day-recovery/`, `wishlist-7-day-recovery/` | Installable delayed reminder templates and localized descriptions |
| Any extension `shopify.extension.toml` | Registers that extension's type, handle, fields, target/template path |
| Any extension `.flow` file | Serialized Shopify Flow workflow/template; installed workflows need separate verification |
| Any extension `locales/*.json` | Localized strings for that extension's labels/descriptions |

### Tests: choose the relevant test file

| File under `tests/` | What it checks |
| --- | --- |
| `review-fixes.test.mjs` | Original security, merging, quota, privacy, billing, and stock regressions |
| `rules-and-plans.test.mjs` | Invalid input, import boundaries, stock rules, plans, prices, and usage limits |
| `wishlist-failures.test.mjs` | Authentication failure, malformed requests, Shopify/database failures, mocked rollback, quota contention |
| `integrations.test.mjs` | Flow and Klaviyo success/failure response handling |
| `billing-and-pages.test.mjs` | Subscription synchronization/cancellation and wishlist-page provisioning |
| `customer-and-privacy.test.mjs` | Customer-account reads, privacy exports/deletions, webhook authentication |
| `product-webhooks.test.mjs` | Product price/stock transitions, notification history, replay |
| `tracking-and-orders.test.mjs` | Paid tracking, external-service outages, purchase attribution/replay |
| `revenue.test.mjs` | Discounted money precision, currency isolation, invalid/unpriced amounts, split lines, overflow, and priced webhook replay |
| `order-reconciliation.test.mjs` | Exact discounts/refunds/tax, unpaid/cancelled states, unmarked lines, replay/staleness/conflicts, currency changes, and webhook topic boundaries |
| `reports.test.mjs` | Report windows, segments, exact per-currency sums, inventory, exports, and shop isolation |
| `saved-lists.test.mjs` | Owner/item isolation, list limits, public/private tokens, and guest-merge opt-outs/memberships |
| `recovery.test.mjs` | Reminder timing, queue rollback, leasing, suppression, retries, missing consent, Brevo opt-outs, and cron rejection |
| `email.test.mjs` | Brevo request/failure handling, scoped env fallback, unsubscribe content and shop isolation |
| `experience-routes.test.mjs` | Authenticated experience settings ownership/size validation and product-view API validation/method boundaries |
| `spreadsheet.test.mjs` | OOXML ZIP structure, exact text, escaped XML, no formulas, and explicit Excel limits |
| `database-migrations.test.mjs` | Entire SQL chain on test-only PGlite PostgreSQL, runtime column coverage, exact decimals, uniqueness, cascading cleanup |
| `access-and-retention.test.mjs`, `workspace.test.mjs` | Roles, path normalization, installer-identity rejection, verified bootstrap, audit exclusion, retention and cross-store proof boundaries |
| `team-management.test.mjs`, `internal-jobs.test.mjs`, `smoke-start-services.mjs` | Last-owner/admin privilege boundaries, private installed-shop task dispatch, and synthetic production startup smoke |
| `collection-reports.test.mjs`, `campaigns.test.mjs`, `campaign-storefront.test.mjs` | Collection pagination/limits/overlap/large money, campaign validation/scope/proof conflicts, browser consent/owner/expiry/revocation and signed-context API ownership |
| `recommendations.test.mjs`, `intent-model.test.mjs`, `segments.test.mjs` | Aggregate suppression, experimental model gates/leakage and explicit audience membership |
| `report-schedules.test.mjs`, `gifts.test.mjs`, `guest-capture.test.mjs` | Schedule dispatch/auth/lifecycle, registry paid/refund uncertainty, native consent and per-shop opt-in capture |
| `helpers/render-admin.mjs` | Shared actual-route SSR renderer for regression assertions and local preview |
| `preview-roadmap.mjs` | Localhost-only synthetic UI/browser fixtures; never connects to real stores or providers |
| `route-boundaries.test.mjs` | Route restrictions, privacy handlers, lock behavior, billing return URL |
| `admin-markup.test.mjs` | Rendered admin modal headings, accessible labels, editor IDs |
| `work-log-updates.test.mjs` | Automatic history updates, preserved manual content, duplicate protection, safe formatting |
| `helpers/modules.mjs` | Isolated module loader and fake service/database fixtures used by tests |

Generated `node_modules/`, `build/`, `.react-router/`, `.shopify/`, extension `dist/`,
and ignored `.cache/` files are not the normal place to implement a feature. Change source
files, then regenerate/build. Editing a generated bundle can disappear on the next build.

## Database guide

The schema lives in **`prisma/schema.prisma`**. SQL migration files in
**`prisma/migrations/`** record the changes applied to actual databases.
**`app/db.server.js`** is the connection/client used by the server. The connection address
comes from the private runtime `DATABASE_URL`, not from this guide.

| Table/model | What it stores | Main code that uses it |
| --- | --- | --- |
| `Session` | Store authorization, tokens, expiry, granted scopes | `shopify.server.js`, authentication/session storage, scope-update handler |
| `WishlistPage` | The shop's Shopify page ID/handle and active state | `api.handle.wishlist.page.jsx` |
| `Wishlist` | Owner of a list: shop plus customer or guest session | Wishlist API, merge helper, analytics/customer screens |
| `WishlistItem` | Saved product variant, presentation data, last price/inventory baseline | Wishlist API, merge helper, product-update handler |
| `Analytics` | Add/remove/cart/purchase events and optional order/list link; nullable purchase quantity, currency, and discounted order amount | Wishlist/order handlers, analytics/customer screens, quota counting, currency revenue summaries |
| `SavedList` / `SavedListEntry` | Named/gift lists, private/public visibility, revocable share tokens, canonical saved-item membership and requested quantity | Signed list API and experience dialog; cascades with wishlist/items |
| `RecoveryJob` | Per-item 1/24/72/168-hour jobs, due time, attempts, sending lease, sent/skipped/failed state | Wishlist save transaction and recovery worker; cascades on item deletion |
| `EmailPreference` | App-level opt-out and random unsubscribe token, attached to a wishlist | Brevo reminders and shop-scoped unsubscribe; cascades on owner deletion and preserves opt-outs on login merge |
| `OrderReconciliation` | Per-shop/order timestamp and fingerprint guard; flags contradictory snapshots with the same timestamp | Order create/update handlers; shop deletion and orphan customer-order cleanup; contains no raw webhook/customer payload |
| `TeamMember` | Per-shop verified staff role and short-lived cross-store proof expiry | Auth wrapper, Team screen, workspace; shop privacy cleanup |
| `AuditEntry` / `DataPolicy` | Body-free access attempts/completed policy actions; opt-in bounded retention periods | Auth wrapper, team/security screens, worker, shop deletion |
| `ReportSchedule` | Enabled/paused report configuration, next slot, bounded retry count and lease | Report Delivery screen and private automatic worker; shop deletion |
| `GiftOrder` / `GiftPurchase` | Order timestamp/fingerprint and entry-level retained paid quantities; unknown states remain null | Signed order handlers, aggregate registry API, requested-order privacy export/redaction and shop deletion |
| `Campaign` / `CampaignTouch` | Merchant source label/public link, active flag, wishlist-owned random seven-day proof and revocation timestamp | Campaign screen, signed proxy, consent-aware cart markers; owner merge and privacy cleanup; Analytics.campaignId preserves refund-aware assisted attribution |
| `Settings` | Integration preferences/credentials and email branding/navigation settings | Settings/template screens, event delivery, privacy cleanup |
| `Plan` | Selected/synchronized plan, subscription ID/status/period end | Pricing/layout/subscription handler, usage checks |
| `Customization` | Storefront appearance, labels, layout, toast/display settings | Customizer load/save, appearance API, frontend renderers |
| `WishlistEvent` | Price/stock notification event details | Product-update handler and privacy cleanup |
| `NotificationHistory` | Event/customer/channel delivery status | Product notification handler, privacy export/cleanup |
| `DataRequest` | Shop-scoped privacy request and prepared export JSON | Customer-data-request webhook and request/download page |

Tables frequently use `shop` to separate merchants. Never remove that filter because
a record happens to have a customer ID or product ID too. `WishlistItem.variantItem` is
a JSON snapshot; current live Shopify product information can differ from that snapshot.

### Adding a stored setting: follow the whole chain

Example: a new configurable wishlist button label.

1. Add its field and default to `Customization` in `schema.prisma`.
2. Create a new migration in a configured **development** database, normally with
   `npx prisma migrate dev --name describe_the_change`; review the generated SQL.
3. Add the editor control, loader fallback, save fields, and reset value in `app.customization.jsx`.
4. Check `api.customization.jsx` returns the setting as intended.
5. Make the snippet and/or `wishlist.js` use the new field and a suitable fallback.
6. Update translations if the label is translated, and add appropriate tests.
7. Update this guide. Deploy the migration/backend/extension together as needed.

Changing only `@default(...)` does not update existing rows that already contain a value.
Changing only an admin preview does not alter how shoppers' real pages render.
Do not rewrite an already-applied migration to change production history; add a new one.

Existing migrations begin with the initial schema in `20260519044203_init` and add
appearance/integration fields in later dated folders. The later `WishlistEvent` and
`NotificationHistory` tables support notifications. The October integrity migration adds
owner/item uniqueness, normalization/deduplication, and `DataRequest`. Read the SQL and
current schema together; an old migration's name alone is not the current table definition.

## Common change recipes

### A. Change only the admin pricing page appearance

1. Open `app/routes/app._index.jsx` for markup or `app/styles/pricing.css` for styles.
2. If changing plan wording, also open `app/billingPlanText/text.js`.
3. Leave charge values alone unless pricing is intentionally being changed.
4. Test Free/paid states, monthly/annual tabs, narrow screens, and cancellation dialog.
5. Update this guide, run checks, then publish the backend build.

### B. Change the storefront wishlist heart/button

1. First check whether Admin -> Customization already supports the desired change.
2. For injection, click behavior, or PDP/header markup, edit `wishlistIconInProducts.liquid`.
3. For the dedicated wishlist page, edit `assets/wishlist.js` and/or `assets/wishlist.css`.
4. Test product variants, collection cards, search results, dynamic filtering, keyboard input,
   page reload, add/remove rollback, and mobile layout.
5. Update this guide and release the theme extension. A backend GitHub deployment alone
   does not publish new Shopify CDN extension assets.

### C. Change how an item is saved

1. Start at `api.wishlist.jsx` and the helper it calls.
2. Decide whether the rule belongs in input validation, the transaction, or integration delivery.
3. Keep authentication, shop filtering, quota checks, and analytics consistent.
4. Update affected tests. Test valid and invalid inputs, quota edge cases, duplicate clicks,
   and behavior when Shopify/database requests fail.
5. If changing the payload, update browser senders too. If changing storage, add a migration.

### D. Change the charge or quota

Change actual prices in `planDetails.js` and `shopify.server.js`, update displayed prices
in `text.js`, and change allowances in `planLimits.js` when appropriate. Review usage
counting in `planLimit.server.js`. Test using test billing before any live charge flow.
Existing approved subscriptions may need separate Shopify handling; changing source
prices is not proof that existing subscriptions were changed.

### E. Fix a missing customer privacy export

1. Confirm the correct shop is open and a request was actually made in Shopify Admin.
2. Check the `customers/data_request` subscription and delivery status.
3. Inspect `webhooks.customers.data_request.jsx` and `privacy.server.js`.
4. Check whether a shop-scoped `DataRequest` record exists.
5. Test the authenticated list and download on `/app/data-requests`.
6. Preserve other customers'/shops' data and do not create real erasure requests as a shortcut.

## Setup, testing, and deployment

### What a non-technical teammate can do without editing source

Use Shopify Admin to review plans, customer activity, appearance, integration settings,
email-template branding, and privacy exports. Use the theme editor to enable the app embed
and place the Wishlist Page block. Use a designated test store/customer to repeat checks.

For a change request, record the page URL, shop, date/time/timezone, steps, expected result,
actual result, and a screenshot. In DevTools, a useful network result is the endpoint,
HTTP status, and safe error text. Do not share request cookies, authorization headers,
customer details, or complete signed URLs.

Database migrations, permissions, authentication, billing, and production deployment
need technical review even when this guide identifies the correct file.

### Local setup

1. Clone the repository and use Node 22.15+ in the Node 22 line, or Node 24+.
2. Have the authorized maintainer configure private environment variables: `DATABASE_URL`,
   `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL`, and `SCOPES`.
3. Use a development database and the intended test app/store configuration.
4. Run `npm install`, then `npm run setup`, then `npm run dev`.
5. Open the preview URL from Shopify CLI and verify you are on the intended test store.

`npm run setup` generates the Prisma client and applies pending migrations. It is not a
harmless preview command when `DATABASE_URL` points to production.
`shopify.app.wishlist-growth-stagging.toml` is separate; verify its app URL/scopes rather
than assuming that choosing the filename makes every setting safe for testing.

### Repeatable checks before publishing

| Change | Minimum relevant checks |
| --- | --- |
| Admin screen/labels/layout | Lint, typecheck, build, relevant rendered markup test, installed Admin browser check |
| Storefront JS/Liquid/CSS | Lint where applicable, syntax/build checks, real theme/variant/mobile interaction checks |
| Backend rules | Relevant unit regressions, full suite when shared behavior changes, typecheck/build, actual signed requests |
| Database schema | Prisma generation/validation, reviewed migration, backup, staging migration and real queries |
| Billing | Automated checks plus a test subscription approval/cancellation flow |
| Email/Flow | Installed test automation, eligible test customer, delivery/error verification |
| Deployment/runtime | Production Node version, container build, workflow result, HTTP startup, live page/API checks |
| Documentation automation | Work-log updater tests and a dry run that preserves the hand-written guide |

Commands:

```shell
npm test
npm run lint
npm run typecheck
npm run build
```

Use `npm run test:coverage` when investigating untested code paths. The historical 178-test
result is a release snapshot; future totals can change. Coverage of loaded modules does
not prove every screen, external service, or production condition works.

### Two publishing paths

| Path | What it publishes | How |
| --- | --- | --- |
| Backend/admin/database | Server routes, admin screens, server-side rules, pending migrations | Push intended source changes to `main`; GitHub's Deploy Wishlist workflow builds and deploys EC2 |
| Shopify configuration and extensions | Theme extension assets, customer account extension, Flow definitions/templates, permissions, webhook subscriptions, proxy mapping | Run `shopify app deploy` for the intended app configuration; verify the selected app/store |

The backend workflow validates Node 22 dependencies, generates Prisma, runs checks,
builds the Docker image, pushes it to ECR (the image registry), and connects to EC2
(the server) to replace the container. Container startup runs setup/migrations, then
starts the app. The workflow waits for the local HTTP login endpoint to respond.

GitHub deployment credentials are stored as repository secrets. A teammate needs
authorized repository/server access to operate these; their values do not belong in a guide.
The application container is `wishlist-growth`; the host checkout used by deployment is
`/home/ubuntu/wishlist/wishlist-growth-1`. Other apps may share the server and Nginx.

**A green test run, green Docker build, and green deployment are three different facts.**
After deployment, reload the live page, verify the expected new asset/behavior, and repeat
the affected operation. Record the commit and workflow URL in the dated history.

If a release fails, inspect the failed step before rerunning it. A source rollback is not
necessarily a safe database rollback. Do not revert production migrations or uninstall
the app to troubleshoot without reviewing the stored data and recovery plan.

## Troubleshooting

| Symptom | Check first | Responsible files / next action |
| --- | --- | --- |
| Admin change is not visible live | Deployment result and deployed commit; reload with cache disabled | CI workflow, Dockerfile, affected admin route |
| Storefront extension change is not visible | Was the extension deployed, and is its new asset revision loaded? | Theme extension files and `shopify app deploy`; confirm embed/block is enabled |
| Product heart does nothing | Product variant resolution, event handler, JS exception, request/response | Injection snippet; then `api.wishlist.jsx` |
| Heart changes but disappears on refresh | Did POST succeed and did a fresh GET return the saved item? | API auth, guest/customer session, quota, DB transaction |
| Header link has a missing/empty wishlist page | Shopify page, assigned template, Wishlist Page block | Page provisioning route and `wishlist_page.liquid` |
| HTTP 401 with `Shop not installed` | Is the app's offline store session present and valid? | Storefront auth/Shopify session storage; open app in that shop's Admin to authenticate |
| HTTP 400 on a direct backend API call | Was it supposed to come through the signed app proxy? | Auth/input validation; do not remove security to make an unsigned test pass |
| No customer data requests | Are there actual stored privacy export requests for this shop? | Data-request handler, `DataRequest`, request page; use Customers Growth for normal customer lists |
| Shopify customer/product enrichment fails | Granted scopes, Shopify error response, deleted/missing object | GraphQL files, customers/analytics loaders, permissions and authorization |
| Quota seems higher than visible item count | Usage counts historical ADD events | `planLimit.server.js`, Analytics records, selected usage window |
| No notification email | Plan/settings, signed-in customer/email, event transition, activated external automation | Product/wishlist handlers, Flow/Klaviyo helpers, installed workflows |
| Duplicate-looking notifications | Webhook replay/baseline handling and workflow definitions | Product handler, event/history records, installed Flow setup |
| Lots of server log lines | Group status codes/routes before calling everything an error | Access logger, Shopify INFO logs, webhook frequency, Docker log rotation |
| `[CFP-IS] GATE 1 Failed` | The source is `instantSearch.js` from another app | Collection Filter Pro code; not a wishlist save error by itself |
| Polaris modal label warning | Modal heading/accessible name and correct attribute/method support | App page defining the modal; regression markup tests |
| Shopify Admin `unload`, initialization, or WebSocket messages | Source URL/stack and active developer previews | Often Shopify or a separate preview; do not suppress errors in this app to hide them |
| A production build fails on Node engine version | Dependency requirements versus Docker/CI/local runtimes | Dockerfile, package engines, lockfile, CI Node setup |
| All checks pass but users still report a failure | Reproduce their exact shop, account, page, variant, language, and device | Browser/network/production verification; unit mocks do not cover every installed-store condition |

## How this document stays up to date

There are two kinds of documentation updates:

1. **Maintained explanations:** this file's architecture, file lookup, behavior, recipes,
   tests, deployed state, and open issues. Whoever changes a feature must update these in
   the same change. `AGENTS.md` instructs coding assistants to do this before committing
   or pushing. A new frontend control should document both its editor and its real renderer.
2. **Automatic push records:** `.github/workflows/update-work-log.yml` runs after a human
   push to a branch, lists commits/changed files, and commits the updated history below
   to that same branch. A feature-branch push does not become a production deployment;
   the existing backend deployment workflow still runs only for `main`.
   It does not read private environment values or customers, and does not claim a feature
   is correct just because its code was pushed.

The automation becomes active **after its workflow/script and this guide are committed
and pushed to the branch being worked on**. Branches created from older source need to
receive these files before they can run the automation.
Repository permissions/branch protection must allow the GitHub Actions bot to commit the
documentation update. If it is blocked, the documentation workflow should fail visibly;
an authorized maintainer can apply the update through the normal review path instead of
granting broad permissions or forcing a protected branch.

Only the generated section between the marked comments is automatically rewritten.
The manually written guide/history stays intact. The bot uses the repository's
`GITHUB_TOKEN`; its push does not start another automatic deployment/history loop under
[GitHub's workflow-trigger rules](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow).

After the bot updates the remote branch, pull the documentation commit before your next
change so your local copy includes it. This is not a background chat transcript, server
monitor, or an automatic diagnosis of new code. Human-readable responsibilities must
still be reviewed when a feature or file changes.

### What to record for each change

Use a dated entry containing: the request/problem, before/after behavior, exact source
files, any storage/configuration changes, checks actually run and their results, deployment
commit/run link if available, manual verification, and remaining limitations.
Use clear states: **planned**, **changed locally**, **tested**, **pushed**, **deployment failed**,
or **verified live**. Do not turn "pushed" into "verified live" without evidence.

## Automatically recorded pushes

These entries describe Git changes only. They are not proof of deployment or successful
feature tests. The workflow adds an entry after it receives a branch push event.

<!-- AUTO_PUSH_HISTORY:START -->
<!-- push:4b373d86dedc2fcdebf2a5a144ba17cdd2c930ae -->
### Push 4b373d8: recorded 2026-11-03T11:29:47.425Z

Branch: **main**. [Pushed commit](https://github.com/https-webvory-com/wishlist-growth-1/commit/4b373d86dedc2fcdebf2a5a144ba17cdd2c930ae).

**Status:** Git changes recorded automatically. Tests, deployment, and live behavior are not verified by this entry.

[Compare changes](https://github.com/https-webvory-com/wishlist-growth-1/compare/0f5fe7d3fe57e93492b668e86297ca6a4442196d...4b373d86dedc2fcdebf2a5a144ba17cdd2c930ae).

Comparison starts at the previous recorded push so changes from queued pushes are included.

Commits:

- [4b373d8](https://github.com/https-webvory-com/wishlist-growth-1/commit/4b373d86dedc2fcdebf2a5a144ba17cdd2c930ae) Skip unconfigured Klaviyo calls in product webhooks
- [c95676b](https://github.com/https-webvory-com/wishlist-growth-1/commit/c95676b7458f8bad18723dbe34a577458954a9e4) docs: record latest push in project guide

Changed files:

- Changed: [WORK\_LOG.md](<WORK_LOG.md>).
- Changed: [app/routes/webhooks.products\_update.jsx](<app/routes/webhooks.products_update.jsx>).
- Changed: [tests/product-webhooks.test.mjs](<tests/product-webhooks.test.mjs>).

Maintainer follow-up: review the file lookup, architecture/behavior explanations, test results, deployment status, and open issues above. New file responsibilities require a human-readable explanation.

<!-- push:0f5fe7d3fe57e93492b668e86297ca6a4442196d -->
### Push 0f5fe7d: recorded 2026-10-30T12:56:07.603Z

Branch: **main**. [Pushed commit](https://github.com/https-webvory-com/wishlist-growth-1/commit/0f5fe7d3fe57e93492b668e86297ca6a4442196d).

**Status:** Git changes recorded automatically. Tests, deployment, and live behavior are not verified by this entry.

[Compare changes](https://github.com/https-webvory-com/wishlist-growth-1/compare/7b9a4cb66e828d4ec3954caa51dfbd875638bf1f...0f5fe7d3fe57e93492b668e86297ca6a4442196d).

Comparison starts at the previous recorded push so changes from queued pushes are included.

Commits:

- [0f5fe7d](https://github.com/https-webvory-com/wishlist-growth-1/commit/0f5fe7d3fe57e93492b668e86297ca6a4442196d) Reduce admin loader billing work
- [79a094f](https://github.com/https-webvory-com/wishlist-growth-1/commit/79a094f51e04dc701271999b660778e73e8f9068) docs: record latest push in project guide

Changed files:

- Changed: [WORK\_LOG.md](<WORK_LOG.md>).
- Changed: [app/routes/app.jsx](<app/routes/app.jsx>).

Maintainer follow-up: review the file lookup, architecture/behavior explanations, test results, deployment status, and open issues above. New file responsibilities require a human-readable explanation.

<!-- push:7b9a4cb66e828d4ec3954caa51dfbd875638bf1f -->
### Push 7b9a4cb: recorded 2026-10-30T11:50:53.633Z

Branch: **main**. [Pushed commit](https://github.com/https-webvory-com/wishlist-growth-1/commit/7b9a4cb66e828d4ec3954caa51dfbd875638bf1f).

**Status:** Git changes recorded automatically. Tests, deployment, and live behavior are not verified by this entry.

[Compare changes](https://github.com/https-webvory-com/wishlist-growth-1/compare/1aa3b46bd9854aca47728a5ac99325fc742d18ef...7b9a4cb66e828d4ec3954caa51dfbd875638bf1f).

Comparison starts at the previous recorded push so changes from queued pushes are included.

Commits:

- [7b9a4cb](https://github.com/https-webvory-com/wishlist-growth-1/commit/7b9a4cb66e828d4ec3954caa51dfbd875638bf1f) Document installed-store audit release checks
- [a558f9c](https://github.com/https-webvory-com/wishlist-growth-1/commit/a558f9c667e04294ded801bbb82bdd4b17da1569) docs: record latest push in project guide

Changed files:

- Changed: [WORK\_LOG.md](<WORK_LOG.md>).

Maintainer follow-up: review the file lookup, architecture/behavior explanations, test results, deployment status, and open issues above. New file responsibilities require a human-readable explanation.

<!-- push:1aa3b46bd9854aca47728a5ac99325fc742d18ef -->
### Push 1aa3b46: recorded 2026-10-30T11:45:28.520Z

Branch: **main**. [Pushed commit](https://github.com/https-webvory-com/wishlist-growth-1/commit/1aa3b46bd9854aca47728a5ac99325fc742d18ef).

**Status:** Git changes recorded automatically. Tests, deployment, and live behavior are not verified by this entry.

[Compare changes](https://github.com/https-webvory-com/wishlist-growth-1/compare/360ffde7497169b24978cbb832e4a39e3763f3e7...1aa3b46bd9854aca47728a5ac99325fc742d18ef).

Comparison starts at the previous recorded push so changes from queued pushes are included.

Commits:

- [1aa3b46](https://github.com/https-webvory-com/wishlist-growth-1/commit/1aa3b46bd9854aca47728a5ac99325fc742d18ef) Repair reused collection heart markup
- [08aaab8](https://github.com/https-webvory-com/wishlist-growth-1/commit/08aaab8fa5fa920f0d87bed90aa161cca0d4f9ce) docs: record latest push in project guide

Changed files:

- Changed: [WORK\_LOG.md](<WORK_LOG.md>).
- Changed: [extensions/theme-extension/snippets/wishlistIconInProducts.liquid](<extensions/theme-extension/snippets/wishlistIconInProducts.liquid>).

Maintainer follow-up: review the file lookup, architecture/behavior explanations, test results, deployment status, and open issues above. New file responsibilities require a human-readable explanation.

<!-- push:360ffde7497169b24978cbb832e4a39e3763f3e7 -->
### Push 360ffde: recorded 2026-10-30T11:43:21.516Z

Branch: **main**. [Pushed commit](https://github.com/https-webvory-com/wishlist-growth-1/commit/360ffde7497169b24978cbb832e4a39e3763f3e7).

**Status:** Git changes recorded automatically. Tests, deployment, and live behavior are not verified by this entry.

[Compare changes](https://github.com/https-webvory-com/wishlist-growth-1/compare/9fb9320d72a4eb26856fe734e5920e5352357b12...360ffde7497169b24978cbb832e4a39e3763f3e7).

Comparison starts at the previous recorded push so changes from queued pushes are included.

Commits:

- [360ffde](https://github.com/https-webvory-com/wishlist-growth-1/commit/360ffde7497169b24978cbb832e4a39e3763f3e7) Keep wishlist card button outside product links
- [f2455cd](https://github.com/https-webvory-com/wishlist-growth-1/commit/f2455cd7a0166880957b465562da7fb7f75a6d1d) docs: record latest push in project guide

Changed files:

- Changed: [WORK\_LOG.md](<WORK_LOG.md>).
- Changed: [extensions/theme-extension/snippets/wishlistIconInProducts.liquid](<extensions/theme-extension/snippets/wishlistIconInProducts.liquid>).

Maintainer follow-up: review the file lookup, architecture/behavior explanations, test results, deployment status, and open issues above. New file responsibilities require a human-readable explanation.

<!-- push:9fb9320d72a4eb26856fe734e5920e5352357b12 -->
### Push 9fb9320: recorded 2026-10-30T11:39:25.670Z

Branch: **main**. [Pushed commit](https://github.com/https-webvory-com/wishlist-growth-1/commit/9fb9320d72a4eb26856fe734e5920e5352357b12).

**Status:** Git changes recorded automatically. Tests, deployment, and live behavior are not verified by this entry.

[Compare changes](https://github.com/https-webvory-com/wishlist-growth-1/compare/9cd90a25002979e23ec95d8f1157b5d2bff6c38d...9fb9320d72a4eb26856fe734e5920e5352357b12).

Comparison starts at the previous recorded push so changes from queued pushes are included.

Commits:

- [9fb9320](https://github.com/https-webvory-com/wishlist-growth-1/commit/9fb9320d72a4eb26856fe734e5920e5352357b12) Fix annual price label and wishlist heart accessibility
- [0e4a23e](https://github.com/https-webvory-com/wishlist-growth-1/commit/0e4a23e578f20c6d1c76091025b70d87a44e599a) docs: record latest push in project guide

Changed files:

- Changed: [WORK\_LOG.md](<WORK_LOG.md>).
- Changed: [app/routes/app.\_index.jsx](<app/routes/app._index.jsx>).
- Changed: [app/routes/app.customization.jsx](<app/routes/app.customization.jsx>).
- Changed: [extensions/theme-extension/snippets/wishlistIconInProducts.liquid](<extensions/theme-extension/snippets/wishlistIconInProducts.liquid>).

Maintainer follow-up: review the file lookup, architecture/behavior explanations, test results, deployment status, and open issues above. New file responsibilities require a human-readable explanation.

<!-- push:9cd90a25002979e23ec95d8f1157b5d2bff6c38d -->
### Push 9cd90a2: recorded 2026-10-30T11:04:37.182Z

Branch: **main**. [Pushed commit](https://github.com/https-webvory-com/wishlist-growth-1/commit/9cd90a25002979e23ec95d8f1157b5d2bff6c38d).

**Status:** Git changes recorded automatically. Tests, deployment, and live behavior are not verified by this entry.

[Compare changes](https://github.com/https-webvory-com/wishlist-growth-1/compare/749516e7e2040ec0b26100eabf19f0ffbd4c8297...9cd90a25002979e23ec95d8f1157b5d2bff6c38d).

Comparison starts at the previous recorded push so changes from queued pushes are included.

Commits:

- [9cd90a2](https://github.com/https-webvory-com/wishlist-growth-1/commit/9cd90a25002979e23ec95d8f1157b5d2bff6c38d) Hide roadmap features for original wishlist launch
- [75b46f4](https://github.com/https-webvory-com/wishlist-growth-1/commit/75b46f47b19055097e28de23b677d3c444b708c1) docs: record latest push in project guide

Changed files:

- Changed: [WORK\_LOG.md](<WORK_LOG.md>).
- Changed: [app/routes/api.wishlist.jsx](<app/routes/api.wishlist.jsx>).
- Changed: [app/routes/app.analytics.jsx](<app/routes/app.analytics.jsx>).
- Changed: [app/routes/app.jsx](<app/routes/app.jsx>).
- Changed: [app/utils/access.server.js](<app/utils/access.server.js>).
- Added: [app/utils/launch-mode.js](<app/utils/launch-mode.js>).
- Changed: [app/utils/storefront.server.js](<app/utils/storefront.server.js>).
- Changed: [extensions/theme-extension/assets/wishlist.js](<extensions/theme-extension/assets/wishlist.js>).
- Changed: [extensions/theme-extension/blocks/wishlist\_in\_products.liquid](<extensions/theme-extension/blocks/wishlist_in_products.liquid>).
- Changed: [extensions/theme-extension/blocks/wishlist\_page.liquid](<extensions/theme-extension/blocks/wishlist_page.liquid>).
- Changed: [scripts/start-services.mjs](<scripts/start-services.mjs>).
- Changed: [tests/access-and-retention.test.mjs](<tests/access-and-retention.test.mjs>).
- Changed: [tests/admin-markup.test.mjs](<tests/admin-markup.test.mjs>).
- Changed: [tests/recovery.test.mjs](<tests/recovery.test.mjs>).
- Changed: [tests/report-schedules.test.mjs](<tests/report-schedules.test.mjs>).
- Changed: [tests/wishlist-failures.test.mjs](<tests/wishlist-failures.test.mjs>).

Maintainer follow-up: review the file lookup, architecture/behavior explanations, test results, deployment status, and open issues above. New file responsibilities require a human-readable explanation.

<!-- push:749516e7e2040ec0b26100eabf19f0ffbd4c8297 -->
### Push 749516e: recorded 2026-10-27T09:35:42.259Z

Branch: **main**. [Pushed commit](https://github.com/https-webvory-com/wishlist-growth-1/commit/749516e7e2040ec0b26100eabf19f0ffbd4c8297).

**Status:** Git changes recorded automatically. Tests, deployment, and live behavior are not verified by this entry.

[Compare changes](https://github.com/https-webvory-com/wishlist-growth-1/compare/2a4510f28c40059b573a79370db663b6e4f748b0...749516e7e2040ec0b26100eabf19f0ffbd4c8297).

Comparison starts at the previous recorded push so changes from queued pushes are included.

Commits:

- [749516e](https://github.com/https-webvory-com/wishlist-growth-1/commit/749516e7e2040ec0b26100eabf19f0ffbd4c8297) New Additional Features Added
- [cfbe6ff](https://github.com/https-webvory-com/wishlist-growth-1/commit/cfbe6ff0c83e9c3b42975be0a8fb5636086d2961) docs: record latest push in project guide

Changed files:

- Changed: [.github/workflows/docker-image.yml](<.github/workflows/docker-image.yml>).
- Changed: [Dockerfile](<Dockerfile>).
- Changed: [WORK\_LOG.md](<WORK_LOG.md>).
- Added: [app/routes/api.activity.jsx](<app/routes/api.activity.jsx>).
- Added: [app/routes/api.campaign.jsx](<app/routes/api.campaign.jsx>).
- Added: [app/routes/api.lists.jsx](<app/routes/api.lists.jsx>).
- Added: [app/routes/api.recommendations.jsx](<app/routes/api.recommendations.jsx>).
- Added: [app/routes/api.unsubscribe.jsx](<app/routes/api.unsubscribe.jsx>).
- Changed: [app/routes/api.wishlist.jsx](<app/routes/api.wishlist.jsx>).
- Changed: [app/routes/app.analytics.jsx](<app/routes/app.analytics.jsx>).
- Added: [app/routes/app.audit.jsx](<app/routes/app.audit.jsx>).
- Added: [app/routes/app.campaigns.jsx](<app/routes/app.campaigns.jsx>).
- Added: [app/routes/app.collection-reports.jsx](<app/routes/app.collection-reports.jsx>).
- Added: [app/routes/app.experience.jsx](<app/routes/app.experience.jsx>).
- Added: [app/routes/app.insights.jsx](<app/routes/app.insights.jsx>).
- Changed: [app/routes/app.jsx](<app/routes/app.jsx>).
- Added: [app/routes/app.organization.jsx](<app/routes/app.organization.jsx>).
- Added: [app/routes/app.recovery.jsx](<app/routes/app.recovery.jsx>).
- Added: [app/routes/app.report-schedules.jsx](<app/routes/app.report-schedules.jsx>).
- Added: [app/routes/app.reports.jsx](<app/routes/app.reports.jsx>).
- Added: [app/routes/app.security.jsx](<app/routes/app.security.jsx>).
- Added: [app/routes/app.segments.jsx](<app/routes/app.segments.jsx>).
- Added: [app/routes/app.team.jsx](<app/routes/app.team.jsx>).
- Added: [app/routes/internal.jobs.jsx](<app/routes/internal.jobs.jsx>).
- Added: [app/routes/internal.recovery.jsx](<app/routes/internal.recovery.jsx>).
- Changed: [app/routes/webhooks.customers.data\_request.jsx](<app/routes/webhooks.customers.data_request.jsx>).
- Changed: [app/routes/webhooks.customers.redact.jsx](<app/routes/webhooks.customers.redact.jsx>).
- Changed: [app/routes/webhooks.order\_create.jsx](<app/routes/webhooks.order_create.jsx>).
- Added: [app/routes/webhooks.orders\_updated.jsx](<app/routes/webhooks.orders_updated.jsx>).
- Changed: [app/shopify.server.js](<app/shopify.server.js>).
- Added: [app/utils/access.server.js](<app/utils/access.server.js>).
- Added: [app/utils/brevo-config.server.js](<app/utils/brevo-config.server.js>).
- Added: [app/utils/campaigns.js](<app/utils/campaigns.js>).
- Added: [app/utils/campaigns.server.js](<app/utils/campaigns.server.js>).
- Added: [app/utils/collection-reports.server.js](<app/utils/collection-reports.server.js>).
- Added: [app/utils/email.server.js](<app/utils/email.server.js>).
- Added: [app/utils/gifts.server.js](<app/utils/gifts.server.js>).
- Added: [app/utils/intent-model.js](<app/utils/intent-model.js>).
- Added: [app/utils/job-auth.server.js](<app/utils/job-auth.server.js>).
- Changed: [app/utils/klaviyo.server.js](<app/utils/klaviyo.server.js>).
- Added: [app/utils/order-reconciliation.server.js](<app/utils/order-reconciliation.server.js>).
- Changed: [app/utils/privacy.server.js](<app/utils/privacy.server.js>).
- Added: [app/utils/recommendations.js](<app/utils/recommendations.js>).
- Added: [app/utils/recovery-schedule.js](<app/utils/recovery-schedule.js>).
- Added: [app/utils/recovery.server.js](<app/utils/recovery.server.js>).
- Added: [app/utils/report-schedules.server.js](<app/utils/report-schedules.server.js>).
- Added: [app/utils/reports.js](<app/utils/reports.js>).
- Added: [app/utils/retention.server.js](<app/utils/retention.server.js>).
- Added: [app/utils/revenue.server.js](<app/utils/revenue.server.js>).
- Added: [app/utils/roles.js](<app/utils/roles.js>).
- Added: [app/utils/saved-lists.server.js](<app/utils/saved-lists.server.js>).
- Added: [app/utils/segments.js](<app/utils/segments.js>).
- Added: [app/utils/spreadsheet.server.js](<app/utils/spreadsheet.server.js>).
- Changed: [app/utils/wishlist-store.server.js](<app/utils/wishlist-store.server.js>).
- Added: [app/utils/workspace.server.js](<app/utils/workspace.server.js>).
- Added: [extensions/theme-extension/assets/campaign.js](<extensions/theme-extension/assets/campaign.js>).
- Added: [extensions/theme-extension/assets/experience.css](<extensions/theme-extension/assets/experience.css>).
- Added: [extensions/theme-extension/assets/experience.js](<extensions/theme-extension/assets/experience.js>).
- Changed: [extensions/theme-extension/assets/wishlist.js](<extensions/theme-extension/assets/wishlist.js>).
- Changed: [extensions/theme-extension/blocks/wishlist\_in\_products.liquid](<extensions/theme-extension/blocks/wishlist_in_products.liquid>).
- 58 additional changed files; use the comparison link.

Maintainer follow-up: review the file lookup, architecture/behavior explanations, test results, deployment status, and open issues above. New file responsibilities require a human-readable explanation.

<!-- push:2a4510f28c40059b573a79370db663b6e4f748b0 -->
### Push 2a4510f: recorded 2026-10-26T11:09:07.579Z

Branch: **main**. [Pushed commit](https://github.com/https-webvory-com/wishlist-growth-1/commit/2a4510f28c40059b573a79370db663b6e4f748b0).

**Status:** Git changes recorded automatically. Tests, deployment, and live behavior are not verified by this entry.

[Compare changes](https://github.com/https-webvory-com/wishlist-growth-1/compare/39ef291342ba8a83d5cf7a83e68bfab14fde0581...2a4510f28c40059b573a79370db663b6e4f748b0).

Commits:

- [2a4510f](https://github.com/https-webvory-com/wishlist-growth-1/commit/2a4510f28c40059b573a79370db663b6e4f748b0) Support Doccument

Changed files:

- Added: [.github/workflows/update-work-log.yml](<.github/workflows/update-work-log.yml>).
- Added: [AGENTS.md](<AGENTS.md>).
- Changed: [README.md](<README.md>).
- Added: [WORK\_LOG.md](<WORK_LOG.md>).
- Added: [scripts/update-work-log.mjs](<scripts/update-work-log.mjs>).
- Added: [tests/work-log-updates.test.mjs](<tests/work-log-updates.test.mjs>).

Maintainer follow-up: review the file lookup, architecture/behavior explanations, test results, deployment status, and open issues above. New file responsibilities require a human-readable explanation.
<!-- AUTO_PUSH_HISTORY:END -->

## Current state

| Item | Last verified state |
| --- | --- |
| Application backend | https://wishlistgrowth.webvory.com |
| Production release | `39ef291342ba8a83d5cf7a83e68bfab14fde0581` (`Polaris Fix`) |
| Production deployment | Successful; server started 2026-10-26 11:35:54 IST |
| Deployment checks | Lint, typechecks, 178 tests, Docker build, EC2 deployment, HTTP startup check passed |
| Primary verification store | `collection-filter-pro.myshopify.com` |
| Customer data requests page | Loads successfully; displays `No customer data requests.` for the verification store |
| Important unresolved issue | `dylandavids.myshopify.com` has no saved Shopify session or plan record; its storefront proxy returns HTTP 401 |
| Log rotation | Not configured for the current production container |

Production state and log sizes are point-in-time observations, not continuous monitoring.

## 2026-10-26: initial code and feature review

Reviewed server routes, database models, billing, theme extension, customer account
extension, analytics, settings, privacy handlers, Klaviyo, and Shopify Flow workflows.

Initial checks:

- Production build passed.
- Existing typecheck passed, but did not meaningfully check most application JSX.
- Lint failed with 116 errors.
- No installed-store browser verification or production Docker build had yet been performed.

### Changes made after the review

| Area | Before | Implemented change |
| --- | --- | --- |
| Storefront identity | Requests trusted caller-supplied customer IDs | Authenticate through Shopify app proxy and use its signed shop/customer identity |
| Shop isolation | Several page, shared-list, and Flow lookups omitted shop filtering | Scope lookups and page uniqueness to the authenticated shop |
| Flow endpoint | Wishlist membership endpoint accepted unauthenticated requests | Use `authenticate.flow` and match the exact variant when supplied |
| Duplicate wishlist writes | Read-then-create operations could race | Use per-shop PostgreSQL advisory transaction locks and database uniqueness constraints |
| Guest merging | Separate mutations could mishandle duplicates or analytics | Merge within a transaction and reassign analytics before removing the guest record |
| Usage enforcement | Frontend restrictions could be bypassed | Check quota in the transaction for single and bulk additions |
| Premium integrations | Settings changes lacked server-side plan enforcement | Require eligible plan access when saving premium integration settings |
| Product metadata | API accepted caller-supplied product presentation data | Obtain authoritative product/variant data from Shopify before saving |
| Billing | Subscription creation hardcoded test mode | Default to live billing; enable test mode explicitly with `SHOPIFY_BILLING_TEST=true` |
| Cancellation | Local plan could change after cancellation failed | Preserve the plan on cancellation failure; require POST for cancellation |
| Subscription syncing | Cancelled subscriptions could retain paid access | Handle subscription updates and clear stale subscription metadata |
| Usage windows | Calendar subtraction could count the wrong period | Use 30-day monthly windows and current UTC-month quotas for annual plans |
| Klaviyo events | Add/cart tracking passed the public site ID as a private key | Use the configured private API key |
| Stock transitions | Small restocks could be missed; five-to-six increases could trigger restock | Detect zero/nonpositive-to-positive restocks and handle low stock separately |
| Saved stock state | Guest or disabled-notification records could remain stale | Update saved price/inventory/availability even when notification delivery is skipped |
| Privacy deletion | Handlers acknowledged without deleting stored records | Add transactional customer/shop deletion and ordered uninstall cleanup |
| Privacy exports | Data-request webhook only acknowledged delivery | Generate a shop-scoped export record and an authenticated download page |
| Frontend failure handling | Rejected saves could leave optimistic state visible | Roll back the optimistic state and show the failure |
| Rendering safety | Product text was interpolated directly into markup | Escape product text, encode handles, and reject malformed variant identifiers in rendering |
| Customer account extension | Used `window.open` for navigation | Use the supported button `href` and `target` attributes |
| Lint/accessibility | 116 lint errors, including interaction and label problems | Correct errors, form controls, and customer dialog behavior |

Database migration:
[`prisma/migrations/20261026000000_wishlist_integrity/migration.sql`](prisma/migrations/20261026000000_wishlist_integrity/migration.sql).
It consolidates duplicate owners/items while preserving analytics and adds
shop-scoped uniqueness and `DataRequest` storage.

Key implementation files:

- [`app/utils/storefront.server.js`](app/utils/storefront.server.js)
- [`app/utils/wishlist-store.server.js`](app/utils/wishlist-store.server.js)
- [`app/routes/api.wishlist.jsx`](app/routes/api.wishlist.jsx)
- [`app/utils/privacy.server.js`](app/utils/privacy.server.js)
- [`app/routes/app.data-requests.jsx`](app/routes/app.data-requests.jsx)
- [`app/routes/webhooks.app.subscriptions_update.jsx`](app/routes/webhooks.app.subscriptions_update.jsx)

## 2026-10-26: deeper automated testing

Expanded the original 14 regression tests to 175 server tests. The expanded tests
found and prompted fixes for:

- Inherited object-property names such as `constructor` and `toString` accepted as plan names.
- Missing/null Flow mutation results incorrectly reported as successful.
- Invalid previous inventory values producing false transitions.
- Missing `Cache-Control: private, no-store` headers on customer account responses.
- Missing metafield mutation results producing a sent notification-history status.

Added three rendered-admin-component regression tests after the live browser audit,
bringing the suite to **178 passing tests**.

Test coverage includes malformed requests, identity boundaries, cross-shop access,
quota limits, mocked transaction rollback, guest merging, duplicate additions,
purchase replay, cancellation failures, subscription updates, privacy operations,
notification transport failures, and accessible admin markup.

### What the tests establish, and their limits

- Server unit tests mock Shopify and database access.
- Mocked concurrency tests validate application sequencing, not actual PostgreSQL locking.
- The reported 99.53% line / 82.86% branch coverage was for exercised server modules at
  the 175-test stage; it was not coverage of the whole repository or installed app.
- Rendered markup tests check generated HTML; they do not replace live browser interactions.
- No production purchase, subscription charge, stock change, email campaign, or customer
  privacy request was generated just to make the tests pass.

Repeat checks:

```shell
npm test
npm run test:coverage
npm run lint
npm run typecheck
npm run build
```

Tests and build were also run successfully under Node 22.23.4.
Generated test reports in `tests/*.log` are ignored by Git and are not a durable history.

## 2026-10-26: deployment failure and live browser audit

The first release of the review fixes did not reach production:

- Commit: `bcb20ee0d6a4a1437874505bcdecc52ecfce6463` (`All Fixes`).
- [Failed deployment](https://github.com/https-webvory-com/wishlist-growth-1/actions/runs/40274874117).
- Docker used Node 20.20.2.
- Production dependency installation resolved `@whatwg-node/disposablestack@0.1.0`,
  which requires Node 22.15 or newer, and failed with `EBADENGINE`.
- The previous backend build therefore remained live.

### Follow-up changes

- Changed the Docker base image to Node 22 and aligned package engine requirements.
- Prune development dependencies instead of deleting and reinstalling all packages.
- Add dependency installation, Prisma client generation, lint, typechecks, and tests to CI.
- Add HTTP startup verification after the EC2 container starts.
- Exclude environment files, local credentials/configuration directories, and diagnostic
  reports from the Docker build context.
- Give the reset modal an actual heading and accessible label; use its native overlay methods.
- Correct its Cancel action slot.
- Add IDs and labels to color text editors, switches, preview controls, and email HTML textarea.
- Remove console logging of complete customer/wishlist data and customer identifiers.
- Add explicit wishlist image dimensions matching the existing 2:3 image layout.
- Keep generated Shopify declarations out of lint and generated extension `dist` output
  out of extension typechecks.

### Successful production release

- Commit: `39ef291342ba8a83d5cf7a83e68bfab14fde0581` (`Polaris Fix`).
- [Successful deployment](https://github.com/https-webvory-com/wishlist-growth-1/actions/runs/40277329383).
- CI reported 178 tests passed, zero failures, and successful HTTP startup verification.

Live checks performed after deployment:

- Pricing, Analytics, Customers, Settings, Customization, and Templates load.
- Reset modal opens with the correct heading/name and closes without saving changes.
- Customization, Settings, and Templates had no unlabelled fields in the inspected DOM.
- The previous Polaris reset-modal label warning was absent.
- Customer-data debug logging was absent.
- Storefront wishlist add returned HTTP 200 and persisted across a page reload.
- Wishlist image loaded with explicit dimensions.
- Removal returned HTTP 200 and restored the original wishlist contents.
- Unsigned storefront requests were rejected; an unauthenticated customer-account request
  returned HTTP 401; Flow GET returned HTTP 405.

The test item's ordinary add/remove analytics events remain in production analytics;
restoring wishlist contents did not erase those events.

### Why the first round missed browser/deployment problems

The initial checks exercised mocked server behavior and a local build, not the installed
Shopify Admin interface or the production Docker dependency installation. Deployment
success was not verified at that stage. Calling the code ready without those checks was
too strong. The follow-up added live inspection, rendered-component tests, runtime
alignment, and deployment/startup gates.

## Console messages investigated

| Message | Verified source / interpretation | State |
| --- | --- | --- |
| Polaris `accessibilityLabel` warning | App's old reset modal | Fixed and verified live |
| Missing field labels/IDs | App's admin forms | Fixed and verified live |
| Lazy wishlist image dimensions | Wishlist image markup | Fixed; live image attributes verified |
| `[CFP-IS] GATE 1 Failed` and event logs | Collection Filter Pro's `instantSearch.js` | Debug logging in another app; its search listener returns when the click is outside the header |
| `unload` permissions-policy violation | Shopify Admin bundles | Still observed; not caused by an unload listener in this repository |
| ShopifyQL Direct API Access warning | Shopify Admin's optional ShopifyQL integration | Still observed; this app uses server-side Admin API calls |
| Deprecated initialization parameters | Shopify Admin/reporting bundles | Still observed; source traced outside this app |
| Old Cloudflare `/extensions` WebSocket failure | Shopify developer-preview session | Still observed; a separate FeedSync preview was present during the audit |
| Shopify Argus WebSocket warning | Shopify Admin subscription connection | Observed during reload; outside app code |
| Storefront `/favicon.ico` HTTP 404 | Missing store favicon | Unresolved storefront/theme configuration item |

Do not hide errors or enable unrelated permissions merely to make the console look clean.

## 2026-10-26: production server log audit

The locally available SSH key was rejected. The deployment already had working EC2 SSH
credentials stored in GitHub Actions. Read-only diagnostics therefore ran on a separate
branch, `codex/wishlist-log-audit-20261026`, through those existing credentials.
The diagnostics did not restart/deploy containers, rotate/truncate logs, or modify production data.
They published aggregate counts and non-secret session metadata, not raw logs or tokens.

### Log-size snapshot at 14:59 IST

[Log audit run](https://github.com/https-webvory-com/wishlist-growth-1/actions/runs/40299908832).

| Measurement | Result |
| --- | --- |
| Container | `wishlist-growth` |
| Log driver | `json-file` |
| Current log size | 1,261,564 bytes, approximately 1.203 MiB |
| Available container log lines | 9,734 since deployment at 11:35:54 IST |
| Log sample limit | 100,000 lines; limit was not reached |
| Server disk | 36.96% used; approximately 20.2 GB free |
| Container restarts | 0 |
| Out-of-memory termination | None recorded |
| HTTP 5xx responses | 0 in available logs |
| Application exception signatures | None matched in available logs |
| Shared Nginx access log | 4,994,373 bytes, approximately 4.76 MiB |
| Shared Nginx error log | 0 bytes |

The requested log window was 24 hours, but the current container was created that morning;
these observations do not include logs from the replaced container.

Main source of volume:

- 9,269 HTTP access-log lines.
- 8,889 successful `POST /webhooks/products_update` requests, roughly 91% of all lines.
- 414 Shopify app INFO lines and 8 Shopify API INFO lines.
- No container-specific rotation options; no `/etc/docker/daemon.json` was present.

Recommendation, **not applied**: configure bounded Docker log rotation, for example
`max-size=10m` and `max-file=3`, and consider reducing successful high-volume webhook
access logging while retaining errors and useful operational data.
[Docker logging documentation](https://docs.docker.com/engine/logging/drivers/json-file/).

### Actual authentication issue found in the logs

[Request metadata audit](https://github.com/https-webvory-com/wishlist-growth-1/actions/runs/40300260320).
[Session metadata audit](https://github.com/https-webvory-com/wishlist-growth-1/actions/runs/40300511093).

The initial snapshot contained 249 HTTP 401 responses:

- 248 were signed proxy requests from `dylandavids.myshopify.com`:
  84 plan-status requests, 83 wishlist requests, and 81 customization requests.
- One was an expected unauthenticated customer-account endpoint probe during verification.

Read-only production metadata confirmed:

- The configured public app key matches this repository's app configuration.
- `collection-filter-pro.myshopify.com` has a valid offline session and active Pro plan.
- `dylandavids.myshopify.com` has **zero saved sessions and no plan record**.
- A fresh public proxy check for Dylan Davids returned **HTTP 401, `Shop not installed`**.

This is an actual storefront authentication problem, not just debug logging.
Recommended next step: open Wishlist Growth from that store's Shopify Admin and complete
the authentication/authorization flow. Then verify that the offline session is stored and
the storefront proxy endpoints return HTTP 200.
**This issue was diagnosed, not repaired, in the log audit.**

## 2026-10-26: Customer data requests page clarification

Opened the live verification-store page:
`https://admin.shopify.com/store/collection-filter-pro/apps/wishlist-growth-new/app/data-requests`.

Observed:

- The page loads with its heading and export-delivery guidance.
- Its empty state is `No customer data requests.`
- No app-specific page exception was observed.

Purpose and data flow:

1. A merchant requests a customer's data in Shopify Admin.
2. Shopify sends the app a signed `customers/data_request` webhook.
3. The handler prepares the customer's app data and upserts a shop-scoped `DataRequest` record.
4. The page lists records for the authenticated shop, newest first, up to 100.
5. A merchant can download the export and deliver it through their verified support process.

This page does **not** list all customers or all wishlist activity. Use **Customers Growth**
for customer wishlist details, or **Analytics** for engagement statistics.

To test the request flow with a test customer, follow Shopify's current instructions:
**Customers -> select the customer -> More actions -> Request customer data**. Allow for
Shopify's webhook delivery, then refresh the app's Customer data requests page.
[Shopify's customer data request guide](https://help.shopify.com/en/manual/privacy-and-security/privacy/processing-customer-data-requests).

No real customer data request or erasure was triggered during this clarification.
If a request was actually submitted but no export appears, investigate webhook delivery,
the shop context, and the `DataRequest` record rather than assuming the empty state is normal.

## Open items and next checks

- [ ] Restore/complete Dylan Davids app authentication, then verify its storefront endpoints.
- [ ] Configure Docker log rotation; it remains unbounded in the audited container.
- [ ] Review whether successful product-update access logs need sampling or reduced verbosity.
- [ ] Configure the storefront favicon in the theme/store settings.
- [ ] Remove or disable the stale developer-preview session if it is no longer needed.
- [ ] Test a genuine customer-data request with a designated test customer and verify an export appears.
- [ ] Verify paid billing/cancellation, email/Flow delivery, stock transitions, and customer-account
  behavior end-to-end on a suitable test store before claiming complete feature coverage.
- [ ] Continue updating this file with changes, exact verification performed, release references,
  and any remaining limitations. Do not mark a fix live based only on local test results.

## 2026-10-26: project handbook and future push tracking

Requested: make this document usable by a non-technical teammate who needs to find
the files responsible for the admin frontend, app-owned storefront frontend, backend,
database, integrations, testing, and deployment. Keep recording future pushed changes.

Implemented locally:

- Expanded this file into a project handbook with a glossary, four change-lookup tables,
  file-by-file maps, feature data flows, database ownership, change recipes, troubleshooting,
  publishing paths, test guidance, and the existing dated work history.
- Added `AGENTS.md` so coding assistants must review/update this guide with future changes.
- Added `scripts/update-work-log.mjs` and `.github/workflows/update-work-log.yml`.
  After they are pushed to a branch, the workflow records commits and changed files
  in the generated section and commits that update back to the same branch.
- The updater preserves manual sections, retains prior push entries, avoids duplicate
  entries on rerun, uses the previous recorded push to include queued changes, escapes
  commit text, omits sensitive/local paths, and labels unavailable-base snapshots clearly.
- Added `tests/work-log-updates.test.mjs` for the updater's behavior and failure cases.
- Linked the guide from `README.md`.

Verification:

- Application and documentation-tooling suite: **201 passed, zero failed**.
- CLI dry run against the last existing push: one commit and 18 changed files detected;
  reported `writes: false`, so the manually written guide was not altered by the dry run.
- Passed lint, workflow syntax validation, local file reference checks, and diff formatting checks.
- No application behavior or production configuration is changed by this documentation task.

Initial delivery state: prepared locally. Subsequent verification: commit `2a4510f` was pushed to `main`; [push-history run 40312871157](https://github.com/https-webvory-com/wishlist-growth-1/actions/runs/40312871157) succeeded and bot commit `cfbe6ff` recorded the push. [Deployment run 40312870955](https://github.com/https-webvory-com/wishlist-growth-1/actions/runs/40312870955) was still in progress when checked; deployment completion and live behavior were not yet verified.
After the first push, inspect **Update project guide push history** in GitHub Actions and
confirm its bot commit updates only `WORK_LOG.md`. Branch protection or token restrictions
can block that commit; a failure must be resolved through the authorized repository process.
The automation records facts about Git changes. Architectural explanations, test outcomes,
production releases, and newly introduced file responsibilities still require a maintainer's update.

## Where records are stored

- [`README.md`](README.md): setup, commands, and deployment instructions.
- **This file:** session work record, releases, verification, and open issues.
- [`CHANGELOG.md`](CHANGELOG.md): upstream Shopify template history; it was not used as the work diary.
- [`tests/`](tests/): regression tests; ignored `.log` files contain generated local test reports.
- `.cache/`: ignored local audit scripts and aggregate JSON results; these may be removed and are not durable documentation.
- GitHub Actions: deployment and diagnostic run histories linked above.
- PostgreSQL `DataRequest`: actual customer privacy export requests; not this work log.
- Docker/Nginx logs on EC2: production runtime/request logs; not this work log.

## 2026-10-27: roadmap implementation, stage 1 — attributed order value

Request: implement the gaps in the [Wishlist Growth roadmap](https://docs.google.com/document/d/18EalVEeIo6iFH-YpdXfGjMhovsr6Ns4OK__T-_C2llY/edit) sequentially with testing.
The first stage builds monetary purchase attribution. This is a local implementation;
it does not mark the remaining roadmap or production behavior complete.

Problem / before: purchase events stored identifiers but no money. Analytics displayed
event counts and a conversion percentage, so the roadmap's completed revenue claims
were unsupported. After: new marked purchases store quantity, currency, and exact
discounted item value. Split lines for the same variant combine into one event per
order/variant; existing transactional retry detection remains in use. Unmarked lines
do not count. Unknown/invalid money remains unpriced rather than being estimated.

Effects by application layer:

- Admin frontend: Analytics displays attributed order value separately by currency,
  an empty state, and the number of excluded unpriced purchase events. The UI explains
  that this is order-created value, including unpaid orders, without subsequent refund
  or cancellation deductions. Included tax remains in tax-inclusive product prices;
  shipping and additional taxes are excluded. It is not campaign recovery or proof of
  incremental revenue.
- Storefront: no extension change; existing cart attribution properties are reused.
- Customer-account extension: no UI/API change.
- Backend: computes amounts with integer arithmetic to six decimal places, uses shop
  money when present, subtracts allocated discounts once, combines marked split lines,
  guards database numeric limits, and groups shop-scoped totals by currency.
- Database: additive nullable fields on `Analytics`; existing rows stay unpriced.
- External services: existing order-create webhook only; no new credentials, outbound
  campaigns, extension release, or Shopify permission changes.

Exact affected files:

- `app/utils/revenue.server.js` (new arithmetic and reporting helper).
- `app/routes/webhooks.order_create.jsx` (purchase amounts).
- `app/routes/app.analytics.jsx` (summary loader and display).
- `prisma/schema.prisma` (nullable quantity/currency/revenue).
- `prisma/migrations/20261027000000_purchase_revenue/migration.sql` (new additive migration).
- `tests/revenue.test.mjs` (new arithmetic, currency, overflow, and webhook tests).
- `tests/admin-markup.test.mjs` (populated/empty revenue display tests).
- `WORK_LOG.md` (ownership table, file map, database guide, and this record).

Checks actually run:

- `npm.cmd test`: 220 tests passed, zero failures. Includes precision, quantities,
  discount allocations/fallback, shop currency, missing/invalid amounts, mixed currencies,
  split variants, numeric overflow, repeat webhook delivery, shop-scoped aggregation,
  and rendered Analytics empty/populated states.
- `npm.cmd run lint`: passed after declaring the standard BigInt global for the existing
  ES6 lint environment.
- `npm.cmd run typecheck`: passed.
- `npm.cmd run build`: passed (client and server bundles).
- `npx.cmd prisma validate`: passed with a process-local, non-secret localhost placeholder
  database URL; validation does not connect to PostgreSQL.
- `npx.cmd prisma generate`: passed.
- `git diff --check`: passed; Git printed normal LF/CRLF conversion notices.
- Initial PowerShell `npm`/`npx` wrappers were blocked by execution policy; their `.cmd`
  equivalents ran successfully without changing the execution policy. Initial Prisma
  validation found no `DATABASE_URL`; no actual database credentials were added.

Migration/release gate: apply the new migration to a disposable PostgreSQL test database,
exercise a signed order webhook and retry against real storage, then migrate before
releasing the backend. No migration was applied, no commit/push/deployment was performed,
and no installed-store purchase was generated in this stage. Real PostgreSQL locking,
migration execution, browser interactions, and end-to-end Shopify checkout remain
unverified. No test PostgreSQL URL or local PostgreSQL/Docker executable was available.

Known limits: historical money is not backfilled; refunds, cancellations, payment status
reconciliation, campaign attribution, and collection/customer revenue breakdowns are
future stages. Existing cart markers remain the attribution signal. The prior store
authentication and production log-rotation issues above remain open.

### Remaining roadmap sequence and acceptance checks

Each row remains pending unless separately recorded with implementation and observed
test results. External account configuration and live delivery must be verified in the
relevant test service/store before marking an integration complete.

| Stage | Work remaining | Acceptance checks |
| --- | --- | --- |
| 2 | Payment/refund/cancellation reconciliation, product/customer revenue, conversion funnel | Signed webhook retries/out-of-order updates, partial refunds, currencies, shop isolation, reconciled totals |
| 3 | Missing Klaviyo removal/reminder/abandonment events and complete recovery sequences including 1 hour | Eligibility, consent, suppression after purchase/removal, schedule boundaries, transport failures, actual test delivery |
| 4 | Guest email capture, save-by-email, guest recovery | Verified ownership, consent, unsubscribe, guest/customer merge, unauthorized access rejection |
| 5 | Remaining customization, custom CSS, floating launcher, sticky mobile controls, wishlist drawer | Save/reset/reload, safe rendering, keyboard/accessibility, mobile layouts, theme compatibility |
| 6 | Advanced product/customer/inventory reports and CSV/Excel/scheduled exports | Controlled source data, tenant boundaries, formula injection, pagination, scheduling/timezones, delivery failures |
| 7 | Audience segments and Meta/Google/TikTok/Pinterest sync | Account authorization, consent/deletion propagation, provider sandbox sync, retries and isolation |
| 8 | Multiple wishlists, cart-to-wishlist, recently viewed, comparisons | Ownership, list limits, duplicate moves, cart failures, responsive/keyboard flows |
| 9 | Channel sharing, public/private controls, registries, creator/affiliate collections | Link permissions, revoke/private behavior, registry quantities, attribution correctness |
| 10 | AI recommendations, purchase prediction, demand forecasting, smart marketing | Data eligibility, evaluated baselines, cold starts, prediction quality, spend/discount controls |
| 11 | Remaining POS/Hydrogen/email integrations and enterprise/agency capabilities | Integration contract tests, role enforcement, cross-store isolation, branding/domain verification |
| 12 | Retention controls, comprehensive audit logs, outstanding production configuration and full release checks | Retention/deletion jobs, sensitive-data exclusion, real database tests, staging browser checks, observed deployment and live verification |

## 2026-10-27: roadmap continuation, regression tests, matching UI, and Brevo

Requested: continue the full roadmap, run unit/regression testing, and keep the app's
existing visual language. User subsequently requested a free email service and created
a Brevo account. No provider key was received or test-inbox authorization observed in
this work. The whole roadmap is **not complete**; the local functionality below extends
the previous stage and does not imply deployment or verified email delivery.

Before / after and effects by layer:

- Admin frontend: adds Reports, Storefront experience, and Recovery navigation/screens.
  Uses existing `analytics.css`/`settings.css`, dashboard/title/table/config-card classes,
  and Shopify custom elements. Reports support 7/30/90/365-day windows, product counts,
  event-count funnel percentages, customer intent segments, last-known variant demand
  and inventory, and full CSV/Excel downloads. UI tables show the first 100 rows with
  explicit export guidance. These are behavioral counts, not unique-customer cohorts,
  incremental campaign revenue, lifetime value, or trained AI forecasts.
- Storefront: named and gift lists organize canonical saved variants without duplicating
  them. Lists default private; publishing reveals a random token; privatizing or rotating
  revokes the previous link. Channel links support copy/native sharing, WhatsApp,
  Facebook, email, and SMS handoff (not automated SMS delivery). Desired gift quantity
  is editable; gifting purchases/reservations are not reconciled. A branded native-dialog
  drawer/launcher, comparison of up to four products, local recently viewed history,
  mobile sticky product buttons, and custom CSS are available. Cart save-for-later saves
  first, removes from the cart second, and preserves the saved item on cart failure.
  Product views are Shopify-validated and recorded once per product/browser session by
  the new asset. Wholesale cart controls and guest price hiding are respected in the
  drawer. Existing grid/hearts are retained. Theme embed or wishlist-page block loads
  the asset once; new theme-extension code has not been released.
- Customer-account extension: no component change. Backend customer privacy exports
  now include named lists, reminder jobs, and email preferences. Account API behavior
  remains covered by existing regression tests.
- Backend: adds signed list/activity/unsubscribe routes, strict owner/item/shop checks,
  list limits, safe text rendering, currency-separated report sums, spreadsheet formula
  protection, and the missing Klaviyo removal event. Guest-to-customer merging preserves
  list entries and app opt-outs even when saved variants overlap. Integration eligibility
  failures are caught within tracking helpers so they do not turn a committed removal
  into an apparent failure.
- Recovery: opt-in, disabled by default. New signed-in customer saves enqueue four
  transactional jobs (1/24/72/168 hours); duplicate adds do not enqueue duplicates.
  Jobs use atomic leases, bounded retries/batches, and suppression after item removal,
  purchase, missing consent/email, or direct-email app opt-out. Overdue earlier stages
  are skipped so a paused worker does not send the entire sequence at once. Klaviyo
  stages publish reminder/abandonment metrics with stable event IDs; Brevo stages send
  plain-text emails with product and unsubscribe links. Brevo requests have a timeout;
  API failures return false without logging recipients, response bodies, or keys.
  These templates do not create discounts/offers automatically.
- Database: adds SavedList/Entry, RecoveryJob, EmailPreference, and opt-in experience/
  provider settings. Child records cascade with canonical owners/items. Recovery changes
  require database migration before backend release.
- External services/configuration: Brevo is an optional provider, configured by merchant
  settings or exact-shop server environment fallback. The ignored `.env.brevo.local`
  file is excluded from Docker and Git. Its supported names are `BREVO_API_KEY`,
  `BREVO_SHOP`, `BREVO_SENDER_EMAIL`, and `BREVO_SENDER_NAME`; no private values belong
  in this guide. A fallback key never applies to another shop. The admin loader returns
  connection-presence flags rather than Brevo secrets. Production needs configured
  credentials and a verified sender; the local file is not deployed automatically.

Automatic processing: schedule `npm run recovery:run` in an appropriate worker
environment with `WISHLIST_APP_URL`, `RECOVERY_SHOP`, and a server-matching
`RECOVERY_CRON_SECRET` of at least 32 characters. It POSTs to `/internal/recovery`,
which rejects missing/invalid secrets and shops with no offline installation. Each
batch processes at most 50 eligible jobs. No scheduled worker was installed here.
Manual processing is available in Recovery and is subject to existing paid integration
eligibility. Provider acceptance is not proof of inbox delivery.

Provider references observed during implementation: Brevo's [free-plan description](https://help.brevo.com/hc/en-us/articles/208589409-About-Brevo-s-pricing-plans)
lists 300 daily sends; [API key setup](https://help.brevo.com/hc/en-us/articles/40159485019794-Create-and-manage-your-API-keys),
[sender/domain verification](https://developers.brevo.com/docs/getting-started-with-senders-and-domains),
and [transactional email API](https://developers.brevo.com/reference/send-transac-email)
were reviewed. Free-tier terms can change. User was asked to store the key privately,
verify the sender/domain, identify the store and a controlled test inbox, and authorize
test sends. No email was sent and no Brevo account setting was changed by the agent.

### Existing migration problem found by database regression

Replaying every committed migration on fresh embedded PostgreSQL initially produced
22 missing runtime columns: 20 Settings email-branding/navigation fields plus
Customization `shareIconStyle` and `fixedShareIconColor`. Earlier migrations put most
branding fields on Customization even though current code reads Settings. A new
additive repair migration uses `IF NOT EXISTS` and copies legacy branding only into
default-valued destinations where a legacy source column exists. Existing nondefault
Settings branding is preserved. No earlier migration was edited. Fresh-chain tests now
assert every generated Prisma scalar column exists and cover both branding cases.
This establishes migration behavior locally; it does not assert production had the
same missing columns or that the repair has run there.

### Exact files in this continuation

- Routes: `app/routes/app.jsx`, `api.wishlist.jsx`, `app.reports.jsx`, `app.experience.jsx`,
  `app.recovery.jsx`, `api.lists.jsx`, `api.activity.jsx`, `api.unsubscribe.jsx`,
  `internal.recovery.jsx`.
- Utilities: `app/utils/reports.js`, `spreadsheet.server.js`, `saved-lists.server.js`,
  `recovery-schedule.js`, `recovery.server.js`, `email.server.js`,
  `brevo-config.server.js`, `klaviyo.server.js`, `wishlist-store.server.js`,
  `privacy.server.js`. `webhooks.order_create.jsx` also received indentation cleanup.
- Storefront: `extensions/theme-extension/assets/experience.js`, `experience.css`,
  `blocks/wishlist_in_products.liquid`, `blocks/wishlist_page.liquid`.
- Schema and migrations: `prisma/schema.prisma`,
  `prisma/migrations/20261027010000_wishlist_experience/migration.sql`,
  `20261027020000_recovery_jobs/migration.sql`, `20261027030000_brevo_email/migration.sql`,
  `20261027040000_restore_missing_settings_columns/migration.sql` (all under that same
  migrations directory).
- Tooling/dependencies: `scripts/run-recovery.mjs`, `package.json`, `package-lock.json`.
  PGlite is a development-only dependency; no hosted database or credential is required.
- Tests: `tests/reports.test.mjs`, `saved-lists.test.mjs`, `recovery.test.mjs`,
  `email.test.mjs`, `experience-routes.test.mjs`, `spreadsheet.test.mjs`, `database-migrations.test.mjs`,
  `admin-markup.test.mjs`, `helpers/modules.mjs`, `helpers/render-admin.mjs`,
  `preview-roadmap.mjs`.
- Documentation: `WORK_LOG.md` ownership tables, file/database maps, and this record.

### Checks observed

- Full `npm.cmd test`: **265 passed, zero failures**, including prior security, quota,
  billing, privacy, product-event, order, merge, and UI regressions. New tests cover
  provider/consent failures, unsubscribe, exact money, spreadsheet safety, list ownership,
  guest merges, worker leases/retries/suppression, and rollback when queue writes fail.
- Embedded PGlite: applied the **entire committed migration chain** to an in-memory
  PostgreSQL engine, asserted all Prisma columns, checked fixed-precision money and
  uniqueness, verified owner/item cascading cleanup, and preserved existing branding.
  PGlite's single-engine execution does not replace real multi-process PostgreSQL
  advisory-lock/concurrency or production migration testing.
- `npm.cmd run lint`, `npm.cmd run typecheck`, and `npm.cmd run build`: passed.
  Prisma validation/client generation passed with a process-local localhost placeholder.
  `node --check` passed for the experience asset and recovery worker script.
- Browser: localhost-only synthetic fixtures rendered actual admin route components
  using the app's real stylesheets. Inspected Reports, Experience, and Recovery controls:
  all visible form controls had labels and the screens reused existing layout classes.
  The shopper dialog passed 11 interactions at desktop size: open, saved products,
  escaped product title, comparison, create list, empty list, assign item, public sharing,
  private sharing removal, membership removal, and canonical-list preservation. At an
  emulated **390px** viewport it had no horizontal page overflow. Native dialog close
  was also checked. This was not an installed Shopify/theme/API test.
- Fixture screenshot inspection exposed a missing UTF-8 response declaration in the
  test server; corrected the fixture response charset. The production root already
  declares UTF-8. Screenshot export through the browser tool was denied by that tool's
  workspace restriction; no durable screenshot artifact is claimed.
- `git diff --check` passed. The existing manual work-log edit present before this turn
  was preserved. No generated automatic-history block was edited.
- Dependency install reported 41 audit findings (4 moderate, 37 high) in the resolved
  dependency tree; no automatic or breaking audit-fix command was run. Root causes and
  production impact were not investigated in this implementation.

Delivery: **local changes only; no commit, push, production migration, extension release,
backend deployment, live campaign, or installed-store verification in this continuation**.
All new shopper features require the extension release as well as migrated backend code.

Remaining roadmap work includes guest email capture/verified recovery, payment/refund/
cancellation reconciliation, collection/campaign attribution, trending/growth/size/color/
CLV reports, scheduled/email reports, ad audience sync and campaigns, trained AI engines,
purchase-aware gift registries, creator/affiliate systems, enterprise roles/multi-store/
agency/white-label dashboards, remaining ecosystem integrations, retention/audit controls,
SMS/push automation, and full live integration/release validation. The previous stage
sequence is a work plan, not evidence that these features exist. Existing production
authentication and log-rotation issues remain open.

## 2026-10-27: Shopify-first emails, recorded payment/refund state, and option demand

User deferred Brevo setup and requested continued implementation. During this work the
user asked to use Shopify's own email app and confirmed Brevo should not be required.
Shopify Messaging (formerly Shopify Email) is now the local default for recovery;
Brevo and Klaviyo remain optional. No Brevo setup/key is required for the Shopify path.
The preceding Brevo instructions are historical, not the current required setup.

### Behavior changes and ownership

- Admin frontend: Recovery defaults to Shopify Messaging + Flow, hides Brevo credential
  fields unless Brevo is selected, and explains workflow setup and duplicate-sequence
  avoidance. Optional provider credentials are preserved when switching to Shopify.
  Existing dashboard styles/components remain in use. Analytics separates captured
  order value from paid, non-cancelled item value after recorded refunds and shows
  excluded unreconciled-event counts. Product/customer reports and CSV/XLSX exports add
  paid/refund amounts and unreconciled counts without combining currencies. Reports
  also add a variant-option demand table for size/color/other named options, with an
  explicit count of older unclassified entries.
- Storefront: ordinary wishlist UI is unchanged by this stage. New saves fetch actual
  Shopify selectedOptions and retain them in variant snapshots for option-demand
  reporting. The code does not guess size/color by splitting variant titles. Historical
  snapshots are not automatically backfilled.
- Customer-account extension: no UI change. Customer privacy exports now include
  order-reconciliation metadata associated with exported purchase events. Erasure removes
  orphan reconciliation guards and retains guards still used by other purchase events.
- Backend, Shopify emails: the worker dispatches the new Wishlist reminder ready Flow
  trigger after its existing delay/consent/purchase checks. The payload includes customer
  and product references, variant/title/link, stage hours, and stable job ID. No private
  email-service key is used for Shopify dispatch. Flow must be enabled; enabling Shopify
  recovery sets that existing preference. A Flow mutation being accepted does not prove
  a workflow is published or an email was delivered. The stable ID is available for
  workflow deduplication; exactly-once email delivery is not claimed.
- Backend, payment state: signed order-update/paid/cancelled webhooks reconcile each
  attributed order inside the existing shop lock. Exact fixed-point arithmetic subtracts
  cumulative line refunds, deduplicates refund entries, adds refunded tax when original
  prices include tax, and ignores refunds of unmarked lines. Captured values remain as
  recorded; reconciled values reflect the latest observed state. Older snapshots cannot
  restore stale revenue. Contradictory snapshots with equal timestamps are excluded until
  a newer unambiguous snapshot arrives. Missing/refund-inconsistent amounts, currency
  changes, partial payments, and ambiguous partial order edits remain unknown instead
  of being allocated speculatively. Cancelled/refunded/voided orders contribute zero to
  eligible paid values. This is Shopify-recorded item attribution, not cash settlement,
  incrementality, or campaign recovery.
- Database: adds nullable Analytics net/refund/status fields and an OrderReconciliation
  timestamp/hash guard. Only derived hash/state and order/shop identifiers are retained;
  raw customer/webhook payloads are not stored in this guard. A second migration changes
  the default recovery provider to Shopify and upgrades inactive, unconfigured Klaviyo
  defaults while preserving active/configured integrations.
- External configuration: both production and staging app TOMLs subscribe the new
  order-update handler to orders/updated, orders/paid, orders/cancelled. Existing scopes
  cover these reads. Register/release the new Flow trigger, install Shopify Flow and
  Shopify Messaging on the target store, publish a workflow triggered by Wishlist
  reminder ready, branch on recoveryHours, and select the actual Send marketing email
  templates. The app already schedules delays; do not add a second wait. Disable older
  Added to Wishlist recovery sequences if activating this path to avoid duplicate sends.
  The queue worker still needs a schedule or manual processing. No workflow/app install,
  publishing, email send, or provider-account operation was performed here.

Shopify references reviewed: [Messaging marketing automations](https://help.shopify.com/en/manual/promoting-marketing/create-marketing/shopify-messaging/marketing-automations),
[email pricing](https://help.shopify.com/en/manual/promoting-marketing/create-marketing/shopify-messaging/email/pricing),
[order webhook fields/payment statuses](https://shopify.dev/docs/api/admin-rest/2026-07/resources/order),
and [order update guidance](https://www.shopify.com/partners/blog/shopify-order-editing).
Shopify's documented 10,000 free monthly emails include marketing automations; sends
above the allowance are charged. Custom marketing workflows require eligible subscribers.
This stage does not use Flow's staff-oriented Send internal email as a customer mailer.

### Exact affected files

- `app/utils/order-reconciliation.server.js` (new),
  `app/routes/webhooks.orders_updated.jsx` (new),
  `app/routes/webhooks.order_create.jsx`, `app/utils/revenue.server.js`,
  `app/routes/app.analytics.jsx`, `app/utils/privacy.server.js`.
- `app/utils/reports.js`, `app/routes/app.reports.jsx`, `app/routes/api.wishlist.jsx`
  (paid/refund/option reports and selected-option capture).
- `app/utils/recovery.server.js`, `app/routes/app.recovery.jsx`,
  `extensions/wishlist-reminder-ready/shopify.extension.toml` (new).
- `prisma/schema.prisma`,
  `prisma/migrations/20261027050000_order_reconciliation/migration.sql` (new),
  `prisma/migrations/20261027060000_shopify_email_default/migration.sql` (new),
  `shopify.app.toml`, `shopify.app.wishlist-growth-stagging.toml`.
- `tests/order-reconciliation.test.mjs` (new), `tests/revenue.test.mjs`,
  `tests/reports.test.mjs`, `tests/recovery.test.mjs`, `tests/admin-markup.test.mjs`,
  `tests/experience-routes.test.mjs`, `tests/customer-and-privacy.test.mjs`,
  `tests/review-fixes.test.mjs`, `tests/database-migrations.test.mjs`,
  `tests/preview-roadmap.mjs`, and `WORK_LOG.md` maps/history.

### Checks and release state

- Full `npm.cmd test`: **292 passed, zero failures**. Covers payment/refund arithmetic,
  tax, unmarked items, repeated/stale/conflicting updates, currency boundaries, missing
  lines, webhook topics, report precision/exclusions, option counts, orphan privacy
  cleanup, Shopify dispatch without provider credentials, unsubscribed customers,
  disabled/rejected Flow delivery, and the previous regression suite.
- Full migration chain passed on embedded PostgreSQL/PGlite with generated Prisma
  column coverage. Extended checks validate net decimal storage, per-shop/order
  uniqueness, and preservation of active Klaviyo settings when changing defaults.
- `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd run build`, Prisma validation,
  and Prisma client generation passed. Prisma validation used a non-secret localhost
  placeholder; no production database URL or connection was used.
- Browser fixture check at 390px: default provider was Shopify; Brevo key field absent;
  existing layout/font classes retained; no page overflow or unlabelled visible fields.
  Rendered reports contained four tables including option demand, and Analytics displayed
  distinct captured/paid fixture amounts. These were actual route components with
  synthetic data, not a published Shopify Admin/theme session or live email run.

Delivery remains **local only**. No commit/push/deployment, installed-store verification,
real order/refund/payment, or customer email was created. Apply both new migrations
before backend release and publish the new app webhook/Flow configuration separately.
Live Flow/Messaging template compatibility, email personalization and delivery, webhook
arrival, and multi-process PostgreSQL concurrency still need installed-store validation.
Missing historical snapshots and missed webhooks are not backfilled by this stage.
All other previously listed roadmap items remain open unless separately recorded.

## 2026-10-27: continued roadmap — permissions, jobs, audiences, insights and registries

Request: implement the entire linked document, with regression/unit testing and a
consistent interface. Re-read the complete source through its authenticated Google
Docs text export. The work below is implemented locally; it does not certify the
entire roadmap, advertising integrations, production operation, or email delivery.

### Problem and resulting behavior by layer

- **Admin frontend:** added Team Access, Data Controls, Activity Audit, Store Portfolio,
  Intent Insights, Report Delivery and Customer Audiences screens. They reuse the
  existing settings/analytics styles, sections, labelled controls and table classes.
  Navigation follows role permissions. Experience adds opt-in recommendations and
  guest newsletter/account prompts. No unconfigured integration is labelled connected.
- **Storefront:** the drawer can show aggregate saved-together/similar suggestions
  plus Shopify related/complementary products. At least three distinct peer lists
  support aggregate suggestions; peer identities/counts are never exposed. Current
  product availability is checked before displaying links. Search & Discovery controls
  complementary products. Optional failures do not prevent saving/managing lists.
  Public gift registries show aggregate observed paid quantities and stop offering
  another gift-cart action once the requested quantity is reached. Paid/refund/cancel
  updates use exact entry/variant markers, deduplicate retries, and preserve unknown
  counts for incomplete or conflicting snapshots. These are not reservations:
  simultaneous checkouts can exceed requested quantities. Buyer identity is private.
- **Guest capture:** after a server-confirmed save, the opt-in prompt appears once per
  browser session. Shoppers can reopen it from the drawer. The embed supplies a native
  Shopify newsletter form with explicit required marketing consent, email validation,
  and Shopify-managed confirmation/challenge handling. Form feedback reopens the
  prompt. A separate Shopify account sign-in returns to the locale wishlist path.
  Newsletter submission never grants access to an existing account. Existing signed
  customer merge runs after Shopify verification; newly transferred items enqueue
  all four recovery stages once when recovery is enabled. Dispatch still checks
  current Shopify subscription consent and purchase/removal suppression. Guest email
  recovery without account verification remains unimplemented.
- **Customer-account extension:** existing account UI is unchanged; it uses the same
  canonical merged wishlist. No new account extension features are claimed here.
- **Backend access:** every authenticated `/app` route passes a common role/audit
  wrapper. Current staff comes from verified session-token subject or an online
  associated user; the offline installer's ID cannot impersonate current staff.
  Encoded/case/repeated-slash paths cannot bypass permissions. Legacy Shopify app
  access continues until an operator configures a verified owner. No first visitor
  becomes owner. Owner/admin/marketing/analyst/support roles have explicit privileges;
  administrators cannot manage owners/admins; the last owner cannot be removed.
  Attempt logs exclude bodies, query strings, keys and customer export contents.
  Attempts are explicitly distinguished from successful changes.
- **Multi-store:** read-only lifetime counts and paid values are restricted to installed
  stores where the same verified staff identity has a reporting role and an unexpired
  verified session proof. Proof is capped at five minutes. Mere saved membership is
  insufficient; users open each store to refresh proof. Currencies remain separate.
  Cross-store campaign writes and reseller/agency administration are not implemented.
- **Retention:** disabled by default, configurable 30–730-day periods, up to 1,000 records
  per category per transaction. Removes old view/remove/cart events, inactive guest
  lists and old audit entries. ADD/PURCHASE events remain for quota/financial history.
  Parent activity timestamps and recent child activity protect active guest lists.
  Privacy cleanup/export covers new tables and requested-order gift quantities.
- **Insights:** reports save growth and seven-day save-event estimates with rolling
  holdout error. Estimates are not sales forecasts or stock purchase instructions.
  A real shop-specific logistic model uses first-day behavior and later observed paid
  conversion outcomes. Minimum cohort/class counts, temporal holdout, baseline Brier
  improvement and AUC gates withhold weak/sparse/truncated predictions. No invented
  confidence, predicted customer lifetime value, automated ad spend or discounts.
- **Audiences:** seven explicit segments (wishlist, high-intent, multiple,
  without-purchase, recent, VIP, repeat) use current saved counts and 90-day app
  activity. Without-purchase means no observed retained paid event in that window;
  VIP means three such events, not lifetime value. Exports contain app/customer IDs
  and counts, no customer email. Samples cap at 5,000 owners/20,000 events; truncated
  samples disable export. Segment membership is never marketing consent. Provider
  audience sync is not simulated or labelled complete.
- **Jobs and reports:** production Docker startup runs web and background worker with
  one private runtime key (generated if absent), readiness checks, bounded round-robin
  processing and graceful shutdown. `APP_JOBS_DISABLED=true` opts out; plain `npm start`
  remains web-only. Private POST jobs require installed shop and recognized task.
  Schedules support four report types, CSV/Excel, 7/30/90/365-day windows and repeat
  intervals of 1/7/30 days. Leases/retries and stable Flow IDs reduce duplicate dispatch;
  exhausted expired leases become failed instead of remaining stuck after crashes.
  Overdue schedules dispatch only the latest slot. Flow supplies an authenticated
  report URL to fixed staff recipients, not a public customer attachment. Activity
  window ends are fixed; inventory/financial state is latest when opened. Provider
  acceptance is not proof of inbox receipt; exactly-once delivery is not guaranteed.
- **Database:** added opt-in guest/recommendation fields, TeamMember/AuditEntry/DataPolicy,
  ReportSchedule and GiftOrder/GiftPurchase; added verified-proof expiry and a safe
  historical guest-activity baseline. Migrations must precede this backend release.
- **External services/deployment:** Shopify Flow/Messaging remains the default email
  path. No Brevo key is required for it. New report/reminder trigger definitions still
  require registration/release and merchant workflows/templates must be published.
  The deployment workflow now configures bounded Docker json-file log rotation on
  its next run; existing containers were not changed.

### Exact affected files for this continuation

- `app/routes/app.jsx`, `app/shopify.server.js`; new routes `app.team.jsx`,
  `app.security.jsx`, `app.audit.jsx`, `app.organization.jsx`, `app.insights.jsx`,
  `app.report-schedules.jsx`, `app.segments.jsx`, `api.recommendations.jsx`,
  `internal.jobs.jsx`; updated `app.experience.jsx`, `internal.recovery.jsx`,
  `api.wishlist.jsx`, `api.lists.jsx`, `webhooks.order_create.jsx`,
  `webhooks.orders_updated.jsx`, `webhooks.customers.data_request.jsx`,
  `webhooks.customers.redact.jsx` (all routes under `app/routes/`).
- New utilities under `app/utils/`: `roles.js`, `access.server.js`,
  `retention.server.js`, `workspace.server.js`, `recommendations.js`, `intent-model.js`,
  `segments.js`, `report-schedules.server.js`, `job-auth.server.js`, `gifts.server.js`.
  Updated `privacy.server.js`, `wishlist-store.server.js`, `saved-lists.server.js`,
  `recovery.server.js`, `reports.js` in that directory.
- `extensions/theme-extension/assets/experience.js`, `experience.css`,
  `extensions/theme-extension/blocks/wishlist_in_products.liquid`,
  `extensions/theme-extension/snippets/wishlistIconInProducts.liquid`, new
  `extensions/theme-extension/snippets/wishlist-guest-capture.liquid`, new
  `extensions/wishlist-report-ready/shopify.extension.toml`.
- `prisma/schema.prisma`; new migration SQL files in
  `20261027070000_recommendations`, `20261027080000_team_audit_retention`,
  `20261027090000_retention_activity_baseline`, `20261027100000_verified_store_access`,
  `20261027110000_report_schedules`, `20261027120000_gift_purchases`,
  `20261027130000_guest_capture` under `prisma/migrations/`.
- New `scripts/start-services.mjs`, `scripts/scheduled-jobs.mjs`; updated
  `package.json`, `Dockerfile`, `.github/workflows/docker-image.yml`.
- New tests under `tests/`: `access-and-retention.test.mjs`, `workspace.test.mjs`,
  `recommendations.test.mjs`, `intent-model.test.mjs`, `segments.test.mjs`,
  `report-schedules.test.mjs`, `gifts.test.mjs`, `guest-capture.test.mjs`,
  `internal-jobs.test.mjs`, `team-management.test.mjs`, `smoke-start-services.mjs`. Updated `admin-markup.test.mjs`,
  `saved-lists.test.mjs`, `recovery.test.mjs`, `reports.test.mjs`,
  `customer-and-privacy.test.mjs`, `helpers/modules.mjs`, `helpers/render-admin.mjs`,
  `preview-roadmap.mjs`, and this guide's maps/history.

### Configuration and release requirements

Apply all pending migrations and regenerate Prisma. For initial role activation, the
app operator verifies the intended owner and configures `APP_TEAM_OWNER_SHOP` and
`APP_TEAM_OWNER_STAFF_ID` for that exact store/staff identity. That owner then opens
the app using Shopify authentication; add other staff through Team Access. Do not
use an offline installation user's ID as proof of the current visitor's identity.
Other stores need independently configured roles and fresh verified access.

For reminders, enable paid integration access and Shopify Flow, publish the reminder
workflow and actual Shopify Messaging templates. For staff reports, publish Wishlist
report ready → Send internal email, fixed staff recipients, and the reportUrl variable.
Enable only the intended schedules/policies. Use the new Docker startup command to
run background processing; setting a policy is not evidence a worker is live.
Enable the theme embed and customer accounts for native guest capture; enable each
new storefront option in Experience. Configure complementary products in Shopify
Search & Discovery. No raw credentials belong in documentation.

### Verification and limitations

- Full `npm.cmd test`: **335 passed, zero failures**. Includes prior regressions,
  all SQL migrations on embedded PostgreSQL/PGlite with generated-column coverage,
  verified guest merge scheduling, role/path/identity boundaries, retention filters,
  native consent contracts, scheduled retries/auth, model evaluation gates, audiences,
  registry replay/refunds, and actual-component server-rendered UI assertions.
- `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd run build`, Prisma client
  generation, and `git diff --check` passed. Typecheck and build were repeated after
  the verified guest merge scheduling change. Git reported only line-ending notices.
- Actual built production server was launched locally with synthetic credentials,
  scheduler disabled and no migrations/remote database operations. `/auth/login`
  returned HTTP 200; child shutdown completed. Initial parallel smoke timed out at
  10 seconds; readiness allowance increased to 30 seconds and rerun passed in 4 seconds.
- Browser at 390px: Team, Retention, Audit, Portfolio, Insights, Scheduled Reports,
  Audiences and Experience had no horizontal overflow or unlabelled input/select/
  textarea fields. Guest capture opened after the confirmed-save event and used the
  expected relative Shopify login return destination. Prompt styling was adjusted
  to a centered dialog using existing theme variables. These are synthetic local
  fixtures, not Shopify Admin web-component hydration or installed-theme parity.
- No commit, push, migration against a remote database, Docker build/run, deployment,
  real account login/email, ad sync, real order/refund or installed-store validation
  was performed. Unit tests do not certify every bug or every document requirement.

Still open: live release/integration validation; guest recovery without verified login;
SMS/push channels; collection/campaign/provider revenue and conversion attribution;
complete customer lifetime value/ROI; Meta/Google/TikTok/Pinterest account OAuth and
audience deletion/sync/dynamic ad campaigns; automatic discounts/offers and evaluated
sales/inventory forecasting; affiliate payouts/creator management; POS/Hydrogen/Markets
integration validation; Mailchimp/Omnisend adapters; cross-store campaign management,
white-label custom domains and reseller administration. The document's broad phrases
are not marked complete merely because a related local screen now exists.

Native guest-flow references reviewed:
[Shopify email consent](https://shopify.dev/docs/storefronts/themes/customer-engagement/email-consent),
[customer form/return behavior](https://shopify.dev/docs/api/liquid/tags/form), and
[Shopify sign-in redirects](https://shopify.dev/docs/storefronts/themes/sign-in).

## 2026-10-27: pending roadmap continuation — collections and campaign attribution

Request: continue pending work. During implementation the user also asked when code
can be pushed to check changes. Observed `.github/workflows/docker-image.yml`: push
to **main** runs checks, builds/publishes a container and deploys production. The
updated container startup applies pending migrations. A feature branch is the review
path; pushing is not automatically a harmless preview. Theme/Flow releases remain
separate. No push/commit/remote migration/deployment was performed in this continuation.

### Problem and before/after behavior

Before: reports covered product/customer/inventory/options, with no collection
membership report or recorded campaign proof. Source names alone could not establish
campaign-assisted revenue. After: two new authenticated report screens expose the
following explicitly bounded behavior.

- **Admin frontend:** Collection Performance reuses existing analytics styling, period
  control, responsive table, CSV/Excel exports and navigation permissions. Shopify
  supplies current product collection membership. Products in several collections
  contribute to each; totals cannot be added together. Deleted/unavailable products
  and products with no collections have separate buckets. Membership is not historical.
  API failures, missing pages/cursors, over 200 products, or exhausted page budgets
  produce an incomplete warning and disable exports instead of silently certifying
  partial totals. A maximum five pages/product and 20 follow-up requests bounds work.
  Event conversion is purchase/add counts, not unique-shopper conversion. Exact
  aggregate money arithmetic supports large totals and keeps currencies separate.
- **Admin campaigns:** Campaign Performance lets authorized marketing staff register
  up to 100 named links with Shopify/Klaviyo/Meta/Google/TikTok/Pinterest/Mailchimp/
  Omnisend/other source labels, pause new visits, and export per-source-labelled
  campaign counts/captured/paid/refunded amounts. Source labels are merchant metadata,
  not verified ad-platform revenue, causal lift, campaign spend, or ROI. Analysts can
  read/export but cannot create/pause. Scheduled reports now include both new types
  and dispatch authenticated links to their corresponding routes.
- **Storefront:** the embed/page loads a guarded optional campaign.js asset. A public
  registered link targets the existing wishlist page with a random campaign code.
  Tracking begins only when Shopify Customer Privacy API permits both analytics and
  marketing processing. The asset never changes consent. Signed proxy requests create
  a random seven-day proof belonging to the canonical wishlist; repeated visits reuse
  a live proof. Existing wishlist cart and drawer actions attach proof only for that
  same owner; shared gift purchases are excluded. Missing permissions/API/storage,
  network failures and slow optional tracking do not block ordinary cart actions.
  Proof retrieval waits at most 500ms. Browser consent withdrawal clears local proof
  and requests server revocation, including already-marked carts. Offline failed
  revocation cannot be guaranteed to reach the server and remains a limitation.
- **Backend:** campaign mutations use shop transaction locks and completed audit
  records. Public link tokens cannot choose another shop/customer; signed context
  supplies identity. New proof allocation is bounded to 100 records per owner.
  Paused links reject new proofs; existing proofs expire normally. Signed order
  handlers match all marked lines of a variant to one proof, one owner, the correct
  shop and order creation time, with expiry/revocation boundaries. Signed-in owner
  IDs must match the order customer. Missing/mixed/duplicate tokens are excluded.
  Reconciliation preserves attribution through valid refunds, clears it if markers
  disagree, and fingerprints marker/customer changes for timestamp conflict detection.
  No ad account, audience sync, customer email send or advertising spend occurs.
- **Database:** Campaign and CampaignTouch plus nullable Analytics.campaignId; touches
  cascade on wishlist deletion and transfer during guest merge. Campaign deletion
  clears the relation while retaining financial events. Signed privacy exports include
  campaign name/source and proof dates, not proof tokens. Shop erasure removes campaign
  rows. A second migration expands ReportSchedule's database check to six report types.
- **Customer-account extension:** unchanged; campaign markers are currently supplied
  only by the app's theme wishlist cart controls. Headless/POS/account cart attribution
  is not claimed. Older orders are not backfilled from generic URL parameters.
- **External services:** current collection reads use existing read_products scope.
  Merchant-published email/ad content must use the generated link and the theme update
  must be released to carry proofs. No provider keys, new scopes, platform OAuth,
  workflow publication, real campaign clicks or live purchases were configured here.

### Exact affected files

- New `app/routes/app.collection-reports.jsx`, `app/routes/app.campaigns.jsx`,
  `app/routes/api.campaign.jsx`; new `app/utils/collection-reports.server.js`,
  `app/utils/campaigns.server.js`, `app/utils/campaigns.js`.
- Updated `app/routes/app.jsx`, `app/utils/roles.js`, `app/utils/reports.js`,
  `app/routes/app.report-schedules.jsx`, `app/utils/report-schedules.server.js`,
  `app/routes/webhooks.order_create.jsx`, `app/utils/order-reconciliation.server.js`,
  `app/utils/wishlist-store.server.js`, `app/utils/privacy.server.js`.
- New `extensions/theme-extension/assets/campaign.js`; updated sibling `wishlist.js`
  and `experience.js`, theme blocks `wishlist_page.liquid` and
  `wishlist_in_products.liquid`.
- `prisma/schema.prisma`; new
  `prisma/migrations/20261027140000_campaign_attribution/migration.sql` and
  `prisma/migrations/20261027150000_extended_report_schedules/migration.sql`.
- New `tests/collection-reports.test.mjs`, `tests/campaigns.test.mjs`,
  `tests/campaign-storefront.test.mjs`; updated `tests/admin-markup.test.mjs`,
  `tests/preview-roadmap.mjs`, `tests/access-and-retention.test.mjs`,
  `tests/report-schedules.test.mjs`, `tests/database-migrations.test.mjs`,
  `tests/order-reconciliation.test.mjs`, `tests/review-fixes.test.mjs`,
  `tests/helpers/modules.mjs` and `WORK_LOG.md`. The VM test loader now lets the root
  linker resolve shared modules once, avoiding concurrent child-link races.

### Configuration, testing and remaining release work

Apply both new migrations (and all prior unapplied local migrations) before backend
release. Regenerate Prisma. Release the updated theme extension, enable the embed,
register a campaign in the app and use its link in published campaign content. Shopify
privacy configuration determines browser permission; do not force consent on visitors.
No extra advertising/email credentials are needed for this local link-assisted report.
Provider audience synchronization and provider-verified attribution remain pending.

Full regression and unit suite: **349 passed, zero failures**. Covers collection
pagination/limits/deleted products/overlap, exact large currency amounts, campaign
validation/limits/owner+shop/date/proof agreement, browser consent/expiry/revocation,
API identity, refund attribution, role splits, schedule destination and actual-component
rendering. Complete migration chain passed on embedded PostgreSQL/PGlite with generated
column coverage, campaign proof uniqueness, date/revocation query boundaries, extended
schedule checks, cascading touch deletion and financial relation cleanup.

Prisma generation, lint, typecheck and production build passed. Build caught a browser
import of a server-only provider constant; moved that constant to campaigns.js and
reran successfully. Browser fixture at 390px: both populated new screens had labelled
controls, no page overflow and horizontally scrolling wide tables. These are local
synthetic fixtures, not proof of installed Shopify UI/checkout parity.

No Docker image, published extensions, installed-store test order, actual consent
withdrawal/network delivery, remote migration, live collection query or production
deployment has been observed. Other roadmap pending items from the preceding entry
remain open; these additions do not complete ad integrations or the whole document.

References reviewed: [Shopify Product.collections and read_products](https://shopify.dev/docs/api/admin-graphql/2026-07/objects/Product),
[private cart line properties](https://shopify.dev/docs/api/ajax/reference/cart), and
[Customer Privacy API purpose checks/events](https://shopify.dev/docs/api/customer-privacy).

## 2026-10-30: original-app visibility release

Request: push only the change that hides newer roadmap features while keeping the app's
pre-roadmap experience. This change was prepared in an isolated checkout of `origin/main`
so unrelated local roadmap files and migrations cannot enter the push.

Before: the admin navigation exposed newer reports, campaigns, audiences, team and
recovery pages; the theme loaded experience and campaign scripts; saves could enqueue
recovery reminders; the scheduler started with the web server. After:

- **Admin frontend:** only the original Pricing, Analytics, Customers Growth, Settings,
  Customization, Template and customer-data-request pages appear. Direct requests to
  newer admin pages return 404. Analytics retains its engagement cards, popular
  products and recent activity; the new monetary panel is hidden. Original billing
  cancellation remains available.
- **Storefront:** the app embed loads the original heart snippet and the wishlist page
  loads its original CSS/JS. New experience and campaign scripts do not load. Wishlist
  cart actions do not attach campaign proof. The four original signed proxy endpoints
  remain available; newer signed proxy paths return 404.
- **Customer-account extension:** unchanged.
- **Backend:** original wishlist identity, quota and product validation remain. New
  saves do not enqueue roadmap recovery; startup does not launch the roadmap scheduler.
  Existing original stock/price alerts, billing, privacy and Klaviyo/Flow code remain.
  Some newer webhook reconciliation and private direct endpoint code remains in the
  repository; this is a visibility release, not a database rollback.
- **Database:** no schema change or migration; existing records are retained.
- **External services:** no provider account or merchant workflow is changed by this
  commit. Shopify theme-extension publication is separate from the backend deployment.

Exact affected files: new `app/utils/launch-mode.js`; changed
`app/routes/app.jsx`, `app/routes/app.analytics.jsx`, `app/routes/api.wishlist.jsx`,
`app/utils/access.server.js`, `app/utils/storefront.server.js`,
`scripts/start-services.mjs`, `extensions/theme-extension/assets/wishlist.js`,
`extensions/theme-extension/blocks/wishlist_in_products.liquid`,
`extensions/theme-extension/blocks/wishlist_page.liquid`,
`tests/access-and-retention.test.mjs`, `tests/admin-markup.test.mjs`,
`tests/recovery.test.mjs`, `tests/report-schedules.test.mjs`,
`tests/wishlist-failures.test.mjs`, and `WORK_LOG.md`.

Checks in the isolated checkout: Prisma client generation passed; full `npm.cmd test`
passed **351/351**; typecheck, production build, ESLint without its cache, and
`git diff --check` passed. The first test run used a Prisma client generated from the
other checkout's newer local schema, so its migration test failed; regenerating from
this checkout's committed schema and rerunning resolved it. The standard lint script
could not write its cache through the temporary `node_modules` junction, so the same
ESLint rules were run successfully with `--no-cache`. These are local checks only and
cannot establish that every original feature works on every installed store.

Push/deployment: pending at the time of this entry. Do not infer a backend deployment,
theme extension release or installed-store verification from this local test result.
No customer data or merchant setting was changed while preparing this patch.

## 2026-10-30: installed-store original-feature audit and focused fixes

Request: test the live original app deeply as a shopper and merchant, including save,
change, reset and integration behavior. This is a bounded audit of the installed
`collection-filter-pro` store, not proof that every theme or external app works.

Before/finding: the Annual pricing tab displayed the correct $150/$390 annual charge
amounts but labelled them `/ month`; the Shopify billing mutation already uses
`ANNUAL`. Collection-card heart buttons and the header heart link had no accessible
name. In the installed collection filter theme, the card heart was also nested inside
the product link. Resetting customization omitted `hidePriceGuest` from its default state.
After the local patch, Annual paid cards say `/ year`, card hearts expose their
add/remove state and keyboard focus, card overlays sit outside product links when an
image is wrapped by one, the header heart has a name, and reset explicitly
sets guest price hiding to false. Shopify's theme accessibility guidance requires
controls to have accessible names and visible keyboard focus.

- **Admin frontend:** pricing label and customization reset state change; no charge
  amounts, billing mutations or other admin screens change.
- **Storefront:** collection hearts and the header wishlist link gain accessible names;
  card heart state and keyboard focus are exposed; on themes that wrap product images
  in links, the overlay is inserted as a sibling of that link. Wishlist persistence
  logic is unchanged.
- **Customer-account extension:** no code change; no authenticated customer session was
  available for an installed extension test.
- **Backend:** no behavior change; signed proxy and settings save paths were exercised.
- **Database:** no schema change, migration or data deletion.
- **External services:** no Klaviyo credential, Shopify Flow workflow, paid subscription
  or other app was changed. App compatibility was checked only with the store's
  installed collection filter assets, not with every possible integration.

Exact application files: `app/routes/app._index.jsx`,
`app/routes/app.customization.jsx`,
`extensions/theme-extension/snippets/wishlistIconInProducts.liquid`; this guide.
The ownership table and file map above already identify those files and release paths.

Installed-store checks **before this patch**: Pricing, Analytics, Customers Growth,
Settings, Customization, Template and customer-data-request pages loaded; direct
roadmap admin page returned 404. Monthly/Annual tab switching showed the label defect.
Customization heart color was changed, saved, survived reload, and was restored to its
original value. Reset confirmation applied local defaults with an explicit separate
Save notice. Settings Save returned success with the displayed values unchanged.
In the password-protected theme editor preview, collection-card and product-page hearts
added and removed the same test item; the count, toast and empty wishlist reflected
the changes, and signed wishlist requests returned 200. The store also loaded its
collection filter app assets. Unsigned wishlist/customization/plan requests were
rejected. Browser console showed no storefront errors during those interactions;
Shopify Admin showed a ShopifyQL warning and a failed development-tunnel WebSocket.
No billing cancellation, real message, privacy export/deletion, customer-account login,
or arbitrary third-party integration was executed.

After the first extension release, the installed collection card exposed a named heart
but DOM inspection showed its button still nested in the collection filter product link.
The sibling-overlay correction above was made after that observation and requires a
second extension release and installed-store verification before claiming it live.
After that second release, the fresh preview still contained an older overlay nested in
the link, even though the new snippet source was present. The collection app can reuse
card markup, so `updateUI` now also moves an existing nested overlay to the product
link's parent before updating its state. That repair needs its own extension release and
installed-store check; the second release alone did not verify this behavior.

Local checks **after this patch**: Prisma client regenerated for the isolated checkout;
full test suite exited successfully with 351 passed and zero failed; ESLint with `--no-cache`, typecheck,
production build and `git diff --check` passed. Initial migration-chain test failure
was caused by a Prisma client generated from the root checkout's newer, uncommitted
schema; regenerating from this checkout resolved it. One PowerShell stream-redirection
run reported a nonzero shell status for npm's warning despite Node's 351/351 summary;
the following `cmd /c` run exited zero with the same summary. No post-patch live result is claimed
here. Remaining limits: signed-in customer-account UI, message delivery, billing
approval, merchant-customized proxy paths and arbitrary theme/app combinations require
separate controlled environments and cannot be certified by this one-store audit.

### Release and installed-store follow-up observed on 2026-10-30

- The first focused fix was pushed as `9fb9320`; [backend deployment
  41049624415](https://github.com/https-webvory-com/wishlist-growth-1/actions/runs/41049624415)
  completed successfully. Shopify app version
  `wishlist-original-audit-20261030-9fb9320` was released. The live preview then
  revealed the nested card button described above.
- The sibling-overlay update was pushed as `360ffde`; [backend deployment
  41050099512](https://github.com/https-webvory-com/wishlist-growth-1/actions/runs/41050099512)
  completed successfully and Shopify released version
  `wishlist-original-audit-20261030-360ffde`. A fresh preview still contained
  reused nested card markup, prompting the `updateUI` repair.
- The repair was pushed as `1aa3b46`; [backend deployment
  41050351017](https://github.com/https-webvory-com/wishlist-growth-1/actions/runs/41050351017)
  completed successfully. Shopify CLI listed
  `wishlist-original-audit-20261030-1aa3b46`
  (`gid://shopify/Version/1188211949569`) as active. Shopify theme check emitted
  an `OrphanedSnippet` warning for existing `wishlist-guest-capture.liquid`; it did
  not block publication, and that dormant roadmap snippet was not changed.
- After the final release, the installed collection filter preview showed 25 named
  card hearts; DOM inspection found zero nested in product links. Clicking a card
  heart changed its label/state to Remove/pressed, and the header badge rose to 1.
  After removal and reopening the preview, all hearts read Add and the badge was 0.
  The authenticated admin Annual tab showed Starter `$150 / year` and Pro
  `$390 / year`; Monthly was restored afterward. These are verified-live checks on
  this store, not blanket certification of all integrations or customer sessions.

## 2026-10-30: reduce the admin loader critical path

Problem: Shopify's Dev Dashboard showed a seven-day admin LCP of 2,652 ms,
above its 2,500 ms good threshold. The parent admin loader called Shopify
GraphQL to check billing, synchronized the plan, and counted quota usage
before every admin page rendered. The pricing route independently checks
live billing and quota, while the configured subscription webhook also
synchronizes plan changes. These duplicate parent operations were a plausible
contributor; the dashboard did not identify a single slow route.

- **Admin frontend:** `app/routes/app.jsx` now reads the stored plan for
  navigation, without a Shopify billing request or quota count in the parent.
  The pricing route still checks live billing and shows quota. Other routes
  still calculate any quota data they display. LCP improvement requires
  measurement after release; it is not inferred from passing tests.
- **Storefront and customer-account extension:** no files or behavior changed;
  no extension release is needed for this backend/admin change.
- **Backend:** subscription updates remain handled by
  `app/routes/webhooks.app.subscriptions_update.jsx`. If that webhook is late
  or missed, ordinary admin pages can briefly show the last stored plan until
  the pricing page rechecks Shopify. Storefront/API quota enforcement remains.
- **Database:** no schema or migration change. Ordinary admin loads perform
  fewer plan/quota reads; no stored data was modified locally.
- **External services:** no Shopify app configuration, webhook subscription,
  payment setting, or other provider was changed.

Exact affected files: `app/routes/app.jsx` and `WORK_LOG.md` (ownership table,
billing guide, this dated entry). The current EC2 workflow still stops its old
container before starting the new one, which can briefly return HTTP 502
during deployment; this code change does not fix that infrastructure gap.
The Oct 30 event that received two 502 responses succeeded on Shopify delivery
attempt 3 after that deployment, as observed in the Dev Dashboard.

Checks in the isolated checkout from remote `main`: locked dependency
installation, Prisma client generation, full ESLint, TypeScript typecheck,
production React Router build, and all 351 tests passed; `git diff --check`
passed. The first test run had one migration-chain failure because the client
had not yet been generated from this checkout's schema. After generating it,
the full rerun passed with zero failures. No migration or extension deployment
is required. This entry records local preparation only; the push, backend
deployment, installed-store checks, and post-release LCP are recorded only
after they are observed.

## 2026-11-03: avoid unconfigured Klaviyo webhook warnings

Problem: the Nov 3 read-only Wishlist Growth container audit found two
`Klaviyo: Missing Private Key or Email` warnings. The product-update handler
called Klaviyo when a stock/price alert was enabled even if the merchant had
not saved a Klaviyo private key. It also fetched the customer email when both
Klaviyo and Flow were unavailable.

After: `app/routes/webhooks.products_update.jsx` calls Klaviyo only when a
private key is configured. When neither provider is available, it updates the
variant price/inventory baseline without a customer lookup. Flow events still
run when Flow is enabled, even without a Klaviyo key. Exact changed files:
`app/routes/webhooks.products_update.jsx`, `tests/product-webhooks.test.mjs`,
and `WORK_LOG.md` (ownership table, behavior guide, this entry).

- **Admin frontend:** no visible change; the existing alert and provider settings remain.
- **Storefront:** no theme or signed proxy code changed.
- **Customer-account extension:** no change; no extension deployment needed.
- **Backend:** skips the unconfigured Klaviyo call and unnecessary email lookup;
  configured Klaviyo and Flow event handling remain tested.
- **Database:** no migration; saved product baselines continue to update.
- **External services:** no Shopify, Klaviyo, or Flow configuration change.

Checks actually run: `node --experimental-vm-modules --test
tests/product-webhooks.test.mjs` passed all 29 tests, including new missing-key
and Flow cases. Targeted ESLint, production React Router build, and
`git diff --check` passed. The first test
invocation without the repository's required VM flag failed in the test
loader, before executing behavior, then passed with the flag. Commit
`4b373d8` was pushed to `main` on Nov 3. The backend [deployment run
41627951181](https://github.com/https-webvory-com/wishlist-growth-1/actions/runs/41627951181)
completed successfully for that commit. A live unauthenticated
`GET /auth/login` returned HTTP 200 afterward. An installed-store price/stock
event was not triggered, so live Klaviyo/Flow delivery is unverified. A
`HEAD /auth/login` request returned HTTP 500 both during and after deployment;
the normal GET works, but the HEAD response remains an unresolved route issue.
This fix does not resolve the signed 401s from a store with no saved app
session or guarantee Shopify will never have a transient connection timeout.

Read-only [Nginx audit](https://github.com/https-webvory-com/wishlist-growth-1/actions/runs/41626913921)
found no Nginx error entries on Nov 2 at the three Shopify first-attempt
timeouts. All 64 error entries since Nov 2 were on Nov 3 and belonged to
`aisearchfilter.webvory.com`, a different app. The Nov 2 access log showed
successful `/webhooks/products_update` responses near each window, but it
cannot identify why Shopify's first connection attempts did not reach the app.
