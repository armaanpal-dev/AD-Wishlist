import { randomBytes } from "node:crypto";
import { withWishlistLock } from "./wishlist-store.server.js";

export function validateOfferPolicy(form) {
  const result = { recoveryOfferEnabled: form.get("enabled") === "on" };
  for (const [key, max] of [["recoveryOfferPercent", 30], ["recoveryOfferLifetimeHours", 72], ["recoveryOfferDailyCap", 100]]) {
    const raw = String(form.get(key) || "");
    if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > max) throw new Response("Choose a valid discount percentage, lifetime and daily cap.", { status: 400 });
    result[key] = Number(raw);
  }
  return result;
}
export const hasDiscountScope = scope => String(scope || "").split(",").map(value => value.trim()).includes("write_discounts");

export async function recoveryOffer(client, admin, shop, job, item, now = new Date(), lock = withWishlistLock) {
  if (job.hours !== 72 || !/^[1-9]\d*$/.test(item.wishlist.customerId || "") || !/^[1-9]\d*$/.test(item.variantId)) return null;
  const grant = await lock(shop, async tx => {
    const settings = await tx.settings.findUnique({ where: { shop } });
    if (!settings?.recoveryOfferEnabled) return null;
    const session = await tx.session.findFirst({ where: { shop, isOnline: false }, select: { scope: true } });
    if (!hasDiscountScope(session?.scope)) return null;
    const existing = await tx.recoveryOffer.findUnique({ where: { jobId: job.id } });
    if (existing) return existing.shop === shop && existing.customerId === item.wishlist.customerId && existing.variantId === item.variantId && existing.expiresAt > now ? existing : null;
    const day = new Date(now); day.setUTCHours(0, 0, 0, 0);
    if (await tx.recoveryOffer.count({ where: { shop, createdAt: { gte: day } } }) >= settings.recoveryOfferDailyCap) return null;
    if (await tx.recoveryOffer.count({ where: { shop, customerId: item.wishlist.customerId, createdAt: { gte: new Date(now.getTime() - 30 * 86400000) } } })) return null;
    const ownedJob = await tx.recoveryJob.findFirst({ where: { id: job.id, shop, itemId: item.id, hours: 72, item: { wishlist: { shop, customerId: item.wishlist.customerId } } }, select: { id: true } });
    if (!ownedJob) return null;
    const reserved = await tx.recoveryOffer.create({ data: { jobId: job.id, shop, customerId: item.wishlist.customerId, variantId: item.variantId, code: "WG-" + randomBytes(12).toString("hex").toUpperCase(), percent: settings.recoveryOfferPercent, createdAt: now, expiresAt: new Date(now.getTime() + settings.recoveryOfferLifetimeHours * 3600000) } });
    await tx.auditEntry.create({ data: { shop, actor: "system", action: "recovery_offer_reserved", target: "offers", details: { offerId: reserved.id, percent: reserved.percent } } });
    return reserved;
  });
  if (!grant) return null;
  if (!grant.discountId) {
    // A stable reserved code survives a successful Shopify write followed by a process crash.
    const lookup = await admin.graphql(`query RecoveryDiscount($code: String!) { codeDiscountNodeByCode(code: $code) { id codeDiscount { ... on DiscountCodeBasic { title } } } }`, { variables: { code: grant.code } });
    const found = await lookup.json(); if (found.errors || !found.data || !Object.hasOwn(found.data, "codeDiscountNodeByCode")) throw new Error("Offer lookup unavailable");
    let id = found.data?.codeDiscountNodeByCode?.id;
    if (id && found.data.codeDiscountNodeByCode.codeDiscount?.title !== "Wishlist recovery offer") throw new Error("Offer code conflict");
    if (!id) {
      const response = await admin.graphql(`mutation RecoveryDiscountCreate($input: DiscountCodeBasicInput!) { discountCodeBasicCreate(basicCodeDiscount: $input) { codeDiscountNode { id } userErrors { field message } } }`, { variables: { input: {
        title: "Wishlist recovery offer", code: grant.code, startsAt: grant.createdAt.toISOString(), endsAt: grant.expiresAt.toISOString(),
        context: { customers: { add: [`gid://shopify/Customer/${grant.customerId}`] } },
        customerGets: { value: { percentage: grant.percent / 100 }, items: { products: { productVariantsToAdd: [`gid://shopify/ProductVariant/${grant.variantId}`] } } },
        usageLimit: 1, appliesOncePerCustomer: true, recurringCycleLimit: 1,
        combinesWith: { orderDiscounts: false, productDiscounts: false, shippingDiscounts: false },
      } } });
      const data = await response.json(), created = data.data?.discountCodeBasicCreate;
      if (data.errors || created?.userErrors?.length || !created?.codeDiscountNode?.id) throw new Error("Offer creation unavailable");
      id = created.codeDiscountNode.id;
    }
    await client.recoveryOffer.updateMany({ where: { id: grant.id, shop }, data: { discountId: id } });
    await client.auditEntry.create({ data: { shop, actor: "system", action: "recovery_offer_created", target: "offers", details: { offerId: grant.id } } });
  }
  return { discountCode: grant.code, discountPercent: String(grant.percent), discountExpiresAt: grant.expiresAt.toISOString(), discountUrl: `https://${shop}/discount/${encodeURIComponent(grant.code)}?redirect=${encodeURIComponent(`/products/${item.variantItem?.product_handle || ""}?variant=${grant.variantId}`)}` };
}
