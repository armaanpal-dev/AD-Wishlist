import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { hasIntegrationAccess } from "../utils/planLimit.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import { customerLoyalty, deleteUnusedReward, grantedScopes, loyaltyProgram, loyaltyRules, redeemReward } from "../utils/loyalty.server";

// Storefront loyalty widget, Rewards page and wishlist-page panel, served through the app
// proxy at /apps/wishlist/loyalty. Shopify signs the shop and the signed-in customer, so
// no IDs are taken from the browser.
async function openProgram(shop) {
  const program = loyaltyProgram(await db.loyaltyProgram.findUnique({ where: { shop } }));
  return program.enabled && await hasIntegrationAccess(shop) ? program : null;
}

export async function loader({ request }) {
  const { shop, customerId, session } = await authenticateStorefront(request);
  const program = await openProgram(shop);
  if (!program) return data({ enabled: false }, { headers: privateHeaders });
  const rules = loyaltyRules(program, Boolean(customerId));
  if (!customerId) return data(rules, { headers: privateHeaders });
  const { balance, rewards, pointsExpireOn } = await customerLoyalty(db, shop, customerId, program);
  const scopes = grantedScopes(session);
  return data({ ...rules, balance, rewards, pointsExpireOn, canRedeem: scopes.includes("write_discounts"), canDelete: scopes.includes("read_discounts") && scopes.includes("write_discounts") }, { headers: privateHeaders });
}

export async function action({ request }) {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: privateHeaders });
  const { shop, customerId, admin, session } = await authenticateStorefront(request);
  if (!customerId) return data({ error: "Sign in to use your points." }, { status: 401, headers: privateHeaders });
  const program = await openProgram(shop);
  if (!program) return data({ error: "Rewards are not available right now." }, { status: 400, headers: privateHeaders });
  let body = new URLSearchParams();
  try { body = new URLSearchParams(await request.text()); } catch {}
  try {
    const scopes = grantedScopes(session);
    const result = body.get("intent") === "delete"
      ? await deleteUnusedReward({ client: db, lock: withWishlistLock, admin, shop, customerId, code: body.get("code"), scopes })
      : await redeemReward({ client: db, lock: withWishlistLock, admin, shop, customerId, program, points: body.get("points"), scopes });
    return data(result, { status: result.error ? 400 : 200, headers: privateHeaders });
  } catch (error) {
    console.error("Storefront reward redemption failed", error?.name || "Error");
    return data({ error: "We couldn’t create your reward. Please try again later." }, { status: 500, headers: privateHeaders });
  }
}
