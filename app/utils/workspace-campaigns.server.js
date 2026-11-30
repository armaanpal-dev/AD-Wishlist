import { randomBytes } from "node:crypto";
import { canRole } from "./roles.js";
import { validateCampaign } from "./campaigns.server.js";
import { withWishlistLock } from "./wishlist-store.server.js";
const writableRoles = ["owner", "admin", "marketing"];
export async function campaignStores(client, context, now = new Date()) {
  if (!canRole(context.access?.role || "legacy", "marketing.manage")) return [];
  const memberships = context.access?.staffId ? await client.teamMember.findMany({ where: { staffId: context.access.staffId, role: { in: writableRoles }, verifiedUntil: { gt: now } }, select: { shop: true }, take: 50 }) : [];
  const shops = [...new Set([context.session.shop, ...memberships.map(row => row.shop)])];
  return (await client.session.findMany({ where: { shop: { in: shops }, isOnline: false }, distinct: ["shop"], select: { shop: true } })).map(row => row.shop).sort();
}
export async function createWorkspaceCampaigns(client, context, form, lock = withWishlistLock, clock = () => new Date()) {
  if (!canRole(context.access?.role || "legacy", "marketing.manage")) throw new Response("Marketing access required", { status: 403 });
  const config = validateCampaign(form), operationId = String(form.get("operationId") || "");
  const shops = [...new Set(form.getAll("shops").map(String))];
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(operationId) || !shops.length || shops.length > 10 || shops.some(shop => !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop))) throw new Response("Select 1–10 authorized stores and a valid operation", { status: 400 });
  const authorized = await campaignStores(client, context, clock());
  if (shops.some(shop => !authorized.includes(shop))) throw new Response("A selected store is not authorized", { status: 403 });
  const results = [];
  for (const shop of shops) {
    try {
      const campaign = await lock(shop, async tx => {
        if (!await tx.session.findFirst({ where: { shop, isOnline: false }, select: { id: true } })) throw new Response("Store unavailable", { status: 403 });
        // Re-check remote role/proof while holding the same shop lock as role edits.
        if (shop !== context.session.shop || context.access?.configured) {
          if (!context.access?.staffId || !await tx.teamMember.findFirst({ where: { shop, staffId: context.access.staffId, role: { in: writableRoles }, verifiedUntil: { gt: clock() } }, select: { id: true } })) throw new Response("Store access expired", { status: 403 });
        }
        const existing = await tx.campaign.findUnique({ where: { shop_operationId: { shop, operationId } } });
        if (existing) {
          if (existing.name !== config.name || existing.provider !== config.provider) throw new Response("Operation configuration changed", { status: 409 });
          return existing;
        }
        if (await tx.campaign.count({ where: { shop } }) >= 100) throw new Response("Campaign limit reached", { status: 400 });
        const created = await tx.campaign.create({ data: { shop, ...config, operationId, linkToken: randomBytes(24).toString("hex") } });
        await tx.auditEntry.create({ data: { shop, actor: context.access?.staffId || "shop-admin", action: "workspace_campaign_created", target: "campaigns", details: { sourceShop: context.session.shop, provider: config.provider, operationId } } });
        return created;
      });
      results.push({ shop, status: "created_or_existing", url: `https://${shop}/pages/wishlist?wg_campaign=${campaign.linkToken}` });
    } catch { results.push({ shop, status: "failed", url: null }); }
  }
  return results;
}
