import {
  useActionData,
  useLoaderData,
  useSubmit,
  useNavigation,
  Form,
} from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { requireIntegrationAccess } from "../utils/planLimit.server";
import { browserSettings } from "../utils/browser-settings.server";
import { useState, useCallback, useEffect } from "react";
import styles from "../styles/settings.css?url";

import { EMAIL_HTML_TEMPLATES } from "../constants/emailTemplates";

export const links = () => [{ rel: "stylesheet", href: styles }];

export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  let settings = await db.settings.findUnique({
    where: { shop },
  });

  if (!settings) {
    settings = await db.settings.create({
      data: { shop },
    });
  }

  return { settings: browserSettings(settings) };
}

export async function action({ request }) {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  await requireIntegrationAccess(shop);

  const formData = await request.formData();

  await db.settings.update({
    where: { shop },
    data: {
      emailLogoUrl: formData.get("emailLogoUrl") || "",

      headerNav1Label: formData.get("headerNav1Label") || "",
      headerNav1Url: formData.get("headerNav1Url") || "",
      headerNav2Label: formData.get("headerNav2Label") || "",
      headerNav2Url: formData.get("headerNav2Url") || "",
      headerNav3Label: formData.get("headerNav3Label") || "",
      headerNav3Url: formData.get("headerNav3Url") || "",
      headerNav4Label: formData.get("headerNav4Label") || "",
      headerNav4Url: formData.get("headerNav4Url") || "",

      footerNav1Label: formData.get("footerNav1Label") || "",
      footerNav1Url: formData.get("footerNav1Url") || "",
      footerNav2Label: formData.get("footerNav2Label") || "",
      footerNav2Url: formData.get("footerNav2Url") || "",
      footerNav3Label: formData.get("footerNav3Label") || "",
      footerNav3Url: formData.get("footerNav3Url") || "",

      emailSocialFacebook: formData.get("emailSocialFacebook") || "",
      emailSocialInstagram: formData.get("emailSocialInstagram") || "",
      emailSocialTwitter: formData.get("emailSocialTwitter") || "",
      emailSocialPinterest: formData.get("emailSocialPinterest") || "",
      emailSocialYoutube: formData.get("emailSocialYoutube") || "",
    },
  });

  return { status: "success" };
}

