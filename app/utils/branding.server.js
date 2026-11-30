import { Resolver } from "node:dns/promises";
import { env } from "node:process";
export function validPortalDomain(value) {
  return typeof value === "string" && value.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value) && !/\.(?:myshopify\.com|localhost|local|internal|test|invalid|example)$/.test(value);
}
export function validateBranding(form) {
  const name = String(form.get("name") || "").trim(), accent = String(form.get("accent") || "#5c6ac4"), domain = String(form.get("domain") || "").trim().toLowerCase() || null, logoUrl = String(form.get("logoUrl") || "").trim();
  if (!name || name.length > 80 || [...name].some(char => char.charCodeAt(0) < 32) || !/^#[a-fA-F0-9]{6}$/.test(accent) || domain && !validPortalDomain(domain) || logoUrl.length > 2048) throw new Response("Enter valid branding and a public domain", { status: 400 });
  if (logoUrl) { let url; try { url = new URL(logoUrl); } catch { throw new Response("Invalid logo URL", { status: 400 }); } if (url.protocol !== "https:" || url.username || url.password) throw new Response("Use an HTTPS logo URL", { status: 400 }); }
  return { name, accent, domain, logoUrl, enabled: form.get("enabled") === "on" };
}
export function cnameTarget() {
  const target = env.WHITELABEL_CNAME_TARGET || ""; return validPortalDomain(target) ? target : null;
}
export async function verifyPortalDomain(row, dns = new Resolver({ timeout: 1500, tries: 2 })) {
  const target = cnameTarget();
  if (!target || !row.domain || !row.challenge || !validPortalDomain(row.domain) || row.domain === target) return false;
  try {
    const [txt, cname] = await Promise.all([dns.resolveTxt(`_wishlist-growth.${row.domain}`), dns.resolveCname(row.domain)]);
    return txt.some(parts => parts.join("") === `wishlist-growth=${row.challenge}`) && cname.some(host => host.toLowerCase().replace(/\.$/, "") === target);
  } catch { return false; }
}
export function activePortal(row, now = new Date()) { return Boolean(row?.enabled && row.domain && validPortalDomain(row.domain) && row.verifiedUntil && new Date(row.verifiedUntil) > now); }
