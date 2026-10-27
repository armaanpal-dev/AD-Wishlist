import { Form, useActionData, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { TEAM_ROLES, canRole } from "../utils/roles";
import { withWishlistLock } from "../utils/wishlist-store.server";
import styles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];

export async function loader({ request }) {
  const { session, access } = await authenticate.admin(request);
  const configured = Boolean(access?.configured);
  return { access, configured, members: configured ? await db.teamMember.findMany({ where: { shop: session.shop }, orderBy: [{ role: "asc" }, { staffId: "asc" }], take: 100 }) : [] };
}
export async function action({ request }) {
  const { session, access } = await authenticate.admin(request);
  if (!access?.configured || !canRole(access.role, "team.manage")) throw new Response("Owner or administrator access required.", { status: 403 });
  const form = await request.formData(); const staffId = String(form.get("staffId") || ""); const role = String(form.get("role") || ""); const intent = form.get("intent");
  if (!/^\d{1,32}$/.test(staffId) || !["save", "remove"].includes(intent) || (intent === "save" && !TEAM_ROLES.includes(role))) throw new Response("Invalid staff role.", { status: 400 });
  await withWishlistLock(session.shop, async tx => {
    const where = { shop_staffId: { shop: session.shop, staffId } };
    const previous = await tx.teamMember.findUnique({ where });
    if (access.role !== "owner" && (role === "owner" || role === "admin" || ["owner", "admin"].includes(previous?.role))) throw new Response("Only an owner can manage owners and administrators.", { status: 403 });
    if (previous?.role === "owner" && (intent === "remove" || role !== "owner") && await tx.teamMember.count({ where: { shop: session.shop, role: "owner" } }) <= 1) throw new Response("Keep at least one owner.", { status: 400 });
    if (!previous && await tx.teamMember.count({ where: { shop: session.shop } }) >= 100) throw new Response("Maximum 100 members.", { status: 400 });
    if (intent === "remove") await tx.teamMember.deleteMany({ where: { shop: session.shop, staffId } });
    else await tx.teamMember.upsert({ where, create: { shop: session.shop, staffId, role }, update: { role } });
    await tx.auditEntry.create({ data: { shop: session.shop, actor: access.staffId, action: intent === "remove" ? "team_member_removed" : "team_role_saved", target: staffId, details: { role: intent === "remove" ? previous?.role || "none" : role } } });
  });
  return { success: true };
}
export default function Team() {
  const { configured, members, access } = useLoaderData(); const result = useActionData();
  return <s-page heading="Team Permissions"><div className="settings-dashboard-container"><div className="settings-header"><h1 className="settings-title">Team Access</h1><p className="settings-subtitle">Give each Shopify staff member the access they need.</p></div>
    {result?.success && <s-banner tone="success">Team access saved.</s-banner>}
    {!configured ? <s-section heading="Owner setup required"><p>App roles are not enabled yet. Existing Shopify app access continues to apply.</p><p>Ask the app administrator to verify and configure the store owner. That owner then opens this app once to activate role enforcement. The first visitor is never automatically assigned ownership.</p><p>Your authenticated Shopify staff ID: {access?.staffId || "Unavailable"}.</p></s-section> : <>
    <s-section heading="Add or update a member"><Form method="post"><input type="hidden" name="intent" value="save" /><div className="premium-field-wrapper"><label className="input-label" htmlFor="team-staff">Shopify staff ID</label><input className="premium-settings-input" id="team-staff" name="staffId" inputMode="numeric" pattern="[0-9]+" required /></div><div className="premium-field-wrapper"><label className="input-label" htmlFor="team-role">App role</label><select className="premium-settings-input" id="team-role" name="role">{TEAM_ROLES.filter(role => access.role === "owner" || !["owner", "admin"].includes(role)).map(role => <option key={role}>{role}</option>)}</select></div><s-button type="submit" variant="primary">Save role</s-button></Form><p>Marketing: reports and appearance/automation settings. Analyst: reports and audit logs. Support: customer details and privacy requests. Owners and administrators manage the app; only owners manage administrator roles.</p></s-section>
    <s-section heading="Members">{members.map(member => <Form method="post" key={member.id}><input type="hidden" name="intent" value="remove" /><input type="hidden" name="staffId" value={member.staffId} /><p>Staff {member.staffId}: {member.role} <s-button type="submit">Remove access</s-button></p></Form>)}</s-section></>}
  </div></s-page>;
}
