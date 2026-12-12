import {
  useActionData,
  useLoaderData,
  useNavigation,
  Form,
  Link,
} from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { useEffect, useState } from "react";
import { useAppBridge } from "@shopify/app-bridge-react";
import styles from "../styles/settings.css?url";
import { requireIntegrationAccess, checkPlanLimit } from "../utils/planLimit.server";
import { browserSettings } from "../utils/browser-settings.server";

export const links = () => [{ rel: "stylesheet", href: styles }];

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const [settings, plan] = await Promise.all([
    db.settings.findUnique({ where: { shop } }),
    db.plan.findUnique({ where: { shop } }),
  ]);

  // Calculate Limit Status
  let limitStatus = null;
  if (plan) {
    limitStatus = await checkPlanLimit(shop);
  }

  const activePlanName = limitStatus?.planName || plan?.planName || "Free";
  const isFreePlan = activePlanName === "Free";

  return {
    ...browserSettings(settings || { shop }),
    currentPlan: activePlanName,
    isFreePlan,
    limitStatus,
  };
};


export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  await requireIntegrationAccess(session.shop);
  const formData = await request.formData();
  const data = Object.fromEntries(formData);
  const privateKey = String(data.klaviyoPrivateKey || "").trim();
  if (privateKey.length > 512 || /[\r\n]/.test(privateKey)) return { error: "Enter a valid Klaviyo private key." };
  const clear = formData.get("clearKlaviyoKey") === "on";
  if (clear && privateKey) return { error: "Choose either a replacement key or disconnect, then save." };
  const secretUpdate = clear ? { klaviyoPrivateKey: null } : privateKey ? { klaviyoPrivateKey: privateKey } : {};

  const updatedSettings = await db.settings.upsert({
    where: { shop: session.shop },
    update: {
      klaviyoPublicId: data.klaviyoPublicId,
      ...secretUpdate,
      priceDropAlerts: data.priceDropAlerts === "true",
      restockAlerts: data.restockAlerts === "true",
      shopifyFlowEnabled: data.shopifyFlowEnabled === "true",
    },
    create: {
      shop: session.shop,
      klaviyoPublicId: data.klaviyoPublicId,
      ...secretUpdate,
      priceDropAlerts: data.priceDropAlerts === "true",
      restockAlerts: data.restockAlerts === "true",
      shopifyFlowEnabled: data.shopifyFlowEnabled === "true",
    },
  });

  return { success: true, settings: browserSettings(updatedSettings) };
};

