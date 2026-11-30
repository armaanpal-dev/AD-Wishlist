import { Form, useActionData, useLoaderData } from "react-router";
import { randomBytes } from "node:crypto";
import db from "../db.server";
import { authenticate } from "../shopify.server";
import { credentialVaultReady, sealCredential } from "../utils/credential-vault.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import styles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const row = await db.settings.findUnique({ where: { shop: session.shop }, select: { headlessEnabled: true, headlessKeyEncrypted: true, posEnabled: true, posUserIds: true } });
  return { shop: session.shop, headlessEnabled: row?.headlessEnabled || false, headlessConnected: Boolean(row?.headlessKeyEncrypted), posEnabled: row?.posEnabled || false, posUsers: Array.isArray(row?.posUserIds) ? row.posUserIds.join(", ") : "", vaultReady: credentialVaultReady() };
}
export async function action({ request }) {
  const { session, access } = await authenticate.admin(request), form = await request.formData(), intent = form.get("intent");
  let values, secret;
  if (intent === "headless") {
    const enabled = form.get("enabled") === "on", rotate = form.get("rotate") === "on";
    if ((rotate || enabled) && !credentialVaultReady()) return { error: "Configure server credential encryption before enabling access or generating a key." };
    const current = await db.settings.findUnique({ where: { shop: session.shop }, select: { headlessKeyEncrypted: true } });
    if (enabled && !rotate && !current?.headlessKeyEncrypted) return { error: "Generate a server key before enabling Hydrogen access." };
    secret = rotate ? randomBytes(32).toString("base64url") : null;
    values = { headlessEnabled: enabled, ...(secret ? { headlessKeyEncrypted: sealCredential(secret, session.shop, "headless") } : {}) };
  } else if (intent === "pos") {
    const users = [...new Set(String(form.get("users") || "").split(/[\s,]+/).filter(Boolean))];
    if (users.length > 100 || users.some(id => !/^[1-9]\d{0,31}$/.test(id)) || form.get("enabled") === "on" && !users.length) return { error: "Enter up to 100 numeric authenticated POS user IDs before enabling access." };
    values = { posEnabled: form.get("enabled") === "on", posUserIds: users };
  } else throw new Response("Invalid action", { status: 400 });
  await withWishlistLock(session.shop, async tx => {
    await tx.settings.upsert({ where: { shop: session.shop }, create: { shop: session.shop, ...values }, update: values });
    await tx.auditEntry.create({ data: { shop: session.shop, actor: access?.staffId || "shop-admin", action: `connection_${intent}_updated`, target: "connections", details: { enabled: intent === "pos" ? values.posEnabled : values.headlessEnabled, rotated: Boolean(secret) } } });
  });
  return { success: true, ...(secret ? { serverKey: secret } : {}) };
}
export default function Connections() {
  const value = useLoaderData(), result = useActionData();
  return <s-page heading="Storefront Connections"><div className="settings-dashboard-container"><div className="settings-header"><h1 className="settings-title">POS &amp; Hydrogen Connections</h1><p className="settings-subtitle">Connect authenticated staff and your trusted headless storefront server.</p></div>
    {result?.error && <s-banner tone="critical">{result.error}</s-banner>}{result?.success && <s-banner tone="success">Connection settings saved.</s-banner>}{result?.serverKey && <s-section heading="New server key"><p>This key is shown only in this save response. Store it in your Hydrogen server secret storage. It grants trusted server access to customers in this shop; never put it in browser code, logs, URLs or a public repository.</p><label htmlFor="generated-server-key">Server key</label><input className="premium-settings-input" id="generated-server-key" value={result.serverKey} readOnly type="password" autoComplete="off" /></s-section>}
    <s-section heading="Hydrogen / headless"><p>Shop: {value.shop}. {value.headlessConnected ? "A server key is saved." : "No server key is saved."} {value.vaultReady ? "Credential encryption is configured." : "Configure credential encryption on the app server before generating a key."}</p><p>Your server must derive customer identity from a verified Shopify customer-account session and manage a private guest-session cookie. Requests use an HMAC signature, one-minute timestamp and single-use nonce. Never let browser input choose the signed customer identity. Use the supplied server adapter and setup guide in integrations/hydrogen. Country-specific prices and availability come from your Storefront API context.</p><Form method="post"><input type="hidden" name="intent" value="headless" /><p><label><input type="checkbox" name="enabled" defaultChecked={value.headlessEnabled} /> Enable trusted server wishlist access</label></p><p><label><input type="checkbox" name="rotate" /> Generate or rotate the server key (previous key stops working)</label></p><s-button type="submit" variant="primary">Save headless connection</s-button></Form></s-section>
    <s-section heading="Shopify POS"><p>Only approved authenticated POS users can read or change a selected customer&apos;s wishlist. This permission belongs to the authenticated POS account, not the staff member currently using a PIN. Install the POS extension and test it on a device after publication.</p><Form method="post"><input type="hidden" name="intent" value="pos" /><label className="input-label" htmlFor="pos-users">Approved POS user IDs (comma-separated)</label><textarea className="premium-settings-input" id="pos-users" name="users" defaultValue={value.posUsers} maxLength={3300} /><p><label><input type="checkbox" name="enabled" defaultChecked={value.posEnabled} /> Enable approved POS user access</label></p><s-button type="submit" variant="primary">Save POS access</s-button></Form></s-section>
  </div></s-page>;
}
