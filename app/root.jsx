import PropTypes from "prop-types";
import { Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";

export function Layout({ children }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <link rel="preconnect" href="https://cdn.shopify.com/" />
        <link
          rel="stylesheet"
          href="https://cdn.shopify.com/static/fonts/inter/v4/styles.css"
        />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
Layout.propTypes = { children: PropTypes.node };

export default function App() {
  return <Outlet />;
}

// Last resort for errors no page handled. The details stay in the server log.
export function ErrorBoundary() {
  return (
    <main role="alert" style={{ maxWidth: 480, margin: "15vh auto", padding: "0 20px", fontFamily: "Inter, sans-serif", textAlign: "center" }}>
      <h1 style={{ fontSize: 22 }}>Something went wrong</h1>
      <p style={{ color: "#616a75" }}>This page could not be loaded. Please reload it, or open AD Wishlist again from your Shopify admin.</p>
    </main>
  );
}