export default function TemplateCustomize() {
  const { settings } = useLoaderData();
  const actionData = useActionData();
  const submit = useSubmit();
  const navigation = useNavigation();
  const isSaving = navigation.state === "submitting";

  const [formState, setFormState] = useState({
    emailLogoUrl: settings.emailLogoUrl || "",

    headerNav1Label: settings.headerNav1Label || "",
    headerNav1Url: settings.headerNav1Url || "",
    headerNav2Label: settings.headerNav2Label || "",
    headerNav2Url: settings.headerNav2Url || "",
    headerNav3Label: settings.headerNav3Label || "",
    headerNav3Url: settings.headerNav3Url || "",
    headerNav4Label: settings.headerNav4Label || "",
    headerNav4Url: settings.headerNav4Url || "",

    footerNav1Label: settings.footerNav1Label || "",
    footerNav1Url: settings.footerNav1Url || "",
    footerNav2Label: settings.footerNav2Label || "",
    footerNav2Url: settings.footerNav2Url || "",
    footerNav3Label: settings.footerNav3Label || "",
    footerNav3Url: settings.footerNav3Url || "",

    emailSocialFacebook: settings.emailSocialFacebook || "",
    emailSocialInstagram: settings.emailSocialInstagram || "",
    emailSocialTwitter: settings.emailSocialTwitter || "",
    emailSocialPinterest: settings.emailSocialPinterest || "",
    emailSocialYoutube: settings.emailSocialYoutube || "",
  });

  const handleChange = useCallback((e) => {
    const { name, value } = e.target;
    setFormState((prev) => ({ ...prev, [name]: value }));
  }, []);

  const handleSave = (e) => {
    e.preventDefault();
    submit(formState, { method: "post" });
  };

  useEffect(() => {
    if (actionData?.status === "success") {
      shopify.toast.show("Settings saved successfully!");
    }
  }, [actionData]);

  // Flow Email HTML Templates Data
  const emailTemplatesData = EMAIL_HTML_TEMPLATES;

  const [selectedTopic, setSelectedTopic] = useState("back_in_stock");
  const [isCopied, setIsCopied] = useState(false);

  const activeTemplate =
    emailTemplatesData[selectedTopic] || emailTemplatesData["back_in_stock"];

  const handleCopyHtml = () => {
    navigator.clipboard.writeText(activeTemplate.html);
    setIsCopied(true);
    shopify.toast.show("HTML template copied to clipboard!");
    setTimeout(() => setIsCopied(false), 2500);
  };

  const renderNavRow = (
    labelName,
    urlName,
    titlePlaceholder,
    urlPlaceholder,
  ) => (
    <div style={{ display: "flex", gap: "20px", marginBottom: "16px" }}>
      <div className="premium-field-wrapper" style={{ flex: 1 }}>
        <label className="input-label" htmlFor={labelName}>
          Link Label (Text)
        </label>
        <input
          id={labelName}
          name={labelName}
          className="premium-settings-input"
          value={formState[labelName]}
          onChange={handleChange}
          placeholder={titlePlaceholder}
        />
      </div>
      <div className="premium-field-wrapper" style={{ flex: 1 }}>
        <label className="input-label" htmlFor={urlName}>
          Link URL
        </label>
        <input
          id={urlName}
          name={urlName}
          className="premium-settings-input"
          value={formState[urlName]}
          onChange={handleChange}
          placeholder={urlPlaceholder}
        />
      </div>
    </div>
  );

  return (
    <s-page heading="Email Template Customize">
      <div className="settings-dashboard-container">
        {/* Header Section */}
        <div className="settings-header">
          <h1 className="settings-title">Email Settings & HTML Templates</h1>
          <p className="settings-subtitle">
            Configure your brand logo, navigation links, and copy exact HTML
            code for your Shopify Flow email automations.
          </p>
        </div>

        <div className="settings-relative-wrapper">
          <div
            className="settings-layout"
            style={{ display: "block", maxWidth: "850px", margin: "0 auto" }}
          >
            {/* HTML TEMPLATES COPY SECTION */}
            <div
              className="config-card"
              style={{
                marginBottom: "40px",
                border: "1px solid rgba(79, 70, 229, 0.15)",
                background: "#ffffff",
              }}
            >
              <h2
                className="config-group-title"
                style={{ display: "flex", alignItems: "center", gap: "10px" }}
              >
                <span>✉️</span> Shopify Flow Email HTML Templates
              </h2>
              <p className="config-group-desc">
                Select an automated flow topic from the dropdown below to view
                its ready-made HTML code. Click{" "}
                <strong>&quot;Copy HTML Code&quot;</strong> and paste it directly into
                your Shopify Email editor.
              </p>

              {/* Topic Selector Dropdown */}
              <div
                className="premium-field-wrapper"
                style={{ marginBottom: "24px" }}
              >
                <label className="input-label" htmlFor="flowTopicSelect">
                  Select Flow Email Topic
                </label>
                <select
                  id="flowTopicSelect"
                  className="premium-settings-input"
                  value={selectedTopic}
                  onChange={(e) => setSelectedTopic(e.target.value)}
                  style={{
                    cursor: "pointer",
                    fontWeight: "600",
                    fontSize: "0.95rem",
                  }}
                >
                  {Object.values(emailTemplatesData).map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.title}
                    </option>
                  ))}
                </select>
              </div>

              {/* Active Template Information & Copy Header */}
              <div
                style={{
                  background: "#f8fafc",
                  borderRadius: "16px",
                  border: "1px solid #e2e8f0",
                  padding: "20px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "16px",
                    flexWrap: "wrap",
                    gap: "12px",
                  }}
                >
                  <div>
                    <h3
                      style={{
                        margin: "0 0 4px 0",
                        fontSize: "1.05rem",
                        color: "#1e1b4b",
                        fontWeight: "700",
                      }}
                    >
                      {activeTemplate.title}
                    </h3>
                    <p
                      style={{
                        margin: 0,
                        fontSize: "0.85rem",
                        color: "#64748b",
                      }}
                    >
                      {activeTemplate.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyHtml}
                    className="premium-action-btn"
                    style={{
                      background: isCopied ? "#10b981" : "#4f46e5",
                      padding: "10px 22px",
                      fontSize: "0.875rem",
                      borderRadius: "10px",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    {isCopied ? "✓ Copied to Clipboard!" : "📋 Copy HTML Code"}
                  </button>
                </div>

                {/* HTML Code Box View */}
                <div style={{ position: "relative" }}>
                  <textarea
                    id="email-template-html"
                    aria-label="Selected email template HTML"
                    readOnly
                    rows={12}
                    value={activeTemplate.html}
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      fontFamily: "'Courier New', Courier, monospace",
                      fontSize: "0.85rem",
                      padding: "16px",
                      background: "#0f172a",
                      color: "#38bdf8",
                      borderRadius: "12px",
                      border: "1px solid #1e293b",
                      resize: "vertical",
                      lineHeight: "1.5",
                    }}
                  />
                </div>
              </div>
            </div>

            {/* BRAND CUSTOMIZATION FORM */}
            <div className="config-card">
              <Form method="post" onSubmit={handleSave}>
                {/* Brand Logo */}
                <h2 className="config-group-title">Brand Logo</h2>
                <p className="config-group-desc">
                  Add the image URL for your brand logo to be displayed in the
                  email header. Leave empty to display your store name as text.
                </p>

                <div
                  className="premium-field-wrapper"
                  style={{ marginBottom: "30px" }}
                >
                  <label className="input-label" htmlFor="emailLogoUrl">
                    Logo Image URL
                  </label>
                  <input
                    id="emailLogoUrl"
                    name="emailLogoUrl"
                    className="premium-settings-input"
                    value={formState.emailLogoUrl}
                    onChange={handleChange}
                    placeholder="https://cdn.shopify.com/s/files/1/.../logo.png"
                  />
                </div>

                <div className="section-divider"></div>

                {/* Header Navigation Links */}
                <h2 className="config-group-title">Header Navigation Links</h2>
                <p className="config-group-desc">
                  Set up to 4 navigation links for the top of the email. If left
                  empty, the link will not be displayed.
                </p>

                <div style={{ marginBottom: "30px" }}>
                  {renderNavRow(
                    "headerNav1Label",
                    "headerNav1Url",
                    "NEW ARRIVALS",
                    "/collections/new-arrivals",
                  )}
                  {renderNavRow(
                    "headerNav2Label",
                    "headerNav2Url",
                    "DRESSES",
                    "/collections/dresses",
                  )}
                  {renderNavRow(
                    "headerNav3Label",
                    "headerNav3Url",
                    "ACCESSORIES",
                    "/collections/accessories",
                  )}
                  {renderNavRow(
                    "headerNav4Label",
                    "headerNav4Url",
                    "SALE",
                    "/collections/sale",
                  )}
                </div>

                <div className="section-divider"></div>

                {/* Footer Navigation Links */}
                <h2 className="config-group-title">Footer Navigation Links</h2>
                <p className="config-group-desc">
                  Set up to 3 text links for the bottom footer (e.g. Contact Us,
                  Privacy Policy, Unsubscribe).
                </p>

                <div style={{ marginBottom: "30px" }}>
                  {renderNavRow(
                    "footerNav1Label",
                    "footerNav1Url",
                    "Contact Us",
                    "/pages/contact",
                  )}
                  {renderNavRow(
                    "footerNav2Label",
                    "footerNav2Url",
                    "Privacy Policy",
                    "/policies/privacy-policy",
                  )}
                  {renderNavRow(
                    "footerNav3Label",
                    "footerNav3Url",
                    "Unsubscribe",
                    "#",
                  )}
                </div>

                <div className="section-divider"></div>

                {/* Social Media Links */}
                <h2 className="config-group-title">Social Media Links</h2>
                <p className="config-group-desc">
                  Add your social media URLs. If left empty, the icon will not
                  be displayed in the email footer.
                </p>

                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "20px",
                    marginBottom: "30px",
                  }}
                >
                  <div className="premium-field-wrapper">
                    <label
                      className="input-label"
                      htmlFor="emailSocialFacebook"
                    >
                      Facebook
                    </label>
                    <input
                      id="emailSocialFacebook"
                      name="emailSocialFacebook"
                      className="premium-settings-input"
                      value={formState.emailSocialFacebook}
                      onChange={handleChange}
                      placeholder="https://facebook.com/yourbrand"
                    />
                  </div>
                  <div className="premium-field-wrapper">
                    <label
                      className="input-label"
                      htmlFor="emailSocialInstagram"
                    >
                      Instagram
                    </label>
                    <input
                      id="emailSocialInstagram"
                      name="emailSocialInstagram"
                      className="premium-settings-input"
                      value={formState.emailSocialInstagram}
                      onChange={handleChange}
                      placeholder="https://instagram.com/yourbrand"
                    />
                  </div>
                  <div className="premium-field-wrapper">
                    <label className="input-label" htmlFor="emailSocialYoutube">
                      YouTube
                    </label>
                    <input
                      id="emailSocialYoutube"
                      name="emailSocialYoutube"
                      className="premium-settings-input"
                      value={formState.emailSocialYoutube}
                      onChange={handleChange}
                      placeholder="https://youtube.com/@yourbrand"
                    />
                  </div>
                  <div className="premium-field-wrapper">
                    <label className="input-label" htmlFor="emailSocialTwitter">
                      Twitter
                    </label>
                    <input
                      id="emailSocialTwitter"
                      name="emailSocialTwitter"
                      className="premium-settings-input"
                      value={formState.emailSocialTwitter}
                      onChange={handleChange}
                      placeholder="https://twitter.com/yourbrand"
                    />
                  </div>
                  <div className="premium-field-wrapper">
                    <label
                      className="input-label"
                      htmlFor="emailSocialPinterest"
                    >
                      Pinterest
                    </label>
                    <input
                      id="emailSocialPinterest"
                      name="emailSocialPinterest"
                      className="premium-settings-input"
                      value={formState.emailSocialPinterest}
                      onChange={handleChange}
                      placeholder="https://pinterest.com/yourbrand"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="premium-action-btn save-config-btn"
                  disabled={isSaving}
                >
                  {isSaving ? "Saving..." : "Save Settings"}
                </button>
              </Form>
            </div>
          </div>
        </div>
      </div>
    </s-page>
  );
}
