

export const meta = () => {
  return [
    { title: "Privacy Policy | Wishlist Growth" },
    { name: "description", content: "Privacy Policy for Wishlist Growth Shopify App" },
  ];
};

export default function PrivacyPolicy() {
  return (
    <div style={styles.container}>
      <div style={styles.content}>
        <h1 style={styles.title}>Privacy Policy</h1>
        <p style={styles.lastUpdated}>Last Updated: June 18, 2026</p>

        <section style={styles.section}>
          <h2 style={styles.heading}>Introduction</h2>
          <p style={styles.paragraph}>
            Wishlist Growth (&quot;we&quot;, &quot;our&quot;, &quot;us&quot;) respects your privacy and is committed to protecting the information collected through our Shopify application.
          </p>
          <p style={styles.paragraph}>
            This Privacy Policy explains what information we collect, how we use it, and your rights regarding that information.
          </p>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>Information We Collect</h2>
          
          <h3 style={styles.subheading}>Merchant Information</h3>
          <p style={styles.paragraph}>When a merchant installs Wishlist Growth, we may collect:</p>
          <ul style={styles.list}>
            <li>Store name</li>
            <li>Store URL</li>
            <li>Store owner email</li>
            <li>Shopify store information</li>
            <li>Subscription and billing information</li>
          </ul>

          <h3 style={styles.subheading}>Customer Data</h3>
          <p style={styles.paragraph}>To provide wishlist functionality, we may collect:</p>
          <ul style={styles.list}>
            <li>Customer ID</li>
            <li>Customer email address</li>
            <li>Wishlist activity</li>
            <li>Saved products</li>
            <li>Wishlist preferences</li>
            <li>Product interactions</li>
          </ul>

          <h3 style={styles.subheading}>Technical Information</h3>
          <p style={styles.paragraph}>We may automatically collect:</p>
          <ul style={styles.list}>
            <li>IP address</li>
            <li>Browser type</li>
            <li>Device information</li>
            <li>Usage analytics</li>
            <li>App performance data</li>
          </ul>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>How We Use Information</h2>
          <p style={styles.paragraph}>We use collected information to:</p>
          <ul style={styles.list}>
            <li>Provide wishlist functionality</li>
            <li>Synchronize wishlist data</li>
            <li>Generate analytics and reports</li>
            <li>Deliver notifications and reminders</li>
            <li>Improve app performance</li>
            <li>Provide customer support</li>
            <li>Comply with legal obligations</li>
          </ul>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>Third-Party Services</h2>
          <p style={styles.paragraph}>Wishlist Growth may integrate with:</p>
          <ul style={styles.list}>
            <li>Shopify</li>
            <li>Klaviyo</li>
            <li>Google Analytics</li>
            <li>Meta (Facebook)</li>
            <li>TikTok</li>
            <li>Other marketing and analytics platforms</li>
          </ul>
          <p style={styles.paragraph}>
            These services may collect and process information according to their own privacy policies.
          </p>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>Data Storage & Security</h2>
          <p style={styles.paragraph}>
            We implement appropriate technical and organizational measures to protect personal information from unauthorized access, disclosure, or misuse.
          </p>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>Data Retention</h2>
          <p style={styles.paragraph}>
            We retain information only as long as necessary to provide our services and comply with legal obligations.
          </p>
          <p style={styles.paragraph}>
            Upon app uninstallation, merchant data may be deleted according to Shopify requirements and our retention policies.
          </p>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>GDPR Rights</h2>
          <p style={styles.paragraph}>If you are located in the European Economic Area (EEA), you have the right to:</p>
          <ul style={styles.list}>
            <li>Access your data</li>
            <li>Correct inaccurate data</li>
            <li>Request deletion of data</li>
            <li>Restrict processing</li>
            <li>Object to processing</li>
            <li>Request data portability</li>
          </ul>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>California Privacy Rights</h2>
          <p style={styles.paragraph}>
            California residents may have additional rights under applicable privacy laws.
          </p>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>Cookies & Tracking Technologies</h2>
          <p style={styles.paragraph}>We may use cookies and similar technologies to:</p>
          <ul style={styles.list}>
            <li>Maintain user sessions</li>
            <li>Improve functionality</li>
            <li>Analyze app performance</li>
            <li>Enhance user experience</li>
          </ul>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>Shopify Required Webhooks</h2>
          <p style={styles.paragraph}>
            Wishlist Growth may receive and process Shopify-required privacy webhooks relating to customer data requests and deletion requests.
          </p>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>Changes to This Policy</h2>
          <p style={styles.paragraph}>
            We may update this Privacy Policy from time to time. Updates will be posted on this page with a revised effective date.
          </p>
        </section>

        <section style={styles.section}>
          <h2 style={styles.heading}>Contact Information</h2>
          <p style={styles.paragraph}>If you have questions regarding this Privacy Policy, contact us:</p>
          <p style={styles.paragraph}>
            <strong>Email:</strong> info@swastikawebtechnology.com<br />
            <strong>Website:</strong> <a href="https://swastikawebtechnology.com" style={styles.link}>https://swastikawebtechnology.com</a>
          </p>
        </section>

        <footer style={styles.footer}>
          <p>&copy; {new Date().getFullYear()} Wishlist Growth. All rights reserved.</p>
        </footer>
      </div>
    </div>
  );
}

const styles = {
  container: {
    backgroundColor: "#f9fafb",
    minHeight: "100vh",
    padding: "40px 20px",
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    color: "#333",
    lineHeight: "1.6",
  },
  content: {
    maxWidth: "800px",
    margin: "0 auto",
    backgroundColor: "#ffffff",
    padding: "50px",
    borderRadius: "8px",
    boxShadow: "0 4px 6px rgba(0, 0, 0, 0.05)",
  },
  title: {
    fontSize: "32px",
    fontWeight: "bold",
    marginBottom: "10px",
    color: "#111827",
  },
  lastUpdated: {
    fontSize: "14px",
    color: "#6b7280",
    marginBottom: "40px",
    fontStyle: "italic",
  },
  section: {
    marginBottom: "35px",
  },
  heading: {
    fontSize: "24px",
    fontWeight: "600",
    marginBottom: "15px",
    color: "#1f2937",
    borderBottom: "1px solid #e5e7eb",
    paddingBottom: "8px",
  },
  subheading: {
    fontSize: "18px",
    fontWeight: "600",
    marginTop: "20px",
    marginBottom: "10px",
    color: "#374151",
  },
  paragraph: {
    marginBottom: "12px",
    fontSize: "16px",
    color: "#4b5563",
  },
  list: {
    paddingLeft: "20px",
    marginBottom: "20px",
    color: "#4b5563",
  },
  link: {
    color: "#2563eb",
    textDecoration: "none",
  },
  footer: {
    marginTop: "60px",
    paddingTop: "20px",
    borderTop: "1px solid #e5e7eb",
    textAlign: "center",
    fontSize: "14px",
    color: "#9ca3af",
  }
};
