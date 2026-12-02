import { Form, useActionData, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { validateReportSchedule } from "../utils/report-schedules.server";
import { withWishlistLock } from "../utils/wishlist-store.server";
import { requireIntegrationAccess } from "../utils/planLimit.server";
import styles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const [schedules, settings] = await Promise.all([db.reportSchedule.findMany({ where: { shop: session.shop }, orderBy: { createdAt: "desc" }, take: 12 }), db.settings.findUnique({ where: { shop: session.shop }, select: { shopifyFlowEnabled: true } })]);
  return { schedules, flowEnabled: Boolean(settings?.shopifyFlowEnabled), nextDefault: new Date(Date.now() + 86400000).toISOString().slice(0, 16) };
}
export async function action({ request }) {
  const { session, access } = await authenticate.admin(request); const form = await request.formData(); const intent = form.get("intent");
  if (!["create", "remove", "toggle"].includes(intent)) throw new Response("Invalid action", { status: 400 });
  let config;
  if (intent === "create") config = validateReportSchedule(form);
  const enabling = intent === "create" ? config.enabled : intent === "toggle" && form.get("enabled") === "true";
  if (enabling) {
    await requireIntegrationAccess(session.shop);
    const settings = await db.settings.findUnique({ where: { shop: session.shop } });
    if (!settings?.shopifyFlowEnabled) return { error: "Enable Shopify Flow in Settings or Recovery before enabling report dispatch." };
  }
  await withWishlistLock(session.shop, async tx => {
    if (intent === "create") {
      if (await tx.reportSchedule.count({ where: { shop: session.shop } }) >= 12) throw new Response("Maximum 12 report schedules.", { status: 400 });
      await tx.reportSchedule.create({ data: { shop: session.shop, ...config } });
    } else {
      const id = String(form.get("id") || ""); if (!id || id.length > 128) throw new Response("Invalid schedule", { status: 400 });
      const result = intent === "remove" ? await tx.reportSchedule.deleteMany({ where: { id, shop: session.shop } }) : await tx.reportSchedule.updateMany({ where: { id, shop: session.shop }, data: { enabled: enabling, attempts: 0, lockedUntil: null } });
      if (!result.count) throw new Response("Schedule not found", { status: 404 });
    }
    await tx.auditEntry.create({ data: { shop: session.shop, actor: access?.staffId || "shop-admin", action: `report_schedule_${intent}`, target: "report-schedules", details: { enabled: Boolean(enabling) } } });
  });
  return { success: true };
}
export default function ReportSchedules() {
  const { schedules, flowEnabled, nextDefault } = useLoaderData(); const result = useActionData();
  return <s-page heading="Scheduled Reports"><div className="settings-dashboard-container"><div className="settings-header"><h1 className="settings-title">Report Delivery</h1><p className="settings-subtitle">Schedule secure report links for your team using Shopify Flow.</p></div>
    {result?.success && <s-banner tone="success">Report schedule saved.</s-banner>}{result?.error && <s-banner tone="critical">{result.error}</s-banner>}
    <s-section heading="Shopify setup"><p>Publish a Flow workflow with the Wishlist report ready trigger and Send internal email to fixed staff recipients. Include the reportUrl variable in the message. Links open the report page for the scheduled period. Staff then choose Export CSV or Export Excel. Shopify authentication and app permissions are required; customer exports are not attached to the event.</p><p>The link fixes the activity window end time. Financial and inventory snapshots reflect the latest recorded state when opened. {flowEnabled ? "Shopify Flow is enabled in the app." : "Enable Shopify Flow in Settings or Recovery."}</p></s-section>
    <s-section heading="Create schedule"><Form method="post"><input type="hidden" name="intent" value="create" />{[["report", "Report", [["products", "Product performance"], ["customers", "Customer intent"], ["inventory", "Inventory demand"], ["options", "Size/color options"], ["collections", "Collection performance"], ["campaigns", "Campaign attribution"], ["cohorts", "Owner cohorts and retention"]]], ["format", "Format", [["csv", "CSV"], ["xlsx", "Excel"]]], ["days", "Reporting window", [["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["365", "365 days"]]], ["intervalDays", "Repeat", [["1", "Every day"], ["7", "Every 7 days"], ["30", "Every 30 days"]]]].map(([name, label, options]) => <div className="premium-field-wrapper" key={name}><label className="input-label" htmlFor={`schedule-${name}`}>{label}</label><select className="premium-settings-input" id={`schedule-${name}`} name={name}>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></div>)}<div className="premium-field-wrapper"><label className="input-label" htmlFor="schedule-first">First run (UTC)</label><input className="premium-settings-input" id="schedule-first" name="nextRunAt" type="datetime-local" defaultValue={nextDefault} required /></div><p><label><input type="checkbox" name="enabled" /> Enable schedule</label></p><s-button type="submit" variant="primary">Create schedule</s-button></Form></s-section>
    <s-section heading="Schedules">{!schedules.length && <p>No report schedules yet.</p>}{schedules.map(row => <div key={row.id}><p>{row.report} · {row.format} · every {row.intervalDays} days · next {new Date(row.nextRunAt).toISOString()} · {row.enabled ? "Enabled" : "Paused"} · last dispatch: {row.lastStatus}</p><Form method="post"><input type="hidden" name="intent" value="toggle" /><input type="hidden" name="id" value={row.id} /><input type="hidden" name="enabled" value={row.enabled ? "false" : "true"} /><s-button type="submit">{row.enabled ? "Pause" : "Enable / retry"}</s-button></Form><Form method="post"><input type="hidden" name="intent" value="remove" /><input type="hidden" name="id" value={row.id} /><s-button type="submit">Delete schedule</s-button></Form></div>)}</s-section>
  </div></s-page>;
}
