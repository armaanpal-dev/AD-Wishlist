import '@shopify/ui-extensions';

//@ts-expect-error Module declaration augments the JavaScript extension entry point.
declare module './src/OrderStatusBlock.jsx' {
  const shopify: import('@shopify/ui-extensions/customer-account.profile.block.render').Api;
  const globalThis: { shopify: typeof shopify };
}
