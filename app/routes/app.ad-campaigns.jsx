import { Form, useActionData, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { canRole } from "../utils/roles";
import { adOAuthReady, adOAuthConfig } from "../utils/ad-oauth.server";
import { createMetaCampaignDraft, publishMetaCampaignDraft, reconcileMetaCampaignDraft } from "../utils/ad-campaigns.server";
import { MetaCampaignError } from "../utils/meta-campaign-api.server";
import { META_CURRENCIES, displayMetaBudget } from "../utils/meta-campaigns";
import styles from "../styles/settings.css?url";
import analytics from "../styles/analytics.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }, { rel: "stylesheet", href: analytics }];
export async function loader({ request }) {
  const { session, access } = await authenticate.admin(request);
  const drafts = await db.adCampaignDraft.findMany({ where: { shop: session.shop }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 });
  const connection = await db.adConnection.findUnique({ where: { shop_provider: { shop: session.shop, provider: "meta" } }, select: { accountId: true, audienceId: true, authMode: true, apiVersion: true, eraseRequestedAt: true } });
  return { drafts, canManage: canRole(access?.role || "legacy", "marketing.manage"), ready: Boolean(adOAuthReady("meta") && connection?.authMode === "meta_oauth" && connection.apiVersion === adOAuthConfig("meta")?.apiVersion && !connection.eraseRequestedAt), connection };
}
export async function action({ request }) {
  const context = await authenticate.admin(request), form = await request.formData();
  try {
    const id = String(form.get("id") || ""), intent = form.get("intent");
    if (intent === "create") { await createMetaCampaignDraft(context, form); return { success: true }; }
    if (!/^[\w-]{1,128}$/.test(id)) throw new Response("Choose an ad draft.", { status: 400 });
    if (intent === "publish" && form.get("confirmPaused") === "on") return await publishMetaCampaignDraft(context, id);
    if (intent === "reconcile") return await reconcileMetaCampaignDraft(context, id, String(form.get("remoteId") || ""));
    throw new Response("Confirm paused publication or choose a supported action.", { status: 400 });
  } catch (error) { if (error instanceof Response) return { error: await error.text() }; if (error instanceof MetaCampaignError) return { error: error.message }; throw error; }
}
export default function AdCampaigns() {
  const { drafts, canManage, ready, connection } = useLoaderData(), result = useActionData();
  return <s-page heading="Advertising campaigns"><div className="settings-dashboard-container"><div className="settings-header"><h1 className="settings-title">Advertising campaigns</h1><p className="settings-subtitle">Prepare Meta retargeting campaigns with creative, budgets and a scheduled end.</p></div>
    {result?.success && <s-banner tone="success">Ad draft saved or publication completed. Review its current status below.</s-banner>}{result?.error && <s-banner tone="critical">{result.error}</s-banner>}
    <s-banner tone="info">Publication creates the campaign, ad set and ad paused. This page does not activate delivery. Daily budgets are averages governed by Meta, not hard daily invoice caps. The campaign spending limit and end date provide additional controls. Meta enforces account eligibility, minimum budgets, asset rights and review. Publication success does not establish matching, delivery, conversions or ROI.</s-banner>
    <p>Uses the existing connected customer audience and requests audience expansion off. Only an approved Meta sign-in can publish. Images must already exist in that ad account. The ad links to this store&apos;s wishlist with an app campaign-tracking link, subject to normal analytics/marketing consent and attribution limits.</p>
    {!ready && <s-banner tone="warning">Configure Meta sign-in and connect an authorized account on Advertising audiences before creating or publishing drafts.</s-banner>}
    {connection && <p>Connected account: {connection.accountId}. Existing audience: {connection.audienceId}.</p>}
    {canManage && ready && <s-section heading="Create a Meta draft"><Form method="post"><input type="hidden" name="intent" value="create" />
      {[["name", "Campaign name", 80], ["pageId", "Facebook Page ID", 32], ["imageHash", "Existing ad-account image hash", 32], ["headline", "Creative headline", 80], ["message", "Creative message", 1000], ["country", "Target country (two-letter code)", 2], ["dailyBudget", "Average daily budget in account currency", 12], ["spendCap", "Campaign spending limit in account currency", 12]].map(([name, label, length]) => <div className="premium-field-wrapper" key={name}><label className="input-label" htmlFor={`ad-${name}`}>{label}</label><input className="premium-settings-input" id={`ad-${name}`} name={name} required maxLength={length} /></div>)}
      <div className="premium-field-wrapper"><label className="input-label" htmlFor="ad-currency">Ad account currency (verified before publication)</label><select className="premium-settings-input" id="ad-currency" name="currency" defaultValue="USD">{META_CURRENCIES.map(currency => <option key={currency}>{currency}</option>)}</select></div>
      {["startAt", "endAt"].map(name => <div className="premium-field-wrapper" key={name}><label className="input-label" htmlFor={`ad-${name}`}>{name === "startAt" ? "Start time in UTC (at least ten minutes ahead)" : "End time in UTC (within 30 days of start)"}</label><input className="premium-settings-input" id={`ad-${name}`} type="datetime-local" name={name} required /></div>)}
      <p><label><input type="checkbox" name="terms" required /> I control the Page and image, have rights and customer-data permissions for this audience, and this ad needs no special advertising category.</label></p><button type="submit" className="premium-action-btn">Save local ad draft</button>
    </Form></s-section>}
    <s-section heading="Saved drafts">{!drafts.length && <div className="empty-state">No ad drafts yet.</div>}{drafts.map(draft => <s-section key={draft.id} heading={draft.config.name}>
      <p>Status: {draft.status}. Account {draft.accountId}; audience {draft.audienceId}; country {draft.config.country}. Average daily budget: {draft.config.currency} {displayMetaBudget(draft.config.dailyBudget, draft.config.currency)}. Campaign spending limit: {draft.config.currency} {displayMetaBudget(draft.config.spendCap, draft.config.currency)}.</p><p>UTC schedule: {draft.config.startAt} to {draft.config.endAt}.</p><p><strong>{draft.config.headline}</strong></p><p>{draft.config.message}</p><p>Facebook Page: {draft.config.pageId}; image hash: {draft.config.imageHash}.</p><a href={draft.linkUrl} target="_blank" rel="noreferrer">Preview wishlist destination</a>
      {draft.message && <p>{draft.message}</p>}{Object.entries(draft.remote).map(([step, id]) => <p key={step}>Meta {step}: {id}</p>)}
      {canManage && ready && ["draft", "partial", "rejected", "publishing"].includes(draft.status) && <Form method="post"><input type="hidden" name="id" value={draft.id} /><input type="hidden" name="intent" value="publish" /><p><label><input type="checkbox" name="confirmPaused" required /> Create the remaining Meta objects paused, with the displayed budgets and schedule.</label></p><button type="submit">Publish paused or check interrupted publication</button></Form>}
      {canManage && ready && draft.status === "uncertain" && <Form method="post"><input type="hidden" name="id" value={draft.id} /><input type="hidden" name="intent" value="reconcile" /><p>Pending step: {draft.pendingStep}. Find the object in Meta with exact name {draft.config.name} [wg:{draft.operationKey}]. Attach only its verified ID; a timeout must not create duplicates. If no matching object exists, keep this draft on hold and investigate before making a fresh one.</p><label htmlFor={`reconcile-${draft.id}`}>Existing Meta object ID for the pending step</label><input className="premium-settings-input" id={`reconcile-${draft.id}`} name="remoteId" required maxLength={32} /><button type="submit">Verify and attach existing object</button></Form>}
    </s-section>)}</s-section>
  </div></s-page>;
}
