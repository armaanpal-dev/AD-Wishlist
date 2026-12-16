import { useActionData, useLoaderData, useNavigation, Form, Link } from "react-router";
import { useState } from "react";
import PropTypes from "prop-types";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { checkPlanLimit, hasIntegrationAccess } from "../utils/planLimit.server";
import { browserSettings } from "../utils/browser-settings.server";
import { ensureAutomations, sendingStatus } from "../utils/marketing-emails.server";
import { ALERT_KINDS, KIND_INFO } from "../utils/marketing-email";
import { alertThresholds } from "../utils/wishlist-rules";
import { AdwIcon } from "../components/AdwIcon";

const ALERT_ICONS = { price_drop: "tag", low_stock: "bell", back_in_stock: "box" };
// Shown first: the order shoppers usually care about.
const ALERT_ORDER = ["price_drop", "low_stock", "back_in_stock"];

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const [settings, plan, automations, paid] = await Promise.all([
    db.settings.findUnique({ where: { shop } }),
    db.plan.findUnique({ where: { shop } }),
    ensureAutomations(db, shop),
    hasIntegrationAccess(shop).catch(() => false),
  ]);
  const limitStatus = plan ? await checkPlanLimit(shop) : null;
  const activePlanName = limitStatus?.planName || plan?.planName || "Free";
  const active = kind => Boolean(automations.find(row => row.kind === kind)?.active);
  return {
    ...browserSettings(settings || { shop }),
    currentPlan: activePlanName,
    isFreePlan: activePlanName === "Free",
    limitStatus,
    alerts: {
      ...Object.fromEntries(ALERT_ORDER.map(kind => [kind, { active: active(kind) }])),
      ...alertThresholds(settings),
      sendingReady: sendingStatus(settings).ready,
      paid,
    },
  };
};

async function saveAlerts(shop, form) {
  const minPercent = Number(form.get("priceDropMinPercent"));
  const threshold = Number(form.get("lowStockThreshold"));
  if (!Number.isInteger(minPercent) || minPercent < 1 || minPercent > 90) return { error: "Enter a price drop between 1% and 90%." };
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100) return { error: "Enter a low stock level between 1 and 100 units." };
  const wanted = Object.fromEntries(ALERT_KINDS.map(kind => [kind, form.get(kind) === "on"]));
  const current = await ensureAutomations(db, shop);
  const turningOn = ALERT_KINDS.filter(kind => wanted[kind] && !current.find(row => row.kind === kind)?.active);
  if (turningOn.length) {
    const settings = await db.settings.findUnique({ where: { shop } });
    if (!sendingStatus(settings).ready) return { error: "Email sending isn’t available yet. Please contact AD Wishlist support." };
    if (!await hasIntegrationAccess(shop)) return { error: "Alert emails need an active paid plan with usage remaining." };
  }
  const levels = { priceDropMinPercent: minPercent, lowStockThreshold: threshold };
  await db.settings.upsert({ where: { shop }, create: { shop, ...levels }, update: levels });
  const now = new Date();
  // An email turned on starts from now; one that is already on keeps its start time.
  for (const kind of ALERT_KINDS) {
    await db.emailAutomation.updateMany({ where: { shop, kind, active: !wanted[kind] }, data: { active: wanted[kind], ...(wanted[kind] ? { activatedAt: now } : {}) } });
  }
  return { success: "Alert settings saved." };
}

export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  if (formData.get("intent") === "alerts") return saveAlerts(shop, formData);

  // Optional Klaviyo and Shopify Flow events, for stores that also run their own flows.
  if (!await hasIntegrationAccess(shop)) return { error: "Integrations need an active paid plan with usage remaining. Nothing was saved." };
  const data = Object.fromEntries(formData);
  const privateKey = String(data.klaviyoPrivateKey || "").trim();
  if (privateKey.length > 512 || /[\r\n]/.test(privateKey)) return { error: "Enter a valid Klaviyo private key." };
  const clear = formData.get("clearKlaviyoKey") === "on";
  if (clear && privateKey) return { error: "Choose either a replacement key or disconnect, then save." };
  const secretUpdate = clear ? { klaviyoPrivateKey: null } : privateKey ? { klaviyoPrivateKey: privateKey } : {};
  const fields = {
    klaviyoPublicId: String(data.klaviyoPublicId || "").trim().slice(0, 64),
    ...secretUpdate,
    priceDropAlerts: data.priceDropAlerts === "true",
    restockAlerts: data.restockAlerts === "true",
    shopifyFlowEnabled: data.shopifyFlowEnabled === "true",
  };
  const updatedSettings = await db.settings.upsert({ where: { shop }, update: fields, create: { shop, ...fields } });
  return { success: true, message: "Integration settings saved.", settings: browserSettings(updatedSettings) };
};

