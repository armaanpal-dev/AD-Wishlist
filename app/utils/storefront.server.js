import { authenticate } from "../shopify.server";
import { roadmapForShop } from "./rollout.server.js";

const originalProxyPaths = new Set([
  "/api/wishlist", "/api/customization", "/api/plan-status",
  "/api/handle/wishlist/page",
  // Wishlist emails go out from every installed store, so their unsubscribe link must too.
  "/api/unsubscribe",
  // "Email me about my saved items" for signed-in shoppers.
  "/api/email-updates",
  // Loyalty points and rewards on the storefront wishlist page.
  "/api/loyalty",
]);

// Shopify signs both the shop and logged-in customer. Never trust body IDs.
export async function authenticateStorefront(request) {
  const path = new URL(request.url).pathname.replace(/\/+$/, "").toLowerCase();
  const context = await authenticate.public.appProxy(request);
  if (!context.session || !context.admin) throw new Response("Shop not installed", { status: 401 });
  if (!roadmapForShop(context.session.shop) && path !== "" && !originalProxyPaths.has(path)) throw new Response("Not found", { status: 404 });
  const params = new URL(request.url).searchParams;
  const customerId = params.get("logged_in_customer_id") || null;
  if (customerId && !/^\d+$/.test(customerId)) throw new Response("Invalid customer", { status: 400 });
  return { ...context, shop: context.session.shop, customerId };
}

export const privateHeaders = { "Cache-Control": "private, no-store" };
