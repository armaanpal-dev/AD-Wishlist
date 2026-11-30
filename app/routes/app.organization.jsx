import { Form, useActionData, useLoaderData } from "react-router";
import { randomUUID } from "node:crypto";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { loadWorkspace } from "../utils/workspace.server";
import { campaignStores, createWorkspaceCampaigns } from "../utils/workspace-campaigns.server";
import { CAMPAIGN_PROVIDERS } from "../utils/campaigns";
import styles from "../styles/analytics.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) { const context = await authenticate.admin(request); const [stores, writable] = await Promise.all([loadWorkspace(db, context), campaignStores(db, context)]); return { stores, writable, operationId: randomUUID() }; }
export async function action({ request }) { const context = await authenticate.admin(request); const form = await request.formData(); return { results: await createWorkspaceCampaigns(db, context, form), operationId: String(form.get("operationId") || "") }; }
export default function Organization() {
  const { stores, writable = [], operationId } = useLoaderData(); const outcome = useActionData();
  return <s-page heading="Multi-store Workspace"><div className="analytics-dashboard"><div className="dashboard-header"><h1 className="dashboard-title">Store Portfolio</h1><p className="dashboard-subtitle">Review authorized stores from one workspace.</p></div><s-banner tone="info">Other stores appear only after you open this app in each store with a reporting role. Access expires with the verified Shopify session proof, at most five minutes. Store membership alone never grants access to another store. Figures are lifetime event counts and observed paid item values; currencies remain separate.</s-banner>
    <div className="table-card"><div className="table-responsive"><table className="luxury-table"><thead><tr><th>Store</th><th>Wishlists</th><th>Add events</th><th>Purchase events</th><th>Paid item values</th></tr></thead><tbody>{stores.map(row => <tr key={row.shop}><td>{row.shop}</td><td>{row.wishlists}</td><td>{row.adds}</td><td>{row.purchases}</td><td>{row.paid.map(total => <p key={total.currency}>{total.currency} {total.amount}</p>)}</td></tr>)}</tbody></table></div>{!stores.length && <div className="empty-state">No verified installed stores are available.</div>}</div>
    {writable.length > 0 && <s-section heading="Create campaign links across stores"><p>Select up to 10 stores where you have current marketing access. This creates registered tracking links; it does not publish an ad, send email or spend money. Each store is saved separately. Failed stores can be retried without duplicating successful links.</p><Form method="post"><input type="hidden" name="operationId" value={outcome?.operationId || operationId} /><p><label htmlFor="workspace-campaign-name">Campaign name</label> <input id="workspace-campaign-name" name="name" maxLength={80} required /></p><p><label htmlFor="workspace-campaign-provider">Source label</label> <select id="workspace-campaign-provider" name="provider">{CAMPAIGN_PROVIDERS.map(provider => <option key={provider} value={provider}>{provider}</option>)}</select></p>{writable.map(shop => <p key={shop}><label><input type="checkbox" name="shops" value={shop} /> {shop}</label></p>)}<s-button type="submit">Create registered links</s-button></Form><p><a href="/app/organization">Start another campaign</a></p></s-section>}
    {outcome?.results && <s-section heading="Campaign results">{outcome.results.map(row => <p key={row.shop}>{row.shop}: {row.status === "failed" ? "Failed or access expired; retry after refreshing store access." : <a href={row.url} target="_blank" rel="noreferrer">Registered tracking link</a>}</p>)}</s-section>}
  </div></s-page>;
}
