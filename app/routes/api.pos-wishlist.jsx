import db from "../db.server";
import { authenticate, unauthenticated } from "../shopify.server";
import { wishlistAction } from "../utils/wishlist-actions.server";
import { privateHeaders } from "../utils/storefront.server";

async function context(request) {
  const { sessionToken, cors } = await authenticate.pos(request);
  let shop; try { shop = new URL(sessionToken.dest).hostname; } catch { throw new Response("Invalid POS shop", { status: 401 }); }
  const user = String(sessionToken.sub || "").split("/").pop();
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) || !/^\d+$/.test(user || "")) throw new Response("Invalid POS identity", { status: 401 });
  const settings = await db.settings.findUnique({ where: { shop } });
  if (!settings?.posEnabled || !Array.isArray(settings.posUserIds) || !settings.posUserIds.includes(user)) return { denied: cors(new Response("POS user is not authorized for wishlist access", { status: 403, headers: privateHeaders })) };
  if (!await db.session.findFirst({ where: { shop, isOnline: false }, select: { id: true } })) return { denied: cors(new Response("Shop not installed", { status: 401, headers: privateHeaders })) };
  const customerId = new URL(request.url).searchParams.get("customerId") || "";
  if (!/^[1-9]\d{0,31}$/.test(customerId)) return { denied: cors(new Response("Select a valid customer", { status: 400, headers: privateHeaders })) };
  return { shop, user, customerId, cors };
}
export async function loader({ request }) {
  const ctx = await context(request); if (ctx.denied) return ctx.denied;
  const wishlist = await db.wishlist.findFirst({ where: { shop: ctx.shop, customerId: ctx.customerId }, include: { items: { orderBy: { createdAt: "desc" }, take: 101 } } });
  await db.auditEntry.create({ data: { shop: ctx.shop, actor: `pos-user:${ctx.user}`, action: "pos_wishlist_read", target: "pos-wishlist", details: { truncated: (wishlist?.items.length || 0) > 100 } } });
  return ctx.cors(Response.json({ items: (wishlist?.items || []).slice(0, 100), wishlistId: wishlist?.id || null, truncated: (wishlist?.items.length || 0) > 100 }, { headers: privateHeaders }));
}
export async function action({ request }) {
  const ctx = await context(request); if (ctx.denied) return ctx.denied;
  let body; try { body = await request.json(); } catch { return ctx.cors(new Response("Invalid JSON", { status: 400 })); }
  if (!["added", "remove", "cart_add"].includes(body?.status)) return ctx.cors(new Response("Invalid POS action", { status: 400 }));
  const { admin } = await unauthenticated.admin(ctx.shop);
  const result = await wishlistAction(new Request(request.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, sessionId: `pos_customer_${ctx.customerId}_signed` }) }), { ...ctx, admin });
  // React Router data() results are returned with their status/headers intact.
  const response = result instanceof Response ? result : Response.json(result.data, { status: result.init?.status || 200, headers: privateHeaders });
  await db.auditEntry.create({ data: { shop: ctx.shop, actor: `pos-user:${ctx.user}`, action: "pos_wishlist_write", target: "pos-wishlist", details: { kind: body.status, status: response.status } } });
  return ctx.cors(response);
}
