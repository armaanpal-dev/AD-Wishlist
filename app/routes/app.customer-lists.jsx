import { boundary } from "@shopify/shopify-app-react-router/server";
import { useLoaderData, useActionData, useNavigation, Form, Link } from "react-router";
import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { GET_CUSTOMERS_BY_IDS } from "../graphQl/query.js";
import { customerStats } from "../utils/customer-insights.server";
import { listsWithCounts, normalizeRules, removeCustomerFromList, addCustomersToList, MAX_LISTS } from "../utils/customer-lists.server";
import { customerIdsByEmail } from "../utils/customer-transfer.server";
import { KIND_INFO } from "../utils/marketing-email";
import { AdwIcon } from "../components/AdwIcon";
import { formatCount, formatMoneyList, initials, marketingLabel, MARKETING_TONES } from "../utils/customer-format";

const MEMBER_PAGE = 25;
// Browser copy of the empty rule set (the server module cannot be bundled for the browser).
const EMPTY_RULES = { minSavedNow: null, minEverSaved: null, bought: "any", savedWithinDays: null, notSavedWithinDays: null, productIds: [] };

async function memberRows(admin, ids, stats, manual) {
  if (!ids.length) return [];
  const response = await admin.graphql(GET_CUSTOMERS_BY_IDS, { variables: { ids: ids.map(id => `gid://shopify/Customer/${id}`) } });
  const json = await response.json();
  if (json.errors?.length || !Array.isArray(json.data?.nodes)) throw new Error("Customer lookup unavailable");
  const nodes = new Map(json.data.nodes.filter(node => node?.id).map(node => [node.id.split("/").pop(), node]));
  return ids.map(id => {
    const node = nodes.get(id), row = stats.get(id);
    return { id, name: node ? `${node.firstName || ""} ${node.lastName || ""}`.trim() || "Unnamed customer" : "Customer no longer in Shopify",
      email: node?.defaultEmailAddress?.emailAddress || "", marketing: node?.defaultEmailAddress?.marketingState || (node?.defaultEmailAddress?.emailAddress ? "UNKNOWN" : "NO_EMAIL"),
      savedNow: row?.savedNow ?? 0, everSaved: row?.everSaved ?? 0, boughtItems: row?.boughtItems ?? 0, bought: row?.bought || [], byHand: manual.has(id) };
  });
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);
  const stats = await customerStats(db, shop);
  const lists = await listsWithCounts(db, shop, stats);
  const open = lists.find(list => list.id === url.searchParams.get("list")) || null;
  let members = null, memberError = null;
  let page = Math.max(1, Math.min(10000, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1));
  if (open) {
    const manual = new Set((await db.customerListMember.findMany({ where: { listId: open.id, shop, mode: "include" }, select: { customerId: true } })).map(row => row.customerId));
    const ids = open.memberIds.sort((a, b) => (stats.get(b)?.savedNow ?? 0) - (stats.get(a)?.savedNow ?? 0) || a.localeCompare(b));
    // Removing the last person on a page would otherwise leave an empty page open.
    page = Math.min(page, Math.max(1, Math.ceil(ids.length / MEMBER_PAGE)));
    try { members = { page, total: ids.length, rows: await memberRows(admin, ids.slice((page - 1) * MEMBER_PAGE, page * MEMBER_PAGE), stats, manual) }; }
    catch { memberError = "Customer details could not be loaded from Shopify. Refresh to try again."; }
  }
  return { shop, wishlistCustomers: stats.size, maxLists: MAX_LISTS, openId: open?.id || null, members, memberError, memberPageSize: MEMBER_PAGE,
    // Member IDs stay on the server; the page gets counts and summaries only.
    lists: lists.map(list => ({ id: list.id, name: list.name, useRules: list.useRules, rules: list.rules, summary: list.summary, count: list.count, included: list.included, excluded: list.excluded, usedBy: list.usedBy })) };
};

