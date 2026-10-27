import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
export function validJobAuthorization(header, secret) {
  if (typeof secret !== "string" || secret.length < 32 || typeof header !== "string") return false;
  const supplied = Buffer.from(header), expected = Buffer.from(`Bearer ${secret}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
