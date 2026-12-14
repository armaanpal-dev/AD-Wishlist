import { LoginErrorType } from "@shopify/shopify-app-react-router/server";

// Merchants are never asked to type a shop domain (App Store requirement 2.3.1), so
// these messages send them back to the Shopify admin instead.
export function loginErrorMessage(loginErrors) {
  if (loginErrors?.shop === LoginErrorType.MissingShop) {
    return { shop: "Open AD Wishlist from your Shopify admin to sign in." };
  } else if (loginErrors?.shop === LoginErrorType.InvalidShop) {
    return { shop: "This store link isn't valid. Open AD Wishlist from your Shopify admin to sign in." };
  }

  return {};
}
