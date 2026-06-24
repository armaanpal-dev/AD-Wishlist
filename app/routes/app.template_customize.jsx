import { useActionData, useLoaderData, useSubmit, useNavigation, Form } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { useState, useCallback, useEffect } from "react";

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

  return { settings };
}

export async function action({ request }) {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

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

  const styles = {
    page: { maxWidth: "800px", margin: "0 auto", padding: "40px 20px", fontFamily: "system-ui, -apple-system, sans-serif" },
    header: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "30px" },
    title: { fontSize: "24px", fontWeight: "600", color: "#202223", margin: 0 },
    saveBtn: { 
      background: "#000", color: "#fff", padding: "10px 20px", borderRadius: "8px", 
      border: "none", cursor: isSaving ? "not-allowed" : "pointer", fontWeight: "600", fontSize: "14px",
      opacity: isSaving ? 0.7 : 1
    },
    card: { background: "#fff", padding: "30px", borderRadius: "12px", boxShadow: "0 2px 10px rgba(0,0,0,0.05)", marginBottom: "30px" },
    cardTitle: { fontSize: "18px", fontWeight: "600", marginBottom: "10px", color: "#202223" },
    cardDesc: { fontSize: "14px", color: "#6d7175", marginBottom: "20px" },
    inputGroup: { marginBottom: "20px" },
    row: { display: "flex", gap: "15px", marginBottom: "15px" },
    col: { flex: 1 },
    label: { display: "block", fontSize: "14px", fontWeight: "500", color: "#202223", marginBottom: "8px" },
    input: { 
      width: "100%", padding: "12px 16px", borderRadius: "8px", border: "1px solid #c9cccf", 
      fontSize: "14px", color: "#202223", boxSizing: "border-box", transition: "border-color 0.2s"
    }
  };

  const renderNavRow = (labelName, urlName, titlePlaceholder, urlPlaceholder) => (
    <div style={styles.row}>
      <div style={styles.col}>
        <label style={styles.label}>Link Label (Text)</label>
        <input style={styles.input} type="text" name={labelName} value={formState[labelName]} onChange={handleChange} placeholder={titlePlaceholder} />
      </div>
      <div style={styles.col}>
        <label style={styles.label}>Link URL</label>
        <input style={styles.input} type="text" name={urlName} value={formState[urlName]} onChange={handleChange} placeholder={urlPlaceholder} />
      </div>
    </div>
  );

  return (
    <div style={styles.page}>
      <ui-title-bar title="Email Template Customize">
        <button variant="primary" onClick={handleSave} disabled={isSaving}>
          {isSaving ? "Saving..." : "Save Settings"}
        </button>
      </ui-title-bar>

      <Form method="post" onSubmit={handleSave}>
        
        {/* Logo Card */}
        <div style={styles.card}>
          <h2 style={styles.cardTitle}>Brand Logo</h2>
          <p style={styles.cardDesc}>Add the image URL for your brand logo to be displayed in the email header. Leave empty to display your store name as text.</p>
          
          <div style={styles.inputGroup}>
            <label style={styles.label}>Logo Image URL</label>
            <input 
              style={styles.input}
              type="text"
              name="emailLogoUrl"
              value={formState.emailLogoUrl}
              onChange={handleChange}
              placeholder="https://cdn.shopify.com/s/files/1/.../logo.png"
            />
          </div>
        </div>

        {/* Header Nav Links Card */}
        <div style={styles.card}>
          <h2 style={styles.cardTitle}>Header Navigation Links</h2>
          <p style={styles.cardDesc}>Set up to 4 navigation links for the top of the email. If left empty, the link will not be displayed.</p>
          
          {renderNavRow("headerNav1Label", "headerNav1Url", "NEW ARRIVALS", "/collections/new-arrivals")}
          {renderNavRow("headerNav2Label", "headerNav2Url", "DRESSES", "/collections/dresses")}
          {renderNavRow("headerNav3Label", "headerNav3Url", "ACCESSORIES", "/collections/accessories")}
          {renderNavRow("headerNav4Label", "headerNav4Url", "SALE", "/collections/sale")}
        </div>

        {/* Footer Nav Links Card */}
        <div style={styles.card}>
          <h2 style={styles.cardTitle}>Footer Navigation Links</h2>
          <p style={styles.cardDesc}>Set up to 3 text links for the bottom footer (e.g. Contact Us, Privacy Policy, Unsubscribe).</p>
          
          {renderNavRow("footerNav1Label", "footerNav1Url", "Contact Us", "/pages/contact")}
          {renderNavRow("footerNav2Label", "footerNav2Url", "Privacy Policy", "/policies/privacy-policy")}
          {renderNavRow("footerNav3Label", "footerNav3Url", "Unsubscribe", "#")}
        </div>

        {/* Social Links Card */}
        <div style={styles.card}>
          <h2 style={styles.cardTitle}>Social Media Links</h2>
          <p style={styles.cardDesc}>Add your social media URLs. If left empty, the icon will not be displayed in the email footer.</p>
          
          <div style={styles.inputGroup}>
            <label style={styles.label}>Facebook</label>
            <input style={styles.input} type="text" name="emailSocialFacebook" value={formState.emailSocialFacebook} onChange={handleChange} placeholder="https://facebook.com/yourbrand" />
          </div>
          <div style={styles.inputGroup}>
            <label style={styles.label}>Instagram</label>
            <input style={styles.input} type="text" name="emailSocialInstagram" value={formState.emailSocialInstagram} onChange={handleChange} placeholder="https://instagram.com/yourbrand" />
          </div>
          <div style={styles.inputGroup}>
            <label style={styles.label}>YouTube</label>
            <input style={styles.input} type="text" name="emailSocialYoutube" value={formState.emailSocialYoutube} onChange={handleChange} placeholder="https://youtube.com/@yourbrand" />
          </div>
          <div style={styles.inputGroup}>
            <label style={styles.label}>Twitter</label>
            <input style={styles.input} type="text" name="emailSocialTwitter" value={formState.emailSocialTwitter} onChange={handleChange} placeholder="https://twitter.com/yourbrand" />
          </div>
          <div style={styles.inputGroup}>
            <label style={styles.label}>Pinterest</label>
            <input style={styles.input} type="text" name="emailSocialPinterest" value={formState.emailSocialPinterest} onChange={handleChange} placeholder="https://pinterest.com/yourbrand" />
          </div>
        </div>

      </Form>
    </div>
  );
}
