import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { useLoaderData } from "react-router";
import { login } from "../../shopify.server";
import { loginErrorMessage } from "./error.server";

// Installation and sign-in start on Shopify-owned surfaces (App Store requirement 2.3.1).
// A link that already carries ?shop= is still forwarded to Shopify by login(); the page
// never offers a field for typing a myshopify.com address, and there is no form action.
export const loader = async ({ request }) => {
  // Health probes must not enter Shopify's form/OAuth handling for a HEAD request.
  if (request.method === "HEAD") return { errors: {} };
  const errors = loginErrorMessage(await login(request));

  return { errors };
};

export default function Auth() {
  const { errors } = useLoaderData();

  return (
    <AppProvider embedded={false}>
      <s-page>
        <s-section heading="Open AD Wishlist from Shopify">
          {errors?.shop && <s-banner tone="critical">{errors.shop}</s-banner>}
          <s-paragraph>
            AD Wishlist runs inside your Shopify admin. Go to Apps in your Shopify admin
            and select AD Wishlist.
          </s-paragraph>
          <s-paragraph>
            Not installed yet? Install AD Wishlist from the Shopify App Store.
          </s-paragraph>
        </s-section>
      </s-page>
    </AppProvider>
  );
}
