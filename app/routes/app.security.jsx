import { Form, useActionData, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { applyRetention, validatePolicy } from "../utils/retention.server";
import styles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) { const { session } = await authenticate.admin(request); return { policy: await db.dataPolicy.findUnique({ where: { shop: session.shop } }) }; }
export async function action({ request }) {
  const { session, access } = await authenticate.admin(request); const form = await request.formData();
  if (form.get("intent") === "apply") return { result: await applyRetention(session.shop) };
  if (form.get("intent") !== "save") throw new Response("Invalid action", { status: 400 });
  const policy = validatePolicy(form);
  await db.$transaction(async tx => {
    await tx.dataPolicy.upsert({ where: { shop: session.shop }, create: { shop: session.shop, ...policy }, update: policy });
    await tx.auditEntry.create({ data: { shop: session.shop, actor: access?.staffId || "shop-admin", action: "data_policy_saved", target: "data-policy", details: policy } });
  });
  return { success: true };
}
export default function Security() {
  const { policy } = useLoaderData(); const result = useActionData();
  return <s-page heading="Data Retention"><div className="settings-dashboard-container"><div className="settings-header"><h1 className="settings-title">Data Controls</h1><p className="settings-subtitle">Choose how long operational activity and inactive guest lists are retained.</p></div>{result?.success && <s-banner tone="success">Retention policy saved.</s-banner>}{result?.result && <s-banner tone="info">Removed activity: {result.result.activity}; guest lists: {result.result.guests}; old audit records: {result.result.audit}.{result.result.disabled ? " Retention is disabled." : ""}</s-banner>}
    <s-section heading="Retention policy"><Form method="post"><input type="hidden" name="intent" value="save" /><p><label><input name="enabled" type="checkbox" defaultChecked={policy?.enabled} /> Enable retention cleanup</label></p>{[["activityDays", "Operational activity"], ["guestDays", "Inactive guest wishlists"], ["auditDays", "Audit history"]].map(([name, label]) => <div className="premium-field-wrapper" key={name}><label className="input-label" htmlFor={`retention-${name}`}>{label} (days)</label><input className="premium-settings-input" id={`retention-${name}`} name={name} type="number" min={30} max={730} required defaultValue={policy?.[name] || 365} /></div>)}<s-button type="submit" variant="primary">Save policy</s-button></Form><p>Cleanup removes old view/remove/cart events, inactive guest lists and their child records, and old audit entries. ADD and PURCHASE records remain for quota and financial history. Recent saved items or activity protect guest lists from deletion.</p></s-section>
    <s-section heading="Apply cleanup"><p>Each run processes up to 1,000 records of each type. Removal is permanent. Enabled policies also run automatically when the app background service is active. Each batch is bounded; larger backlogs need multiple runs.</p><Form method="post"><input type="hidden" name="intent" value="apply" /><s-button type="submit" disabled={!policy?.enabled}>Apply retention now</s-button></Form></s-section>
  </div></s-page>;
}

