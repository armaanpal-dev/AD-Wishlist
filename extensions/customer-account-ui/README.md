# Customer account UI Extension

## AD Wishlist setup and behavior

This extension has two blocks:

- **Wishlist and loyalty points** (`src/OrderStatusBlock.jsx`, target
  `customer-account.profile.block.render`) for the Profile page. The wishlist remains
  at the top, and the loyalty panel appears below it when the program is enabled.
- **Loyalty points** (`src/LoyaltyBlock.jsx`, target
  `customer-account.order-index.block.render`) for the Orders page, the page customers
  see first after signing in. It shows the customer's points, points on the way,
  progress to the next reward, when points expire, a button to turn points into a
  discount code, unused codes with a Copy button and, when the store uses a Rewards
  page, a link to it. It shows nothing while the store's loyalty program is off. It
  reads and redeems through `/api/customer/loyalty` with the customer-account session
  token, so a customer only ever sees their own points.

Publishing the extension does not add either block to a store automatically. In
Shopify admin, open Settings > Customer accounts > Customize, choose the page (Profile
or Orders), add the AD Wishlist app block and save. A staff account with permission
to edit these pages must complete this step. The app's Loyalty page links there.

Release the backend and extension together. The block authenticates reads with a
Shopify customer-account session token; identities in URL parameters are ignored.
It shows saved products and variants, a retry action on loading failure, and a link
to manage the wishlist on the storefront. Reaching the store's save quota does not
hide existing saved products. Saved prices use the store currency returned by the
backend; when that currency is unavailable, the block asks the shopper to view the
current price in the store. Checkout remains authoritative for price and stock.

Verify the same customer's saved variants on Profile and the storefront, empty
states, loading failure/retry, exhausted save quota, sold-out cart controls and
the View and manage wishlist link. Test with a designated customer; do not record
session tokens or customer data in fixtures or logs.

For the Loyalty points block, check: program off (block hidden), a customer with no
points, a customer with pending points, a customer with enough points (Redeem creates
a code once the store has allowed discount codes), Copy code, the expiry line, and the
Rewards page link when the store shows the program on a page.

## Prerequisites

Before you start building your extension, make sure that you’ve created a [development store](https://shopify.dev/docs/apps/tools/development-stores) with the [Checkout and Customer Accounts Extensibility](https://shopify.dev/docs/api/release-notes/developer-previews#previewing-new-features).

## Your new Extension

Your new extension contains the following files:

- `README.md`, the file you are reading right now.
- `shopify.extension.toml`, the configuration file for your extension. This file defines your extension’s name.
- `src/*.jsx`, the source code for your extension.
- `locales/en.default.json` and `locales/fr.json`, which contain translations used to [localized your extension](https://shopify.dev/docs/apps/checkout/best-practices/localizing-ui-extensions).

## Useful Links

- [Customer account UI extension documentation](https://shopify.dev/docs/api/customer-account-ui-extensions)
  - [Configuration](https://shopify.dev/docs/api/customer-account-ui-extensions/unstable/configuration)
  - [API Reference](https://shopify.dev/docs/api/customer-account-ui-extensions/unstable/apis)
  - [UI Components](https://shopify.dev/docs/api/customer-account-ui-extensions/unstable/components)
