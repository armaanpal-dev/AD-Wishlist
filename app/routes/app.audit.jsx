import { Form, Link, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import styles from "../styles/analytics.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) {
  const { session } = await authenticate.admin(request); const params = new URL(request.url).searchParams;
  const raw = params.get("page") || "1", action = params.get("action") || "";
  if (!/^\d{1,4}$/.test(raw) || Number(raw) < 1 || Number(raw) > 1000 || !/^[a-z_]{0,60}$/.test(action)) throw new Response("Invalid audit filters.", { status: 400 });
  const page = Number(raw); const entries = await db.auditEntry.findMany({ where: { shop: session.shop, ...(action ? { action } : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 50, take: 51 });
  return { entries: entries.slice(0, 50), page, action, hasNext: entries.length > 50 };
}
export default function Audit() {
  const { entries, page, action, hasNext } = useLoaderData();
  return <s-page heading="Audit History"><div className="analytics-dashboard"><div className="dashboard-header"><h1 className="dashboard-title">Activity Audit</h1><p className="dashboard-subtitle">Review administrative access and changes.</p></div><s-banner tone="info">Request attempts and denials are recorded without request bodies, keys, or customer exports. An attempt does not prove an operation succeeded. Policy and role changes have separate completed records.</s-banner>
    <Form method="get"><label htmlFor="audit-action">Action filter</label> <input id="audit-action" name="action" defaultValue={action} placeholder="Leave blank for all actions" /><s-button type="submit">Filter</s-button></Form>
    <div className="table-card"><div className="table-responsive"><table className="luxury-table"><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Resource</th><th>Details</th></tr></thead><tbody>{entries.map(row => <tr key={row.id}><td>{new Date(row.createdAt).toISOString()}</td><td>{row.actor}</td><td>{row.action}</td><td>{row.target}</td><td>{JSON.stringify(row.details)}</td></tr>)}</tbody></table></div>{!entries.length && <div className="empty-state">No audit records match these filters.</div>}</div>
    <p>{page > 1 && <Link to={`?page=${page - 1}&action=${encodeURIComponent(action)}`}>Previous</Link>} {hasNext && <Link to={`?page=${page + 1}&action=${encodeURIComponent(action)}`}>Next</Link>}</p>
  </div></s-page>;
}
