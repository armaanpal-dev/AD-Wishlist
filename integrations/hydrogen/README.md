# Hydrogen wishlist connection

Use `wishlist.server.mjs` on your trusted storefront server. Never import it into a
browser bundle. Publish the app backend and migrations first. An app owner/admin
enables the connection and generates a key under Settings > Hydrogen. Store that key as
`WISHLIST_SERVER_KEY` in your Hydrogen server secret storage, alongside a server-only
`WISHLIST_APP_URL` and canonical `WISHLIST_SHOP`. Rotation invalidates the old key.
The app server also needs its persistent credential encryption key.

The trusted backend can act for customers in the configured shop. The browser must
never select `customerId`, `shop`, or a guest session that belongs to another visitor.
Derive customer identity using the **verified** Customer Account API session. Keep
the random guest ID in a signed, HttpOnly, Secure, SameSite cookie/session. Apply your
normal same-origin/CSRF controls to storefront write actions.

Example server loader/action building blocks (adapt the session accessors to your
installed Hydrogen version):

```js
import {randomUUID} from 'node:crypto';
import {createWishlistClient} from './wishlist.server.mjs';

async function wishlistContext(context) {
  let customerId = null;
  if (await context.customerAccount.isLoggedIn()) {
    const result = await context.customerAccount.query(`query WishlistOwner {
      customer { id }
    }`);
    if (result.errors || !result.data?.customer?.id) {
      throw new Response('Unable to verify customer', {status: 401});
    }
    customerId = result.data.customer.id;
  }
  let sessionId = context.session.get('wishlistGuestId');
  if (!sessionId) {
    sessionId = `guest_${randomUUID()}`;
    context.session.set('wishlistGuestId', sessionId);
  }
  return {
    client: createWishlistClient({appUrl: context.env.WISHLIST_APP_URL,
      shop: context.env.WISHLIST_SHOP, secret: context.env.WISHLIST_SERVER_KEY}),
    identity: {customerId, sessionId},
  };
}

export async function loader({context}) {
  const {client, identity} = await wishlistContext(context);
  const result = await client.read(identity);
  return Response.json(result, {headers: {
    'Cache-Control': 'private, no-store',
    'Set-Cookie': await context.session.commit(),
  }});
}

export async function action({request, context}) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) {
    throw new Response('Invalid origin', {status: 403});
  }
  const form = await request.formData();
  const {client, identity} = await wishlistContext(context);
  const result = await client.write(identity, {
    status: form.get('status'), // added, remove, cart_add, or bounded bulk_add
    productId: form.get('productId'), variantId: form.get('variantId'),
  });
  return Response.json(result, {headers: {
    'Cache-Control': 'private, no-store',
    'Set-Cookie': await context.session.commit(),
  }});
}
```

The app validates authoritative Shopify variants, quota and owner scope through the
same mutation service as the theme. Duplicate add/remove calls are harmless; cart
events are activity records, so do not retry them automatically. Server request
nonces cannot be reused. `cart_add` records a wishlist action; it does not create a
Hydrogen cart line. Use your existing Hydrogen cart action, and attach `_eventType`
`PURCHASE` and `_wishlistId` only to successfully added lines belonging to this
verified wishlist. Order webhooks still determine paid revenue/refunds. Campaign and
creator proof attribution are not added by this adapter.

## Markets and current prices

Stored wishlist metadata is a product snapshot, not a promise of a market-specific
price. Resolve variant IDs through your Storefront API using the active country,
language and buyer context before rendering price, availability or checkout links:

```graphql
query WishlistMarketVariants($ids: [ID!]!, $country: CountryCode!, $language: LanguageCode!)
@inContext(country: $country, language: $language) {
  nodes(ids: $ids) {
    ... on ProductVariant {
      id title availableForSale
      price { amount currencyCode }
      product { title handle }
    }
  }
}
```

Do not convert currencies by relabelling the stored amount. Use returned MoneyV2
currency/amount and the Storefront cart's actual pricing. Honor your storefront's
consent preferences for marketing and campaign capture independently of saving.

Before release, test guest saves, verified login merge, different customers/stores,
bad signatures, expired/repeated nonces, quota exhaustion, configured Markets, cart
failure and signed paid/refund webhooks on the merchant's headless storefront.
