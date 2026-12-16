import { randomBytes } from "node:crypto";
import { hasIntegrationAccess } from "./planLimit.server";
import { sendingStatus } from "./marketing-emails.server";

// The shopper's own "Email me about my saved items" choice on the storefront. "On" needs both
// the store's email permission in Shopify and no earlier unsubscribe from wishlist emails.
const CUSTOMER_STATE = `#graphql
  query WishlistEmailState($id: ID!) { customer(id: $id) { defaultEmailAddress { emailAddress marketingState } } }`;
const SUBSCRIBE = `#graphql
  mutation WishlistEmailSubscribe($input: CustomerEmailMarketingConsentUpdateInput!) {
    customerEmailMarketingConsentUpdate(input: $input) { customer { defaultEmailAddress { marketingState } } userErrors { field message } }
  }`;
// Waiting for a confirmation email, invalid and redacted addresses are left to Shopify.
const CAN_CHOOSE = ["SUBSCRIBED", "NOT_SUBSCRIBED", "UNSUBSCRIBED"];

const gid = customerId => `gid://shopify/Customer/${customerId}`;
const wishlistsOf = (client, shop, customerId) => client.wishlist.findMany({ where: { shop, customerId: { in: [customerId, gid(customerId)] } },
  select: { id: true, emailPreference: { select: { subscribed: true } } } });

async function marketingState(admin, customerId) {
  const json = await (await admin.graphql(CUSTOMER_STATE, { variables: { id: gid(customerId) } })).json();
  if (json.errors?.length) throw new Error("Customer unavailable");
  return json.data?.customer?.defaultEmailAddress?.marketingState || null;
}

// What the storefront shows: nothing, or a box that is on or off. "ask" allows the box that
// opens after a save, which is only for shoppers who never made a choice.
export async function emailUpdates({ client, admin, shop, customerId }) {
  const hidden = { show: false };
  if (!customerId) return hidden;
  const [settings, active, wishlists] = await Promise.all([
    client.settings.findUnique({ where: { shop } }),
    client.emailAutomation.findFirst({ where: { shop, active: true }, select: { id: true } }),
    wishlistsOf(client, shop, customerId),
  ]);
  // Never ask for emails the store cannot send.
  if (!settings || settings.marketingAskShoppers === false || !active || !wishlists.length || !sendingStatus(settings).ready) return hidden;
  if (!await hasIntegrationAccess(shop)) return hidden;
  const state = await marketingState(admin, customerId);
  if (!CAN_CHOOSE.includes(state)) return hidden;
  const stopped = wishlists.some(wishlist => wishlist.emailPreference?.subscribed === false);
  return { show: true, on: state === "SUBSCRIBED" && !stopped, ask: state === "NOT_SUBSCRIBED" && !stopped, state };
}

async function savePreference(client, wishlists, subscribed) {
  for (const { id } of wishlists) await client.emailPreference.upsert({ where: { wishlistId: id }, update: { subscribed }, create: { wishlistId: id, subscribed, unsubscribeToken: randomBytes(24).toString("hex") } });
}

export async function setEmailUpdates({ client, admin, shop, customerId, on }) {
  if (!on) {
    // The same as the unsubscribe link in the emails. It works even when the box is switched off.
    await savePreference(client, await wishlistsOf(client, shop, customerId), false);
    return { on: false };
  }
  const current = await emailUpdates({ client, admin, shop, customerId });
  if (!current.show) return { error: "unavailable" };
  if (current.state !== "SUBSCRIBED") {
    const json = await (await admin.graphql(SUBSCRIBE, { variables: { input: { customerId: gid(customerId), emailMarketingConsent: { marketingState: "SUBSCRIBED", marketingOptInLevel: "SINGLE_OPT_IN" } } } })).json();
    const result = json.data?.customerEmailMarketingConsentUpdate;
    if (json.errors?.length || !result || result.userErrors?.length) throw new Error("Subscription refused");
  }
  await savePreference(client, await wishlistsOf(client, shop, customerId), true);
  return { on: true };
}
