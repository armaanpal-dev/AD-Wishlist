import { createHmac } from "node:crypto";

const token = value => typeof value === "string" && value.length > 0 && value.length <= 4096 && !/[\r\n]/.test(value);
const id = value => typeof value === "string" && /^\d{1,32}$/.test(value) ? value : Number.isSafeInteger(value) && value > 0 ? String(value) : null;
const failure = provider => new Response(`${provider} authorization could not be verified. Reconnect and check the selected account and permissions.`, { status: 502 });
export const metaAppSecretProof = (config, accessToken) => createHmac("sha256", config.clientSecret).update(accessToken).digest("hex");

async function jsonRequest(url, options, transport) {
  const response = await transport(url, { ...options, redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error();
  const result = await response.json(); if (!result || result.error) throw new Error(); return result;
}

function metaDeadline(metadata, response, now) {
  if (!Number.isSafeInteger(metadata.expires_at) || metadata.expires_at < 0) throw new Error();
  const dates = [];
  for (const value of [metadata.expires_at, metadata.data_access_expires_at]) {
    if (value == null) continue;
    if (!Number.isSafeInteger(value) || value < 0 || value > 0 && value * 1000 <= now.getTime()) throw new Error();
    if (value) dates.push(value * 1000);
  }
  if (response.expires_in != null) {
    if (!Number.isFinite(response.expires_in) || response.expires_in < 0 || response.expires_in > 366 * 86400) throw new Error();
    if (response.expires_in > 0) dates.push(now.getTime() + response.expires_in * 1000);
  }
  return dates.length ? new Date(Math.min(...dates)) : null;
}

// Meta's documented token/debug endpoints use GET parameters. Only fixed Graph
// hosts are used; HTTP instrumentation must redact these outbound query values.
export async function exchangeMetaAdToken(config, fields, now, transport, destination) {
  try {
    if (fields.grant_type !== "authorization_code" || !destination || !/^v\d{1,2}\.0$/.test(config.apiVersion)) throw new Error();
    const base = `https://graph.facebook.com/${config.apiVersion}/`;
    const exchange = values => jsonRequest(`${base}oauth/access_token?${new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...values })}`, { method: "GET" }, transport);
    let result = await exchange({ code: fields.code, redirect_uri: config.redirectUri });
    const inspect = async access => {
      if (!token(access)) throw new Error();
      const value = await jsonRequest(`${base}debug_token?${new URLSearchParams({ input_token: access })}`, { headers: { Authorization: `Bearer ${config.clientId}|${config.clientSecret}` } }, transport);
      const data = value.data;
      if (!data || data.error || data.is_valid !== true || id(data.app_id) !== config.clientId || !Array.isArray(data.scopes) || !data.scopes.includes("ads_management")) throw new Error();
      metaDeadline(data, {}, now); return data;
    };
    let metadata = await inspect(result.access_token);
    if (metadata.type === "USER" && metadata.expires_at > 0 && metadata.expires_at * 1000 <= now.getTime() + 3 * 86400000) {
      result = await exchange({ grant_type: "fb_exchange_token", fb_exchange_token: result.access_token });
      metadata = await inspect(result.access_token);
    }
    const proof = metaAppSecretProof(config, result.access_token), headers = { Authorization: `Bearer ${result.access_token}` };
    if (metadata.expires_at === 0) {
      const business = await jsonRequest(`${base}me?${new URLSearchParams({ fields: "client_business_id", appsecret_proof: proof })}`, { headers }, transport);
      if (!id(business.client_business_id)) throw new Error();
    }
    const audience = await jsonRequest(`${base}${destination.audienceId}?${new URLSearchParams({ fields: "account_id", appsecret_proof: proof })}`, { headers }, transport);
    if (id(audience.account_id) !== destination.accountId) throw new Error();
    return { access_token: result.access_token, accessExpiresAt: metaDeadline(metadata, result, now), refresh_token: null, refreshExpiresAt: null, destinationVerified: true };
  } catch { throw failure("Meta"); }
}

export async function exchangeTikTokAdToken(config, fields, now, transport, destination) {
  try {
    const refreshing = fields.grant_type === "refresh_token";
    if (!refreshing && fields.grant_type !== "authorization_code") throw new Error();
    if (refreshing && !token(fields.current_access_token)) throw new Error();
    const result = await jsonRequest(`https://business-api.tiktok.com/open_api/v2.0/oauth2/${refreshing ? "refresh_token" : "access_token"}/`, {
      method: "POST", headers: { "Content-Type": "application/json", ...(refreshing ? { "Access-Token": fields.current_access_token } : {}) },
      body: JSON.stringify({ app_id: config.clientId, secret: config.clientSecret, ...(refreshing ? { refresh_token: fields.refresh_token } : { auth_code: fields.code, is_long_term: false, return_advertiser_ids: true }) }),
    }, transport);
    if (result.code !== 0) throw new Error();
    const data = result.data;
    if (!data || !token(data.access_token) || !token(data.refresh_token) || !Number.isFinite(data.expires_in) || data.expires_in < 60 || data.expires_in > 86400 || !Number.isFinite(data.refresh_token_expires_in) || data.refresh_token_expires_in < 60 || data.refresh_token_expires_in > 366 * 86400) throw new Error();
    if (!destination || !refreshing && (!Array.isArray(data.advertiser_ids) || !data.advertiser_ids.length)) throw new Error();
    if (data.advertiser_ids != null && (!Array.isArray(data.advertiser_ids) || data.advertiser_ids.length > 10000 || data.advertiser_ids.some(value => !id(value)) || !data.advertiser_ids.some(value => id(value) === destination.accountId))) throw new Error();
    return { access_token: data.access_token, refresh_token: data.refresh_token, expires_in: data.expires_in, refreshExpiresAt: new Date(now.getTime() + data.refresh_token_expires_in * 1000), destinationVerified: true };
  } catch { throw failure("TikTok"); }
}
