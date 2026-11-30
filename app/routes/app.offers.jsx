import { Form, useActionData, useLoaderData, useRevalidator } from "react-router";
import { useState } from "react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { requireIntegrationAccess } from "../utils/planLimit.server";
import { validateOfferPolicy, hasDiscountScope } from "../utils/recovery-offers.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import styles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const [settings, grants] = await Promise.all([db.settings.findUnique({ where: { shop: session.shop } }), db.recoveryOffer.count({ where: { shop: session.shop, createdAt: { gte: new Date(Date.now() - 30 * 86400000) } } })]);
  return { enabled: settings?.recoveryOfferEnabled || false, percent: settings?.recoveryOfferPercent || 10, hours: settings?.recoveryOfferLifetimeHours || 24, cap: settings?.recoveryOfferDailyCap || 10, access: hasDiscountScope(session.scope), grants };
}
export async function action({ request }) {
  const { session, access } = await authenticate.admin(request); await requireIntegrationAccess(session.shop);
  const policy = validateOfferPolicy(await request.formData());
  if (policy.recoveryOfferEnabled && !hasDiscountScope(session.scope)) return { error: "Grant discount access, then refresh before enabling automatic offers." };
  await withWishlistLock(session.shop, async tx => {
    await tx.settings.upsert({ where: { shop: session.shop }, create: { shop: session.shop, ...policy }, update: policy });
    await tx.auditEntry.create({ data: { shop: session.shop, actor: access?.staffId || "shop-admin", action: "recovery_offer_policy_saved", target: "offers", details: policy } });
  });
  return { success: true };
}
export default function Offers() {
  const settings = useLoaderData(), result = useActionData(), bridge = useAppBridge(), revalidator = useRevalidator(); const [error, setError] = useState("");
  async function requestAccess() { try { if (!bridge.scopes?.request) throw new Error("Open this app in Shopify Admin to grant access."); await bridge.scopes.request(["write_discounts"]); revalidator.revalidate(); } catch { setError("Discount access was not granted. Check that the latest app configuration is published, then try again."); } }
  return <s-page heading="Recovery Offers"><div className="settings-dashboard-container"><div className="settings-header"><h1 className="settings-title">Automatic Recovery Offers</h1><p className="settings-subtitle">Optionally include a limited discount in the three-day recovery reminder.</p></div>
    {(result?.error || error) && <s-banner tone="critical">{result?.error || error}</s-banner>}{result?.success && <s-banner tone="success">Offer policy saved.</s-banner>}
    <s-section heading="Discount access"><p>{settings.access ? "Discount access is granted." : "Optional Shopify discount access is required. Offers remain disabled until access and your policy are enabled."}</p>{!settings.access && <s-button onClick={requestAccess}>Grant discount access</s-button>}</s-section>
    <s-section heading="Offer limits"><p>Only the 72-hour reminder can include an offer. Codes apply to one saved variant and one customer, allow one redemption, cannot combine with other discounts, and expire after your chosen lifetime. At most one offer is reserved per customer in 30 days. The daily cap counts reservations, including failed attempts. When a limit is reached, the ordinary reminder continues without an offer.</p><Form method="post"><p><label><input type="checkbox" name="enabled" defaultChecked={settings.enabled} /> Enable automatic recovery discount creation</label></p>{[["recoveryOfferPercent", "Discount percentage", settings.percent, 30], ["recoveryOfferLifetimeHours", "Code lifetime (hours)", settings.hours, 72], ["recoveryOfferDailyCap", "Maximum reserved offers per UTC day", settings.cap, 100]].map(([name, label, value, max]) => <div className="premium-field-wrapper" key={name}><label className="input-label" htmlFor={name}>{label}</label><input className="premium-settings-input" id={name} name={name} type="number" min={1} max={max} defaultValue={value} required /></div>)}<s-button type="submit" variant="primary">Save offer policy</s-button></Form></s-section>
    <s-section heading="Email setup"><p>Enable recovery separately. Include discountCode, discountPercent, discountExpiresAt and discountUrl in your published reminder workflow/template, and handle blank values for reminders without an offer. Shopify checks eligibility at redemption. Disabling this policy stops new offers; already created codes remain valid until expiry or until you deactivate them in Shopify Discounts. Reserved offers in the last 30 days: {settings.grants}.</p></s-section>
  </div></s-page>;
}
