import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Buffer } from "node:buffer";

function key() {
  const value = process.env.RECOVERY_CREDENTIAL_KEY || "";
  if (!/^[A-Za-z0-9+/]{43}=$/.test(value)) throw new Error("Credential encryption is not configured");
  const bytes = Buffer.from(value, "base64");
  if (bytes.length !== 32 || bytes.toString("base64") !== value) throw new Error("Credential encryption is not configured");
  return bytes;
}
export function credentialVaultReady() { try { key(); return true; } catch { return false; } }
function context(shop, purpose) {
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) || !/^[a-z][a-z0-9_-]{0,63}$/.test(purpose)) throw new Error("Invalid credential context");
  return Buffer.from(JSON.stringify(["wishlist-credential-v1", shop, purpose]));
}
export function sealCredential(value, shop, purpose) {
  if (typeof value !== "string" || !value || value.length > 4096) throw new Error("Invalid credential");
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(context(shop, purpose));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}
export function openCredential(value, shop, purpose) {
  try {
    if (typeof value !== "string" || value.length > 6000) throw new Error();
    const parts = value.split(".");
    if (parts.length !== 4 || parts[0] !== "v1" || !parts.slice(1).every(part => /^[A-Za-z0-9_-]+$/.test(part))) throw new Error();
    const [, nonce, tag, body] = parts, iv = Buffer.from(nonce, "base64url"), auth = Buffer.from(tag, "base64url");
    if (iv.length !== 12 || auth.length !== 16) throw new Error();
    const decipher = createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAAD(context(shop, purpose)); decipher.setAuthTag(auth);
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch { throw new Error("Saved credential unavailable; reconnect this service"); }
}
