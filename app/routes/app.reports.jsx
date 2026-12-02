import { AdminDownload } from "../components/AdminDownload";
import { Form, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { csv, loadReports, reportRows, reportWindow } from "../utils/reports";
import styles from "../styles/analytics.css?url";
import { spreadsheet } from "../utils/spreadsheet.server";
export const links = () => [{ rel: "stylesheet", href: styles }];

export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const params = new URL(request.url).searchParams;
  const report = await loadReports(db, session.shop, reportWindow(params));
  const download = params.get("download");
  if (download) {
    const format = params.get("format") || "csv";
    if (!["csv", "xlsx"].includes(format)) throw new Response("Unknown format", { status: 400 });
    const rows = reportRows(report, download);
    return new Response(format === "xlsx" ? spreadsheet(rows) : csv(rows), { headers: { "Content-Type": format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="wishlist-${download}-${report.days}d.${format}"`, "Cache-Control": "private, no-store" } });
  }
  return report;
}

export default function Reports() {
  const report = useLoaderData();
  const percentage = value => value == null ? "Not yet available" : `${value}%`;
  const downloadUrl = (type, format = "csv") => `?${new URLSearchParams({ days: String(report.days), download: type, format, ...(report.asOf ? { asOf: report.asOf } : {}) })}`;
  return <s-page heading="Wishlist Reports">
    <div className="analytics-dashboard">
      <div className="dashboard-header"><h1 className="dashboard-title">Performance Reports</h1><p className="dashboard-subtitle">Understand saved demand, buying intent, and attributed purchases.</p></div>
      <Form method="get"><label htmlFor="report-days">Reporting period</label> <select id="report-days" name="days" defaultValue={report.days}><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="365">365 days</option></select> <s-button type="submit">Apply</s-button></Form>
      {report.asOf && <p>Activity through {report.asOf} (UTC). Exports keep this cutoff. Apply a period to refresh the cutoff. Financial and stock snapshots reflect the latest recorded state.</p>}
      <div className="stats-grid">{[["Product views", report.totals.VIEW], ["Wishlist adds", report.totals.ADD], ["Cart events", report.totals.ADD_TO_CART], ["Purchase events", report.totals.PURCHASE]].map(([name, value]) => <div className="stat-card" key={name}><div className="stat-info"><span className="stat-label">{name}</span><span className="stat-value">{value}</span></div></div>)}</div>
      <s-banner tone="info">Funnel figures compare event counts in this period, not a cohort of unique shoppers. Repeat events and purchases from older saves can produce rates above 100%. Captured order values include unpaid orders. Paid values use the latest observed payment and refund state, excluding cancellations. Blank amounts are unknown; partial payments and ambiguous edits are excluded. Inventory is the last webhook snapshot. Daily saves are an observed rate, not an AI forecast.</s-banner>
      <s-section heading="Conversion funnel"><p>View to save: {report.funnel.viewToSave}% · Save to cart: {report.funnel.saveToCart}% · Save to purchase: {report.funnel.saveToPurchase}%</p></s-section>
      {report.cohorts && <s-section heading="Unique wishlist-owner cohorts">
        {!report.cohorts.available ? <s-banner tone="warning">{report.cohorts.reason}</s-banner> : <>
          <p>Each wishlist owner is counted once, starting with their first save in this period. Cart and attributed paid-purchase stages must follow a save of the same variant within {report.cohorts.horizonDays} days and be observed before the reporting end. Anonymous views without a linked wishlist are excluded; these figures are not visitor-to-save conversion.</p>
          <div className="stats-grid">{[["Owners saved", report.cohorts.observed.saved], ["Owners carted", report.cohorts.observed.carted], ["Owners purchased", report.cohorts.observed.purchased]].map(([label, value]) => <div className="stat-card" key={label}><div className="stat-info"><span className="stat-label">{label}</span><span className="stat-value">{value}</span></div></div>)}</div>
          <p>Observed save to cart: {percentage(report.cohorts.observed.saveToCart)} · Cart to purchase: {percentage(report.cohorts.observed.cartToPurchase)} · Save to purchase: {percentage(report.cohorts.observed.saveToPurchase)}.</p>
          <p>Observed save drop-off: {percentage(report.cohorts.observed.saveDropOff)} · Cart drop-off: {percentage(report.cohorts.observed.cartDropOff)}. {report.cohorts.pendingOwners} owners are still inside the {report.cohorts.horizonDays}-day conversion window, so their results can change.</p>
          <p>Fully observed {report.cohorts.horizonDays}-day cohorts: {report.cohorts.mature.saved} owners; save-to-purchase conversion {report.cohorts.mature.saveToPurchase == null ? "not yet available" : `${report.cohorts.mature.saveToPurchase}%`}.</p>
          <p>{report.cohorts.unlinkedEvents} unlinked events excluded. {report.cohorts.unknownFinancialEvents} matched purchase events have unknown financial outcomes and are excluded from paid-purchase counts.</p>
          <h3>Wishlist activity retention</h3><p>A return means recorded wishlist activity on the stated UTC day after the first save. Only owners whose complete target day has elapsed are eligible. This does not measure all visits to the store.</p>
          <div className="table-responsive"><table className="luxury-table"><thead><tr><th>Day after first save</th><th>Eligible owners</th><th>Active owners</th><th>Activity retention</th></tr></thead><tbody>{report.cohorts.retention.map(row => <tr key={row.day}><td>{row.day}</td><td>{row.eligible}</td><td>{row.active}</td><td>{row.rate == null ? "Not yet available" : `${row.rate}%`}</td></tr>)}</tbody></table></div>
          <p><AdminDownload href={downloadUrl("cohorts")}>Export cohort CSV</AdminDownload> · <AdminDownload href={downloadUrl("cohorts", "xlsx")}>Export cohort Excel</AdminDownload></p>
        </>}
      </s-section>}
      <s-section heading="Size, color, and variant options"><p>Uses option names and values supplied by Shopify. Demand counts current saved variants, not purchased units or forecasts. {report.unclassifiedDemand || 0} saved variants have no classified option data; older records are not inferred from product titles.</p></s-section>
      <s-section heading="Restock review suggestions"><p>Saved-demand coverage gap compares current saved variants with the last recorded stock snapshot. It is a review signal, not a purchase order or predicted sales quantity. Negative stock is treated as zero available stock; unknown stock never produces a quantity recommendation. Check live inventory, conversion, outstanding orders and supplier lead times before replenishing.</p></s-section>
      {["products", "customers", "inventory", "options"].map(type => {
        const [head, ...rows] = reportRows(report, type);
        return <div className="table-card" key={type}><div className="card-title-bar"><h2 className="panel-title">{type === "products" ? "Product performance" : type === "customers" ? "Customer intent segments" : type === "options" ? "Variant option demand" : "Inventory demand"}</h2><AdminDownload className="quick-link-btn" href={downloadUrl(type)}>Export CSV</AdminDownload><AdminDownload className="quick-link-btn" href={downloadUrl(type, "xlsx")}>Export Excel</AdminDownload></div><div className="table-responsive"><table className="luxury-table"><thead><tr>{head.map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{rows.slice(0, 100).map((row, i) => <tr key={i}>{row.map((value, j) => <td key={j}>{String(value ?? "Unknown")}</td>)}</tr>)}</tbody></table></div>{!rows.length && <div className="empty-state">No activity in this period.</div>}{rows.length > 100 && <p>Showing the first 100 rows. Export a report for all rows.</p>}</div>;
      })}
    </div>
  </s-page>;
}
