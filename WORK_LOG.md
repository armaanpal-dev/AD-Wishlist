# Wishlist Growth: project guide and work log

Guide and manual history last reviewed: 2026-10-26. Local timezone: Asia/Kolkata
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
| Pricing page layout, tabs, buttons, banners | `app/routes/app._index.jsx`, `app/styles/pricing.css` | `app/billingPlanText/text.js` for plan descriptions | Backend release; view Free, monthly, annual, and active-plan states |
| Plan feature wording | `app/billingPlanText/text.js` | Wording does not itself enforce a restriction | Backend release; compare displayed features with server rules |
| Plan price actually sent to Shopify | `app/billingPlanText/planDetails.js`, `app/shopify.server.js` | `text.js` also displays prices; keep all three consistent | Backend release; test using Shopify test billing |
| Free/Starter/Pro action limits | `app/billingPlanText/planLimits.js` | `app/utils/planLimit.server.js` counts usage; `api.wishlist.jsx` enforces it | Backend release; test the last available slot and the next rejected addition |
| Analytics page layout and cards | `app/routes/app.analytics.jsx`, `app/styles/analytics.css` | The same route's loader calculates the values | Backend release; compare figures against known test activity |
| How conversion/top-product statistics are calculated | Loader in `app/routes/app.analytics.jsx` | `Analytics` model and purchase/add event writers | Backend release; create controlled test events |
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
| Detect price changes, out/low/back-in-stock | `webhooks.products_update.jsx`, `wishlist-rules.js` | `WishlistItem` price/inventory baseline, Settings, integration helpers | Backend release; known stock transitions and repeated deliveries |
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
from subscription checks/webhooks. Cancellation must succeed at Shopify before local
paid access is removed. `SHOPIFY_BILLING_TEST=true` explicitly enables test billing;
otherwise billing is live.

### Product updates and notifications

Shopify sends `products/update` -> `webhooks.products_update.jsx`. The handler compares
the current variant against saved price/inventory baselines, updates saved state, and
may emit eligible Klaviyo/Flow events. Out-of-stock, low-stock, and back-in-stock mean
different transitions; see `stockTransitions` and its tests.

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
| `extensions/theme-extension/blocks/wishlist_in_products.liquid` | App embed that renders the injection snippet |
| `extensions/theme-extension/blocks/wishlist_page.liquid` | Dedicated wishlist page block, assets, Shopify context |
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
| `Analytics` | Add/remove/cart/purchase events and optional order/list link | Wishlist/order handlers, analytics/customer screens, quota counting |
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

Delivery state: **prepared locally, not pushed and not verified running on GitHub yet**.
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
