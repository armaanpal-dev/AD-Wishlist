import { AdminDownload } from "../components/AdminDownload";
import { Link, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { loadCustomerValue, customerValueRows } from "../utils/customer-value.server";
import { csv } from "../utils/reports";
import { spreadsheet } from "../utils/spreadsheet.server";
import styles from "../styles/analytics.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) {
  const { session, admin } = await authenticate.admin(request), params = new URL(request.url).searchParams;
  const report = await loadCustomerValue(db, admin, session.shop, params);
  if (params.has("download")) {
    if (report.incomplete) throw new Response("Shopify customer values could not be loaded. Try again before exporting.", { status: 409 });
    const format = params.get("format") || "csv"; if (!["csv", "xlsx"].includes(format)) throw new Response("Unknown format", { status: 400 });
    const rows = customerValueRows(report);
    return new Response(format === "xlsx" ? spreadsheet(rows) : csv(rows), { headers: { "Content-Type": format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="wishlist-customer-value-page.${format}"`, "Cache-Control": "private, no-store" } });
  }
  return report;
}
export default function CustomerValue() {
  const report = useLoaderData();
  const query = new URLSearchParams({ download: "page", ...(report.after ? { after: report.after } : {}) });
  return <s-page heading="Customer Value"><div className="analytics-dashboard"><div className="dashboard-header"><h1 className="dashboard-title">Customer Lifetime Spend</h1><p className="dashboard-subtitle">Compare Shopify purchase history with observed wishlist item values.</p></div>
    <s-banner tone="info">Shopify lifetime spend and order counts describe past purchases across the store. They are not predicted future customer value, profit, or campaign-attributed revenue. Mean spend per order divides those Shopify aggregates. Repeat purchaser share describes customers on this page with at least two lifetime orders among those with any orders; it is not a time-based retention rate. Wishlist paid values use recorded refunds and may cover a shorter history. Figures cover this page only, up to 50 wishlist owners, and exclude guests. Currencies remain separate.</s-banner>
    {report.incomplete && <s-banner tone="warning">Shopify values are unavailable for this request. Export is disabled; try again. App-attributed values can still be shown.</s-banner>}
    <div className="stats-grid">{[["Customers with available Shopify values", report.available], ["Unavailable customer values", report.unavailable], ["Repeat purchaser share on this page", report.repeatPurchaserShare == null ? "Unavailable" : `${report.repeatPurchaserShare}%`]].map(([label, value]) => <div className="stat-card" key={label}><div className="stat-info"><span className="stat-label">{label}</span><span className="stat-value">{value}</span></div></div>)}</div>
    <s-section heading="Page lifetime spend by currency">{report.spendTotals.length ? report.spendTotals.map(total => <p key={total.currency}>{total.currency} {total.amount}</p>) : <p>No available Shopify spend values on this page.</p>}</s-section>
    <div className="table-card"><div className="card-title-bar"><h2 className="panel-title">Wishlist customers</h2>{!report.incomplete && <><AdminDownload className="quick-link-btn" href={`?${query}`}>Export this page CSV</AdminDownload><AdminDownload className="quick-link-btn" href={`?${query}&format=xlsx`}>Export this page Excel</AdminDownload></>}</div><div className="table-responsive"><table className="luxury-table"><thead><tr><th>Customer ID</th><th>Saved variants</th><th>Lifetime Shopify spend</th><th>Lifetime orders</th><th>Mean spend / order</th><th>Wishlist paid values</th><th>Unreconciled events</th></tr></thead><tbody>{report.rows.map(row => <tr key={row.wishlistIds.join("-")}><td>{row.customerId}</td><td>{row.saved}</td><td>{row.available ? `${row.currency} ${row.lifetimeSpend}` : "Unavailable"}</td><td>{row.lifetimeOrders ?? "Unavailable"}</td><td>{row.meanSpendPerOrder != null ? `${row.currency} ${row.meanSpendPerOrder}` : "Unavailable"}</td><td>{row.attributedPaid.length ? row.attributedPaid.map(total => <p key={total.currency}>{total.currency} {total.amount}</p>) : "No reconciled value"}</td><td>{row.unreconciled}</td></tr>)}</tbody></table></div>{!report.rows.length && <div className="empty-state">No signed-in wishlist customers on this page.</div>}</div>
    <p>{report.after && <Link to="/app/customer-value">First page</Link>} {report.hasNext && <Link to={`?after=${encodeURIComponent(report.next)}`}>Next 50 wishlist owners</Link>}</p>
  </div></s-page>;
}
