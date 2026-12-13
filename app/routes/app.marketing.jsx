import { boundary } from "@shopify/shopify-app-react-router/server";
import { useLoaderData, useActionData, useNavigation, Form, Link } from "react-router";
import { useState } from "react";
import PropTypes from "prop-types";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { hasIntegrationAccess } from "../utils/planLimit.server";
import { validEmail } from "../utils/email.server";
import { ensureAutomations, marketingActivity, sendingStatus } from "../utils/marketing-emails.server";
import { KIND_INFO, describeDelay } from "../utils/marketing-email";
import { AdwIcon } from "../components/AdwIcon";
import { formatCount } from "../utils/customer-format";

const KIND_ICONS = { first_reminder: "clock", second_reminder: "heart", back_in_stock: "box" };

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const [settings, automations, activity, lists, paid] = await Promise.all([
    db.settings.findUnique({ where: { shop } }),
    ensureAutomations(db, shop),
    marketingActivity(db, shop),
    db.customerList.findMany({ where: { shop }, select: { id: true, name: true } }),
    hasIntegrationAccess(shop).catch(() => false),
  ]);
  const status = sendingStatus(settings);
  const listNames = new Map(lists.map(list => [list.id, list.name]));
  return {
    paid,
    recoveryEnabled: Boolean(settings?.recoveryEnabled),
    sending: { ...status, senderName: settings?.marketingSenderName || "", replyTo: settings?.marketingReplyTo || "", ownSender: settings?.emailSender || "", ownKeySaved: Boolean(settings?.brevoApiKey) },
    automations: automations.map(row => ({
      kind: row.kind, active: row.active, delay: describeDelay(row.delayMinutes), grouping: row.grouping,
      audience: row.listId ? listNames.get(row.listId) || "A deleted list" : "All subscribed wishlist customers",
      subject: row.design?.subject || "", activity: activity[row.kind],
    })),
  };
};