const ruleInput = form => {
  let products = [];
  try { products = JSON.parse(String(form.get("products") || "[]")); } catch { products = []; }
  return normalizeRules({ minSavedNow: form.get("minSavedNow"), minEverSaved: form.get("minEverSaved"), bought: form.get("bought"),
    savedWithinDays: form.get("savedWithinDays"), notSavedWithinDays: form.get("notSavedWithinDays"), productIds: products });
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") || "");
  const listId = String(form.get("listId") || "");
  const owned = listId ? await db.customerList.findFirst({ where: { id: listId, shop }, select: { id: true, name: true, automations: { select: { kind: true } } } }) : null;
  if (["update", "delete", "addEmails", "remove", "clearExclusions"].includes(intent) && !owned) return { error: "That list no longer exists." };

  if (intent === "create" || intent === "update") {
    const name = String(form.get("name") || "").trim().slice(0, 80);
    if (!name) return { error: "Give the list a name." };
    const data = { name, useRules: form.get("useRules") === "on", rules: ruleInput(form) };
    if (intent === "create") {
      if (await db.customerList.count({ where: { shop } }) >= MAX_LISTS) return { error: `A store can have up to ${MAX_LISTS} lists.` };
      const created = await db.customerList.create({ data: { shop, ...data }, select: { id: true } });
      return { success: `Created ${name}.`, openId: created.id };
    }
    await db.customerList.updateMany({ where: { id: owned.id, shop }, data });
    return { success: `Saved ${name}.` };
  }
  if (intent === "delete") {
    // Deleting a list in use would silently widen that email to every subscribed customer.
    if (owned.automations.length) return { error: `${owned.name} is used by ${owned.automations.map(row => KIND_INFO[row.kind]?.label || row.kind).join(" and ")}. Choose another audience for those emails first.` };
    await db.customerList.deleteMany({ where: { id: owned.id, shop } });
    return { success: `Deleted ${owned.name}.`, deleted: owned.id };
  }
  if (intent === "addEmails") {
    const emails = String(form.get("emails") || "").split(/[\s,;]+/).map(email => email.trim().toLowerCase()).filter(email => email.includes("@")).slice(0, 200);
    if (!emails.length) return { error: "Enter at least one customer email address." };
    let found;
    try { found = await customerIdsByEmail(admin, emails); }
    catch { return { error: "Customers could not be checked with Shopify. Try again." }; }
    const stats = await customerStats(db, shop, { customerIds: [...found.values()] });
    const eligible = [...found.values()].filter(id => stats.has(id));
    const added = eligible.length ? await addCustomersToList(db, shop, owned.id, eligible) : 0;
    const notFound = emails.filter(email => !found.has(email)).length, noWishlist = found.size - eligible.length;
    return { success: [`Added ${added} ${added === 1 ? "customer" : "customers"} to ${owned.name}.`,
      notFound ? `${notFound} not found in this store.` : "", noWishlist ? `${noWishlist} have no wishlist activity yet, so they were not added.` : ""].filter(Boolean).join(" ") };
  }
  if (intent === "remove") {
    const outcome = await removeCustomerFromList(db, shop, owned.id, String(form.get("customerId") || ""));
    return { success: outcome === "excluded" ? "Removed. This customer matches the list's rules, so they are now excluded by hand." : "Removed from the list." };
  }
  if (intent === "clearExclusions") {
    const { count } = await db.customerListMember.deleteMany({ where: { listId: owned.id, shop, mode: "exclude" } });
    return { success: `Restored ${count} excluded ${count === 1 ? "customer" : "customers"}.` };
  }
  return { error: "Unknown action." };
};

