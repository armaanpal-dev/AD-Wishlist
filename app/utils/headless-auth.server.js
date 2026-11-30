import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import { openCredential } from "./credential-vault.server";
import { withWishlistLock } from "./wishlist-store.server";

export function headlessSignature(secret, timestamp, nonce, raw) {
  return createHmac("sha256", secret).update(`${timestamp}\n${nonce}\nPOST\n/api/headless\n${createHash("sha256").update(raw).digest("hex")}`).digest("hex");
}
export async function authenticateHeadless(request, raw, now = new Date()) {
  const shop = request.headers.get("X-Wishlist-Shop") || "", timestamp = request.headers.get("X-Wishlist-Time") || "", nonce = request.headers.get("X-Wishlist-Nonce") || "", signature = request.headers.get("X-Wishlist-Signature") || "";
  if (request.method !== "POST" || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) || !/^\d{10,13}$/.test(timestamp) || Math.abs(now.getTime() - Number(timestamp)) > 60000 || !/^[a-f0-9-]{36}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(signature)) throw new Response("Invalid headless authentication", { status: 401 });
  return withWishlistLock(shop, async tx => {
    const settings = await tx.settings.findUnique({ where: { shop } });
    if (!settings?.headlessEnabled || !settings.headlessKeyEncrypted) throw new Response("Headless integration is disabled", { status: 401 });
    let secret; try { secret = openCredential(settings.headlessKeyEncrypted, shop, "headless"); } catch { throw new Response("Reconnect the headless integration", { status: 401 }); }
    const expected = headlessSignature(secret, timestamp, nonce, raw);
    if (!timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"))) throw new Response("Invalid headless signature", { status: 401 });
    if (!await tx.session.findFirst({ where: { shop, isOnline: false }, select: { id: true } })) throw new Response("Shop not installed", { status: 401 });
    if (await tx.headlessNonce.findUnique({ where: { shop_nonce: { shop, nonce } } })) throw new Response("Headless request already used", { status: 409 });
    await tx.headlessNonce.deleteMany({ where: { shop, createdAt: { lt: new Date(now.getTime() - 120000) } } });
    if (await tx.headlessNonce.count({ where: { shop } }) >= 2000) throw new Response("Headless request limit reached", { status: 429 });
    await tx.headlessNonce.create({ data: { shop, nonce, createdAt: now } });
    return shop;
  });
}
