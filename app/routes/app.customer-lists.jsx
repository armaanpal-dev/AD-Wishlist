import { boundary } from "@shopify/shopify-app-react-router/server";
import { redirect, useLoaderData, useActionData, useNavigation, Form, Link } from "react-router";
import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { GET_CUSTOMERS_BY_IDS } from "../graphQl/query.js";
import { customerStats } from "../utils/customer-insights.server";
import { listsWithCounts, matchesRules, normalizeRules, resolveMembers, removeCustomerFromList, addCustomersToList, MAX_LISTS } from "../utils/customer-lists.server";
import { customerIdsByEmail } from "../utils/customer-transfer.server";
import { createCustomer, existingCustomers } from "../utils/customer-create.server";
import { wishlistCustomers } from "../utils/wishlist-customers.server";
import { MAX_PICKED, PICK_GROUPS } from "../utils/list-rules";
import { KIND_INFO } from "../utils/marketing-email";
import { AdwIcon } from "../components/AdwIcon";
import { CustomerListForm } from "../components/CustomerListForm.jsx";
import { CustomerPicker } from "../components/CustomerPicker.jsx";
import { formatCount, formatMoneyList, initials, marketingLabel, MARKETING_TONES } from "../utils/customer-format";

const MEMBER_PAGE = 25;
const PICK_PAGE = 15;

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

// Counts the customers unsaved rules would give, for the form. The key is sent back so the
// page can ignore an answer to rules that have changed since. A failure never breaks the form.
async function previewCount(shop, key) {
  try {
    const { listId, rules } = JSON.parse(key);
    const [list, stats] = await Promise.all([
      listId ? db.customerList.findFirst({ where: { id: String(listId), shop }, select: { members: { select: { customerId: true, mode: true } } } }) : null,
      customerStats(db, shop),
    ]);
    return { key, count: resolveMembers({ useRules: true, rules, members: list?.members }, stats).size };
  } catch (error) {
    console.error("Customer list count failed", error?.name || "Error");
    return { key, count: null };
  }
}

// One page of customers to select from. The request is sent back so the page can ignore an
// answer to a search that has changed since.
async function pickCustomers(admin, shop, params) {
  const key = params.toString();
  try {
    const group = PICK_GROUPS.find(option => option.id === params.get("group"));
    const listId = params.get("listId");
    const page = Math.max(1, Math.min(10000, Number.parseInt(params.get("page") || "1", 10) || 1));
    const [stats, list] = await Promise.all([
      customerStats(db, shop),
      listId ? db.customerList.findFirst({ where: { id: listId, shop }, select: { useRules: true, rules: true, members: { select: { customerId: true, mode: true } } } }) : null,
    ]);
    const inList = list ? resolveMembers(list, stats) : new Set();
    const { customers, pageInfo } = await wishlistCustomers({ db, admin, shop, stats, page, pageSize: PICK_PAGE, details: false, search: (params.get("search") || "").trim().slice(0, 200),
      subscribed: params.get("subscribed") === "1", only: group ? row => matchesRules(row, group.rules) : null });
    return { key, page, hasNext: pageInfo.hasNextPage, customers: customers.map(({ id, name, email, marketing, savedNow, boughtItems }) => ({ id, name, email, marketing, savedNow, boughtItems, inList: inList.has(id) })) };
  } catch (error) {
    console.error("Customer picker failed", error?.name || "Error");
    return { key, page: 1, hasNext: false, customers: [], failed: true };
  }
}

