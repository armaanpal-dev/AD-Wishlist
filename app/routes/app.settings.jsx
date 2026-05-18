import { useActionData, useLoaderData, useNavigation, Form } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { useEffect, useState } from "react";
import { useAppBridge } from "@shopify/app-bridge-react";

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
    const { checkPlanLimit } = await import("../utils/planLimit.server");
    limitStatus = await checkPlanLimit(shop);
  }

  return {
    ...(settings || { shop }),
    currentPlan: plan?.planName || "Free",
    isFreePlan: !plan || plan.planName === "Free",
    limitStatus,
  };
};

export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const data = Object.fromEntries(formData);

  const updatedSettings = await db.settings.upsert({
    where: { shop: session.shop },
    update: {
      klaviyoPublicId: data.klaviyoPublicId,
      klaviyoPrivateKey: data.klaviyoPrivateKey,
      priceDropAlerts: data.priceDropAlerts === "true",
      restockAlerts: data.restockAlerts === "true",
    },
    create: {
      shop: session.shop,
      klaviyoPublicId: data.klaviyoPublicId,
      klaviyoPrivateKey: data.klaviyoPrivateKey,
      priceDropAlerts: data.priceDropAlerts === "true",
      restockAlerts: data.restockAlerts === "true",
    },
  });

  return { success: true, settings: updatedSettings };
};