export default function Settings() {
  const { isFreePlan, limitStatus, ...settings } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const shopify = useAppBridge();

  const [showKey, setShowKey] = useState(false);
  const isSaving = navigation.state === "submitting";

  useEffect(() => {
    if (actionData?.success) {
      shopify.toast.show("Settings saved successfully!");
    }
  }, [actionData, shopify]);

  return (
    <s-page heading="Klaviyo Settings">
      {actionData?.error && <s-banner tone="critical">{actionData.error}</s-banner>}
      {/* ── Limit Reached Banner ── */}
      {limitStatus?.isExceeded && (
        <s-section>
          <s-banner heading="Wishlist Actions Paused" tone="warning">
            <s-text>
              Your wishlist limit has been reached. Please upgrade to a paid
              plan to continue using the app features and integrations.
            </s-text>
            <s-button slot="secondary-actions" variant="secondary" href="/app/pricing">
              Upgrade Now
            </s-button>
          </s-banner>
        </s-section>
      )}
      <div className="settings-dashboard-container">
        {/* Header Section */}
        <div className="settings-header">
          <h1 className="settings-title">Marketing Integrations</h1>
          <p className="settings-subtitle">
            Connect your boutique store with world-class marketing tools to
            scale your relationship campaigns.
          </p>
        </div>

        <div className="settings-relative-wrapper">
          {/* ── FREE PLAN OVERLAY: Show glass split-lock overlay on top ── */}
          {isFreePlan && (
            <div className="frosted-lock-overlay">
              <div className="premium-split-lock-card">
                {/* Left side: Interactive Visual */}
                <div className="split-card-visual">
                  <div className="visual-glow-orb"></div>
                  <div className="lock-badge-icon">
                    <span className="floating-sparkle sparkle-1">✦</span>
                    <svg
                      width="64"
                      height="64"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="interactive-lock-svg"
                    >
                      <path d="M7 11V7a5 5 0 0 1 10 0v7" className="lock-shackle"></path>
                      <rect x="3" y="11" width="18" height="11" rx="2.5" ry="2.5" className="lock-body"></rect>
                      <circle cx="12" cy="15.5" r="1.2" className="lock-keyhole-circle" fill="currentColor"></circle>
                      <path d="M12 16.5V18.5" className="lock-keyhole-stem"></path>
                      <circle cx="17" cy="14" r="0.75" className="lock-status-dot"></circle>
                    </svg>
                    <span className="floating-sparkle sparkle-2">✦</span>
                  </div>
                  <div className="visual-badge">Premium Extension</div>
                </div>

                {/* Right side: Information and Action */}
                <div className="split-card-content">
                  <h2 className="lock-title">Unlock Klaviyo Flows</h2>
                  <p className="lock-description">
                    Synchronize shopper wishlists with your marketing campaigns.
                    Automatically send personalized price-drop and back-in-stock
                    alerts to drive conversions.
                  </p>
                  
                  <div className="lock-features-list">
                    <div className="feature-item">
                      <svg className="feature-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                      <span>Automated Price-Drop Flows</span>
                    </div>
                    <div className="feature-item">
                      <svg className="feature-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                      <span>Back-in-Stock Alerts</span>
                    </div>
                    <div className="feature-item">
                      <svg className="feature-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                      <span>Real-time Profile Sync</span>
                    </div>
                  </div>

                  <Link
                    to="/app/pricing"
                    className="premium-action-btn upgrade-btn"
                    style={{ textDecoration: "none" }}
                  >
                    <span>Upgrade Plan to Unlock</span>
                    <svg className="btn-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <line x1="5" y1="12" x2="19" y2="12"></line>
                      <polyline points="12 5 19 12 12 19"></polyline>
                    </svg>
                  </Link>
                </div>
              </div>
            </div>
          )}

          {/* ── SETTINGS CONFIGURATION PANEL (Blurred for Free Tier) ── */}
          <div
            className={`settings-layout ${isFreePlan ? "locked-layout-preview" : ""}`}
            style={{
              opacity: limitStatus?.isExceeded ? 0.6 : 1,
              pointerEvents: (limitStatus?.isExceeded || isFreePlan) ? "none" : "auto",
            }}
          >
            {/* Configuration Form */}
            <div className="config-card">
              <Form method="POST">
                <h2 className="config-group-title">Klaviyo Connection Settings</h2>
                <p className="config-group-desc">Connect your store using your secure API credentials generated in your Klaviyo Dashboard.</p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div className="premium-field-wrapper">
                    <label className="input-label" htmlFor="klaviyoPublicId">Klaviyo Public API Key (Site ID)</label>
                    <input
                      id="klaviyoPublicId"
                      name="klaviyoPublicId"
                      className="premium-settings-input"
                      defaultValue={settings.klaviyoPublicId || ""}
                      placeholder="e.g. AB12CD"
                    />
                  </div>

                  <div className="premium-field-wrapper">
                    <label className="input-label" htmlFor="klaviyoPrivateKey">Klaviyo Private API Key</label>
                    <div className="private-key-input-wrapper">
                      <input
                        id="klaviyoPrivateKey"
                        name="klaviyoPrivateKey"
                        type={showKey ? "text" : "password"}
                        className="premium-settings-input private-key-input"
                        defaultValue=""
                        autoComplete="new-password"
                        placeholder={settings.klaviyoConnected ? "Saved - leave blank to keep" : "pk_xxxxxxxxxxxxxxxx"}
                      />
                      <button
                        type="button"
                        className="private-key-toggle-btn"
                        onClick={() => setShowKey(!showKey)}
                      >
                        {showKey ? "Hide" : "Show"}
                      </button>
                    </div>
                    <label><input type="checkbox" name="clearKlaviyoKey" /> Disconnect the saved Klaviyo key</label>
                  </div>
                </div>

                <div className="section-divider"></div>

                <h2 className="config-group-title">Automation Preferences</h2>
                <p className="config-group-desc">Select which event logs to sync into your Klaviyo profile flow triggers.</p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '28px' }}>
                  
                  <div className="luxury-checkbox-row">
                    <div className="checkbox-label-meta">
                      <span className="checkbox-main-title">Enable Price Drop Notifications</span>
                      <span className="checkbox-sub-title">Automatically log price drops to trigger discount campaigns</span>
                    </div>
                    <label className="settings-toggle-switch" aria-label="Enable price drop notifications">
                      <input
                        type="checkbox"
                        id="priceDropAlerts"
                        aria-label="Enable price drop notifications"
                        name="priceDropAlerts"
                        value="true"
                        defaultChecked={settings.priceDropAlerts}
                      />
                      <span className="settings-toggle-slider"></span>
                    </label>
                  </div>

                  <div className="luxury-checkbox-row">
                    <div className="checkbox-label-meta">
                      <span className="checkbox-main-title">Enable Back-in-Stock Notifications</span>
                      <span className="checkbox-sub-title">Notify customer profiles when high-demand inventory restocks</span>
                    </div>
                    <label className="settings-toggle-switch" aria-label="Enable back-in-stock notifications">
                      <input
                        type="checkbox"
                        id="restockAlerts"
                        aria-label="Enable back-in-stock notifications"
                        name="restockAlerts"
                        value="true"
                        defaultChecked={settings.restockAlerts}
                      />
                      <span className="settings-toggle-slider"></span>
                    </label>
                  </div>

                </div>

                <div className="section-divider"></div>

                <h2 className="config-group-title">Shopify Flow Integration</h2>
                <p className="config-group-desc">Emit events to Shopify Flow to create custom automation workflows.</p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '28px' }}>
                  <div className="luxury-checkbox-row">
                    <div className="checkbox-label-meta">
                      <span className="checkbox-main-title">Enable Shopify Flow Triggers</span>
                      <span className="checkbox-sub-title">Emit events like Added to Wishlist and Price Drops to Shopify Flow</span>
                    </div>
                    <label className="settings-toggle-switch" aria-label="Enable Shopify Flow triggers">
                      <input
                        type="checkbox"
                        id="shopifyFlowEnabled"
                        aria-label="Enable Shopify Flow triggers"
                        name="shopifyFlowEnabled"
                        value="true"
                        defaultChecked={settings.shopifyFlowEnabled}
                      />
                      <span className="settings-toggle-slider"></span>
                    </label>
                  </div>
                </div>

                <button type="submit" className="premium-action-btn save-config-btn" disabled={isSaving}>
                  {isSaving ? "Saving Credentials..." : "Save Configuration"}
                </button>
              </Form>
            </div>

            {/* Sidebar Setup Guide */}
            <div className="guide-card">
              <h3 className="guide-title">Integration Steps</h3>
              <div className="guide-step-list">
                <div className="guide-step">
                  Log in to your <b>Klaviyo</b> dashboard.
                </div>
                <div className="guide-step">
                  Navigate to <b>Settings &gt; API Keys</b>.
                </div>
                <div className="guide-step">
                  Locate and copy your <b>Public API Key (Site ID)</b>.
                </div>
                <div className="guide-step">
                  Click <b>Create Private API Key</b> and generate a key with full-access scope.
                </div>
              </div>

              <div className="metrics-box">
                <span className="metrics-box-title">Required Metric Flows</span>
                <ul className="metrics-list">
                  <li>Wishlist Price Drop</li>
                  <li>Wishlist Back in Stock</li>
                </ul>
              </div>

              <a href="https://help.klaviyo.com" target="_blank" rel="noreferrer" className="guide-link">
                View Documentation
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="5" y1="12" x2="19" y2="12"></line>
                  <polyline points="12 5 19 12 12 19"></polyline>
                </svg>
              </a>
            </div>
          </div>
        </div>
      </div>
    </s-page>
  );
}
