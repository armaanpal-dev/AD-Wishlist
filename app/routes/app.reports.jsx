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
  return <s-page heading="Wishlist Reports">
    <div className="analytics-dashboard">
      <div className="dashboard-header"><h1 className="dashboard-title">Performance Reports</h1><p className="dashboard-subtitle">Understand saved demand, buying intent, and attributed purchases.</p></div>
      <Form method="get"><label htmlFor="report-days">Reporting period</label> <select id="report-days" name="days" defaultValue={report.days}><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="365">365 days</option></select> <s-button type="submit">Apply</s-button></Form>
      <div className="stats-grid">{[["Product views", report.totals.VIEW], ["Wishlist adds", report.totals.ADD], ["Cart events", report.totals.ADD_TO_CART], ["Purchase events", report.totals.PURCHASE]].map(([name, value]) => <div className="stat-card" key={name}><div className="stat-info"><span className="stat-label">{name}</span><span className="stat-value">{value}</span></div></div>)}</div>
      <s-banner tone="info">Funnel figures compare event counts in this period, not a cohort of unique shoppers. Repeat events and purchases from older saves can produce rates above 100%. Captured order values include unpaid orders. Paid values use the latest observed payment and refund state, excluding cancellations. Blank amounts are unknown; partial payments and ambiguous edits are excluded. Inventory is the last webhook snapshot. Daily saves are an observed rate, not an AI forecast.</s-banner>
      <s-section heading="Conversion funnel"><p>View to save: {report.funnel.viewToSave}% · Save to cart: {report.funnel.saveToCart}% · Save to purchase: {report.funnel.saveToPurchase}%</p></s-section>
      <s-section heading="Size, color, and variant options"><p>Uses option names and values supplied by Shopify. Demand counts current saved variants, not purchased units or forecasts. {report.unclassifiedDemand || 0} saved variants have no classified option data; older records are not inferred from product titles.</p></s-section>
      <s-section heading="Restock review suggestions"><p>Saved-demand coverage gap compares current saved variants with the last recorded stock snapshot. It is a review signal, not a purchase order or predicted sales quantity. Negative stock is treated as zero available stock; unknown stock never produces a quantity recommendation. Check live inventory, conversion, outstanding orders and supplier lead times before replenishing.</p></s-section>
      {["products", "customers", "inventory", "options"].map(type => {
        const [head, ...rows] = reportRows(report, type);
        return <div className="table-card" key={type}><div className="card-title-bar"><h2 className="panel-title">{type === "products" ? "Product performance" : type === "customers" ? "Customer intent segments" : type === "options" ? "Variant option demand" : "Inventory demand"}</h2><a className="quick-link-btn" href={`?days=${report.days}&download=${type}`} download>Export CSV</a><a className="quick-link-btn" href={`?days=${report.days}&download=${type}&format=xlsx`} download>Export Excel</a></div><div className="table-responsive"><table className="luxury-table"><thead><tr>{head.map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{rows.slice(0, 100).map((row, i) => <tr key={i}>{row.map((value, j) => <td key={j}>{String(value ?? "Unknown")}</td>)}</tr>)}</tbody></table></div>{!rows.length && <div className="empty-state">No activity in this period.</div>}{rows.length > 100 && <p>Showing the first 100 rows. Export a report for all rows.</p>}</div>;
      })}
    </div>
  </s-page>;
}
