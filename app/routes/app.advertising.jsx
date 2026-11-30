import { useState } from "react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { launchAdvertisingOAuth } from "../utils/ad-oauth-launch";
import { Form, useActionData, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import { requireIntegrationAccess } from "../utils/planLimit.server";
import { canRole } from "../utils/roles";
import { validateAdConnection } from "../utils/ad-providers.server";
import { AD_PROVIDERS, AD_PROVIDER_LABELS } from "../utils/ad-providers";
import { credentialVaultReady, sealCredential } from "../utils/credential-vault.server";
import { prepareMetaCampaignStops } from "../utils/meta-campaign-stop-records.server";
import { requireNoLiveMetaCampaigns } from "../utils/ad-campaign-guard.server";
import { SEGMENTS } from "../utils/segments";
import { runAudienceSync } from "../utils/ad-sync.server";
import { googleOAuthReady, pinterestOAuthReady, adOAuthReady, adOAuthConfig, adOAuthConnectionInput } from "../utils/ad-oauth.server";
import styles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) {
  const { session, access } = await authenticate.admin(request);
  const connections = await db.adConnection.findMany({ where: { shop: session.shop }, orderBy: { provider: "asc" }, select: { id: true, provider: true, accountId: true, audienceId: true, apiVersion: true, enabled: true, segment: true, authMode: true, tokenExpiresAt: true, lastStatus: true, lastRunAt: true, _count: { select: { members: true } } } });
  return { connections, canConnect: canRole(access?.role || "legacy", "security.manage"), canManage: canRole(access?.role || "legacy", "marketing.manage"), vaultReady: credentialVaultReady(), googleOAuthReady: googleOAuthReady(), pinterestOAuthReady: pinterestOAuthReady(), metaOAuthReady: adOAuthReady("meta"), tiktokOAuthReady: adOAuthReady("tiktok"), metaApiVersion: adOAuthConfig("meta")?.apiVersion || null };
}
export async function action({ request }) {
  const { session, access } = await authenticate.admin(request), form = await request.formData();
  if (form.get("intent") === "sync") { if (!canRole(access?.role || "legacy", "marketing.manage")) throw new Response("Not allowed", { status: 403 }); return { result: await runAudienceSync(session.shop) }; }
  if (!canRole(access?.role || "legacy", "security.manage")) throw new Response("Only owners/admins can change advertising credentials", { status: 403 });
  const provider = String(form.get("provider") || ""); if (!AD_PROVIDERS.includes(provider)) throw new Response("Unknown provider", { status: 400 });
  const connectProvider = AD_PROVIDERS.find(name => form.get(`connect${AD_PROVIDER_LABELS[name]}`) === "on") || null;
  if (connectProvider) {
    const configured = adOAuthReady(provider);
    if (provider !== connectProvider || !configured) return { error: "This provider sign-in is not configured by the app operator." };
    let values;
    try { values = adOAuthConnectionInput(provider, form); } catch (error) { if (error instanceof Response) return { error: await error.text() }; throw error; }
    return { oauthStartUrl: `/oauth/advertising/${provider}/start?${new URLSearchParams({ shop: session.shop, ...values })}`, oauthProvider: provider };
  }
  if (form.get("intent") === "disconnect") {
    await withWishlistLock(session.shop, async tx => {
      const row = await tx.adConnection.findUnique({ where: { shop_provider: { shop: session.shop, provider } } });
      if (!row) return;
      if (provider === "meta") await requireNoLiveMetaCampaigns(tx, session.shop);
      if (await tx.adMembership.count({ where: { connectionId: row.id } })) throw new Response("Disable syncing and finish pending removals before deleting the connection", { status: 409 });
      if (provider === "meta") await prepareMetaCampaignStops(tx, session.shop);
      await tx.adConnection.delete({ where: { id: row.id } });
    }); return { success: true };
  }
  if (form.get("intent") !== "save") throw new Response("Invalid action", { status: 400 });
  const values = { provider, accountId: String(form.get("accountId") || "").trim(), audienceId: String(form.get("audienceId") || "").trim(), apiVersion: String(form.get("apiVersion") || "").trim() || null, segment: String(form.get("segment") || "wishlist"), enabled: form.get("enabled") === "on" };
  const token = String(form.get("token") || "").trim();
  if (!validateAdConnection(values) || !SEGMENTS.includes(values.segment) || token.length > 3500 || /[\r\n]/.test(token)) return { error: "Enter valid account/audience IDs, a supported API version and audience segment." };
  if (values.enabled) { await requireIntegrationAccess(session.shop); if (form.get("terms") !== "on") return { error: "Confirm that you control the destination and have accepted its customer-data terms." }; }
  if (token && !credentialVaultReady()) return { error: "Configure server credential encryption before saving an access token." };
  await withWishlistLock(session.shop, async tx => {
    const existing = await tx.adConnection.findUnique({ where: { shop_provider: { shop: session.shop, provider } } });
    if (provider === "meta" && existing && (token || existing.accountId !== values.accountId || existing.audienceId !== values.audienceId || existing.apiVersion !== values.apiVersion)) await requireNoLiveMetaCampaigns(tx, session.shop);
    if (existing?.eraseRequestedAt) throw new Response("Advertising erasure is pending; finish cleanup before reconnecting", { status: 409 });
    if (!existing && !token) throw new Response("Provide this provider's authorized access token", { status: 400 });
    if (existing && (existing.accountId !== values.accountId || existing.audienceId !== values.audienceId) && await tx.adMembership.count({ where: { connectionId: existing.id } })) throw new Response("Remove existing members before changing the destination", { status: 409 });
    if (existing?.authMode === `${provider}_oauth` && (existing.accountId !== values.accountId || existing.audienceId !== values.audienceId) && !token) throw new Response("Delete the empty OAuth connection before choosing another destination, or supply a replacement manual token.", { status: 409 });
    const credentials = token ? { tokenEncrypted: sealCredential(token, session.shop, "ad_token"), authMode: "manual", refreshTokenEncrypted: null, tokenExpiresAt: null, refreshTokenExpiresAt: null, refreshLockedUntil: null } : {};
    const row = await tx.adConnection.upsert({ where: { shop_provider: { shop: session.shop, provider } }, create: { shop: session.shop, ...values, ...credentials }, update: { ...values, ...credentials, cursor: "" } });
    if (!values.enabled) await tx.adMembership.updateMany({ where: { connectionId: row.id }, data: { desired: false, status: "pending_remove", nextAttemptAt: new Date() } });
    await tx.auditEntry.create({ data: { shop: session.shop, actor: access?.staffId || "shop-admin", action: "advertising_connection_saved", target: "advertising", details: { provider, enabled: values.enabled, segment: values.segment } } });
  }); return { success: true };
}
export default function Advertising() {
  const { connections, canConnect, canManage, vaultReady, googleOAuthReady: googleReady, pinterestOAuthReady: pinterestReady, metaOAuthReady: metaReady, tiktokOAuthReady: tiktokReady, metaApiVersion } = useLoaderData(), result = useActionData();
  const bridge = useAppBridge();
  const [launchError, setLaunchError] = useState("");
  const [launching, setLaunching] = useState(false);
  async function continueOAuth() {
    setLaunching(true); setLaunchError("");
    try { await launchAdvertisingOAuth(result.oauthStartUrl, bridge); }
    catch { setLaunchError("Unable to open provider sign-in. Reopen this app and try again."); setLaunching(false); }
  }
  const oauthLabel = AD_PROVIDER_LABELS[result?.oauthProvider] || "Google";
  return <s-page heading="Advertising Audiences"><div className="settings-dashboard-container"><div className="settings-header"><h1 className="settings-title">Advertising Audience Sync</h1><p className="settings-subtitle">Send explicitly permitted wishlist audiences to your connected advertising accounts.</p></div>{result?.error && <s-banner tone="critical">{result.error}</s-banner>}{result?.success && <s-banner tone="success">Advertising settings saved.</s-banner>}{result?.result && <s-banner tone="info">Provider-accepted membership requests: {result.result.accepted}. Failed: {result.result.failed}. Busy/skipped: {result.result.skipped}. Acceptance does not confirm processing, matching or ad delivery.</s-banner>}
    {result?.oauthStartUrl && <s-banner tone="info"><p>Continue in the full browser window to authorize {oauthLabel}. This saves credentials; it does not enable audience sync or create ads.</p><button type="button" data-oauth-start={result.oauthStartUrl} onClick={continueOAuth} disabled={launching}>Continue to {oauthLabel}</button>{launchError && <p role="alert">{launchError}</p>}</s-banner>}
    <s-section heading="Consent and delivery"><p>Only signed-in customers who explicitly allow advertising data use for these destinations qualify. Email permission alone is insufficient. Permission expires after 90 days. Withdrawals and expired permission schedule membership removal, including while syncing is disabled or the paid plan has expired. Provider processing can be delayed or rejected; review failures in the provider account. No ads are created, activated or charged by this audience screen.</p><p>Use an existing customer audience/list that you control. Only SHA-256 email identifiers are sent. Tokens and stored identifiers are encrypted. Account eligibility, minimum audience sizes, terms and API permissions are enforced by each provider. Google, Pinterest and TikTok sign-in renew access automatically while permission remains valid. Meta access follows its verified expiry and requires reconnection when it expires or is revoked. Manually supplied tokens must be renewed when they expire. Each provider requires access to the selected existing account and audience; signing in alone does not prove destination eligibility.</p>{canManage && <Form method="post"><input type="hidden" name="intent" value="sync" /><s-button type="submit">Process audience sync and removals</s-button></Form>}</s-section>
    {AD_PROVIDERS.map(provider => { const row = connections.find(connection => connection.provider === provider); const signInLabel = AD_PROVIDER_LABELS[provider]; const ready = { google: googleReady, pinterest: pinterestReady, meta: metaReady, tiktok: tiktokReady }[provider]; const expires = row?.tokenExpiresAt ? new Date(row.tokenExpiresAt) : null; const expiry = expires && Number.isFinite(expires.getTime()) ? expires.toISOString() : null; return <s-section key={provider} heading={provider === "google" ? "Google Ads — Data Manager" : provider}><p>{row ? `${row.enabled ? "Enabled" : "Paused"}. Stored memberships: ${row._count.members}. Last result: ${row.lastStatus}.` : "Not connected."}</p>{row?.authMode === "meta_oauth" && <p>{expiry ? `Meta access expires at ${expiry} (UTC). Reconnect after expiry.` : row.tokenExpiresAt === null ? "Meta reported no scheduled access expiry. Permission can still be revoked." : "Meta access expiry is unavailable. Reconnect if permission checks fail."}</p>}{canConnect && <Form method="post"><input type="hidden" name="intent" value="save" /><input type="hidden" name="provider" value={provider} />{[["accountId", "Advertising account ID", row?.accountId || ""], ["audienceId", "Existing audience/list ID", row?.audienceId || ""], ...(provider === "meta" ? [["apiVersion", "Supported Meta Graph API version (vNN.0)", row?.apiVersion || metaApiVersion || ""]] : [])].map(([name, label, value]) => <div className="premium-field-wrapper" key={name}><label className="input-label" htmlFor={`${provider}-${name}`}>{label}</label><input className="premium-settings-input" id={`${provider}-${name}`} name={name} defaultValue={value} required maxLength={40} /></div>)}<div className="premium-field-wrapper"><label className="input-label" htmlFor={`${provider}-token`}>Authorized provider access token</label><input className="premium-settings-input" id={`${provider}-token`} name="token" type="password" autoComplete="new-password" placeholder={row ? "Saved — leave blank to keep" : "Connect later"} maxLength={3500} /></div><label className="input-label" htmlFor={`${provider}-segment`}>Audience segment</label><select className="premium-settings-input" id={`${provider}-segment`} name="segment" defaultValue={row?.segment || "wishlist"}>{SEGMENTS.map(segment => <option key={segment} value={segment}>{segment}</option>)}</select><p><label><input type="checkbox" name="terms" /> I control this destination and have accepted the provider&apos;s customer-data terms</label></p><p><label><input type="checkbox" name="enabled" defaultChecked={row?.enabled || false} /> Enable scheduled membership sync</label></p><p>Unchecking schedules removals of this app&apos;s known members. Keep the token connected until removals finish. {vaultReady ? "" : "The app operator must configure credential encryption before connection."}</p><s-button type="submit" variant="primary">Save {provider}</s-button>{AD_PROVIDERS.includes(provider) && <><p>{row?.authMode === `${provider}_oauth` ? `${signInLabel} sign-in connected. ${provider === "meta" ? "Reconnect when its verified access expires or permission is revoked." : "Expired access is renewed automatically; revoked permission requires reconnection."}` : `Connect with ${signInLabel} to avoid copying access tokens. Audience sync stays paused for new connections until you enable it above.`}</p><button type="submit" className="premium-action-btn secondary" name={`connect${signInLabel}`} value="on" disabled={!ready}>Connect with {signInLabel}</button>{!ready && <p>The app operator must configure {signInLabel} sign-in before this option is available.</p>}</>}</Form>}{canConnect && row && <Form method="post"><input type="hidden" name="intent" value="disconnect" /><input type="hidden" name="provider" value={provider} /><p><s-button type="submit" disabled={row._count.members > 0}>Delete empty connection</s-button></p></Form>}</s-section>; })}
  </div></s-page>;
}
