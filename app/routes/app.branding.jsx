import { Form, useActionData, useLoaderData } from "react-router";
import { randomBytes } from "node:crypto";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { validateBranding, verifyPortalDomain, cnameTarget } from "../utils/branding.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import styles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  return { portal: await db.brandPortal.findUnique({ where: { shop: session.shop } }), target: cnameTarget() };
}
export async function action({ request }) {
  const { session, access } = await authenticate.admin(request), form = await request.formData();
  if (form.get("intent") === "verify") {
    const row = await db.brandPortal.findUnique({ where: { shop: session.shop } });
    if (!row || !await verifyPortalDomain(row)) return { error: "The ownership TXT and platform CNAME records did not both match. Check DNS and try again." };
    const changed = await db.brandPortal.updateMany({ where: { id: row.id, shop: session.shop, domain: row.domain, challenge: row.challenge }, data: { verifiedUntil: new Date(Date.now() + 7 * 86400000) } });
    return changed.count ? { success: true } : { error: "Domain settings changed. Verify the new records." };
  }
  if (form.get("intent") !== "save") throw new Response("Invalid action", { status: 400 });
  const values = validateBranding(form);
  if (values.domain && values.domain === cnameTarget()) return { error: "Use your own subdomain, not the platform hostname." };
  try { await withWishlistLock(session.shop, async tx => {
    const existing = await tx.brandPortal.findUnique({ where: { shop: session.shop } });
    const changed = existing?.domain !== values.domain, proof = changed || !existing ? { challenge: randomBytes(24).toString("hex"), verifiedUntil: null } : {};
    await tx.brandPortal.upsert({ where: { shop: session.shop }, create: { shop: session.shop, ...values, ...proof }, update: { ...values, ...proof } });
    await tx.auditEntry.create({ data: { shop: session.shop, actor: access?.staffId || "shop-admin", action: "brand_portal_saved", target: "branding", details: { enabled: values.enabled, domainChanged: changed } } });
  }); } catch (error) {
    if (error?.code !== "P2002") throw error;
    return { error: "This domain is already used by another store. Choose a different subdomain." };
  }
  return { success: true };
}
export default function Branding() {
  const { portal, target } = useLoaderData(), result = useActionData();
  return <s-page heading="White-label Branding"><div className="settings-dashboard-container"><div className="settings-header"><h1 className="settings-title">Branded Wishlist Sharing</h1><p className="settings-subtitle">Show public shared lists with your brand and verified custom domain.</p></div>{result?.error && <s-banner tone="critical">{result.error}</s-banner>}{result?.success && <s-banner tone="success">Branding settings saved.</s-banner>}<s-section heading="Public branding"><p>This brands the public shared-list page. Shopify Admin, checkout and private wishlist authentication remain Shopify surfaces.</p><Form method="post"><input type="hidden" name="intent" value="save" />{[["name", "Public brand name", portal?.name || "Wishlist"], ["logoUrl", "Public HTTPS logo URL (optional)", portal?.logoUrl || ""], ["accent", "Brand color", portal?.accent || "#5c6ac4"], ["domain", "Custom sharing domain (subdomain recommended)", portal?.domain || ""]].map(([name, label, value]) => <div className="premium-field-wrapper" key={name}><label className="input-label" htmlFor={`brand-${name}`}>{label}</label><input className="premium-settings-input" id={`brand-${name}`} name={name} defaultValue={value} type={name === "accent" ? "color" : "text"} maxLength={name === "logoUrl" ? 2048 : name === "name" ? 80 : 253} /></div>)}<p><label><input type="checkbox" name="enabled" defaultChecked={portal?.enabled || false} /> Enable verified branded public sharing</label></p><s-button type="submit" variant="primary">Save branding</s-button></Form></s-section><s-section heading="Domain verification"><p>Private lists are never exposed on a custom domain. DNS verification is valid for seven days; verify again to renew. Changing the domain revokes the old proof. Your hosting operator must configure routing and HTTPS certificates before this hostname can serve the app.</p>{portal?.domain && <><p>DNS CNAME: {portal.domain} → {target || "Platform CNAME target is not configured by the app operator."}</p><p>DNS TXT: _ad-wishlist.{portal.domain} = ad-wishlist={portal.challenge}</p><p>Verified until: {portal.verifiedUntil ? String(portal.verifiedUntil) : "Not verified"}</p><Form method="post"><input type="hidden" name="intent" value="verify" /><s-button type="submit">Verify DNS records</s-button></Form></>}</s-section></div></s-page>;
}
