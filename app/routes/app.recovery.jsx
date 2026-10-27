import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { useState } from "react";
import db from "../db.server";
import { authenticate } from "../shopify.server";
import { requireIntegrationAccess } from "../utils/planLimit.server";
import { runRecovery } from "../utils/recovery.server";
import { validEmail } from "../utils/email.server";
import { resolveEmailSettings } from "../utils/brevo-config.server";
import styles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const [saved, jobs] = await Promise.all([db.settings.findUnique({ where: { shop: session.shop } }), db.recoveryJob.groupBy({ by: ["status"], where: { shop: session.shop }, _count: { _all: true } })]);
  const settings = resolveEmailSettings(saved, session.shop);
  return { enabled: settings?.recoveryEnabled || false, connected: Boolean(settings?.klaviyoPrivateKey), brevoConnected: Boolean(settings?.brevoApiKey), provider: settings?.recoveryProvider || "shopify", sender: settings?.emailSender || "", senderName: settings?.emailSenderName || "Wishlist Growth", jobs };
}
export async function action({ request }) {
  const { session } = await authenticate.admin(request);
  await requireIntegrationAccess(session.shop);
  const form = await request.formData();
  if (form.get("intent") === "run") return { result: await runRecovery(session.shop) };
  if (form.get("intent") !== "save") throw new Response("Invalid action", { status: 400 });
  const enabled = form.get("enabled") === "on";
  const settings = resolveEmailSettings(await db.settings.findUnique({ where: { shop: session.shop } }), session.shop);
  const provider = String(form.get("provider") || "shopify");
  if (!["shopify", "klaviyo", "brevo"].includes(provider)) return { error: "Choose Shopify, Klaviyo, or Brevo." };
  const key = String(form.get("brevoApiKey") || "").trim();
  if (key.length > 512) return { error: "Invalid API key." };
  const sender = String(form.get("sender") || "").trim();
  const senderName = String(form.get("senderName") || "Wishlist Growth").trim();
  if (senderName.length > 100 || (sender && !validEmail(sender))) return { error: "Enter a valid sender email and a name of at most 100 characters." };
  if (enabled && provider === "klaviyo" && !settings?.klaviyoPrivateKey) return { error: "Connect Klaviyo in Settings before enabling recovery." };
  if (enabled && provider === "brevo" && (!(key || settings?.brevoApiKey) || !validEmail(sender))) return { error: "Add a Brevo API key and verified sender email before enabling recovery." };
  const updates = { recoveryEnabled: enabled, recoveryProvider: provider, ...(provider === "brevo" ? { emailSender: sender, emailSenderName: senderName, ...(key ? { brevoApiKey: key } : {}) } : {}), ...(provider === "shopify" && enabled ? { shopifyFlowEnabled: true } : {}) };
  await db.settings.upsert({ where: { shop: session.shop }, create: { shop: session.shop, ...updates }, update: updates });
  return { success: true };
}
export default function Recovery() {
  const { enabled, connected, brevoConnected, provider, sender, senderName, jobs } = useLoaderData(); const result = useActionData(); const navigation = useNavigation();
  const [selectedProvider, setSelectedProvider] = useState(provider || "shopify");
  return <s-page heading="Wishlist Recovery"><div className="settings-dashboard-container"><div className="settings-header"><h1 className="settings-title">Recovery Campaigns</h1><p className="settings-subtitle">Bring subscribed shoppers back to the products they saved.</p></div>
    {result?.error && <s-banner tone="critical">{result.error}</s-banner>}{result?.success && <s-banner tone="success">Recovery settings saved.</s-banner>}{result?.result && <s-banner tone="info">Accepted by email provider: {result.result.sent}. Skipped: {result.result.skipped}. Failed: {result.result.failed}.{result.result.disabled ? " Recovery is disabled or unavailable on this plan." : ""}</s-banner>}
    <s-section heading="Reminder sequence"><p>New signed-in customer saves schedule reminders after 1 hour, 24 hours, 3 days, and 7 days. Removed and purchased items are suppressed. Each send checks the customer&apos;s current email marketing consent.</p>
    <p>Shopify Messaging (formerly Shopify Email) is the default email option. No separate email API key is required.</p>
    <p>Install Shopify Flow and Shopify Messaging. Create and publish a Flow workflow with the Wishlist reminder ready trigger. Branch on recoveryHours (1, 24, 72, or 168), then use Send marketing email with your chosen email template. The app already schedules the delay; do not add another wait to this workflow.</p>
    <p>Use one recovery sequence per store. Disable older Added to Wishlist reminder workflows if you use this scheduled sequence to avoid duplicate emails. Trigger acceptance does not confirm a workflow is published or that an email was delivered; check Flow runs and Messaging activity.</p>
    <div className="config-card"><Form method="post"><input type="hidden" name="intent" value="save" /><div className="premium-field-wrapper"><label className="input-label" htmlFor="recovery-provider">Email provider</label><select className="premium-settings-input" id="recovery-provider" name="provider" value={selectedProvider} onChange={event => setSelectedProvider(event.target.value)}><option value="shopify">Shopify Messaging + Flow</option><option value="klaviyo">Klaviyo events (optional)</option><option value="brevo">Brevo direct email (optional)</option></select></div>
    {selectedProvider === "brevo" && <><div className="premium-field-wrapper"><label className="input-label" htmlFor="brevo-key">Brevo API key</label><input className="premium-settings-input" id="brevo-key" name="brevoApiKey" type="password" autoComplete="new-password" placeholder={brevoConnected ? "Saved - leave blank to keep" : "Enter API key"} /></div>
    <div className="premium-field-wrapper"><label className="input-label" htmlFor="recovery-sender">Verified sender email</label><input className="premium-settings-input" id="recovery-sender" name="sender" type="email" defaultValue={sender || ""} /></div>
    <div className="premium-field-wrapper"><label className="input-label" htmlFor="recovery-sender-name">Sender name</label><input className="premium-settings-input" id="recovery-sender-name" name="senderName" maxLength={100} defaultValue={senderName || "Wishlist Growth"} /></div>
    <p><a href="https://app.brevo.com/" target="_blank" rel="noreferrer">Create or open your Brevo account</a> and verify your sender before enabling direct emails.</p></>}
    {selectedProvider === "klaviyo" && <p>{connected ? "Klaviyo connected." : "Connect Klaviyo in Settings."} Configure Wishlist Reminder and Abandoned Wishlist Alert flows, using recoveryHours for each stage.</p>}
    <label><input type="checkbox" name="enabled" defaultChecked={enabled} /> Enable reminders for new customer saves</label><p><s-button type="submit" variant="primary" disabled={navigation.state !== "idle"}>Save settings</s-button></p></Form></div></s-section>
    <s-section heading="Queue"><p>A scheduled worker must run regularly for automatic delivery.</p>{jobs.map(row => <p key={row.status}>{row.status}: {row._count._all}</p>)}<Form method="post"><input type="hidden" name="intent" value="run" /><s-button type="submit" disabled={navigation.state !== "idle" || !enabled}>Process due reminders</s-button></Form></s-section>
  </div></s-page>;
}
