import { Form, Link, useActionData, useLoaderData } from "react-router";
import { randomBytes, randomUUID } from "node:crypto";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import { canRole } from "../utils/roles";
import { creatorFields, creatorSummaries, recordAffiliatePayout } from "../utils/affiliates.server";
import styles from "../styles/analytics.css?url";
import settingsStyles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }, { rel: "stylesheet", href: settingsStyles }];
export async function loader({ request }) {
  const { session, access } = await authenticate.admin(request);
  const [creators, lists] = await Promise.all([
    creatorSummaries(db, session.shop),
    db.savedList.findMany({ where: { visibility: "public", kind: "favorites", wishlist: { shop: session.shop, customerId: { not: null } }, creator: null }, take: 100, orderBy: { createdAt: "desc" }, select: { id: true, name: true } }),
  ]);
  return { creators, lists, canManage: canRole(access?.role || "legacy", "marketing.manage"), canPay: canRole(access?.role || "legacy", "billing.manage"), operationId: randomUUID() };
}
export async function action({ request }) {
  const { session, access } = await authenticate.admin(request), form = await request.formData(), intent = String(form.get("intent") || "");
  if (!canRole(access?.role || "legacy", intent === "record_payment" ? "billing.manage" : "marketing.manage")) throw new Response("Your role cannot perform this action", { status: 403 });
  if (!["create", "update", "toggle", "record_payment"].includes(intent)) throw new Response("Unknown action", { status: 400 });
  await withWishlistLock(session.shop, async tx => {
    if (intent === "record_payment") { await recordAffiliatePayout(tx, session.shop, String(form.get("creatorId") || ""), form, access?.staffId || "shop-admin"); return; }
    if (intent === "update") {
      const fields = creatorFields(form), creator = await tx.creator.findFirst({ where: { shop: session.shop, id: String(form.get("creatorId") || "") }, select: { id: true, campaignId: true } });
      if (!creator) throw new Response("Creator not found", { status: 404 });
      await tx.creator.update({ where: { id: creator.id }, data: fields }); await tx.campaign.update({ where: { id: creator.campaignId }, data: { name: `Creator: ${fields.publicName}` } });
      await tx.auditEntry.create({ data: { shop: session.shop, actor: access?.staffId || "shop-admin", action: "creator_terms_updated", target: "creators", details: { creatorId: creator.id, commissionBps: fields.commissionBps } } }); return;
    }
    if (intent === "toggle") {
      const creator = await tx.creator.findFirst({ where: { shop: session.shop, id: String(form.get("creatorId") || "") }, select: { id: true, campaignId: true } });
      if (!creator || !["true", "false"].includes(form.get("active"))) throw new Response("Creator not found", { status: 404 });
      const active = form.get("active") === "true";
      await tx.creator.update({ where: { id: creator.id }, data: { active } }); await tx.campaign.update({ where: { id: creator.campaignId }, data: { active } });
    } else {
      const { publicName, commissionBps } = creatorFields(form);
      const list = await tx.savedList.findFirst({ where: { id: String(form.get("listId") || ""), visibility: "public", kind: "favorites", wishlist: { shop: session.shop, customerId: { not: null } }, creator: null }, include: { wishlist: { select: { customerId: true } } } });
      const customerId = String(list?.wishlist?.customerId || "").split("/").pop();
      if (!list || !/^[1-9]\d*$/.test(customerId)) throw new Response("Choose a public favorites list owned by a signed-in customer", { status: 400 });
      if (await tx.creator.count({ where: { shop: session.shop } }) >= 100 || await tx.campaign.count({ where: { shop: session.shop } }) >= 100) throw new Response("Creator or campaign limit reached", { status: 400 });
      const active = form.get("active") === "on", campaign = await tx.campaign.create({ data: { shop: session.shop, name: `Creator: ${publicName}`, provider: "creator", active, linkToken: randomBytes(24).toString("hex") } });
      await tx.creator.create({ data: { shop: session.shop, customerId, publicName, commissionBps, active, campaignId: campaign.id, savedListId: list.id } });
    }
    await tx.auditEntry.create({ data: { shop: session.shop, actor: access?.staffId || "shop-admin", action: `creator_${intent}`, target: "creators", details: {} } });
  });
  return { success: true, operationId: String(form.get("operationId") || "") || undefined };
}
export default function Creators() {
  const { creators, lists, canManage, canPay, operationId } = useLoaderData(), result = useActionData();
  return <s-page heading="Creator Collections"><div className="analytics-dashboard"><div className="dashboard-header"><h1 className="dashboard-title">Creators and Affiliate Earnings</h1><p className="dashboard-subtitle">Approve curated collections and review observed, refund-aware commissions.</p></div>
    {result?.success && <s-banner tone="success">Creator record saved.</s-banner>}
    <s-banner tone="info">Tracking requires shopper analytics and marketing permission. Commission terms and eligible variants are saved with the campaign proof; terms remain valid for that proof for up to seven days. Account-matched self-purchases are excluded. Unknown financial states put payments on hold. Later refunds can make an already-paid balance negative. Payments recorded here are bookkeeping for transfers you made outside the app; this app does not transfer funds.</s-banner>
    {canManage && <s-section heading="Approve a creator collection"><Form method="post"><input type="hidden" name="intent" value="create" /><p><label htmlFor="creator-name">Public creator name</label><input className="premium-settings-input" id="creator-name" name="publicName" maxLength={80} required /></p><p><label htmlFor="creator-list">Public favorites list</label><select className="premium-settings-input" id="creator-list" name="listId" required><option value="">Choose a signed-in customer collection</option>{lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}</select></p><p><label htmlFor="creator-rate">Commission basis points (1000 = 10%)</label><input className="premium-settings-input" id="creator-rate" name="commissionBps" type="number" min={1} max={5000} defaultValue={1000} required /></p><p><label><input type="checkbox" name="active" /> Activate this creator program</label></p><s-button type="submit">Approve collection</s-button></Form></s-section>}
    {creators.map(creator => <s-section heading={creator.publicName} key={creator.id}><p>{creator.active ? "Active" : "Paused"} · {creator.rate}% commission on eligible observed paid item value.</p>{creator.link ? <a href={creator.link} target="_blank" rel="noreferrer">Open shareable creator collection</a> : <p>Collection is private or unavailable.</p>}{canManage && <Form method="post"><input type="hidden" name="intent" value="toggle" /><input type="hidden" name="creatorId" value={creator.id} /><input type="hidden" name="active" value={creator.active ? "false" : "true"} /><s-button type="submit">{creator.active ? "Pause new tracking" : "Activate tracking"}</s-button></Form>}
      <p>Changes apply to newly created tracking proofs. Existing proofs keep their terms for up to seven days.</p>{canManage && <Form method="post"><input type="hidden" name="intent" value="update" /><input type="hidden" name="creatorId" value={creator.id} /><p><label htmlFor={`edit-name-${creator.id}`}>Public name</label><input id={`edit-name-${creator.id}`} name="publicName" defaultValue={creator.publicName} maxLength={80} required /></p><p><label htmlFor={`edit-rate-${creator.id}`}>New commission basis points</label><input id={`edit-rate-${creator.id}`} name="commissionBps" defaultValue={creator.commissionBps} type="number" min={1} max={5000} required /></p><s-button type="submit">Save creator terms</s-button></Form>}<div className="table-responsive"><table className="luxury-table"><thead><tr><th>Currency</th><th>Known commission</th><th>External payments recorded</th><th>Known balance</th><th>Review</th></tr></thead><tbody>{creator.balances.map(balance => <tr key={balance.currency}><td>{balance.currency}</td><td>{balance.earned}</td><td>{balance.paid}</td><td>{balance.balance}</td><td>{balance.held ? "Payment held: unknown earnings" : balance.balance.startsWith("-") ? "Payments exceed current earned commission" : "Ready for review"}</td></tr>)}</tbody></table></div>
      {canPay && <Form method="post"><input type="hidden" name="intent" value="record_payment" /><input type="hidden" name="creatorId" value={creator.id} /><input type="hidden" name="operationId" value={result?.operationId || operationId} /><p><label htmlFor={`currency-${creator.id}`}>Payment currency</label><input id={`currency-${creator.id}`} name="currency" pattern="[A-Z]{3}" maxLength={3} required /></p><p><label htmlFor={`amount-${creator.id}`}>Amount already paid externally</label><input id={`amount-${creator.id}`} name="amount" inputMode="decimal" required /></p><p><label htmlFor={`reference-${creator.id}`}>External transaction reference (no personal details)</label><input id={`reference-${creator.id}`} name="reference" maxLength={120} required /></p><p><label><input type="checkbox" name="confirmed" required /> I confirm this amount has already been paid outside the app.</label></p><s-button type="submit">Record external payment</s-button><p><Link to="/app/creators">Start a new payment record</Link></p></Form>}
    </s-section>)}{!creators.length && <div className="empty-state">No creator programs approved yet.</div>}
  </div></s-page>;
}
