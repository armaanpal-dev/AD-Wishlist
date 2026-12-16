import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import PropTypes from "prop-types";
import { AdwIcon } from "./AdwIcon";
import { MAX_PICKED, PICK_GROUPS } from "../utils/list-rules";
import { formatCount, initials, marketingLabel, MARKETING_TONES } from "../utils/customer-format";

// Every customer with a wishlist, with a search, filters and a box to select each one.
// "picked" is [{ id, name }] and is kept while the merchant searches, filters or turns pages.
// "onChange" is the setter of that state. People created here have no wishlist yet, so they are
// not in the table and show as labels (outside: true) instead.
export function CustomerPicker({ listId = "", picked, onChange }) {
  const { data, load } = useFetcher();
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [subscribed, setSubscribed] = useState(false);
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const key = new URLSearchParams({ pick: "1", listId, search: search.trim(), group, subscribed: subscribed ? "1" : "", page: String(page) }).toString();
  useEffect(() => {
    const timer = setTimeout(() => load(`/app/customer-lists?${key}`), 300);
    return () => clearTimeout(timer);
  }, [key, load]);
  const answer = data?.pick;
  // Rows from the last answer stay in place while the next one loads.
  const loading = answer?.key !== key;
  const rows = answer?.customers || [];
  const narrowed = Boolean(search.trim() || group || subscribed);
  const change = setter => value => { setter(value); setPage(1); };

  const ids = new Set(picked.map(customer => customer.id));
  const free = rows.filter(row => !row.inList);
  const allPicked = free.length > 0 && free.every(row => ids.has(row.id));
  const full = picked.length >= MAX_PICKED;
  const toggle = row => onChange(ids.has(row.id) ? picked.filter(customer => customer.id !== row.id) : [...picked, { id: row.id, name: row.name }]);
  const toggleAll = () => {
    const shown = new Set(free.map(row => row.id));
    onChange(allPicked ? picked.filter(customer => !shown.has(customer.id)) : [...picked, ...free.filter(row => !ids.has(row.id)).map(({ id, name }) => ({ id, name }))].slice(0, MAX_PICKED));
  };

  return (
    <div className="adw-picker">
      <div className="adw-toolbar">
        <label className="adw-search"><AdwIcon name="search" />
          {/* Enter would otherwise submit the list form around the picker. */}
          <input type="search" value={search} onChange={event => change(setSearch)(event.target.value)} onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} maxLength={200} placeholder="Search by name or email" aria-label="Search customers" /></label>
        <div className="adw-row">
          <select className="adw-select" style={{ width: "auto" }} value={group} onChange={event => change(setGroup)(event.target.value)} aria-label="Show">
            <option value="">All customers</option>
            {PICK_GROUPS.map(option => <option key={option.id} value={option.id}>{option.title}</option>)}
          </select>
          <button type="button" className="adw-btn adw-btn--small" onClick={() => setCreating(true)} disabled={creating}><AdwIcon name="plus" />New customer</button>
          <label className="adw-check"><input type="checkbox" checked={subscribed} onChange={event => change(setSubscribed)(event.target.checked)} />Subscribed only</label>
        </div>
      </div>
      {creating && <NewCustomer onClose={() => setCreating(false)} onCreated={customer => onChange(current => [...current.filter(entry => entry.id !== customer.id), { id: customer.id, name: customer.name, outside: true }].slice(0, MAX_PICKED))} />}
      <div className="adw-bulkbar" role="status">
        <strong>{formatCount(picked.length)} selected</strong>
        {picked.length > 0 && <button type="button" className="adw-btn adw-btn--plain adw-btn--small" onClick={() => onChange([])}>Clear</button>}
        {picked.filter(customer => customer.outside && !rows.some(row => row.id === customer.id)).map(customer => (
          <span className="adw-badge adw-badge--plain" key={customer.id}>{customer.name}
            <button type="button" className="adw-btn adw-btn--plain adw-btn--small" style={{ minHeight: 18, padding: 0 }} onClick={() => onChange(picked.filter(entry => entry.id !== customer.id))} aria-label={`Remove ${customer.name}`}><AdwIcon name="close" size={12} /></button></span>
        ))}
        <span className="adw-muted">{full ? `You can add ${MAX_PICKED} at a time.` : loading ? "Loading customers…" : "Only customers subscribed to email marketing receive emails."}</span>
      </div>
      {answer?.failed && !loading ? (
        <div className="adw-empty"><p className="adw-empty__title">Customers could not be loaded</p><button type="button" className="adw-btn adw-btn--small" onClick={() => load(`/app/customer-lists?${key}`)}>Try again</button></div>
      ) : !rows.length ? (
        <div className="adw-empty"><p className="adw-empty__title">{!answer || loading ? "Loading customers…" : narrowed ? "No customers match" : "No customers yet"}</p>
          {answer && !loading && <p>{narrowed ? "Try another search or filter, or choose “New customer” to add them." : "Customers appear here once they sign in and save an item. To add someone else, choose “New customer”."}</p>}</div>
      ) : (
        <div className="adw-table-wrap" aria-busy={loading}>
          <table className="adw-table">
            <thead><tr>
              <th className="adw-table__check"><input type="checkbox" checked={allPicked} disabled={!free.length || (full && !allPicked)} onChange={toggleAll} aria-label="Select every customer shown" /></th>
              <th>Customer</th><th>Email marketing</th><th className="adw-num">Saved now</th><th className="adw-num">Bought</th>
            </tr></thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.id}>
                  <td><input type="checkbox" id={`pick-${row.id}`} checked={row.inList || ids.has(row.id)} disabled={row.inList || (full && !ids.has(row.id))} onChange={() => toggle(row)} aria-label={row.inList ? `${row.name} is already in this list` : `Select ${row.name}`} /></td>
                  <td><label className="adw-person" htmlFor={`pick-${row.id}`}><span className="adw-avatar" aria-hidden="true">{initials(row.name)}</span><span style={{ minWidth: 0 }}><span className="adw-person__name">{row.name}</span><span className="adw-person__meta">{row.inList ? "Already in this list" : row.email || "No email address"}</span></span></label></td>
                  <td><span className={`adw-badge${MARKETING_TONES[row.marketing] ? ` adw-badge--${MARKETING_TONES[row.marketing]}` : ""}`}>{marketingLabel(row.marketing)}</span></td>
                  <td className="adw-num">{formatCount(row.savedNow)}</td><td className="adw-num">{formatCount(row.boughtItems)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(page > 1 || answer?.hasNext) && (
        <div className="adw-pagination"><span>Page {page}</span>
          <div className="adw-row">
            <button type="button" className="adw-btn adw-btn--small" disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>Previous</button>
            <button type="button" className="adw-btn adw-btn--small" disabled={!answer?.hasNext || loading} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Creates a customer in Shopify and selects them. Its fields have no names and it is not a form
// of its own, because the picker can sit inside the "Create a list" form.
function NewCustomer({ onCreated, onClose }) {
  const { data, state, submit } = useFetcher();
  const [fields, setFields] = useState({ firstName: "", lastName: "", email: "" });
  const [subscribed, setSubscribed] = useState(false);
  const handled = useRef(null);
  const busy = state !== "idle";
  useEffect(() => {
    if (!data?.customer || handled.current === data) return;
    handled.current = data;
    onCreated(data.customer);
    setFields({ firstName: "", lastName: "", email: "" }); setSubscribed(false);
  }, [data, onCreated]);
  const create = () => { if (!busy && fields.email.trim()) submit({ intent: "createCustomer", ...fields, subscribed: String(subscribed) }, { method: "post", action: "/app/customer-lists" }); };
  const field = (key, label, props) => (
    <label className="adw-field" style={{ flex: "1 1 180px", margin: 0 }}><span className="adw-label">{label}</span>
      <input className="adw-input" value={fields[key]} onChange={event => setFields({ ...fields, [key]: event.target.value })} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); create(); } }} autoComplete="off" {...props} /></label>
  );
  const done = data?.customer;
  return (
    <div className="adw-picker__new" role="group" aria-label="New customer">
      <div className="adw-row" style={{ alignItems: "flex-end" }}>{field("firstName", "First name", { maxLength: 100 })}{field("lastName", "Last name", { maxLength: 100 })}{field("email", "Email", { inputMode: "email", maxLength: 254, placeholder: "name@example.com" })}</div>
      <label className="adw-check"><input type="checkbox" checked={subscribed} onChange={event => setSubscribed(event.target.checked)} />This person agreed to receive marketing emails</label>
      {data?.error && !busy && <p className="adw-small" role="alert" style={{ color: "var(--adw-red)" }}>{data.error}</p>}
      {done && !busy && <p className="adw-small" role="status"><strong>{done.name}</strong> {data.existing ? "was already a customer and is now selected." : "was created in Shopify and is now selected."} {done.subscribed ? "To get wishlist emails, they sign in to your store and save an item." : "They are not subscribed to email marketing, so they will not get emails until they are."}</p>}
      <div className="adw-row"><button type="button" className="adw-btn adw-btn--primary adw-btn--small" onClick={create} disabled={busy || !fields.email.trim()}>{busy ? "Creating…" : "Create and select"}</button><button type="button" className="adw-btn adw-btn--small" onClick={onClose}>{done ? "Done" : "Cancel"}</button></div>
    </div>
  );
}

NewCustomer.propTypes = { onCreated: PropTypes.func.isRequired, onClose: PropTypes.func.isRequired };
CustomerPicker.propTypes = { listId: PropTypes.string, picked: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.string.isRequired, name: PropTypes.string })).isRequired, onChange: PropTypes.func.isRequired };