export default function Settings() {
  const { isFreePlan, limitStatus, alerts, ...settings } = useLoaderData();
  const result = useActionData();
  const navigation = useNavigation();
  const [showKey, setShowKey] = useState(false);
  const busy = navigation.state === "submitting";
  const canTurnOn = alerts.paid && alerts.sendingReady;
  const message = typeof result?.success === "string" ? result.success : result?.message;

  return (
    <s-page heading="Alerts & integrations">
      <div className="adw-page">
        <header className="adw-header">
          <div>
            <p className="adw-header__eyebrow">Settings</p>
            <h1>Alerts &amp; integrations</h1>
            <p className="adw-header__subtitle">Tell shoppers when something they saved gets cheaper, runs low or comes back. AD Wishlist sends the emails for you in your store’s name, with nothing to connect.</p>
          </div>
          <div className="adw-header__actions"><Link className="adw-btn" to="/app/marketing"><AdwIcon name="mail" />All wishlist emails</Link></div>
        </header>

        <div className="adw-banners">
          {result?.error && <div className="adw-banner adw-banner--critical" role="alert">{result.error}</div>}
          {message && <div className="adw-banner adw-banner--success" role="status">{message}</div>}
          {limitStatus?.isExceeded && <div className="adw-banner adw-banner--warning"><span><strong>Wishlist actions are paused.</strong> This store reached its plan limit. <Link to="/app/pricing">See plans</Link></span></div>}
          {!alerts.sendingReady && <div className="adw-banner adw-banner--warning"><span><strong>Email sending isn’t available yet.</strong> Alerts are sent by AD Wishlist, so there is nothing for you to connect. Please contact AD Wishlist support.</span></div>}
          {!alerts.paid && <div className="adw-banner adw-banner--warning"><span><strong>Alert emails need a paid plan.</strong> You can set them up and edit their design now. <Link to="/app/pricing">See plans</Link></span></div>}
        </div>

        <div className="adw-card">
          <Form method="post">
            <input type="hidden" name="intent" value="alerts" />
            <div className="adw-card__header"><div><h2 className="adw-card__title">Wishlist alerts</h2><p className="adw-card__subtitle">Each alert has its own switch. Price and stock are checked again just before an email goes out, so a change that was undone sends nothing.</p></div></div>
            <AlertRow kind="price_drop" active={alerts.price_drop.active} canTurnOn={canTurnOn}
              description="Email shoppers when a saved item’s price falls."
              note="Compared with the price when the item was saved. After an alert, the next one needs a further drop. At most one price-drop email per item a week.">
              <label className="adw-field" style={{ maxWidth: 220 }}><span className="adw-label">Smallest price drop (%)</span>
                <input className="adw-input" type="number" name="priceDropMinPercent" min="1" max="90" step="1" required defaultValue={alerts.priceDropMinPercent} /></label>
            </AlertRow>
            <AlertRow kind="low_stock" active={alerts.low_stock.active} canTurnOn={canTurnOn}
              description="Email shoppers when a saved item is running low."
              note="Sent once when stock first drops to this level or below, for products that stop selling at zero. At most one low-stock email per item a week.">
              <label className="adw-field" style={{ maxWidth: 220 }}><span className="adw-label">Low stock at (units)</span>
                <input className="adw-input" type="number" name="lowStockThreshold" min="1" max="100" step="1" required defaultValue={alerts.lowStockThreshold} /></label>
            </AlertRow>
            <AlertRow kind="back_in_stock" active={alerts.back_in_stock.active} canTurnOn={canTurnOn}
              description="Email shoppers when a sold-out saved item can be bought again."
              note="Sent as soon as the item is available again." />
            <div className="adw-card__footer">
              <span className="adw-help">Alerts go only to signed-in customers who are subscribed to your email marketing, and each email has an unsubscribe link. A customer gets at most one price-drop and one low-stock email a day.</span>
              <button type="submit" className="adw-btn adw-btn--primary" disabled={busy}>Save alerts</button>
            </div>
          </Form>
        </div>

        <div className="adw-card">
          <Form method="post">
            <input type="hidden" name="intent" value="integrations" />
            <div className="adw-card__header"><div><h2 className="adw-card__title">Klaviyo and Shopify Flow (optional)</h2><p className="adw-card__subtitle">Only needed if you also run your own flows. Wishlist alerts above work without them.</p></div>
              {isFreePlan && <span className="adw-badge">Paid plans</span>}</div>
            <fieldset disabled={!alerts.paid || busy} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
              <div className="adw-card__body adw-grid-2">
                <label className="adw-field"><span className="adw-label">Klaviyo public API key (site ID)</span>
                  <input className="adw-input" id="klaviyoPublicId" name="klaviyoPublicId" defaultValue={settings.klaviyoPublicId || ""} placeholder="e.g. AB12CD" maxLength={64} /></label>
                <div className="adw-field">
                  <label className="adw-label" htmlFor="klaviyoPrivateKey">Klaviyo private API key</label>
                  <div className="adw-row" style={{ flexWrap: "nowrap" }}>
                    <input className="adw-input" id="klaviyoPrivateKey" name="klaviyoPrivateKey" type={showKey ? "text" : "password"} defaultValue="" autoComplete="new-password"
                      placeholder={settings.klaviyoConnected ? "Saved - leave blank to keep" : "pk_xxxxxxxxxxxxxxxx"} />
                    <button type="button" className="adw-btn" onClick={() => setShowKey(!showKey)}>{showKey ? "Hide" : "Show"}</button>
                  </div>
                  <label className="adw-check"><input type="checkbox" name="clearKlaviyoKey" />Disconnect the saved Klaviyo key</label>
                </div>
              </div>
              <div className="adw-card__body adw-stack">
                <label className="adw-switch"><input type="checkbox" name="priceDropAlerts" value="true" aria-label="Send price-drop events" defaultChecked={settings.priceDropAlerts} /><span className="adw-switch__track" />Send price-drop events (Wishlist Price Drop)</label>
                <label className="adw-switch"><input type="checkbox" name="restockAlerts" value="true" aria-label="Send stock events" defaultChecked={settings.restockAlerts} /><span className="adw-switch__track" />Send stock events (Wishlist Low Stock, Out of Stock and Back in Stock)</label>
                <label className="adw-switch"><input type="checkbox" name="shopifyFlowEnabled" value="true" aria-label="Send Shopify Flow triggers" defaultChecked={settings.shopifyFlowEnabled} /><span className="adw-switch__track" />Send the same events to Shopify Flow</label>
              </div>
            </fieldset>
            <div className="adw-card__footer">
              <span className="adw-help">{isFreePlan ? <>Available on paid plans. <Link to="/app/pricing">See plans</Link></> : "Events use the smallest price drop and low stock level set above."}</span>
              <button type="submit" className="adw-btn" disabled={!alerts.paid || busy}>Save integrations</button>
            </div>
          </Form>
        </div>
      </div>
    </s-page>
  );
}

