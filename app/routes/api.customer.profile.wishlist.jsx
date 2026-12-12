import { authenticate, unauthenticated } from "../shopify.server";
import db from "../db.server";
import { checkPlanLimit } from "../utils/planLimit.server";

export async function loader({ request }) {
  const { sessionToken, cors } = await authenticate.public.customerAccount(request);

  const shop = new URL(sessionToken.dest.startsWith("https://") ? sessionToken.dest : `https://${sessionToken.dest}`).hostname;
  const customerId = /^gid:\/\/shopify\/Customer\/([1-9]\d*)$/.exec(sessionToken?.sub || "")?.[1] || null;

  if (!customerId) return cors(new Response("Customer authentication required", { status: 401, headers: { "Cache-Control": "private, no-store" } }));

  try {
    // 1. Basic verification
    const validateSession = await db.session.findFirst({
      where: { shop }
    });

    if (!validateSession) {
      return cors(new Response(JSON.stringify({ error: "Shop session not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" }
      }));
    }

    // 2. Fetch Wishlist and Check Plan Limit
    const currencyPromise = (async () => {
      try {
        const { admin } = await unauthenticated.admin(shop);
        const result = await (await admin.graphql('query CustomerWishlistCurrency { shop { currencyCode } }')).json();
        const currency = result.data?.shop?.currencyCode;
        return /^[A-Z]{3}$/.test(currency || '') ? currency : null;
      } catch { return null; }
    })();
    const [wishlists, limitStatus, currency] = await Promise.all([
      db.wishlist.findMany({
        where: { shop, customerId: { in: [customerId, `gid://shopify/Customer/${customerId}`] } },
        include: { items: true }
      }),
      checkPlanLimit(shop),
      currencyPromise,
    ]);

    const seenVariants = new Set();
    const items = (wishlists || []).flatMap(wishlist => wishlist.items || []).filter(item => {
      if (seenVariants.has(item.variantId)) return false;
      seenVariants.add(item.variantId);
      return true;
    });
    const responseData = {
      shop,
      customerId,
      currency,
      items,
      isExceeded: limitStatus.isExceeded
    };

    return cors(new Response(JSON.stringify(responseData), {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" }
    }));

  } catch (error) {
    console.error("Customer Wishlist API Error:", error);
    return cors(new Response(JSON.stringify({ error: "Internal Server Error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" }
    }));
  }
}

export async function action({ request }) {
  const { cors } = await authenticate.public.customerAccount(request);
  return cors(new Response(JSON.stringify({ message: "Method not allowed" }), {
    status: 405,
    headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" }
  }));
}
