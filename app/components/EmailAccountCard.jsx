import { useEffect, useState } from "react";
import { Form, useFetcher } from "react-router";
import PropTypes from "prop-types";

// Connects the store's own Brevo account, then picks which verified address emails come from.
export function EmailAccountCard({ sending, result, busy }) {
  return sending.connected ? <ConnectedAccount sending={sending} result={result} busy={busy} /> : <ConnectAccount busy={busy} />;
}

function KeyField({ busy, label, onCancel }) {
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="connect" />
      <label className="adw-field"><span className="adw-label">Brevo API key</span>
        <input className="adw-input" type="password" name="brevoApiKey" autoComplete="new-password" required maxLength={512} placeholder="xkeysib-…" />
        <span className="adw-help">The key is checked with Brevo, then stored encrypted. It is never shown again.</span></label>
      <div className="adw-row" style={{ marginTop: 12 }}>
        <button type="submit" className="adw-btn adw-btn--primary" disabled={busy}>{busy ? "Checking…" : label}</button>
        {onCancel && <button type="button" className="adw-btn" onClick={onCancel}>Cancel</button>}
      </div>
    </Form>
  );
}

function ConnectAccount({ busy }) {
  return (
    <div className="adw-card">
      <div className="adw-card__header"><div><h2 className="adw-card__title">Connect your email account</h2><p className="adw-card__subtitle">Wishlist emails go out through your own Brevo account, from your own address. Connect it once and every email below can use it.</p></div>
        <span className="adw-badge adw-badge--warning">Not connected</span></div>
      <div className="adw-card__body">
        <ol className="adw-steps" style={{ marginBottom: 18 }}>
          <li><strong>Open Brevo.</strong> <a href="https://app.brevo.com/" target="_blank" rel="noreferrer">Sign in or create an account</a>. Brevo sets how many emails your plan can send.</li>
          <li><strong>Verify your sender address in Brevo.</strong> Use an address on your store’s own domain. Emails sent from a Gmail or Yahoo address often land in spam.</li>
          <li><strong>Create a key.</strong> On Brevo’s <a href="https://app.brevo.com/settings/keys/api" target="_blank" rel="noreferrer">API keys page</a>, choose “Generate a new API key” and copy it. Use an API key, not an SMTP key.</li>
          <li><strong>Paste the key below.</strong> Your verified addresses then appear here to choose from.</li>
        </ol>
        <KeyField busy={busy} label="Connect" />
      </div>
    </div>
  );
}

function ConnectedAccount({ sending, result, busy }) {
  const { data, load } = useFetcher();
  const [panel, setPanel] = useState(null);
  // Asked after the page has opened, so a slow answer from Brevo never holds the page up.
  useEffect(() => { load("/app/marketing?senders=1"); }, [load]);
  useEffect(() => { if (result?.success) setPanel(null); }, [result]);
  const senders = data?.senders || [];
  const problem = data?.problem || sending.problem;
  const listed = senders.some(sender => sender.email === sending.senderEmail);
  const unverified = Boolean(data && !data.problem && sending.senderEmail && !listed);
  const status = problem || unverified ? "Needs attention" : sending.ready ? "Connected" : "Choose a sender";
  return (
    <div className="adw-card">
      <Form method="post">
        <input type="hidden" name="intent" value="sending" />
        <div className="adw-card__header"><div><h2 className="adw-card__title">Your email account</h2><p className="adw-card__subtitle">Wishlist emails go out through your own Brevo account and count toward your Brevo plan.</p></div>
          <span className={`adw-badge ${status === "Connected" ? "adw-badge--success" : "adw-badge--warning"}`}>{status}</span></div>
        <div className="adw-card__body">
          {problem && <div className="adw-banner adw-banner--warning" role="status" style={{ marginBottom: 14 }}>{problem}</div>}
          <div className="adw-grid-2">
            <label className="adw-field"><span className="adw-label">Send from</span>
              <select className="adw-select" name="senderEmail" key={`${sending.senderEmail}:${senders.length}`} defaultValue={sending.senderEmail}>
                {!sending.senderEmail && <option value="">{data ? "Choose an address" : "Loading your addresses…"}</option>}
                {sending.senderEmail && !listed && <option value={sending.senderEmail}>{sending.senderEmail}{unverified ? " (not verified in Brevo)" : ""}</option>}
                {senders.map(sender => <option key={sender.email} value={sender.email}>{sender.email}</option>)}
              </select>
              <span className="adw-help">{data && !data.problem && !senders.length ? "Your Brevo account has no verified sender yet. Add and verify one in Brevo, then refresh this page." : "Addresses verified in your Brevo account."}</span></label>
            <label className="adw-field"><span className="adw-label">Sender name</span><input className="adw-input" name="senderName" defaultValue={sending.senderName} maxLength={70} placeholder="Your store name" /><span className="adw-help">Leave empty to use your store name.</span></label>
            <label className="adw-field"><span className="adw-label">Reply-to email</span><input className="adw-input" type="email" name="replyTo" defaultValue={sending.replyTo} maxLength={254} placeholder="Your store contact email" /><span className="adw-help">Where customer replies go. Leave empty to use your store’s contact email.</span></label>
          </div>
        </div>
        <div className="adw-card__footer"><span className="adw-help">Every email includes an unsubscribe link. Customers who unsubscribe get no more wishlist emails from this store.</span><button type="submit" className="adw-btn adw-btn--primary" disabled={busy}>Save</button></div>
      </Form>
      <div className="adw-card__footer">
        {panel === null && <div className="adw-row"><button type="button" className="adw-btn adw-btn--small" onClick={() => setPanel("key")}>Use a different key</button><button type="button" className="adw-btn adw-btn--small adw-btn--critical" onClick={() => setPanel("disconnect")}>Disconnect</button></div>}
        {panel === "key" && <div style={{ flex: "1 1 100%" }}><KeyField busy={busy} label="Check and save key" onCancel={() => setPanel(null)} /></div>}
        {panel === "disconnect" && <Form method="post" className="adw-row"><input type="hidden" name="intent" value="disconnect" />
          <span className="adw-small">Disconnect Brevo? All wishlist emails turn off.</span>
          <button type="submit" className="adw-btn adw-btn--small adw-btn--critical" disabled={busy}>Disconnect</button>
          <button type="button" className="adw-btn adw-btn--small adw-btn--plain" onClick={() => setPanel(null)}>Keep</button></Form>}
      </div>
    </div>
  );
}

const sendingShape = PropTypes.shape({ connected: PropTypes.bool, ready: PropTypes.bool, senderEmail: PropTypes.string, senderName: PropTypes.string, replyTo: PropTypes.string, problem: PropTypes.string });
const resultShape = PropTypes.shape({ success: PropTypes.string });
EmailAccountCard.propTypes = { sending: sendingShape.isRequired, result: resultShape, busy: PropTypes.bool };
ConnectAccount.propTypes = { busy: PropTypes.bool };
ConnectedAccount.propTypes = { sending: sendingShape.isRequired, result: resultShape, busy: PropTypes.bool };
KeyField.propTypes = { busy: PropTypes.bool, label: PropTypes.string.isRequired, onCancel: PropTypes.func };
