import { createHash, randomBytes } from "node:crypto";
import db from "../db.server";
import { withWishlistLock } from "./wishlist-store.server";
import { triggerShopifyFlowEvent } from "./flow.server";
import { hasIntegrationAccess } from "./planLimit.server";
import { recoverySchedule } from "./recovery-schedule";
export const emailDigest = email => createHash("sha256").update(String(email || "").trim().toLowerCase()).digest("hex");
export const guestRecoveryAvailable = settings => Boolean(settings?.guestRecoveryEnabled && settings.recoveryEnabled && settings.shopifyFlowEnabled && !["twilio", "push"].includes(settings.recoveryProvider));
export async function requestGuestRecovery(shop, admin, sessionId, email, now = new Date()) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!/^[\w-]{20,128}$/.test(sessionId || "") || normalized.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(normalized)) throw new Response("Enter a valid email and saved wishlist session", { status: 400 });
  const settings = await db.settings.findUnique({ where: { shop } });
  if (!guestRecoveryAvailable(settings) || !await hasIntegrationAccess(shop)) return;
  const response = await admin.graphql(`query GuestRecoveryContact($query: String!) { customers(first: 2, query: $query) { nodes { id email emailMarketingConsent { marketingState } } } }`, { variables: { query: `email:"${normalized}"` } });
  const json = await response.json(), nodes = json.data?.customers?.nodes;
  if (json.errors || !Array.isArray(nodes) || nodes.length !== 1 || nodes[0].email?.toLowerCase() !== normalized || nodes[0].emailMarketingConsent?.marketingState !== "SUBSCRIBED") return;
  const customerId = /^gid:\/\/shopify\/Customer\/([1-9]\d*)$/.exec(nodes[0].id || "")?.[1];
  if (!customerId || !Number.isSafeInteger(Number(customerId))) return;
  const token = randomBytes(32).toString("hex");
  const proof = await withWishlistLock(shop, async tx => {
    const fresh = await tx.settings.findUnique({ where: { shop } }); if (!guestRecoveryAvailable(fresh)) return null;
    const owner = await tx.wishlist.findFirst({ where: { shop, sessionId, customerId: null }, select: { id: true } }); if (!owner) return null;
    const day = new Date(now); day.setUTCHours(0, 0, 0, 0);
    if (await tx.guestEmailProof.count({ where: { shop, createdAt: { gte: day } } }) >= 10 || await tx.guestEmailProof.count({ where: { shop, customerId, createdAt: { gte: new Date(now.getTime() - 86400000) } } })) return null;
    await tx.guestEmailProof.deleteMany({ where: { shop, createdAt: { lt: new Date(now.getTime() - 30 * 86400000) } } });
    return tx.guestEmailProof.create({ data: { shop, wishlistId: owner.id, customerId, emailHash: emailDigest(normalized), tokenHash: emailDigest(token), createdAt: now, expiresAt: new Date(now.getTime() + 1800000) } });
  });
  if (proof) await triggerShopifyFlowEvent(admin, "wishlist-guest-verification", { customer_id: Number(customerId), verificationUrl: `https://${shop}/pages/wishlist#wg_recover=${token}`, requestId: proof.id });
}
export async function confirmGuestRecovery(shop, admin, token, signedCustomerId, now = new Date()) {
  if (!/^[a-f0-9]{64}$/.test(token || "")) throw new Response("Invalid recovery link", { status: 400 });
  const proof = await db.guestEmailProof.findFirst({ where: { shop, tokenHash: emailDigest(token), consumedAt: null, expiresAt: { gt: now } } });
  if (!proof?.wishlistId || signedCustomerId && signedCustomerId !== proof.customerId) throw new Response("Recovery link unavailable or belongs to another signed-in account", { status: 401 });
  const response = await admin.graphql(`query VerifyGuestRecovery($id: ID!) { customer(id: $id) { email emailMarketingConsent { marketingState } } }`, { variables: { id: `gid://shopify/Customer/${proof.customerId}` } });
  const json = await response.json(), customer = json.data?.customer;
  if (json.errors || !customer?.email || emailDigest(customer.email) !== proof.emailHash || customer.emailMarketingConsent?.marketingState !== "SUBSCRIBED") throw new Response("Email permission or identity changed; request another recovery link", { status: 401 });
  return withWishlistLock(shop, async tx => {
    if (!guestRecoveryAvailable(await tx.settings.findUnique({ where: { shop } }))) throw new Response("Guest email recovery is disabled", { status: 409 });
    const owner = await tx.wishlist.findFirst({ where: { id: proof.wishlistId, shop, customerId: null }, include: { items: { take: 501, select: { id: true } } } });
    if (!owner || owner.items.length > 500) throw new Response("Guest wishlist is unavailable or exceeds the recovery limit", { status: 409 });
    const consumed = await tx.guestEmailProof.updateMany({ where: { id: proof.id, shop, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
    if (!consumed.count) throw new Response("Recovery link already used or expired", { status: 409 });
    const sessionId = "guest_" + randomBytes(32).toString("hex");
    await tx.wishlist.update({ where: { id: owner.id }, data: { sessionId } });
    const values = { shop, customerId: proof.customerId, emailHash: proof.emailHash, verifiedAt: now, expiresAt: new Date(now.getTime() + 90 * 86400000) };
    await tx.guestRecovery.upsert({ where: { wishlistId: owner.id }, create: { wishlistId: owner.id, ...values }, update: values });
    if (owner.items.length) await tx.recoveryJob.createMany({ data: owner.items.flatMap(item => recoverySchedule(shop, item.id, now).map(job => ({ ...job, createdAt: now }))), skipDuplicates: true });
    return { sessionId };
  });
}