function AlertRow({ kind, active, canTurnOn, description, note, children }) {
  const label = `${KIND_INFO[kind].label} emails`;
  return (
    <div className="adw-automation">
      <span className="adw-automation__icon"><AdwIcon name={ALERT_ICONS[kind]} /></span>
      <div style={{ minWidth: 0 }}>
        <div className="adw-row"><h3 className="adw-automation__title">{label}</h3><span className={`adw-badge ${active ? "adw-badge--success" : ""}`}>{active ? "On" : "Off"}</span></div>
        <p className="adw-muted adw-small" style={{ marginTop: 2 }}>{description}</p>
        {children && <div style={{ marginTop: 10 }}>{children}</div>}
        <p className="adw-help" style={{ marginTop: 6 }}>{note}</p>
      </div>
      <div className="adw-row" style={{ flexWrap: "nowrap" }}>
        {/* An email that is off can only be turned on when sending works on a paid plan; one that is on can always be turned off. */}
        <label className="adw-switch"><input type="checkbox" name={kind} aria-label={label} defaultChecked={active} disabled={!active && !canTurnOn} /><span className="adw-switch__track" /></label>
        <Link className="adw-btn" to={`/app/email-editor?kind=${kind}`}><AdwIcon name="edit" />Edit email</Link>
      </div>
    </div>
  );
}

AlertRow.propTypes = { kind: PropTypes.string.isRequired, active: PropTypes.bool, canTurnOn: PropTypes.bool, description: PropTypes.string.isRequired, note: PropTypes.string.isRequired, children: PropTypes.node };
