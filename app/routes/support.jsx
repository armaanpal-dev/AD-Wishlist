import { useLoaderData } from "react-router";
import { PublicPage } from "../components/PublicPage";
import { publicInfo } from "../utils/public-info.server";

export const meta = () => [{ title: "AD Wishlist help and support" }];
export const loader = () => publicInfo();

export default function Support() {
  const info = useLoaderData();
  return <PublicPage title="AD Wishlist help and support" info={info}>
    <h2>Set up your storefront</h2>
    <ol><li>Open AD Wishlist in Shopify Admin and choose Storefront → Appearance.</li><li>Choose Enable Wishlist App Embed, turn on Wishlist Auto-Inject in the theme editor, then save.</li><li>Choose Customize Wishlist Page, add the Wishlist Page app block to the page template, then save. Add a link to the wishlist page to your store navigation.</li><li>For new customer accounts, open Shopify&apos;s customer account editor. Add AD Wishlist to Profile and, if using loyalty, the loyalty block to Orders. Save the editor.</li></ol>
    <h2>Wishlist emails</h2>
    <p>Choose a paid plan, then open Marketing → Email marketing. Connect your own Brevo account and choose a sender verified in Brevo. Turn on each email you want to send. Brevo account availability, sending limits and charges are separate from AD Wishlist. Emails go to signed-in shoppers with the required email marketing permission; check the skipped-item reasons if a reminder does not send.</p>
    <p>New newsletter signups use Shopify&apos;s form. If your store requires confirmation, the shopper must complete that step before marketing emails can send. An unsubscribe link stops wishlist emails. Other store email subscriptions are managed by the store.</p>
    <h2>Plans, limits and cancellation</h2>
    <p>Open Plans → Plans &amp; billing to choose or change a plan on Shopify&apos;s hosted page. Free includes 49 wishlist saves per month. Removing items does not refund previously used saves. Shopify confirms prices, trials and when plan changes take effect. A scheduled cancellation or downgrade keeps the effective paid plan until Shopify reports that the change has taken effect.</p>
    <h2>Privacy requests</h2>
    <p>Use Shopify&apos;s customer data request process. When an export is available, Data requests appears in AD Wishlist&apos;s Customers menu. Download the export and deliver it through your verified customer support process. See the <a href="/privacy">privacy policy</a> for more details.</p>
    <h2>Get help</h2>
    <p>Send the store domain, the affected page, steps to reproduce and an approximate time. Do not send passwords, API keys, access tokens or customer exports. If you need to show an error screenshot, hide customer information first. For order, delivery or store-wide marketing questions, shoppers should contact the store.</p>
  </PublicPage>;
}
