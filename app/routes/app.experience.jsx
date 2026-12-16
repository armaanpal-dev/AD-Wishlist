import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { customCssError } from "../utils/custom-css";
import styles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];

export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  return await db.customization.findUnique({ where: { shop: session.shop } }) || {};
}
export async function action({ request }) {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const customCss = String(form.get("customCss") || "");
  const cssError = customCssError(customCss);
  if (cssError) return { error: cssError };
  const updates = { customCss, floatingLauncher: form.get("floatingLauncher") === "on", wishlistDrawer: form.get("wishlistDrawer") === "on", stickyMobile: form.get("stickyMobile") === "on", recommendationsEnabled: form.get("recommendationsEnabled") === "on", guestCaptureEnabled: form.get("guestCaptureEnabled") === "on" };
  await db.customization.upsert({ where: { shop: session.shop }, create: { shop: session.shop, ...updates }, update: updates });
  return { success: true };
}
export default function Experience() {
  const settings = useLoaderData();
  const result = useActionData();
  const navigation = useNavigation();
  return <s-page heading="Storefront Experience"><div className="settings-dashboard-container"><div className="settings-header"><h1 className="settings-title">Wishlist Experience</h1><p className="settings-subtitle">Match your brand and make saved products easier to reach.</p></div>
    {result?.success && <s-banner tone="success">Experience settings saved.</s-banner>}{result?.error && <s-banner tone="critical">{result.error}</s-banner>}
    <Form method="post"><s-section heading="Quick access"><p><label><input type="checkbox" name="floatingLauncher" defaultChecked={settings.floatingLauncher} /> Show floating wishlist launcher</label></p><p><label><input type="checkbox" name="wishlistDrawer" defaultChecked={settings.wishlistDrawer} /> Open launcher as a slide-out wishlist</label></p><p><label><input type="checkbox" name="stickyMobile" defaultChecked={settings.stickyMobile} /> Keep product wishlist buttons visible on mobile</label></p></s-section>
      <s-section heading="Product recommendations"><label><input type="checkbox" name="recommendationsEnabled" defaultChecked={settings.recommendationsEnabled} /> Show recommendations in the wishlist drawer</label><p>Combines aggregate saved-together suggestions with Shopify related and complementary recommendations. Configure complementary products in Shopify Search &amp; Discovery. Recommendations link to current product pages so shoppers can choose their options.</p></s-section>
      <s-section heading="Guest email and sign-in"><label><input type="checkbox" name="guestCaptureEnabled" defaultChecked={settings.guestCaptureEnabled} /> Offer email updates and account sign-in after a guest saves a product</label><p>Newsletter subscriptions use Shopify consent form. Shoppers must sign in through Shopify to keep their wishlist across devices. Newsletter submission alone does not link an account. Enable customer accounts and the Wishlist Auto-Inject theme embed.</p></s-section>
      <s-section heading="Custom CSS"><label htmlFor="wishlist-custom-css">Storefront CSS</label><p>Use .wg-experience for quick-access controls, or your existing wishlist selectors.</p><textarea id="wishlist-custom-css" name="customCss" rows={12} maxLength={20000} defaultValue={settings.customCss || ""} style={{ width: "100%", fontFamily: "monospace" }} /></s-section>
      <s-button type="submit" variant="primary" disabled={navigation.state !== "idle"}>Save settings</s-button>
    </Form></div></s-page>;
}