export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") || "");
  if (intent === "toggle") {
    const kind = String(form.get("kind") || "");
    if (!Object.hasOwn(KIND_INFO, kind)) return { error: "Choose an email." };
    const active = form.get("active") === "true";
    if (active) {
      const settings = await db.settings.findUnique({ where: { shop } });
      if (!sendingStatus(settings).ready) return { error: "Set up email sending below before turning emails on." };
      if (!await hasIntegrationAccess(shop)) return { error: "Wishlist emails need an active paid plan with usage remaining." };
    }
    await ensureAutomations(db, shop);
    // Turning an email on starts from now: items saved while it was off are not emailed.
    // Turning on an email that is already on (for example from an old tab) keeps its start time.
    await db.emailAutomation.updateMany({ where: { shop, kind, active: !active }, data: { active, ...(active ? { activatedAt: new Date() } : {}) } });
    return { success: `${KIND_INFO[kind].label} is ${active ? "on" : "off"}.` };
  }
  if (intent === "sending") {
    const senderName = String(form.get("senderName") || "").replace(/["<>\r\n]/g, "").trim().slice(0, 70);
    const replyTo = String(form.get("replyTo") || "").trim().slice(0, 254);
    const useOwn = form.get("useOwnBrevo") === "on";
    const apiKey = String(form.get("brevoApiKey") || "").trim().slice(0, 500);
    const sender = String(form.get("emailSender") || "").trim().slice(0, 254);
    if (replyTo && !validEmail(replyTo)) return { error: "Enter a valid reply-to email address, or leave it empty." };
    const settings = await db.settings.findUnique({ where: { shop } });
    if (useOwn && !(apiKey || settings?.brevoApiKey)) return { error: "Add your Brevo API key to send from your own account." };
    if (useOwn && !validEmail(sender)) return { error: "Add the sender email you verified in Brevo." };
    const updates = { marketingSenderName: senderName, marketingReplyTo: replyTo, marketingUseOwnBrevo: useOwn, ...(useOwn ? { emailSender: sender, ...(apiKey ? { brevoApiKey: apiKey } : {}) } : {}) };
    await db.settings.upsert({ where: { shop }, create: { shop, ...updates }, update: updates });
    return { success: "Sending settings saved." };
  }
  return { error: "Unknown action." };
};

export default function MarketingPage() {
  const { automations, sending, paid, recoveryEnabled } = useLoaderData();
  const result = useActionData();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  const [useOwn, setUseOwn] = useState(sending.usingOwn);
  const totals = automations.reduce((sum, row) => ({ emails: sum.emails + row.activity.emails, pending: sum.pending + row.activity.pending, skipped: sum.skipped + row.activity.skipped }), { emails: 0, pending: 0, skipped: 0 });

  return (
    <s-page heading="Email marketing">
      <div className="adw-page">
        <header className="adw-header">
          <div>
            <h1>Wishlist emails</h1>
            <p className="adw-header__subtitle">Automatic emails that bring shoppers back to the products they saved. Each email has its own timing, audience and design, and goes only to signed-in customers subscribed to email marketing.</p>
          </div>
          <div className="adw-header__actions"><Link className="adw-btn" to="/app/customer-lists"><AdwIcon name="list" />Customer lists</Link></div>
        </header>

        <div className="adw-banners">
          {result?.error && <div className="adw-banner adw-banner--critical" role="alert">{result.error}</div>}
          {result?.success && <div className="adw-banner adw-banner--success" role="status">{result.success}</div>}
          {!sending.ready && <div className="adw-banner adw-banner--warning"><span><strong>Email sending isn’t set up yet.</strong> {sending.usingOwn ? "Finish connecting your Brevo account below." : "The app’s shared sending account is not configured on this server. Connect your own Brevo account below, or ask the app operator to add it."}</span></div>}
          {!paid && <div className="adw-banner adw-banner--warning"><span><strong>Wishlist emails need a paid plan.</strong> You can design and test emails now; they send once the store is on a paid plan. <Link to="/app/pricing">See plans</Link></span></div>}
          {recoveryEnabled && <div className="adw-banner"><span><strong>Older recovery emails are also on.</strong> Customers could get two reminders for the same item. Consider turning off recovery emails in the recovery settings.</span></div>}
        </div>

        <section className="adw-stats" aria-label="Last 30 days">
          <Stat icon="send" label="Emails sent" value={formatCount(totals.emails)} hint="Last 30 days, all wishlist emails" />
          <Stat icon="clock" tone="blue" label="Waiting to send" value={formatCount(totals.pending)} hint="Saved items queued for an email" />
          <Stat icon="eyeOff" tone="amber" label="Skipped items" value={formatCount(totals.skipped)} hint="Bought, removed, unsubscribed or sold out" />
          <Stat icon="mail" tone="green" label="Emails on" value={`${automations.filter(row => row.active).length} of ${automations.length}`} hint={sending.ready ? `Sending through ${sending.usingOwn ? "your Brevo account" : "the app's Brevo account"}` : "Sending not set up"} />
        </section>

        <div className="adw-card">
          <div className="adw-card__header"><div><h2 className="adw-card__title">Automatic emails</h2><p className="adw-card__subtitle">Open an email to change its timing, audience, grouping and every part of its design, preview it, and send yourself a test.</p></div></div>
          {automations.map(row => (
            <div className="adw-automation" key={row.kind}>
              <span className="adw-automation__icon"><AdwIcon name={KIND_ICONS[row.kind]} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="adw-row"><h3 className="adw-automation__title">{KIND_INFO[row.kind].label}</h3><span className={`adw-badge ${row.active ? "adw-badge--success" : ""}`}>{row.active ? "Active" : "Inactive"}</span></div>
                <p className="adw-muted adw-small" style={{ marginTop: 2 }}>{KIND_INFO[row.kind].summary}</p>
                <p className="adw-automation__facts">
                  <span>Sends {row.delay === "immediately" ? "immediately" : `${row.delay}`} {KIND_INFO[row.kind].trigger}</span>
                  <span>To: {row.audience}</span>
                  <span>{row.grouping === "item" ? "One email per item" : "One email per customer"}</span>
                  <span>Subject: “{row.subject}”</span>
                </p>
                <p className="adw-automation__facts"><span>Last 30 days: {formatCount(row.activity.emails)} sent</span><span>{formatCount(row.activity.pending)} waiting</span><span>{formatCount(row.activity.skipped)} skipped</span>{row.activity.failed > 0 && <span style={{ color: "var(--adw-red)" }}>{formatCount(row.activity.failed)} failed</span>}</p>
              </div>
              <div className="adw-row" style={{ flexWrap: "nowrap" }}>
                <Form method="post">
                  <input type="hidden" name="intent" value="toggle" /><input type="hidden" name="kind" value={row.kind} /><input type="hidden" name="active" value={row.active ? "false" : "true"} />
                  <button type="submit" className={`adw-btn ${row.active ? "" : "adw-btn--primary"}`} disabled={busy}>{row.active ? "Turn off" : "Turn on"}</button>
                </Form>
                <Link className="adw-btn" to={`/app/email-editor?kind=${row.kind}`}><AdwIcon name="edit" />Edit</Link>
              </div>
            </div>
          ))}
        </div>

        <div className="adw-card">
          <Form method="post">
            <input type="hidden" name="intent" value="sending" />
            <div className="adw-card__header"><div><h2 className="adw-card__title">Sending</h2><p className="adw-card__subtitle">How the emails are sent. Customers see your store name as the sender.</p></div>
              <span className={`adw-badge ${sending.ready ? "adw-badge--success" : "adw-badge--warning"}`}>{sending.ready ? "Ready" : "Not set up"}</span></div>
            <div className="adw-card__body adw-grid-2">
              <div>
                <label className="adw-field"><span className="adw-label">Sender name</span><input className="adw-input" name="senderName" defaultValue={sending.senderName} maxLength={70} placeholder="Your store name" /><span className="adw-help">Leave empty to use your store name.</span></label>
                <label className="adw-field"><span className="adw-label">Reply-to email</span><input className="adw-input" type="email" name="replyTo" defaultValue={sending.replyTo} maxLength={254} placeholder="Your store contact email" /><span className="adw-help">Where customer replies go. Leave empty to use your store’s contact email.</span></label>
              </div>
              <div>
                <label className="adw-switch"><input type="checkbox" name="useOwnBrevo" checked={useOwn} onChange={event => setUseOwn(event.target.checked)} /><span className="adw-switch__track" />Send from my own Brevo account</label>
                <p className="adw-help" style={{ marginTop: 6 }}>{useOwn ? "Emails use your Brevo plan and come from your verified sender address." : sending.shared ? "Emails go through the app’s Brevo account, with a daily limit per store." : "The app’s shared account is not configured on this server, so connect your own."}</p>
                {useOwn && (
                  <div style={{ marginTop: 12 }}>
                    <label className="adw-field"><span className="adw-label">Brevo API key</span><input className="adw-input" type="password" name="brevoApiKey" autoComplete="new-password" placeholder={sending.ownKeySaved ? "Saved — leave empty to keep it" : "xkeysib-…"} /></label>
                    <label className="adw-field"><span className="adw-label">Verified sender email</span><input className="adw-input" type="email" name="emailSender" defaultValue={sending.ownSender} maxLength={254} placeholder="hello@yourstore.com" /><span className="adw-help">Must be a sender or domain verified in your Brevo account.</span></label>
                  </div>
                )}
              </div>
            </div>
            <div className="adw-card__footer"><span className="adw-help">Every email includes an unsubscribe link. Customers who unsubscribe get no more wishlist emails from this store.</span><button type="submit" className="adw-btn adw-btn--primary" disabled={busy}>Save sending settings</button></div>
          </Form>
        </div>
      </div>
    </s-page>
  );
}

function Stat({ icon, tone = "", label, value, hint }) {
  return (
    <div className="adw-stat">
      <p className="adw-stat__label"><span className={`adw-stat__icon${tone ? ` adw-stat__icon--${tone}` : ""}`}><AdwIcon name={icon} /></span>{label}</p>
      <p className="adw-stat__value">{value}</p>
      <p className="adw-stat__hint">{hint}</p>
    </div>
  );
}

Stat.propTypes = { icon: PropTypes.string.isRequired, tone: PropTypes.string, label: PropTypes.string.isRequired, value: PropTypes.node, hint: PropTypes.node };

export const headers = boundary.headers;
