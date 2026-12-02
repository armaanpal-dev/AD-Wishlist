import { AdminDownload } from "../components/AdminDownload";
import { Form, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { loadReports, reportWindow, reportRows, csv } from "../utils/reports";
import { collectionMembership, summarizeCollections } from "../utils/collection-reports.server";
import { spreadsheet } from "../utils/spreadsheet.server";
import styles from "../styles/analytics.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) {
  const { admin, session } = await authenticate.admin(request), params = new URL(request.url).searchParams;
  const window = reportWindow(params), base = await loadReports(db, session.shop, window);
  const mapping = await collectionMembership(admin, base.products.map(row => row.productId));
  const report = { days: window.days, asOf: params.get("asOf"), collections: summarizeCollections(base.products, mapping.membership), incomplete: mapping.incomplete, mapped: mapping.productsMapped, requested: mapping.productsRequested };
  if (params.has("download")) {
    if (report.incomplete) throw new Response("Collection membership is incomplete; export is unavailable. Try again or choose a shorter reporting period.", { status: 409 });
    const format = params.get("format") || "csv"; if (!["csv", "xlsx"].includes(format)) throw new Response("Unknown format", { status: 400 });
    const rows = reportRows(report, "collections");
    return new Response(format === "xlsx" ? spreadsheet(rows) : csv(rows), { headers: { "Content-Type": format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="wishlist-collections-${window.days}d.${format}"`, "Cache-Control": "private, no-store" } });
  }
  return report;
}
export default function CollectionReports() {
  const report = useLoaderData(), [head, ...rows] = reportRows(report, "collections");
  const exportQuery = new URLSearchParams({ days: String(report.days), download: "collections", ...(report.asOf ? { asOf: report.asOf } : {}) });
  return <s-page heading="Collection Reports"><div className="analytics-dashboard"><div className="dashboard-header"><h1 className="dashboard-title">Collection Performance</h1><p className="dashboard-subtitle">Compare wishlist activity and observed item values across collections.</p></div>
    <Form method="get"><label htmlFor="collection-days">Reporting period</label> <select id="collection-days" name="days" defaultValue={report.days}>{[7, 30, 90, 365].map(days => <option key={days} value={days}>{days} days</option>)}</select> <s-button type="submit">Apply</s-button></Form>
    <s-banner tone="info">Products are grouped by their current Shopify collection membership, not their collection when an event happened. A product in several collections contributes to each; collection totals must not be added together. Conversion compares purchase/add event counts, not unique shoppers. Paid values use the latest recorded refunds and cancellations. Currencies remain separate.</s-banner>
    {report.incomplete && <s-banner tone="warning">Collection data is incomplete. Mapped {report.mapped} of {report.requested} products; membership pages may also be partial. Export is disabled. Try again or use a shorter period.</s-banner>}
    <div className="table-card"><div className="card-title-bar"><h2 className="panel-title">Collection activity and revenue</h2>{!report.incomplete && <><AdminDownload className="quick-link-btn" href={`?${exportQuery}`}>Export CSV</AdminDownload><AdminDownload className="quick-link-btn" href={`?${exportQuery}&format=xlsx`}>Export Excel</AdminDownload></>}</div><div className="table-responsive"><table className="luxury-table"><thead><tr>{head.map(text => <th key={text}>{text}</th>)}</tr></thead><tbody>{rows.slice(0, 100).map((row, index) => <tr key={index}>{row.map((value, cell) => <td key={cell}>{String(value ?? "")}</td>)}</tr>)}</tbody></table></div>{!rows.length && <div className="empty-state">No collection activity in this period.</div>}{rows.length > 100 && <p>Showing 100 rows. Export for all mapped rows.</p>}</div>
  </div></s-page>;
}
