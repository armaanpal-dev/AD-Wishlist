import { canRole } from "./roles.js";
import { campaignStores } from "./workspace-campaigns.server.js";
import { withWishlistLock } from "./wishlist-store.server.js";
import { money, decimal } from "./revenue.server.js";
export async function saveAgencyClient(client, context, form, lock = withWishlistLock) {
  if (!canRole(context.access?.role || "legacy", "marketing.manage")) throw new Response("Marketing permission required", { status: 403 });
  const targetShop = String(form.get("targetShop") || ""), label = String(form.get("label") || "").trim(), servicePlan = String(form.get("servicePlan") || "Managed").trim();
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(targetShop) || !label || label.length > 80 || !servicePlan || servicePlan.length > 80 || [...label + servicePlan].some(char => char.charCodeAt(0) < 32)) throw new Response("Enter a valid client and service label", { status: 400 });
  const values = { label, servicePlan, active: form.get("active") === "on" };
  if (form.has("fee") || form.has("currency")) {
    if (!canRole(context.access?.role || "legacy", "billing.manage")) throw new Response("Only owners/admins can edit service fee records", { status: 403 });
    const fee = String(form.get("fee") || "").trim(), currency = String(form.get("currency") || "").trim().toUpperCase(), amount = fee ? money(fee) : null;
    if (fee && (amount === null || !/^[A-Z]{3}$/.test(currency)) || !fee && currency) throw new Response("Enter a nonnegative fee and currency, or leave both empty", { status: 400 });
    Object.assign(values, { fee: fee ? decimal(amount) : null, currency: currency || null });
  }
  const available = await campaignStores(client, context);
  if (!available.includes(targetShop)) throw new Response("Client store access is not currently verified", { status: 403 });
  return lock(context.session.shop, async tx => {
    if (!(await campaignStores(tx, context)).includes(targetShop)) throw new Response("Client store access expired", { status: 403 });
    if (!await tx.agencyClient.findUnique({ where: { shop_targetShop: { shop: context.session.shop, targetShop } } }) && await tx.agencyClient.count({ where: { shop: context.session.shop } }) >= 100) throw new Response("Client record limit reached", { status: 400 });
    const row = await tx.agencyClient.upsert({ where: { shop_targetShop: { shop: context.session.shop, targetShop } }, create: { shop: context.session.shop, targetShop, ...values }, update: values });
    await tx.auditEntry.create({ data: { shop: context.session.shop, actor: context.access?.staffId || "shop-admin", action: "agency_client_saved", target: "agency", details: { targetShop, active: values.active, feeChanged: form.has("fee") } } });
    return row.id;
  });
}
