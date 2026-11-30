import { metaAppSecretProof } from "./ad-oauth-business.server.js";

export class MetaCampaignError extends Error {
  constructor(uncertain = false, code = null) { super(uncertain ? "Meta publication outcome is uncertain. Check the account before reconnecting this step." : `Meta rejected this operation${code ? ` (code ${code})` : ""}. Check account, permissions, audience, assets and budget.`); this.uncertain = uncertain; }
}
export function metaCampaignApi(config, token, transport = fetch) {
  if (!/^v\d{1,2}\.0$/.test(config?.apiVersion || "") || typeof token !== "string" || !token || /[\r\n]/.test(token)) throw new MetaCampaignError();
  return async (resource, values, write = false) => {
    if (!/^(?:act_)?[1-9]\d{0,31}(?:\/(?:campaigns|adsets|adcreatives|ads|adimages|insights))?$/.test(resource)) throw new MetaCampaignError();
    const fields = { ...values, appsecret_proof: metaAppSecretProof(config, token) };
    const params = new URLSearchParams(Object.entries(fields).map(([key, value]) => [key, typeof value === "object" ? JSON.stringify(value) : String(value)]));
    let response, result;
    try {
      response = await transport(`https://graph.facebook.com/${config.apiVersion}/${resource}${write ? "" : `?${params}`}`, { method: write ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(write ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) }, ...(write ? { body: params } : {}), redirect: "error", signal: AbortSignal.timeout(15000) });
      result = await response.json();
    } catch { throw new MetaCampaignError(write); }
    if (!response.ok || result?.error) {
      const code = Number.isSafeInteger(result?.error?.code) ? result.error.code : null;
      throw new MetaCampaignError(write && !(response.status >= 400 && response.status < 500 && [10, 100, 190, 200, 2635].includes(code)), code);
    }
    return result;
  };
}

export async function verifyMetaCampaignDestination(api, draft) {
  const account = await api(`act_${draft.accountId}`, { fields: "account_id,currency,account_status" });
  if (String(account.account_id) !== draft.accountId || account.currency !== draft.config.currency || account.account_status !== 1) throw new MetaCampaignError();
  const audience = await api(draft.audienceId, { fields: "account_id" });
  if (String(audience.account_id) !== draft.accountId) throw new MetaCampaignError();
  if (draft.remote?.campaign) {
    const campaign = await api(draft.remote.campaign, { fields: "id,account_id,status" });
    if (String(campaign.id) !== draft.remote.campaign || String(campaign.account_id) !== draft.accountId || campaign.status !== "PAUSED") throw new MetaCampaignError();
  }
  const images = await api(`act_${draft.accountId}/adimages`, { hashes: [draft.config.imageHash], fields: "hash" });
  if (!Array.isArray(images.data) || !images.data.some(image => image.hash === draft.config.imageHash)) throw new MetaCampaignError();
}
