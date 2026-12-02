import { AdminDownload } from "../components/AdminDownload";
import { Form, Link, useActionData, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import { canRole } from "../utils/roles";
import { reportWindow, csv } from "../utils/reports";
import { spreadsheet } from "../utils/spreadsheet.server";
import { loadCampaignProfit, saveCampaignCosts } from "../utils/campaign-profit.server";
import styles from "../styles/analytics.css?url";
import settingsStyles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }, { rel: "stylesheet", href: settingsStyles }];

export async function loader({ request }) {
  const { session, access } = await authenticate.admin(request), params = new URL(request.url).searchParams, window = reportWindow(params);
  const campaigns = await db.campaign.findMany({ where: { shop: session.shop }, select: { id: true, name: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 });
  const campaignId = params.get("campaignId") || campaigns[0]?.id || "", currency = params.get("currency") || "USD";
  const report = campaignId ? await loadCampaignProfit(db, session.shop, campaignId, currency, window) : null;
  if (params.has("download")) {
    if (!report?.result.available) throw new Response("Review complete current costs and purchase values before exporting profit.", { status: 409 });
    const format = params.get("format") || "csv"; if (!["csv", "xlsx"].includes(format)) throw new Response("Unknown export format", { status: 400 });
    const { result, costs } = report;
    const rows = [["Campaign", "Currency", "UTC from", "UTC to", "Observed paid item value after refunds", "Merchant-reviewed investment", "Merchant-reviewed goods/fulfillment costs", "Merchant-reviewed other costs", "Observed contribution", "ROI percent on reviewed investment", "Cost review UTC", "Attribution"], [report.campaign.name, currency, window.from.toISOString(), window.to.toISOString(), result.netRevenue, costs.investment, costs.goodsCosts, costs.otherCosts, result.profit, result.roi ?? "Unavailable: zero investment", costs.reviewedAt, "Observed app link attribution; merchant-entered costs; not causal lift or accounting profit"]];
    return new Response(format === "xlsx" ? spreadsheet(rows) : csv(rows), { headers: { "Content-Type": format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="wishlist-campaign-profit.${format}"`, "Cache-Control": "private, no-store" } });
  }
  const reviews = campaignId ? await db.campaignCostReview.findMany({ where: { shop: session.shop, campaignId }, select: { id: true, currency: true, windowStart: true, windowEnd: true }, orderBy: [{ windowEnd: "desc" }, { id: "desc" }], take: 30 }) : [];
  return { campaigns, campaignId, currency, days: window.days, asOf: window.to.toISOString(), from: window.from.toISOString(), report, reviews: reviews.map(row => ({ id: row.id, currency: row.currency, days: Math.round((row.windowEnd - row.windowStart) / 86400000), asOf: row.windowEnd.toISOString() })), canManage: canRole(access?.role || "legacy", "marketing.manage") };
}

export async function action({ request }) {
  const { session, access } = await authenticate.admin(request);
  if (!canRole(access?.role || "legacy", "marketing.manage")) throw new Response("Marketing access required", { status: 403 });
  try {
    const form = await request.formData();
    if (form.get("intent") !== "reviewCosts" || form.get("completeCosts") !== "on" || !form.get("asOf")) throw new Response("Confirm all costs for the displayed reporting period.", { status: 400 });
    const window = reportWindow(new URLSearchParams({ days: String(form.get("days") || ""), asOf: String(form.get("asOf")) }));
    // The displayed window and selected campaign/currency must survive the form action.
    const params = new URL(request.url).searchParams;
    if (params.get("asOf") !== form.get("asOf") || params.get("days") !== form.get("days") || params.get("campaignId") !== form.get("campaignId") || params.get("currency") !== form.get("currency")) throw new Response("Refresh and review the selected campaign and reporting period.", { status: 409 });
    await withWishlistLock(session.shop, tx => saveCampaignCosts(tx, session.shop, form, window, access?.staffId));
    return { success: true };
  } catch (error) { if (error instanceof Response) return { error: await error.text() }; throw error; }
}

export default function CampaignProfit() {
  const data = useLoaderData(), actionData = useActionData(), { report } = data;
  const query = new URLSearchParams({ campaignId: data.campaignId, currency: data.currency, days: String(data.days), asOf: data.asOf });
  return <s-page heading="Campaign profit"><div className="analytics-dashboard"><div className="dashboard-header"><h1 className="dashboard-title">Campaign profit and ROI</h1><p className="dashboard-subtitle">Observed paid item value after refunds, less the costs you review for this reporting period.</p></div>
    {actionData?.success && <s-banner tone="success">Costs reviewed for this reporting period.</s-banner>}{actionData?.error && <s-banner tone="critical">{actionData.error}</s-banner>}
    <s-banner tone="info">This report uses consented app link attribution and merchant-entered costs. It does not establish incremental recovery, causal lift or audited business profit. Include all product, fulfillment, payment, tax, overhead and campaign costs relevant to these purchases. Tax-inclusive item value remains tax-inclusive; enter the applicable cost adjustment. Shipping revenue and unmarked purchases are excluded. Currency conversion is not performed. Later order/refund/privacy changes require a new cost review.</s-banner>
    <Form method="get" key={`selection-${query}`}><p><label htmlFor="profit-campaign">Campaign</label><select className="premium-settings-input" id="profit-campaign" name="campaignId" defaultValue={data.campaignId}>{data.campaigns.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></p><p><label htmlFor="profit-currency">Reporting currency (three-letter code)</label><input className="premium-settings-input" id="profit-currency" name="currency" defaultValue={data.currency} pattern="[A-Z]{3}" maxLength={3} required /></p><p><label htmlFor="profit-days">Reporting period</label><select id="profit-days" name="days" defaultValue={data.days}>{[7, 30, 90, 365].map(days => <option key={days} value={days}>{days} days</option>)}</select></p><s-button type="submit">Load current period</s-button></Form>
    <p>UTC period: {data.from} to {data.asOf}. <Link to={`?${query}`}>Keep this exact reporting period</Link></p>
    {data.reviews?.length > 0 && <s-section heading="Recently reviewed periods"><ul>{data.reviews.map(row => <li key={row.id}><Link to={`?${new URLSearchParams({ campaignId: data.campaignId, currency: row.currency, days: String(row.days), asOf: row.asOf })}`}>{row.currency}, {row.days} days ending {row.asOf}</Link></li>)}</ul><p>Latest 30 cost reviews for this campaign. Purchase changes can require renewed review.</p></s-section>}
    {!report ? <p>Create a campaign tracking link first.</p> : <s-section heading={report.campaign.name}>
      {report.result.known && <p>Observed paid item value after refunds: {data.currency} {report.result.netRevenue}; {report.result.purchases} order/variant purchase records in this currency.</p>}
      {report.result.available ? <><p>Reviewed total costs: {data.currency} {report.result.totalCosts}. Observed contribution after costs: {data.currency} {report.result.profit}.</p><p>ROI on reviewed campaign investment: {report.result.roi == null ? "Unavailable because investment is zero" : `${report.result.roi}%`}. Formula: (paid item value − goods/fulfillment costs − other allocated costs − investment) ÷ investment × 100.</p><p>Cost review: {report.costs.reviewedAt}.</p><AdminDownload href={`?${query}&download=1`}>Export CSV</AdminDownload> <AdminDownload href={`?${query}&download=1&format=xlsx`}>Export Excel</AdminDownload></> : <p>{report.result.reason}</p>}
      {data.canManage && report.result.known && <Form key={`review-${query}-${report.costs?.revision || 0}`} method="post" action={`?${query}`}><input type="hidden" name="intent" value="reviewCosts" />{Object.entries({ campaignId: data.campaignId, currency: data.currency, days: data.days, asOf: data.asOf, sourceFingerprint: report.result.fingerprint, revision: report.costs?.revision || 0 }).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        {[["investment", "Campaign investment (ads, software and upfront campaign spending)"], ["goodsCosts", "Product and fulfillment costs for the observed purchases"], ["otherCosts", "Other allocated costs, fees and tax adjustments"]].map(([name, label]) => <p key={name}><label className="input-label" htmlFor={`profit-${name}`}>{label} ({data.currency})</label><input className="premium-settings-input" key={`${data.asOf}-${report.costs?.revision || 0}-${name}`} id={`profit-${name}`} name={name} defaultValue={report.costs?.[name] ?? ""} inputMode="decimal" required /></p>)}
        <p><label><input type="checkbox" name="completeCosts" required /> I reviewed complete costs for these observed purchases, this currency and the exact UTC period above. Zero means I verified there was no cost; it does not mean unknown.</label></p><s-button type="submit">Save reviewed costs</s-button></Form>}
    </s-section>}
  </div></s-page>;
}