export default function Settings() {
  const { isFreePlan, currentPlan, limitStatus, ...settings } = useLoaderData();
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
    <s-page heading="Klaviyo Integration Settings">
      {/* ── Limit Reached Banner ── */}
      {limitStatus?.isExceeded && (
        <s-section>
          <s-banner heading="Wishlist Actions Paused" tone="warning">
            <s-text>
              Your wishlist limit has been reached. Please upgrade to a paid
              plan to continue using the app features and integrations.
            </s-text>
            <s-button
              slot="secondary-actions"
              variant="secondary"
              href="/app"
             
            >
              Upgrade Now
            </s-button>
          </s-banner>
        </s-section>
      )}

      {isFreePlan ? (
        // ── FREE PLAN: Show upgrade card in main area ──────────────────────
        <s-section>
          <s-box
            padding="base"
            borderWidth="base"
            borderRadius="base"
            background="surface"
            style={{
              maxWidth: "480px",
              opacity: limitStatus?.isExceeded ? 0.6 : 1,
              pointerEvents: limitStatus?.isExceeded ? "none" : "auto",
            }}
          >
            <s-stack direction="block" gap="base">
              {/* Lock icon + title row */}
              <s-stack direction="inline" gap="tight" align="center">
                <div
                  style={{
                    width: "44px",
                    height: "44px",
                    borderRadius: "8px",
                    background: "#f1f1f1",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "20px",
                    flexShrink: 0,
                  }}
                >
                  🔒
                </div>
                <s-stack direction="block" gap="extra-tight">
                  <s-text weight="bold" variant="body-md">
                    Klaviyo
                  </s-text>
                  <s-text variant="body-sm" color="subdued">
                    Email &amp; SMS Marketing
                  </s-text>
                </s-stack>
              </s-stack>

              {/* Description */}
              <s-text variant="body-sm">
                Connect to Klaviyo to personalize your email and SMS marketing
                campaigns.
              </s-text>
              <s-link href="https://help.klaviyo.com" target="_blank">
                <s-text variant="body-sm">Learn more</s-text>
              </s-link>

              {/* Upgrade button */}
              <s-button
                variant="secondary"
                href="/app"
                style={{ width: "100%" }}
              >
                🔒 Upgrade
              </s-button>
            </s-stack>
          </s-box>
        </s-section>
      ) : (
        // ── PAID PLAN: Show full Klaviyo settings form ─────────────────────
        <div
          style={{
            opacity: limitStatus?.isExceeded ? 0.6 : 1,
            pointerEvents: limitStatus?.isExceeded ? "none" : "auto",
          }}
        >
          <s-section>
            <s-box
              padding="base"
              background="surface"
              borderWidth="base"
              borderRadius="base"
            >
              <Form method="POST">
                <s-stack direction="block" gap="loose">
                  <s-stack direction="block" gap="tight">
                    <s-text variant="heading-md">Klaviyo API Keys</s-text>
                    <s-text color="subdued">
                      You can find these in your Klaviyo account settings under
                      &apos;API Keys&apos;.
                    </s-text>
                  </s-stack>

                  <s-stack direction="block" gap="tight">
                    <label htmlFor="klaviyoPublicId">
                      Klaviyo Public API Key (Site ID)
                    </label>
                    <input
                      id="klaviyoPublicId"
                      name="klaviyoPublicId"
                      defaultValue={settings.klaviyoPublicId || ""}
                      placeholder="e.g. AB12CD"
                      style={{
                        padding: "8px",
                        borderRadius: "4px",
                        border: "1px solid #ccc",
                        width: "100%",
                      }}
                    />
                  </s-stack>

                  <s-stack direction="block" gap="tight">
                    <label htmlFor="klaviyoPrivateKey">
                      Klaviyo Private API Key
                    </label>
                    <s-stack direction="inline" gap="tight" align="center">
                      <input
                        id="klaviyoPrivateKey"
                        name="klaviyoPrivateKey"
                        type={showKey ? "text" : "password"}
                        defaultValue={settings.klaviyoPrivateKey || ""}
                        placeholder="pk_xxxxxxxxxxxxxxxx"
                        style={{
                          padding: "8px",
                          borderRadius: "4px",
                          border: "1px solid #ccc",
                          flex: "1",
                        }}
                      />
                      <s-button 
                        type="button" 
                        variant="secondary" 
                        onClick={() => setShowKey(!showKey)}
                      >
                        {showKey ? "Hide" : "Show"}
                      </s-button>
                    </s-stack>
                  </s-stack>

                  <s-stack direction="block" gap="tight">
                    <s-text variant="heading-md">Automation Preferences</s-text>
                    <s-text color="subdued">
                      Select which alerts you want to send to Klaviyo.
                    </s-text>
                  </s-stack>

                  <s-stack direction="inline" align="center" gap="base">
                    <input
                      type="checkbox"
                      id="priceDropAlerts"
                      name="priceDropAlerts"
                      value="true"
                      defaultChecked={settings.priceDropAlerts}
                    />
                    <label htmlFor="priceDropAlerts">
                      Enable Price Drop Notifications
                    </label>
                  </s-stack>

                  <s-stack direction="inline" align="center" gap="base">
                    <input
                      type="checkbox"
                      id="restockAlerts"
                      name="restockAlerts"
                      value="true"
                      defaultChecked={settings.restockAlerts}
                    />
                    <label htmlFor="restockAlerts">
                      Enable Back-in-Stock Notifications
                    </label>
                  </s-stack>

                  <s-button type="submit" variant="primary" disabled={isSaving}>
                    {isSaving ? "Saving..." : "Save Settings"}
                  </s-button>
                </s-stack>
              </Form>
            </s-box>
          </s-section>

          {/* Setup Guide — only on paid plan */}
          <s-section slot="aside" heading="Setup Guide">
            <s-stack direction="block" gap="base">
              <s-text weight="bold">How to find API Keys:</s-text>
              <s-stack direction="block" gap="extra-tight">
                <s-text variant="body-sm">1. Log in to your <b>Klaviyo</b> account.</s-text>
                <s-text variant="body-sm">2. Click your <b>Account Name</b> (bottom-left) &gt; <b>Settings</b>.</s-text>
                <s-text variant="body-sm">3. Click on <b>API Keys</b> in the menu.</s-text>
                <s-text variant="body-sm">4. Copy the <b>Public API Key</b> (Site ID).</s-text>
                <s-text variant="body-sm">5. Click <b>Create Private API Key</b> to generate a Private Key.</s-text>
              </s-stack>

              <s-divider />

              <s-text>
                To use these features, ensure you have created the following{" "}
                <b>Metric-Triggered Flows</b> in Klaviyo:
              </s-text>
              <s-unordered-list>
                <s-list-item>Wishlist Price Drop</s-list-item>
                <s-list-item>Wishlist Back in Stock</s-list-item>
              </s-unordered-list>
              <s-link href="https://help.klaviyo.com" target="_blank">
                View Guide
              </s-link>
            </s-stack>
          </s-section>
        </div>
      )}
    </s-page>
  );
}
