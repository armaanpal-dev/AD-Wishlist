import { createHash } from "node:crypto";
import { adOAuthConfig } from "./ad-oauth-providers.server.js";
import { metaAppSecretProof } from "./ad-oauth-business.server.js";
import { AD_PROVIDERS } from "./ad-providers.js";
export { AD_PROVIDERS } from "./ad-providers.js";
export function audienceHash(email, provider) {
  if (typeof email !== "string" || email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return null;
  let normalized = email.trim().toLowerCase();
  if (provider === "google") { const [local, domain] = normalized.split("@"); if (["gmail.com", "googlemail.com"].includes(domain)) normalized = local.replaceAll(".", "") + "@" + domain; }
  return createHash("sha256").update(normalized).digest("hex");
}
export function validateAdConnection(value) {
  if (!AD_PROVIDERS.includes(value.provider) || !/^\d{1,32}$/.test(value.accountId || "") || !/^\d{1,32}$/.test(value.audienceId || "")) return false;
  if (value.provider === "google" && !/^\d{10}$/.test(value.accountId)) return false;
  if (value.provider === "meta" && !/^v\d{1,2}\.0$/.test(value.apiVersion || "")) return false;
  return true;
}
// Tokens are provided only by the server vault. Callers pass SHA-256 hashes, never
// raw customer email addresses. Membership requests do not create or activate ads.
export async function sendAudienceBatch(connection, token, operation, hashes, transport = fetch) {
  if (!validateAdConnection(connection) || typeof token !== "string" || !token || token.length > 4096 || /[\r\n]/.test(token) || !["add", "remove"].includes(operation) || !Array.isArray(hashes) || !hashes.length || hashes.length > 500 || hashes.some(hash => !/^[a-f0-9]{64}$/.test(hash))) return { accepted: false };
  const { provider, accountId, audienceId } = connection;
  const call = async (url, method, body, headers = {}) => {
    const response = await transport(url, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...headers }, redirect: "error", signal: AbortSignal.timeout(15000), body: JSON.stringify(body) });
    if (!response.ok) return null;
    return response.json();
  };
  try {
    if (provider === "meta") {
      const config = connection.authMode === "meta_oauth" ? adOAuthConfig("meta") : null;
      if (connection.authMode === "meta_oauth" && (!config || connection.apiVersion !== config.apiVersion)) return { accepted: false };
      const proof = config ? metaAppSecretProof(config, token) : null;
      const accountQuery = new URLSearchParams({ fields: "account_id", ...(proof ? { appsecret_proof: proof } : {}) });
      const accountResponse = await transport(`https://graph.facebook.com/${connection.apiVersion}/${audienceId}?${accountQuery}`, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(15000) });
      const account = accountResponse.ok ? await accountResponse.json() : null;
      if (!account || String(account.account_id) !== accountId) return { accepted: false };
      const result = await call(`https://graph.facebook.com/${connection.apiVersion}/${audienceId}/users`, operation === "add" ? "POST" : "DELETE", { payload: { schema: "EMAIL_SHA256", data: hashes }, ...(proof ? { appsecret_proof: proof } : {}) });
      return { accepted: Boolean(result && !result.error && Number(result.num_received) === hashes.length && Number(result.num_invalid_entries || 0) === 0) };
    }
    if (provider === "google") {
      const result = await call(`https://datamanager.googleapis.com/v1/audienceMembers:${operation === "add" ? "ingest" : "remove"}`, "POST", {
        destinations: [{ operatingAccount: { accountType: "GOOGLE_ADS", accountId }, productDestinationId: audienceId }],
        audienceMembers: hashes.map(emailAddress => ({ userData: { userIdentifiers: [{ emailAddress }] } })), encoding: "HEX",
        ...(operation === "add" ? { consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" } } : {}),
      });
      return { accepted: Boolean(result?.requestId && !result.fieldWarnings?.length), requestId: typeof result?.requestId === "string" ? result.requestId : null };
    }
    if (provider === "pinterest") {
      const result = await call(`https://api.pinterest.com/v5/ad_accounts/${accountId}/customer_lists/${audienceId}`, "PATCH", { records: hashes.join(","), operation_type: operation === "add" ? "ADD" : "REMOVE" });
      return { accepted: Boolean(result && String(result.id) === audienceId && !result.exceptions) };
    }
    // TikTok uses a multipart upload, then an append/remove request referencing
    // the uploaded path. Never use REPLACE: the target may contain other members.
    const text = hashes.join("\n") + "\n", form = new FormData();
    form.set("advertiser_id", accountId); form.set("calculate_type", "FIRST_SHA256"); form.set("file_signature", createHash("md5").update(text).digest("hex")); form.set("file", new Blob([text], { type: "text/plain" }), "wishlist-audience.txt");
    const response = await transport("https://business-api.tiktok.com/open_api/v1.3/dmp/custom_audience/file/upload/", { method: "POST", headers: { "Access-Token": token }, redirect: "error", signal: AbortSignal.timeout(15000), body: form });
    const uploaded = response.ok ? await response.json() : null;
    if (uploaded?.code !== 0 || typeof uploaded.data?.file_path !== "string" || uploaded.data.file_path.length > 2048) return { accepted: false };
    const result = await call("https://business-api.tiktok.com/open_api/v1.3/dmp/custom_audience/update/", "POST", { advertiser_id: accountId, custom_audience_id: audienceId, action: operation === "add" ? "APPEND" : "REMOVE", file_paths: [uploaded.data.file_path] }, { "Access-Token": token });
    return { accepted: result?.code === 0 };
  } catch { return { accepted: false }; } // No identifiers, credentials or provider bodies logged.
}
