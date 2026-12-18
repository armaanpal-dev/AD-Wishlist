import { useLoaderData } from "react-router";
import { PublicPage } from "../components/PublicPage";
import { publicInfo } from "../utils/public-info.server";

export const meta = () => [{ title: "AD Wishlist service terms" }];
export const loader = () => publicInfo();

export default function Terms() {
  const info = useLoaderData();
  return <PublicPage title="AD Wishlist service terms" info={info}>
    <p>Last updated: December 17, 2026.</p>
    <h2>Using the app</h2>
    <p>AnotherDev provides AD Wishlist for Shopify stores. Its wishlist, analytics, marketing and loyalty features depend on your selected plan and store configuration. Use the app only for stores, content and accounts you are authorized to manage. The merchant controls storefront activation, messaging and connected accounts, and must obtain the permissions required for customer data and marketing.</p>
    <h2>Subscriptions and connected services</h2>
    <p>Shopify&apos;s hosted plan page confirms prices, billing intervals, trials and when changes take effect. Manage or cancel your plan there. Uninstalling removes the app and starts its data cleanup. Services such as Brevo are separately provided and may require an account, sender verification or additional fees. Their terms and availability also apply.</p>
    <h2>Feature availability and reports</h2>
    <p>Provider acceptance of a request does not guarantee email delivery or advertising results. Reports describe recorded app activity and attribution; they do not establish incremental sales, audited profit or guaranteed future performance. Features available only in selected previews are not generally available unless stated in the app listing.</p>
    <h2>Privacy and help</h2>
    <p>The <a href="/privacy">AD Wishlist privacy policy</a> explains data handling. See <a href="/support">Help &amp; support</a> for setup and developer contact details. Shopify&apos;s applicable platform and billing terms also apply.</p>
  </PublicPage>;
}
