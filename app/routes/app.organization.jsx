import { useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { loadWorkspace } from "../utils/workspace.server";
import styles from "../styles/analytics.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) { const context = await authenticate.admin(request); return { stores: await loadWorkspace(db, context) }; }
export default function Organization() {
  const { stores } = useLoaderData();
  return <s-page heading="Multi-store Workspace"><div className="analytics-dashboard"><div className="dashboard-header"><h1 className="dashboard-title">Store Portfolio</h1><p className="dashboard-subtitle">Review authorized stores from one workspace.</p></div><s-banner tone="info">Other stores appear only after you open this app in each store with a reporting role. Access expires with the verified Shopify session proof, at most five minutes. Store membership alone never grants access to another store. Figures are lifetime event counts and observed paid item values; currencies remain separate.</s-banner>
    <div className="table-card"><div className="table-responsive"><table className="luxury-table"><thead><tr><th>Store</th><th>Wishlists</th><th>Add events</th><th>Purchase events</th><th>Paid item values</th></tr></thead><tbody>{stores.map(row => <tr key={row.shop}><td>{row.shop}</td><td>{row.wishlists}</td><td>{row.adds}</td><td>{row.purchases}</td><td>{row.paid.map(total => <p key={total.currency}>{total.currency} {total.amount}</p>)}</td></tr>)}</tbody></table></div>{!stores.length && <div className="empty-state">No verified installed stores are available.</div>}</div>
  </div></s-page>;
}