// Selected customers, limited to this store's. New customers have no wishlist yet, so Shopify confirms them.
async function pickedCustomers(admin, shop, form) {
  const ids = [...new Set(String(form.get("customerIds") || "").split(",").filter(id => /^\d+$/.test(id)))];
  if (ids.length > MAX_PICKED) return { error: `Select up to ${MAX_PICKED} customers at a time.` };
  if (!ids.length) return { ids };
  const stats = await customerStats(db, shop, { customerIds: ids });
  const others = ids.filter(id => !stats.has(id));
  if (!others.length) return { ids };
  try {
    const known = new Set((await existingCustomers(admin, others)).map(customer => customer.id));
    return { ids: ids.filter(id => stats.has(id) || known.has(id)) };
  } catch { return { error: "Customers could not be checked with Shopify. Try again." }; }
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);
  if (url.searchParams.has("preview")) return { preview: await previewCount(shop, url.searchParams.get("preview")) };
  if (url.searchParams.has("pick")) return { pick: await pickCustomers(admin, shop, url.searchParams) };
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
  return { shop, wishlistCustomers: stats.size, maxLists: MAX_LISTS, openId: open?.id || null, created: Boolean(open) && url.searchParams.get("created") === "1", picking: url.searchParams.get("new") === "manual", members, memberError, memberPageSize: MEMBER_PAGE,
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
  if (["update", "delete", "addEmails", "addCustomers", "remove", "clearExclusions"].includes(intent) && !owned) return { error: "That list no longer exists." };

  if (intent === "createCustomer") {
    return createCustomer(admin, { firstName: form.get("firstName"), lastName: form.get("lastName"), email: form.get("email"), subscribed: form.get("subscribed") === "true" });
  }
  if (intent === "create" || intent === "update") {
    const name = String(form.get("name") || "").trim().slice(0, 80);
    if (!name) return { error: "Give the list a name." };
    const data = { name, useRules: form.get("useRules") === "on", rules: ruleInput(form) };
    if (intent === "create") {
      if (await db.customerList.count({ where: { shop } }) >= MAX_LISTS) return { error: `A store can have up to ${MAX_LISTS} lists.` };
      const picked = await pickedCustomers(admin, shop, form);
      if (picked.error) return picked;
      const members = picked.ids.length ? { members: { create: picked.ids.map(customerId => ({ shop, customerId, mode: "include" })) } } : {};
      const created = await db.customerList.create({ data: { shop, ...data, ...members }, select: { id: true } });
      // Open the new list, so the merchant sees who is in it.
      return redirect(`/app/customer-lists?list=${created.id}&created=1`);
    }
    await db.customerList.updateMany({ where: { id: owned.id, shop }, data });
    return { success: `Changes to “${name}” are saved.` };
  }
  if (intent === "delete") {
    // Deleting a list in use would silently widen that email to every subscribed customer.
    if (owned.automations.length) return { error: `${owned.name} is used by ${owned.automations.map(row => KIND_INFO[row.kind]?.label || row.kind).join(" and ")}. Choose another audience for those emails first.` };
    await db.customerList.deleteMany({ where: { id: owned.id, shop } });
    return { success: `Deleted ${owned.name}.`, deleted: owned.id };
  }
  if (intent === "addCustomers") {
    const picked = await pickedCustomers(admin, shop, form);
    if (picked.error) return picked;
    if (!picked.ids.length) return { error: "Select at least one customer." };
    const added = await addCustomersToList(db, shop, owned.id, picked.ids);
    return { success: `Added ${added} ${added === 1 ? "customer" : "customers"} to ${owned.name}.` };
  }
  if (intent === "addEmails") {
    const emails = String(form.get("emails") || "").split(/[\s,;]+/).map(email => email.trim().toLowerCase()).filter(email => email.includes("@")).slice(0, 200);
    if (!emails.length) return { error: "Enter at least one customer email address." };
    let found;
    try { found = await customerIdsByEmail(admin, emails); }
    catch { return { error: "Customers could not be checked with Shopify. Try again." }; }
    const ids = [...found.values()];
    const stats = await customerStats(db, shop, { customerIds: ids });
    const added = ids.length ? await addCustomersToList(db, shop, owned.id, ids) : 0;
    const notFound = emails.filter(email => !found.has(email)).length, noWishlist = ids.filter(id => !stats.has(id)).length;
    return { success: [`Added ${added} ${added === 1 ? "customer" : "customers"} to ${owned.name}.`,
      notFound ? `${notFound} not found in this store.` : "", noWishlist ? `${noWishlist} ${noWishlist === 1 ? "has" : "have"} no wishlist yet and will get emails once they save an item.` : ""].filter(Boolean).join(" ") };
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
  const { lists, openId, created, picking = false, members, memberError, memberPageSize, maxLists, wishlistCustomers } = useLoaderData();
  const result = useActionData();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  // "new", the list being edited, or null.
  const [editing, setEditing] = useState(picking && lists.length < maxLists ? "new" : null);
  useEffect(() => { if (result?.success && !result.error) setEditing(null); }, [result]);
  useEffect(() => { if (created) setEditing(null); }, [created, openId]);
  const open = lists.find(list => list.id === openId);
  const notice = result?.error || result?.success || (created && open ? `Created “${open.name}”. ${open.useRules || open.count ? `${formatCount(open.count)} ${open.count === 1 ? "customer is" : "customers are"} in it now. To email them, edit an email and choose this list under “Send to”.` : "Now select its customers below."}` : "");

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
            <button type="button" className="adw-btn adw-btn--primary" onClick={() => setEditing("new")} disabled={lists.length >= maxLists}><AdwIcon name="plus" />Create list</button>
          </div>
        </header>

        {notice && (
          <div className="adw-banners"><div className={`adw-banner adw-banner--${result?.error ? "critical" : "success"}`} role={result?.error ? "alert" : "status"}>{notice}</div></div>
        )}

        {editing && <CustomerListForm key={editing.id || "new"} list={editing === "new" ? null : editing} startWith={picking ? "manual" : undefined} names={lists.filter(list => list.id !== editing.id).map(list => list.name)} busy={busy} onCancel={() => setEditing(null)} />}

        <div className="adw-card">
          <div className="adw-card__header">
            <div><h2 className="adw-card__title">Your lists</h2><p className="adw-card__subtitle">{formatCount(wishlistCustomers)} signed-in customers have wishlist activity. Anyone else you add gets emails once they save an item.</p></div>
            <span className="adw-muted adw-small">{lists.length} of {maxLists}</span>
          </div>
          {lists.length === 0 ? (
            <div className="adw-empty">
              <span className="adw-empty__icon"><AdwIcon name="list" size={22} /></span>
              <p className="adw-empty__title">No lists yet</p>
              <p>Without a list, each email goes to every subscribed wishlist customer. Create a list to send to a smaller group, such as customers who saved 3 or more items.</p>
              {!editing && <button type="button" className="adw-btn adw-btn--primary" style={{ marginTop: 8 }} onClick={() => setEditing("new")}>Create your first list</button>}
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

        {open && <Members key={open.id} list={open} created={created} members={members} result={result} error={memberError} pageSize={memberPageSize} busy={busy} />}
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

function Members({ list, created, members, result, error, pageSize, busy }) {
  const pages = members ? Math.max(1, Math.ceil(members.total / pageSize)) : 1;
  const card = useRef(null);
  // A new list filled by hand opens with the customers to choose from already showing.
  const [adding, setAdding] = useState(Boolean(created && !list.useRules && !list.count));
  const [picked, setPicked] = useState([]);
  // A new list opens below the others: bring it into view.
  useEffect(() => { if (created) card.current?.scrollIntoView({ block: "nearest" }); }, [created]);
  // Adding or removing someone changes the count; the choice just made is then done.
  useEffect(() => { if (result?.success) { setPicked([]); setAdding(false); } }, [result]);
  return (
    <div className="adw-card" style={{ marginTop: 16 }} ref={card}>
      <div className="adw-card__header">
        <div><h2 className="adw-card__title">Customers in {list.name}</h2><p className="adw-card__subtitle">{formatCount(list.count)} customers. Emails still go only to those subscribed to email marketing.</p></div>
        <div className="adw-row">
          {list.excluded > 0 && (
            <Form method="post"><input type="hidden" name="intent" value="clearExclusions" /><input type="hidden" name="listId" value={list.id} /><button type="submit" className="adw-btn adw-btn--small" disabled={busy}>Restore {list.excluded} excluded</button></Form>
          )}
          {!adding && <button type="button" className="adw-btn adw-btn--primary" onClick={() => setAdding(true)}><AdwIcon name="plus" />Add customers</button>}
        </div>
      </div>
      {adding && (
        <div className="adw-card__body" style={{ borderBottom: "1px solid var(--adw-line)" }}>
          <CustomerPicker listId={list.id} picked={picked} onChange={setPicked} />
          <Form method="post" className="adw-row" style={{ marginTop: 12 }}>
            <input type="hidden" name="intent" value="addCustomers" /><input type="hidden" name="listId" value={list.id} /><input type="hidden" name="customerIds" value={picked.map(customer => customer.id).join(",")} />
            <button type="submit" className="adw-btn adw-btn--primary" disabled={busy || !picked.length}>{busy ? "Adding…" : picked.length ? `Add ${formatCount(picked.length)} to list` : "Add to list"}</button>
            <button type="button" className="adw-btn" onClick={() => { setAdding(false); setPicked([]); }}>Cancel</button>
          </Form>
          <details style={{ marginTop: 14 }}>
            <summary className="adw-small" style={{ cursor: "pointer" }}>Paste email addresses instead</summary>
            <Form method="post" className="adw-row" style={{ marginTop: 10 }}>
              <input type="hidden" name="intent" value="addEmails" /><input type="hidden" name="listId" value={list.id} />
              <input className="adw-input" style={{ flex: "1 1 260px", width: "auto" }} name="emails" placeholder="name@example.com, another@example.com" aria-label="Email addresses to add" />
              <button type="submit" className="adw-btn" disabled={busy}>Add</button>
            </Form>
          </details>
        </div>
      )}
      {error ? <div className="adw-card__body"><div className="adw-banner adw-banner--critical" role="alert">{error}</div></div>
        : !members?.rows.length ? <div className="adw-empty"><p className="adw-empty__title">No customers in this list yet</p><p>{list.useRules ? "No wishlist customer matches the rules right now. Add customers yourself, or edit the rules." : "Choose “Add customers” to select them."}</p></div>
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
Members.propTypes = { list: PropTypes.object.isRequired, created: PropTypes.bool, result: PropTypes.object, members: PropTypes.object, error: PropTypes.string, pageSize: PropTypes.number.isRequired, busy: PropTypes.bool };

export const headers = boundary.headers;
