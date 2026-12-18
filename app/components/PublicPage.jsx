import PropTypes from "prop-types";

export function PublicPage({ title, info, children }) {
  return <main style={{ maxWidth: 820, margin: "40px auto", padding: "0 24px 40px", fontFamily: "Inter, sans-serif", lineHeight: 1.7, color: "#202223" }}>
    <nav aria-label="Information"><a href="/support">AD Wishlist support</a>{" · "}<a href="/privacy">Privacy</a>{" · "}<a href="/terms">Terms</a></nav>
    <h1>{title}</h1>
    {children}
    <hr />
    <p>{info.businessName || "AD Wishlist's developer is identified in the Shopify app listing."}{info.businessAddress && <><br />{info.businessAddress}</>}</p>
    <p><a href={info.supportUrl}>Contact AnotherDev support</a>{info.supportEmail && <>{" · "}<a href={`mailto:${info.supportEmail}`}>{info.supportEmail}</a></>}</p>
  </main>;
}
PublicPage.propTypes = { title: PropTypes.string.isRequired, info: PropTypes.object.isRequired, children: PropTypes.node };
