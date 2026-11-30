# Sales and inventory forecasting

The opt-in admin page `/app/forecasts` reads 56 complete UTC days of Shopify orders
when staff choose Generate in background or Generate small-store preview. It uses the existing order/product scopes,
the authenticated shop client and `reports.read` permission. Roadmap rollout must
be enabled for the store; no rollout settings are changed by this feature.

Unlike wishlist save-demand estimates, this history includes all accessible store
orders in that window. Test, cancelled, unpaid and fully refunded orders do not
contribute. Variant quantities use `currentQuantity`, excluding refunded/removed
units. Deleted variants are counted as unassigned and never assigned to another
product. Revenue potential here means an estimated retained order subtotal in each
Shopify shop currency, using `currentSubtotalPriceSet`. It excludes shipping and
may include tax as reported by Shopify. It is not cash collected, profit, lifetime
customer value, ad-platform revenue or incremental recovery revenue.

Each series needs 56 days of accessible history and 14 days with positive sales.
A previous-weekday baseline and trailing 7/14/28-day means compete on days 29-49.
The selected method is then evaluated on untouched days 50-56. Its next-week
estimate is withheld if daily mean absolute error exceeds the previous-weekday
baseline. A baseline that wins selection may produce an estimate with its own
reported error. MAE has units of sold items or the displayed currency per day;
it is not a confidence interval. The final estimate refits using all 56 days.

These checks use current order financial/return state grouped by order creation
date. Later payments, edits and refunds can revise past observations. They are
retrospective evaluations, not point-in-time forward validation or proof of future
accuracy. Promotions, stockouts, new products and changing demand can make the
estimates misleading. No autonomous stock or campaign action follows them.

Current tracked inventory is fetched from Shopify for known variants. Missing,
untracked or inaccessible stock never becomes zero stock. Negative tracked stock
is floored at zero for coverage. The seven-day coverage gap is
`max(0, ceil(estimated units) - current stock)`. This review quantity excludes
incoming stock, safety stock, supplier lead times, location allocation and
stockout-censored demand. Backorder policy appears separately.

Interactive retrieval stops after 100 pages of five orders, 50 lines per order,
200 variants or the retrieval deadline. Pagination must be complete and the shop
must predate the 56-day window. Permission errors, duplicate orders, invalid
quantities/amounts, missing cursors or oversized histories withhold estimates.
For larger shops, use the resumable background job described below. Inventory errors alone
leave sales estimates visible with unknown stock. The deadline is checked between
requests; Shopify client timeouts still govern an individual pending request.
The small-store preview does not persist raw orders. Background processing temporarily
stores minimal order metadata as described below; neither mode requests customer
contact or address fields or logs raw responses.

## Background operation

Apply `20261130050000_background_forecasts`, regenerate Prisma Client and release
backend/worker together. It adds one ForecastJob per shop, ForecastSeries daily
aggregates and temporary ForecastOrderSeen deduplication keys. The existing
scheduled worker selects due jobs only for exact `APP_ROADMAP_SHOPS` stores and
calls the private installed-shop `/internal/jobs` gate with task `forecasts`.
The worker must be running with its existing private-job configuration. No provider
key, new scope, charge or Shopify mutation is needed.

Generation queues a frozen 56-complete-day UTC window. Workers claim a two-minute
lease and process up to 20 steps or 20 seconds between requests. Order pages contain
20 metadata records; line pages contain up to 100 records. Each step atomically
commits its daily aggregates and cursor under the shop lock. A failed write rolls
both back. A generation key/lease prevents old workers writing after cancellation,
restart or erasure. Repeated orders/lines, bad cursors and edits to an order between
metadata and line reads withhold results. The line-ID guard supports up to 100,000
items per order before failing closed. No former 500-order/200-variant history cap
applies to this path. Completed variant results use pages of 50 with fresh stock.

There is one active request per store, with a one-minute regeneration cooldown.
The page shows queued/running/failed/cancelled/completed status and processed-order
counts, Refresh status and Cancel. Partial histories never produce predictions.
Three consecutive failures stop a job; transient failures retry after a minute.
Progress resets the consecutive failure count. A UTC-day change requires a fresh
generation, and previous-day results are not presented as a new next-week estimate.
Very large shops may need more than one worker cycle; API throttling, throughput
and completion before rollover still need installed-store load verification.

Only active-page order IDs, timestamps, current financial status and subtotal,
line IDs and pagination state are stored temporarily. No customer identity,
contact or address fields are requested. Deduplication order IDs and active-page
metadata clear on completion; cancellation clears partial aggregates and metadata.
Failed jobs retain partial state to explain status until replaced, erased or
removed by the seven-day scheduler cleanup. Completed aggregates also expire with
that job. Customer erasure discards the entire shop forecast rather than leaving
untraceable customer contributions. Shop erasure/uninstall deletes the job and
cascades all aggregates and deduplication keys. Customer exports include pending
metadata/processed keys only for Shopify's requested order IDs, never another
order's metadata. The cleanup worker must run for timed cleanup to occur.

Run `node --experimental-vm-modules tests/preview-sales-forecast.mjs` and open
`http://localhost:4194/app/forecasts` for the synthetic browser journey. It calls
the real route actions/loader, job service, forecasting service and renderer against
fake Shopify responses and an in-memory database. Run synthetic worker batch is a
fixture-only control that simulates scheduler calls over its 560 fake orders.
The test suite covers temporal selection, worse holdouts, sparse/invalid history,
currency isolation, stock gaps, missing stock, pagination failures, excluded
orders, permissions, explicit execution and escaped product names. Neither these
checks nor a build establish live-store accuracy, permissions or deployment.

Primary references:

- [Shopify order fields and default 60-day access](https://shopify.dev/docs/api/admin-graphql/2026-04/objects/Order)
- [Current line quantities](https://shopify.dev/docs/api/admin-graphql/2026-04/objects/LineItem)
- [Variant inventory fields](https://shopify.dev/docs/api/admin-graphql/2026-04/objects/ProductVariant)
- [Quoted date filters and search syntax](https://shopify.dev/docs/api/usage/search-syntax)
