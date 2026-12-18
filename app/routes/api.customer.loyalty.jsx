import { authenticate, unauthenticated } from "../shopify.server";
import db from "../db.server";
import { hasIntegrationAccess } from "../utils/planLimit.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import { customerLoyalty, deleteUnusedReward, grantedScopes, loyaltyProgram, loyaltyRules, redeemReward } from "../utils/loyalty.server";

// Loyalty block in Shopify customer accounts (extensions/customer-account-ui). The customer
// comes only from Shopify's signed session token; identities in the URL are ignored. It is
// shown whatever the storefront setting, as long as the program is on and the plan is paid.
const respond = (cors, body, status = 200) => cors(new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
}));

async function identify(request) {
  const { sessionToken, cors } = await authenticate.public.customerAccount(request);
  const dest = String(sessionToken?.dest || "");
  const shop = new URL(dest.startsWith("https://") ? dest : `https://${dest}`).hostname;
  const customerId = /^gid:\/\/shopify\/Customer\/([1-9]\d*)$/.exec(sessionToken?.sub || "")?.[1] || null;
  return { shop, customerId, cors };
}
async function openProgram(shop) {
  const program = loyaltyProgram(await db.loyaltyProgram.findUnique({ where: { shop } }));
  return program.enabled && await hasIntegrationAccess(shop) ? program : null;
}

export async function loader({ request }) {
  const { shop, customerId, cors } = await identify(request);
  if (!customerId) return respond(cors, { error: "Customer authentication required" }, 401);
  try {
    const program = await openProgram(shop);
    if (!program) return respond(cors, { enabled: false });
    const [{ balance, rewards, pointsExpireOn }, installed] = await Promise.all([
      customerLoyalty(db, shop, customerId, program),
      db.session.findFirst({ where: { shop, isOnline: false }, select: { scope: true } }),
    ]);
    const rewardsUrl = program.storefrontDisplay === "page" && program.rewardsPageHandle ? `https://${shop}/pages/${program.rewardsPageHandle}` : null;
    const scopes = grantedScopes(installed);
    return respond(cors, { ...loyaltyRules(program, true), balance, rewards, pointsExpireOn, canRedeem: scopes.includes("write_discounts"), canDelete: scopes.includes("read_discounts") && scopes.includes("write_discounts"), rewardsUrl });
  } catch (error) {
    console.error("Customer loyalty read failed", error?.name || "Error");
    return respond(cors, { error: "Internal Server Error" }, 500);
  }
}

export async function action({ request }) {
  const { shop, customerId, cors } = await identify(request);
  if (request.method !== "POST") return respond(cors, { error: "Method not allowed" }, 405);
  if (!customerId) return respond(cors, { error: "Sign in to use your points." }, 401);
  const program = await openProgram(shop);
  let store = null;
  try { store = program ? await unauthenticated.admin(shop) : null; } catch { store = null; }
  if (!program || !store) return respond(cors, { error: "Rewards are not available right now." }, 400);
  try {
    const body = await request.json().catch(() => ({}));
    const scopes = grantedScopes(store.session);
    const result = body.intent === "delete"
      ? await deleteUnusedReward({ client: db, lock: withWishlistLock, admin: store.admin, shop, customerId, code: body.code, scopes })
      : await redeemReward({ client: db, lock: withWishlistLock, admin: store.admin, shop, customerId, program, points: body.points, scopes });
    return respond(cors, result, result.error ? 400 : 200);
  } catch (error) {
    // Without the CORS headers the account page could not read the answer at all.
    console.error("Customer reward redemption failed", error?.name || "Error");
    return respond(cors, { error: "We couldn’t create your reward. Please try again later." }, 500);
  }
}
