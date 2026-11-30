# Sales and inventory forecasting

The opt-in admin page `/app/forecasts` reads 56 complete UTC days of Shopify orders
when staff choose Generate forecast. It uses the existing order/product scopes,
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
Larger shops still need a background history pipeline. Inventory errors alone
leave sales estimates visible with unknown stock. The deadline is checked between
requests; Shopify client timeouts still govern an individual pending request.
No raw order/customer data is persisted, exported or logged by this feature.

Run `node --experimental-vm-modules tests/preview-sales-forecast.mjs` and open
`http://localhost:4194/app/forecasts` for the synthetic browser journey. It calls
the real loader, forecasting service and renderer against fake Shopify responses.
The test suite covers temporal selection, worse holdouts, sparse/invalid history,
currency isolation, stock gaps, missing stock, pagination failures, excluded
orders, permissions, explicit execution and escaped product names. Neither these
checks nor a build establish live-store accuracy, permissions or deployment.

Primary references:

- [Shopify order fields and default 60-day access](https://shopify.dev/docs/api/admin-graphql/2026-04/objects/Order)
- [Current line quantities](https://shopify.dev/docs/api/admin-graphql/2026-04/objects/LineItem)
- [Variant inventory fields](https://shopify.dev/docs/api/admin-graphql/2026-04/objects/ProductVariant)
- [Quoted date filters and search syntax](https://shopify.dev/docs/api/usage/search-syntax)
