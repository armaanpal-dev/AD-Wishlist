import { redirect } from "react-router";

// Entry point only: Shopify opens the app URL with launch parameters, which are forwarded
// into the embedded app. There is no landing page and no shop-domain form here
// (App Store requirement 2.3.1).
export const loader = async ({ request }) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return redirect("/app");
};
