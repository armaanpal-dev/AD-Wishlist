// SERVER ONLY. Never bundle this module or the shared secret into browser code.
import { createHash, createHmac, randomUUID } from "node:crypto";
export function createWishlistClient({ appUrl, shop, secret, transport = fetch }) {
  const endpoint = new URL("/api/headless", appUrl);
  if (endpoint.protocol !== "https:" || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) || !/^[A-Za-z0-9_-]{43}$/.test(secret || "")) throw new Error("Invalid server wishlist configuration");
  async function send(body) {
    const raw = JSON.stringify(body), timestamp = String(Date.now()), nonce = randomUUID();
    const signature = createHmac("sha256", secret).update(`${timestamp}\n${nonce}\nPOST\n/api/headless\n${createHash("sha256").update(raw).digest("hex")}`).digest("hex");
    const response = await transport(endpoint.href, { method: "POST", redirect: "error", signal: AbortSignal.timeout(15000), headers: { "Content-Type": "application/json", "X-Wishlist-Shop": shop, "X-Wishlist-Time": timestamp, "X-Wishlist-Nonce": nonce, "X-Wishlist-Signature": signature }, body: raw });
    if (!response.ok) throw new Error(`Wishlist service returned HTTP ${response.status}`);
    return response.json();
  }
  return { read: identity => send({ ...identity, intent: "read" }), write: (identity, input) => send({ ...identity, intent: "write", input }) };
}
