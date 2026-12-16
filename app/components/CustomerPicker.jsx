import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import PropTypes from "prop-types";
import { AdwIcon } from "./AdwIcon";
import { MAX_PICKED, PICK_GROUPS } from "../utils/list-rules";
import { formatCount, initials, marketingLabel, MARKETING_TONES } from "../utils/customer-format";

// Every customer with a wishlist, with a search, filters and a box to select each one.
// "picked" is [{ id, name }] and is kept while the merchant searches, filters or turns pages.
export function CustomerPicker({ listId = "", picked, onChange }) {
  const { data, load } = useFetcher();
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [subscribed, setSubscribed] = useState(false);
  const [page, setPage] = useState(1);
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
          <label className="adw-check"><input type="checkbox" checked={subscribed} onChange={event => change(setSubscribed)(event.target.checked)} />Subscribed only</label>
        </div>
      </div>
      <div className="adw-bulkbar" role="status">
        <strong>{formatCount(picked.length)} selected</strong>
        {picked.length > 0 && <button type="button" className="adw-btn adw-btn--plain adw-btn--small" onClick={() => onChange([])}>Clear</button>}
        <span className="adw-muted">{full ? `You can add ${MAX_PICKED} at a time.` : loading ? "Loading customers…" : "Only customers subscribed to email marketing receive emails."}</span>
      </div>
      {answer?.failed && !loading ? (
        <div className="adw-empty"><p className="adw-empty__title">Customers could not be loaded</p><button type="button" className="adw-btn adw-btn--small" onClick={() => load(`/app/customer-lists?${key}`)}>Try again</button></div>
      ) : !rows.length ? (
        <div className="adw-empty"><p className="adw-empty__title">{!answer || loading ? "Loading customers…" : narrowed ? "No customers match" : "No customers yet"}</p>
          {answer && !loading && <p>{narrowed ? "Try another search or filter." : "Customers appear here once they sign in and save an item."}</p>}</div>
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

CustomerPicker.propTypes = { listId: PropTypes.string, picked: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.string.isRequired, name: PropTypes.string })).isRequired, onChange: PropTypes.func.isRequired };