export default function CustomerListsPage() {
  const { lists, openId, members, memberError, memberPageSize, maxLists, wishlistCustomers } = useLoaderData();
  const result = useActionData();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  const [editing, setEditing] = useState(null);
  useEffect(() => { if (result?.success && !result.error) setEditing(null); }, [result]);
  const open = lists.find(list => list.id === openId);

  return (
    <s-page heading="Customer lists">
      <div className="adw-page">
        <header className="adw-header">
          <div>
            <h1>Customer lists</h1>
            <p className="adw-header__subtitle">Choose who receives each wishlist email. A list can add customers automatically with rules, and you can add or remove anyone by hand.</p>
          </div>
          <div className="adw-header__actions">
            <Link className="adw-btn" to="/app/marketing"><AdwIcon name="mail" />Email marketing</Link>
            <button type="button" className="adw-btn adw-btn--primary" onClick={() => setEditing({ id: null, name: "", useRules: true, rules: EMPTY_RULES })} disabled={lists.length >= maxLists}><AdwIcon name="plus" />Create list</button>
          </div>
        </header>

        {(result?.error || result?.success) && (
          <div className="adw-banners"><div className={`adw-banner adw-banner--${result.error ? "critical" : "success"}`} role={result.error ? "alert" : "status"}>{result.error || result.success}</div></div>
        )}

        {editing && <ListEditor key={editing.id || "new"} list={editing} busy={busy} onCancel={() => setEditing(null)} />}

        <div className="adw-card">
          <div className="adw-card__header">
            <div><h2 className="adw-card__title">Your lists</h2><p className="adw-card__subtitle">{formatCount(wishlistCustomers)} signed-in customers have wishlist activity. Lists only ever contain these customers.</p></div>
            <span className="adw-muted adw-small">{lists.length} of {maxLists}</span>
          </div>
          {lists.length === 0 ? (
            <div className="adw-empty">
              <span className="adw-empty__icon"><AdwIcon name="list" size={22} /></span>
              <p className="adw-empty__title">No lists yet</p>
              <p>Without a list, each email goes to every subscribed wishlist customer. Create a list to send to a smaller group, such as customers who saved 3 or more items.</p>
            </div>
          ) : (
            <div className="adw-table-wrap">
              <table className="adw-table">
                <thead><tr><th>List</th><th>Who is in it</th><th className="adw-num">Customers</th><th>Used by</th><th><span className="adw-muted">Actions</span></th></tr></thead>
                <tbody>
                  {lists.map(list => (
                    <tr key={list.id} aria-current={list.id === open?.id ? "true" : undefined}>
                      <td className="adw-strong">{list.name}</td>
                      <td>
                        <div>{list.useRules ? `Rules: ${list.summary}` : "Hand-picked customers only"}</div>
                        <div className="adw-muted adw-small">{[list.included ? `${list.included} added by hand` : "", list.excluded ? `${list.excluded} excluded by hand` : ""].filter(Boolean).join(" · ")}</div>
                      </td>
                      <td className="adw-num">{formatCount(list.count)}</td>
                      <td>{list.usedBy.length ? <div className="adw-row">{list.usedBy.map(kind => <span className="adw-badge adw-badge--info" key={kind}>{KIND_INFO[kind]?.label || kind}</span>)}</div> : <span className="adw-muted">Not used</span>}</td>
                      <td>
                        <div className="adw-row" style={{ flexWrap: "nowrap" }}>
                          <Link className="adw-btn adw-btn--small" to={`?list=${list.id}`}>Customers</Link>
                          <button type="button" className="adw-btn adw-btn--small" onClick={() => setEditing(list)}>Edit</button>
                          <DeleteList list={list} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {open && <Members list={open} members={members} error={memberError} pageSize={memberPageSize} busy={busy} />}
      </div>
    </s-page>
  );
}

// Asks inside the page: Shopify's admin frame may block browser confirmation dialogs.
function DeleteList({ list }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="adw-btn adw-btn--small adw-btn--critical" onClick={() => setAsking(true)} aria-label={`Delete ${list.name}`}><AdwIcon name="trash" /></button>;
  return (
    <Form method="post" className="adw-row" style={{ flexWrap: "nowrap" }}>
      <input type="hidden" name="intent" value="delete" /><input type="hidden" name="listId" value={list.id} />
      <button type="submit" className="adw-btn adw-btn--small adw-btn--critical">Delete</button>
      <button type="button" className="adw-btn adw-btn--small adw-btn--plain" onClick={() => setAsking(false)}>Keep</button>
    </Form>
  );
}

function ListEditor({ list, busy, onCancel }) {
  const [useRules, setUseRules] = useState(list.useRules);
  const [products, setProducts] = useState(list.rules?.productIds || []);
  const rules = list.rules || EMPTY_RULES;
  const pick = async () => {
    try {
      const picked = await window.shopify?.resourcePicker({ type: "product", multiple: 25, selectionIds: products.map(product => ({ id: `gid://shopify/Product/${product.id}` })) });
      if (picked) setProducts(picked.map(product => ({ id: String(product.id).split("/").pop(), title: product.title })));
    } catch { /* The picker was closed. */ }
  };
  return (
    <div className="adw-card" style={{ marginBottom: 16 }}>
      <Form method="post">
        <div className="adw-card__header"><h2 className="adw-card__title">{list.id ? `Edit ${list.name}` : "Create a list"}</h2></div>
        <div className="adw-card__body">
          <input type="hidden" name="intent" value={list.id ? "update" : "create"} />
          {list.id && <input type="hidden" name="listId" value={list.id} />}
          <input type="hidden" name="products" value={JSON.stringify(products)} />
          <label className="adw-field"><span className="adw-label">List name</span><input className="adw-input" name="name" defaultValue={list.name} maxLength={80} required placeholder="For example: Saved 3+ items" /></label>
          <div className="adw-divider" />
          <label className="adw-switch"><input type="checkbox" name="useRules" checked={useRules} onChange={event => setUseRules(event.target.checked)} /><span className="adw-switch__track" />Add customers automatically when they match these rules</label>
          <p className="adw-help" style={{ marginTop: 6 }}>Customers must match every rule you fill in. Leave a rule empty to ignore it. Turn rules off for a hand-picked list.</p>
          {/* Rules stay saved while switched off, so turning them back on restores them. */}
          <fieldset style={{ border: 0, padding: 0, margin: "14px 0 0", opacity: useRules ? 1 : .55 }} aria-describedby={useRules ? undefined : "rules-off"}>
            {!useRules && <p id="rules-off" className="adw-help" style={{ marginBottom: 10 }}>Rules are off: only customers added by hand are in this list.</p>}
            <div className="adw-inline-fields">
              <label className="adw-field"><span className="adw-label">Items saved now, at least</span><input className="adw-input" type="number" min="0" max="10000" name="minSavedNow" defaultValue={rules.minSavedNow ?? ""} /></label>
              <label className="adw-field"><span className="adw-label">Items ever saved, at least</span><input className="adw-input" type="number" min="0" max="10000" name="minEverSaved" defaultValue={rules.minEverSaved ?? ""} /></label>
              <label className="adw-field"><span className="adw-label">Bought through the wishlist</span>
                <select className="adw-select" name="bought" defaultValue={rules.bought || "any"}><option value="any">Either</option><option value="yes">Has bought</option><option value="no">Has not bought</option></select></label>
              <label className="adw-field"><span className="adw-label">Saved something in the last … days</span><input className="adw-input" type="number" min="0" max="3650" name="savedWithinDays" defaultValue={rules.savedWithinDays ?? ""} /></label>
              <label className="adw-field"><span className="adw-label">Saved nothing in the last … days</span><input className="adw-input" type="number" min="0" max="3650" name="notSavedWithinDays" defaultValue={rules.notSavedWithinDays ?? ""} /></label>
            </div>
            <div className="adw-field" style={{ marginTop: 14 }}>
              <span className="adw-label">Saved any of these products</span>
              <div className="adw-row">
                <button type="button" className="adw-btn adw-btn--small" onClick={pick}><AdwIcon name="plus" />Choose products</button>
                {products.map(product => (
                  <span className="adw-badge adw-badge--plain" key={product.id}>{product.title || `Product ${product.id}`}
                    <button type="button" className="adw-btn adw-btn--plain adw-btn--small" style={{ minHeight: 18, padding: 0 }} onClick={() => setProducts(current => current.filter(entry => entry.id !== product.id))} aria-label={`Remove ${product.title || product.id}`}><AdwIcon name="close" size={12} /></button>
                  </span>
                ))}
                {!products.length && <span className="adw-help">Any product</span>}
              </div>
            </div>
          </fieldset>
        </div>
        <div className="adw-card__footer">
          <span className="adw-help">You can add or remove customers by hand after saving.</span>
          <div className="adw-row"><button type="button" className="adw-btn" onClick={onCancel}>Cancel</button><button type="submit" className="adw-btn adw-btn--primary" disabled={busy}>{busy ? "Saving…" : "Save list"}</button></div>
        </div>
      </Form>
    </div>
  );
}

function Members({ list, members, error, pageSize, busy }) {
  const pages = members ? Math.max(1, Math.ceil(members.total / pageSize)) : 1;
  return (
    <div className="adw-card" style={{ marginTop: 16 }}>
      <div className="adw-card__header">
        <div><h2 className="adw-card__title">Customers in {list.name}</h2><p className="adw-card__subtitle">{formatCount(list.count)} customers. Emails still go only to those subscribed to email marketing.</p></div>
        {list.excluded > 0 && (
          <Form method="post"><input type="hidden" name="intent" value="clearExclusions" /><input type="hidden" name="listId" value={list.id} /><button type="submit" className="adw-btn adw-btn--small" disabled={busy}>Restore {list.excluded} excluded</button></Form>
        )}
      </div>
      <Form method="post" className="adw-toolbar" style={{ alignItems: "flex-end" }}>
        <input type="hidden" name="intent" value="addEmails" /><input type="hidden" name="listId" value={list.id} />
        <label className="adw-field" style={{ flex: "1 1 320px" }}><span className="adw-label">Add customers by email</span><input className="adw-input" name="emails" placeholder="name@example.com, another@example.com" /></label>
        <button type="submit" className="adw-btn adw-btn--primary" disabled={busy}>Add</button>
      </Form>
      {error ? <div className="adw-card__body"><div className="adw-banner adw-banner--critical" role="alert">{error}</div></div>
        : !members?.rows.length ? <div className="adw-empty"><p className="adw-empty__title">No customers in this list yet</p><p>{list.useRules ? "No wishlist customer matches the rules right now. Add customers by email, or edit the rules." : "Add customers by email, or select them on the Customers page."}</p></div>
        : (
          <div className="adw-table-wrap">
            <table className="adw-table">
              <thead><tr><th>Customer</th><th>Email marketing</th><th className="adw-num">Saved now</th><th className="adw-num">Ever saved</th><th className="adw-num">Bought</th><th className="adw-num">Spent through wishlist</th><th>How added</th><th><span className="adw-muted">Remove</span></th></tr></thead>
              <tbody>
                {members.rows.map(row => (
                  <tr key={row.id}>
                    <td><div className="adw-person"><span className="adw-avatar" aria-hidden="true">{initials(row.name)}</span><div style={{ minWidth: 0 }}><div className="adw-person__name">{row.name}</div><div className="adw-person__meta">{row.email || "No email address"}</div></div></div></td>
                    <td><span className={`adw-badge${MARKETING_TONES[row.marketing] ? ` adw-badge--${MARKETING_TONES[row.marketing]}` : ""}`}>{marketingLabel(row.marketing)}</span></td>
                    <td className="adw-num">{formatCount(row.savedNow)}</td><td className="adw-num">{formatCount(row.everSaved)}</td><td className="adw-num">{formatCount(row.boughtItems)}</td>
                    <td className="adw-num">{formatMoneyList(row.bought)}</td>
                    <td>{row.byHand ? "By hand" : "Matches rules"}</td>
                    <td><Form method="post"><input type="hidden" name="intent" value="remove" /><input type="hidden" name="listId" value={list.id} /><input type="hidden" name="customerId" value={row.id} /><button type="submit" className="adw-btn adw-btn--small" disabled={busy} aria-label={`Remove ${row.name}`}>Remove</button></Form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      {pages > 1 && (
        <div className="adw-pagination"><span>Page {members.page} of {pages}</span>
          <div className="adw-row">
            {members.page > 1 ? <Link className="adw-btn adw-btn--small" to={`?list=${list.id}&page=${members.page - 1}`}>Previous</Link> : <span className="adw-btn adw-btn--small" aria-disabled="true">Previous</span>}
            {members.page < pages ? <Link className="adw-btn adw-btn--small" to={`?list=${list.id}&page=${members.page + 1}`}>Next</Link> : <span className="adw-btn adw-btn--small" aria-disabled="true">Next</span>}
          </div>
        </div>
      )}
    </div>
  );
}

DeleteList.propTypes = { list: PropTypes.object.isRequired };
ListEditor.propTypes = { list: PropTypes.object.isRequired, busy: PropTypes.bool, onCancel: PropTypes.func.isRequired };
Members.propTypes = { list: PropTypes.object.isRequired, members: PropTypes.object, error: PropTypes.string, pageSize: PropTypes.number.isRequired, busy: PropTypes.bool };

export const headers = boundary.headers;
