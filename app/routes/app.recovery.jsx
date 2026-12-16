import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { useState } from "react";
import db from "../db.server";
import { authenticate } from "../shopify.server";
import { requireIntegrationAccess } from "../utils/planLimit.server";
import { runRecovery } from "../utils/recovery.server";
import { validEmail } from "../utils/email.server";
import { resolveEmailSettings } from "../utils/brevo-config.server";
import { sealBrevoKey } from "../utils/brevo-account.server";
import { mailchimpConfigured, omnisendConfigured } from "../utils/recovery-providers.server";
import { smsConfigured, validSmsPhone, validTwilioAccount, validTwilioToken } from "../utils/sms.server";
import { credentialVaultReady, sealCredential } from "../utils/credential-vault.server";
import { pushKeys } from "../utils/push.server";
import { runProductAlerts } from "../utils/product-alerts.server";
import styles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const [saved, jobs] = await Promise.all([db.settings.findUnique({ where: { shop: session.shop } }), db.recoveryJob.groupBy({ by: ["status"], where: { shop: session.shop }, _count: { _all: true } })]);
  const settings = resolveEmailSettings(saved, session.shop);
  return { guestRecoveryEnabled: Boolean(settings?.guestRecoveryEnabled), enabled: settings?.recoveryEnabled || false, connected: Boolean(settings?.klaviyoPrivateKey), brevoConnected: Boolean(settings?.brevoApiKey), mailchimpConnected: mailchimpConfigured(settings?.mailchimpApiKey, settings?.mailchimpAudienceId), mailchimpAudienceId: settings?.mailchimpAudienceId || "", omnisendConnected: omnisendConfigured(settings?.omnisendApiKey), smsConnected: smsConfigured(settings), smsVaultReady: credentialVaultReady(), pushReady: Boolean(pushKeys()), provider: settings?.recoveryProvider || "shopify", sender: settings?.emailSender || "", senderName: settings?.emailSenderName || "AD Wishlist", jobs };
}
export async function action({ request }) {
  const { session } = await authenticate.admin(request);
  await requireIntegrationAccess(session.shop);
  const form = await request.formData();
  if (form.get("intent") === "alerts") return { result: await runProductAlerts(session.shop) };
  if (form.get("intent") === "run") return { result: await runRecovery(session.shop) };
  if (form.get("intent") !== "save") throw new Response("Invalid action", { status: 400 });
  const enabled = form.get("enabled") === "on";
  const settings = resolveEmailSettings(await db.settings.findUnique({ where: { shop: session.shop } }), session.shop);
  const provider = String(form.get("provider") || "shopify");
  if (!["shopify", "klaviyo", "brevo", "mailchimp", "omnisend", "twilio", "push"].includes(provider)) return { error: "Choose a supported recovery provider." };
  if (enabled && provider === "push" && !pushKeys()) return { error: "The app operator must configure browser push keys and credential encryption first." };
  const providerUpdates = {};
  const guestRecoveryEnabled = form.get("guestRecoveryEnabled") === "on";
  if (guestRecoveryEnabled && (!enabled || ["push", "twilio"].includes(provider))) return { error: "Enable an email recovery provider before enabling guest email recovery." };
  if (provider === "twilio") {
    const account = String(form.get("twilioAccountSid") || "").trim(), from = String(form.get("twilioFrom") || "").trim(), token = String(form.get("twilioToken") || "").trim();
    const clear = form.get("clearProviderKey") === "on";
    if (clear && enabled) return { error: "Disable reminders before disconnecting SMS." };
    if (account && !validTwilioAccount(account) || from && !validSmsPhone(from) || token && !validTwilioToken(token)) return { error: "Enter a valid Twilio account SID, auth token and international sender number." };
    if (token && !credentialVaultReady()) return { error: "The app operator must configure credential encryption before connecting SMS." };
    if (settings?.twilioAccountSid && account && account !== settings.twilioAccountSid && !token && !clear) return { error: "Provide a new auth token when changing the Twilio account." };
    Object.assign(providerUpdates, clear ? { twilioAccountSid: null, twilioFrom: null, twilioTokenEncrypted: null } : { twilioAccountSid: account || settings?.twilioAccountSid || null, twilioFrom: from || settings?.twilioFrom || null, twilioTokenEncrypted: token ? sealCredential(token, session.shop, "twilio") : settings?.twilioTokenEncrypted || null });
    if (enabled && (!smsConfigured(providerUpdates) || !credentialVaultReady())) return { error: "Connect SMS and configure credential encryption before enabling reminders." };
  }
  if (provider === "mailchimp") {
    const input = String(form.get("mailchimpApiKey") || "").trim(), audience = String(form.get("mailchimpAudienceId") || "").trim().toLowerCase();
    const savedKey = form.get("clearProviderKey") === "on" ? null : input || settings?.mailchimpApiKey;
    if (savedKey && !mailchimpConfigured(savedKey, audience)) return { error: "Enter a valid Mailchimp API key and audience ID." };
    if (enabled && !mailchimpConfigured(savedKey, audience)) return { error: "Configure Mailchimp before enabling recovery." };
    Object.assign(providerUpdates, { mailchimpApiKey: savedKey || null, mailchimpAudienceId: audience });
  }
  if (provider === "omnisend") {
    const input = String(form.get("omnisendApiKey") || "").trim(), savedKey = form.get("clearProviderKey") === "on" ? null : input || settings?.omnisendApiKey;
    if (savedKey && !omnisendConfigured(savedKey)) return { error: "Enter a valid Omnisend API key." };
    if (enabled && !omnisendConfigured(savedKey)) return { error: "Configure Omnisend before enabling recovery." };
    Object.assign(providerUpdates, { omnisendApiKey: savedKey || null });
  }
  const key = String(form.get("brevoApiKey") || "").trim();
  if (key.length > 512) return { error: "Invalid API key." };
  if (key && !credentialVaultReady()) return { error: "The app operator must configure credential encryption before connecting Brevo." };
  const sender = String(form.get("sender") || "").trim();
  const senderName = String(form.get("senderName") || "AD Wishlist").trim();
  if (senderName.length > 100 || (sender && !validEmail(sender))) return { error: "Enter a valid sender email and a name of at most 100 characters." };
  if (enabled && provider === "klaviyo" && !settings?.klaviyoPrivateKey) return { error: "Connect Klaviyo in Settings before enabling recovery." };
  if (enabled && provider === "brevo" && (!(key || settings?.brevoApiKey) || !validEmail(sender))) return { error: "Add a Brevo API key and verified sender email before enabling recovery." };
  const updates = { recoveryEnabled: enabled, guestRecoveryEnabled, recoveryProvider: provider, ...providerUpdates, ...(provider === "brevo" ? { emailSender: sender, emailSenderName: senderName, ...(key ? { brevoApiKey: sealBrevoKey(key, session.shop) } : {}) } : {}), ...((provider === "shopify" || guestRecoveryEnabled) && enabled ? { shopifyFlowEnabled: true } : {}) };
  await db.settings.upsert({ where: { shop: session.shop }, create: { shop: session.shop, ...updates }, update: updates });
  return { success: true };
}
export default function Recovery() {
  const { enabled, guestRecoveryEnabled, connected, brevoConnected, mailchimpConnected, mailchimpAudienceId, omnisendConnected, smsConnected, smsVaultReady, pushReady, provider, sender, senderName, jobs } = useLoaderData(); const result = useActionData(); const navigation = useNavigation();
  const [selectedProvider, setSelectedProvider] = useState(provider || "shopify");
  return <s-page heading="Wishlist Recovery"><div className="settings-dashboard-container"><div className="settings-header"><h1 className="settings-title">Recovery Campaigns</h1><p className="settings-subtitle">Bring subscribed shoppers back to the products they saved.</p></div>
    {result?.error && <s-banner tone="critical">{result.error}</s-banner>}{result?.success && <s-banner tone="success">Recovery settings saved.</s-banner>}{result?.result && <s-banner tone="info">Accepted by recovery provider: {result.result.sent}. Skipped: {result.result.skipped}. Failed: {result.result.failed}.{result.result.disabled ? " Recovery is disabled or unavailable on this plan." : ""}</s-banner>}
    <s-section heading="Reminder sequence"><p>New signed-in customer saves schedule reminders after 1 hour, 24 hours, 3 days, and 7 days. Removed and purchased items are suppressed. Each send checks the customer&apos;s current consent for the selected channel. Email permission never grants SMS permission.</p>
    <p>Shopify Messaging (formerly Shopify Email) is the default email option. No separate email API key is required.</p>
    <p>Optional guest email recovery requires the separate Wishlist guest verification Flow trigger and a published Shopify Messaging email containing verificationUrl. Links expire after 30 minutes and confirm only the guest list, without exposing the recipient&apos;s customer account. Existing subscribed contacts qualify; entering an email never changes its subscription. Enable guest capture in Storefront Experience to show the request control.</p>
    <p>Install Shopify Flow and Shopify Messaging. Create and publish a Flow workflow with the Wishlist reminder ready trigger. Branch on recoveryHours (1, 24, 72, or 168), then use Send marketing email with your chosen email template. The app already schedules the delay; do not add another wait to this workflow.</p>
    <p>Use one recovery sequence per store. Disable older Added to Wishlist reminder workflows if you use this scheduled sequence to avoid duplicate emails. Trigger acceptance does not confirm a workflow is published or that an email was delivered; check Flow runs and Messaging activity.</p>
    {["twilio", "push"].includes(selectedProvider) && <p>SMS and browser push share a limit of one reminder attempt per customer in 24 hours and ten attempts per store per UTC day. Reservations include failed or interrupted sends. Later stages or other items exceeding a limit are skipped. The cap counts jobs, not SMS segments, device notifications or monetary cost.</p>}
    <div className="config-card"><Form method="post"><input type="hidden" name="intent" value="save" /><div className="premium-field-wrapper"><label className="input-label" htmlFor="recovery-provider">Recovery provider</label><select className="premium-settings-input" id="recovery-provider" name="provider" value={selectedProvider} onChange={event => setSelectedProvider(event.target.value)}><option value="shopify">Shopify Messaging + Flow</option><option value="klaviyo">Klaviyo events (optional)</option><option value="brevo">Brevo direct email (optional)</option><option value="mailchimp">Mailchimp events (optional)</option><option value="omnisend">Omnisend events (optional)</option><option value="twilio">Twilio SMS (optional)</option><option value="push">Browser push (optional)</option></select></div>
    {selectedProvider === "push" && <><p>{pushReady ? "Browser push is configured." : "The app operator must configure browser push keys and credential encryption before enabling reminders."}</p><p>Browser push replaces the email recovery sequence. Signed-in shoppers must explicitly enable browser reminders and grant notification permission. Each account can register up to three browsers; consent expires after 90 days. Disabling browser reminders in the wishlist removes all registered browsers for that account.</p><p>Up to four reminder stages per saved item. Removed and purchased items are suppressed. Provider acceptance does not confirm delivery. Attempts are not automatically repeated once sending starts. Browser support and service worker registration must be verified on your installed storefront; iOS may require a home-screen web app. Price-drop, back-in-stock and low-stock alerts follow the alert preferences in Settings. Recovery coupons are not included.</p></>}
    {selectedProvider === "twilio" && <><p>{smsConnected ? "SMS credentials saved. Leave fields blank to keep them." : "Connect your SMS sender before enabling reminders."}</p>{!smsVaultReady && <s-banner tone="warning">The app operator must configure credential encryption before connecting SMS.</s-banner>}<div className="premium-field-wrapper"><label className="input-label" htmlFor="twilio-account">Twilio account SID</label><input className="premium-settings-input" id="twilio-account" name="twilioAccountSid" autoComplete="off" maxLength={34} /></div><div className="premium-field-wrapper"><label className="input-label" htmlFor="twilio-token">Twilio auth token</label><input className="premium-settings-input" id="twilio-token" name="twilioToken" type="password" autoComplete="new-password" maxLength={32} /></div><div className="premium-field-wrapper"><label className="input-label" htmlFor="twilio-from">SMS sender number (international format)</label><input className="premium-settings-input" id="twilio-from" name="twilioFrom" type="tel" placeholder="+ followed by country code and number" maxLength={16} /></div><p>SMS replaces the email recovery sequence. Only customers with current Shopify SMS marketing consent qualify. Up to four stages may be sent for each saved item. SMS charges and sender registration apply through Twilio. Native recovery discount offers are not included in SMS.</p><p>Messages include the store name, product link and STOP instructions. Accepted means queued by Twilio; delivery is not confirmed. SMS attempts are not automatically retried after a send starts, because a timeout can still result in a charged message. Review failed attempts in Twilio before taking action.</p><label><input type="checkbox" name="clearProviderKey" /> Disconnect SMS (disable reminders first)</label></>}
    {selectedProvider === "mailchimp" && <><div className="premium-field-wrapper"><label className="input-label" htmlFor="mailchimp-key">Mailchimp API key</label><input className="premium-settings-input" id="mailchimp-key" name="mailchimpApiKey" type="password" autoComplete="new-password" placeholder={mailchimpConnected ? "Saved - leave blank to keep" : "Enter API key"} /></div><div className="premium-field-wrapper"><label className="input-label" htmlFor="mailchimp-audience">Mailchimp audience ID</label><input className="premium-settings-input" id="mailchimp-audience" name="mailchimpAudienceId" defaultValue={mailchimpAudienceId || ""} maxLength={32} /></div><p>Publish a Customer Journey triggered by wishlist_reminder and branch on recoveryHours. Only existing subscribed members of this audience receive events. API and automation availability depend on your Mailchimp plan.</p></>}
    {selectedProvider === "omnisend" && <><div className="premium-field-wrapper"><label className="input-label" htmlFor="omnisend-key">Omnisend API key</label><input className="premium-settings-input" id="omnisend-key" name="omnisendApiKey" type="password" autoComplete="new-password" placeholder={omnisendConnected ? "Saved - leave blank to keep" : "Enter API key"} /></div><p>Grant contacts.read and event access. Publish an automation for the custom Wishlist Reminder event and branch on recoveryHours. Only existing email-subscribed contacts receive events; subscription status is never changed.</p></>}
    {["mailchimp", "omnisend"].includes(selectedProvider) && <><p><label><input type="checkbox" name="clearProviderKey" /> Remove this provider key (disable reminders first)</label></p><p>Events accepted by a provider do not prove delivery. Retries can duplicate automation events; use jobId in your workflow controls. No customer is automatically subscribed.</p></>}
    {selectedProvider === "brevo" && <><div className="premium-field-wrapper"><label className="input-label" htmlFor="brevo-key">Brevo API key</label><input className="premium-settings-input" id="brevo-key" name="brevoApiKey" type="password" autoComplete="new-password" placeholder={brevoConnected ? "Saved - leave blank to keep" : "Enter API key"} /></div>
    <div className="premium-field-wrapper"><label className="input-label" htmlFor="recovery-sender">Verified sender email</label><input className="premium-settings-input" id="recovery-sender" name="sender" type="email" defaultValue={sender || ""} /></div>
    <div className="premium-field-wrapper"><label className="input-label" htmlFor="recovery-sender-name">Sender name</label><input className="premium-settings-input" id="recovery-sender-name" name="senderName" maxLength={100} defaultValue={senderName || "AD Wishlist"} /></div>
    <p><a href="https://app.brevo.com/" target="_blank" rel="noreferrer">Create or open your Brevo account</a> and verify your sender before enabling direct emails.</p></>}
    {selectedProvider === "klaviyo" && <p>{connected ? "Klaviyo connected." : "Connect Klaviyo in Settings."} Configure Wishlist Reminder and Abandoned Wishlist Alert flows, using recoveryHours for each stage.</p>}
    <p><label><input type="checkbox" name="guestRecoveryEnabled" defaultChecked={guestRecoveryEnabled || false} /> Enable confirmed guest email recovery</label></p><label><input type="checkbox" name="enabled" defaultChecked={enabled} /> Enable reminders for new customer saves</label><p><s-button type="submit" variant="primary" disabled={navigation.state !== "idle"}>Save settings</s-button></p></Form></div></s-section>
    <s-section heading="Queue"><p>A scheduled worker must run regularly for automatic delivery. The counts below are reminder jobs. Product alert jobs run separately and share SMS/push limits with reminders.</p>{jobs.map(row => <p key={row.status}>{row.status}: {row._count._all}</p>)}<Form method="post"><input type="hidden" name="intent" value="run" /><s-button type="submit" disabled={navigation.state !== "idle" || !enabled}>Process due reminders</s-button></Form>{["twilio", "push"].includes(provider) && <Form method="post"><input type="hidden" name="intent" value="alerts" /><p>Enable price-drop and stock alerts in Settings. Product alerts expire after 24 hours and recheck live price/inventory before delivery.</p><s-button type="submit" disabled={navigation.state !== "idle" || !enabled}>Process pending product alerts</s-button></Form>}</s-section>
  </div></s-page>;
}
