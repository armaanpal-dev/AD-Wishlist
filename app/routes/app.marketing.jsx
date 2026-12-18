import { boundary } from "@shopify/shopify-app-react-router/server";
import { useLoaderData, useActionData, useNavigation, Form, Link } from "react-router";
import PropTypes from "prop-types";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { hasIntegrationAccess } from "../utils/planLimit.server";
import { validEmail } from "../utils/email.server";
import { ensureAutomations, marketingActivity, releaseWaitingEmails, sendingProblem, sendingStatus } from "../utils/marketing-emails.server";
import { BREVO_PROBLEMS, brevoKey, listBrevoSenders, sealBrevoKey } from "../utils/brevo-account.server";
import { credentialVaultReady } from "../utils/credential-vault.server";
import { KIND_INFO, REMINDER_KINDS, describeDelay } from "../utils/marketing-email";
import { AdwIcon } from "../components/AdwIcon";
import { EmailAccountCard } from "../components/EmailAccountCard.jsx";
import { formatCount } from "../utils/customer-format";

const KIND_ICONS = { first_reminder: "clock", second_reminder: "heart", back_in_stock: "box", price_drop: "tag", low_stock: "bell" };

const UNREACHABLE = "Brevo didn’t answer. Try again in a minute.";
const problemText = problem => problem ? BREVO_PROBLEMS[problem] || UNREACHABLE : "";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  // The page asks for the account's verified addresses on its own, after it has opened.
  if (new URL(request.url).searchParams.has("senders")) {
    const key = brevoKey(await db.settings.findUnique({ where: { shop } }));
    if (!key) return { senders: [], problem: "" };
    const { senders, problem } = await listBrevoSenders(key);
    return { senders, problem: problemText(problem) };
  }
  const [settings, automations, activity, lists, paid, problem] = await Promise.all([
    db.settings.findUnique({ where: { shop } }),
    ensureAutomations(db, shop),
    marketingActivity(db, shop),
    db.customerList.findMany({ where: { shop }, select: { id: true, name: true } }),
    hasIntegrationAccess(shop).catch(() => false),
    sendingProblem(db, shop),
  ]);
  const status = sendingStatus(settings);
  const listNames = new Map(lists.map(list => [list.id, list.name]));
  return {
    paid,
    recoveryEnabled: Boolean(settings?.recoveryEnabled),
    askShoppers: settings?.marketingAskShoppers !== false,
    sending: { ...status, problem: problemText(problem), senderEmail: settings?.emailSender || "", senderName: settings?.marketingSenderName || "", replyTo: settings?.marketingReplyTo || "" },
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
      if (!sendingStatus(settings).ready) return { error: "Connect your email account and choose a sender address first." };
      if (!await hasIntegrationAccess(shop)) return { error: "Wishlist emails need an active paid plan with usage remaining." };
    }
    await ensureAutomations(db, shop);
    // Turning an email on starts from now: items saved while it was off are not emailed.
    // Turning on an email that is already on (for example from an old tab) keeps its start time.
    await db.emailAutomation.updateMany({ where: { shop, kind, active: !active }, data: { active, ...(active ? { activatedAt: new Date() } : {}) } });
    return { success: `${KIND_INFO[kind].label} is ${active ? "on" : "off"}.${active ? ` It covers ${REMINDER_KINDS.includes(kind) ? "items customers save" : "changes"} from now on, not earlier ones.` : ""}` };
  }
  if (intent === "ask") {
    const marketingAskShoppers = form.get("active") === "true";
    await db.settings.upsert({ where: { shop }, create: { shop, marketingAskShoppers }, update: { marketingAskShoppers } });
    return { success: `The sign-up box is ${marketingAskShoppers ? "on" : "off"} in your store.` };
  }
  if (intent === "sending") {
    const senderName = String(form.get("senderName") || "").replace(/["<>\r\n]/g, "").trim().slice(0, 70);
    const replyTo = String(form.get("replyTo") || "").trim().slice(0, 254);
    if (replyTo && !validEmail(replyTo)) return { error: "Enter a valid reply-to email address, or leave it empty." };
    const senderEmail = String(form.get("senderEmail") || "").trim();
    const settings = await db.settings.findUnique({ where: { shop } });
    const key = brevoKey(settings);
    if (!key) return { error: "Connect your email account first." };
    if (!senderEmail) return { error: "Choose the address your emails come from." };
    if (senderEmail !== settings.emailSender) {
      const { senders, problem } = await listBrevoSenders(key);
      if (problem) return { error: problemText(problem) };
      if (!senders.some(sender => sender.email === senderEmail)) return { error: "That address isn’t verified in your Brevo account. Verify it in Brevo, then choose it here." };
    }
    await db.settings.update({ where: { shop }, data: { marketingSenderName: senderName, marketingReplyTo: replyTo, emailSender: senderEmail } });
    return { success: "Sender details saved." };
  }
  if (intent === "connect") {
    const key = String(form.get("brevoApiKey") || "").trim();
    if (!key) return { error: "Paste your Brevo API key first." };
    if (key.startsWith("xsmtpsib-")) return { error: "That is an SMTP key. Create an API key in Brevo instead; it starts with xkeysib-." };
    if (!/^[\x21-\x7e]{10,512}$/.test(key)) return { error: "That doesn’t look like a Brevo API key. Copy it again from Brevo." };
    if (!credentialVaultReady()) return { error: "Keys can’t be stored safely right now. Please contact AD Wishlist support." };
    const { senders, problem } = await listBrevoSenders(key);
    if (problem === "key_refused") return { error: "Brevo doesn’t recognize that key. Copy it again from Brevo, or create a new one." };
    if (problem) return { error: problemText(problem) };
    const settings = await db.settings.findUnique({ where: { shop } });
    const kept = senders.find(sender => sender.email === settings?.emailSender);
    const updates = { brevoApiKey: sealBrevoKey(key, shop), emailSender: (kept || senders[0])?.email || "" };
    await db.settings.upsert({ where: { shop }, create: { shop, ...updates }, update: updates });
    await releaseWaitingEmails(db, shop);
    return { success: updates.emailSender ? `Connected. Emails will come from ${updates.emailSender}.` : "Connected. Next, add and verify a sender address in Brevo, then choose it here." };
  }
  if (intent === "disconnect") {
    const settings = await db.settings.findUnique({ where: { shop } });
    // The older recovery emails use the same account when they are set to Brevo.
    const updates = { brevoApiKey: null, emailSender: "", ...(settings?.recoveryProvider === "brevo" ? { recoveryEnabled: false } : {}) };
    await db.settings.updateMany({ where: { shop }, data: updates });
    await db.emailAutomation.updateMany({ where: { shop, active: true }, data: { active: false } });
    return { success: "Disconnected. All wishlist emails are off." };
  }
  return { error: "Unknown action." };
};

export default function MarketingPage() {
  const { automations, sending, paid, recoveryEnabled, askShoppers = true } = useLoaderData();
  const result = useActionData();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  const totals = automations.reduce((sum, row) => ({ emails: sum.emails + row.activity.emails, pending: sum.pending + row.activity.pending, skipped: sum.skipped + row.activity.skipped }), { emails: 0, pending: 0, skipped: 0 });

  // First on the page until it is set up, then out of the way below the emails.
  const account = <EmailAccountCard sending={sending} result={result} busy={busy} />;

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
          {sending.ready && sending.problem && <div className="adw-banner adw-banner--warning"><span><strong>Your emails are waiting.</strong> {sending.problem} AD Wishlist tries again every hour.</span></div>}
          {!paid && <div className="adw-banner adw-banner--warning"><span><strong>Wishlist emails need a paid plan.</strong> You can design and test emails now; they send once the store is on a paid plan. <Link to="/app/pricing">See plans</Link></span></div>}
          {recoveryEnabled && <div className="adw-banner"><span><strong>Older recovery emails are also on.</strong> Customers could get two reminders for the same item. Consider turning off recovery emails in the recovery settings.</span></div>}
        </div>

        {!sending.ready && account}

        <section className="adw-stats" aria-label="Last 30 days">
          <Stat icon="send" label="Emails sent" value={formatCount(totals.emails)} hint="Last 30 days, all wishlist emails" />
          <Stat icon="clock" tone="blue" label="Waiting to send" value={formatCount(totals.pending)} hint="Saved items queued for an email" />
          <Stat icon="eyeOff" tone="amber" label="Skipped items" value={formatCount(totals.skipped)} hint="The reason is shown under each email" />
          <Stat icon="mail" tone="green" label="Emails on" value={`${automations.filter(row => row.active).length} of ${automations.length}`} hint={sending.ready ? `Sent from ${sending.senderEmail}` : "Connect your email account first"} />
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
                  {row.active && REMINDER_KINDS.includes(row.kind) && <span>Only for items saved after you turned it on</span>}
                </p>
                <p className="adw-automation__facts"><span>Last 30 days: {formatCount(row.activity.emails)} sent</span><span>{formatCount(row.activity.pending)} waiting</span><span>{formatCount(row.activity.skipped)} skipped</span>{row.activity.failed > 0 && <span style={{ color: "var(--adw-red)" }}>{formatCount(row.activity.failed)} failed</span>}</p>
                {row.activity.reasons?.length > 0 && <p className="adw-automation__facts"><strong>Why not sent:</strong>{row.activity.reasons.map(reason => <span key={reason.text}>{formatCount(reason.count)} × {reason.text}</span>)}</p>}
              </div>
              <div className="adw-row" style={{ flexWrap: "nowrap" }}>
                <Form method="post">
                  <input type="hidden" name="intent" value="toggle" /><input type="hidden" name="kind" value={row.kind} /><input type="hidden" name="active" value={row.active ? "false" : "true"} />
                  <button type="submit" className={`adw-btn ${row.active || !sending.ready ? "" : "adw-btn--primary"}`} disabled={busy}>{row.active ? "Turn off" : "Turn on"}</button>
                </Form>
                <Link className="adw-btn" to={`/app/email-editor?kind=${row.kind}`}><AdwIcon name="edit" />Edit</Link>
              </div>
            </div>
          ))}
        </div>

        <div className="adw-card">
          <div className="adw-card__header"><div><h2 className="adw-card__title">Get more subscribers</h2><p className="adw-card__subtitle">Emails go only to people who agreed to get them. This box asks your shoppers for you.</p></div></div>
          <div className="adw-automation">
            <span className="adw-automation__icon"><AdwIcon name="users" /></span>
            <div style={{ minWidth: 0 }}>
              <div className="adw-row"><h3 className="adw-automation__title">“Email me about my saved items” box</h3><span className={`adw-badge ${askShoppers ? "adw-badge--success" : ""}`}>{askShoppers ? "On" : "Off"}</span></div>
              <p className="adw-muted adw-small" style={{ marginTop: 2 }}>Signed-in shoppers see it on your wishlist page, and once after they save an item if they are not subscribed yet. New signups use Shopify&apos;s newsletter form and your store&apos;s email confirmation settings. Already-subscribed shoppers can turn wishlist emails on or off separately.</p>
              {askShoppers && !(paid && sending.ready && automations.some(row => row.active)) && <p className="adw-automation__facts"><span>Shoppers see it once your email account is connected and at least one email above is on.</span></p>}
            </div>
            <Form method="post">
              <input type="hidden" name="intent" value="ask" /><input type="hidden" name="active" value={askShoppers ? "false" : "true"} />
              <button type="submit" className={`adw-btn ${askShoppers ? "" : "adw-btn--primary"}`} disabled={busy} aria-label={askShoppers ? "Turn off the sign-up box" : "Turn on the sign-up box"}>{askShoppers ? "Turn off" : "Turn on"}</button>
            </Form>
          </div>
        </div>

        {sending.ready && account}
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
