import { useEffect, useState } from "react";
import { Form, useFetcher } from "react-router";
import PropTypes from "prop-types";
import { AdwIcon } from "./AdwIcon";
import { CustomerPicker } from "./CustomerPicker.jsx";
import { LIST_STARTS, RULES, activeRules, ruleProblem, suggestedName, uniqueName } from "../utils/list-rules";
import { formatCount } from "../utils/customer-format";

// Create (list is null) or edit one customer list.
export function CustomerListForm({ list, startWith, names, busy, onCancel }) {
  const first = LIST_STARTS.find(option => option.id === startWith) || LIST_STARTS[0];
  const [start, setStart] = useState(first.id);
  const [useRules, setUseRules] = useState(list ? list.useRules : Boolean(first.rules));
  const [rules, setRules] = useState(list ? activeRules(list.rules) : { ...first.rules });
  // Customers selected for a new list that is filled by hand.
  const [picked, setPicked] = useState([]);
  // null: the name follows the rules until the merchant types their own.
  const [name, setName] = useState(list ? list.name : null);
  const [adding, setAdding] = useState(false);

  const choose = option => {
    setStart(option.id); setUseRules(Boolean(option.rules)); setRules({ ...option.rules }); setAdding(false);
    if (!name?.trim()) setName(null);
  };
  const setRule = (key, value) => setRules(current => ({ ...current, [key]: value }));
  const removeRule = key => setRules(current => Object.fromEntries(Object.entries(current).filter(([other]) => other !== key)));
  const unused = Object.keys(RULES).filter(key => !(key in rules));
  const problem = useRules ? ruleProblem(rules) : "";
  const count = useListCount(list?.id, useRules && !problem ? rules : null);

  return (
    <div className="adw-card" style={{ marginBottom: 16 }}>
      <Form method="post">
        <div className="adw-card__header"><h2 className="adw-card__title">{list ? `Edit ${list.name}` : "Create a list"}</h2></div>
        <div className="adw-card__body adw-stack" style={{ gap: 18 }}>
          <input type="hidden" name="intent" value={list ? "update" : "create"} />
          {list && <input type="hidden" name="listId" value={list.id} />}
          {useRules && <input type="hidden" name="useRules" value="on" />}
          <input type="hidden" name="products" value={JSON.stringify(rules.productIds || [])} />

          {list ? (
            <label className="adw-switch"><input type="checkbox" checked={useRules} onChange={event => setUseRules(event.target.checked)} /><span className="adw-switch__track" />Add customers automatically with rules</label>
          ) : (
            <fieldset className="adw-choices" style={{ padding: 0 }}>
              <legend className="adw-label" style={{ marginBottom: 8 }}>Who should be in this list?</legend>
              <div className="adw-choice-grid">
                {LIST_STARTS.map(option => (
                  <label key={option.id} className="adw-choice">
                    <input type="radio" name="start" value={option.id} checked={start === option.id} onChange={() => choose(option)} />
                    <strong>{option.title}</strong><span className="adw-help">{option.text}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {useRules ? (
            <div>
              {Object.keys(rules).length > 1 && <p className="adw-help" style={{ marginBottom: 8 }}>Customers must match all of these.</p>}
              {Object.entries(rules).map(([key, value]) => <Rule key={key} name={key} value={value} onChange={next => setRule(key, next)} onRemove={() => removeRule(key)} />)}
              {unused.length > 0 && (adding ? (
                <div className="adw-row" role="group" aria-label="Add a rule">
                  {unused.map(key => <button key={key} type="button" className="adw-btn adw-btn--small" onClick={() => { setRule(key, RULES[key].start); setAdding(false); }}>{RULES[key].label}</button>)}
                  <button type="button" className="adw-btn adw-btn--plain adw-btn--small" onClick={() => setAdding(false)}>Cancel</button>
                </div>
              ) : <button type="button" className="adw-btn adw-btn--plain adw-btn--small" onClick={() => setAdding(true)}><AdwIcon name="plus" />{Object.keys(rules).length ? "Add another rule" : "Add a rule"}</button>)}
            </div>
          ) : !list ? (
            <>
              <CustomerPicker picked={picked} onChange={setPicked} />
              <input type="hidden" name="customerIds" value={picked.map(customer => customer.id).join(",")} />
            </>
          // Rules stay saved while switched off, so turning them back on restores them.
          ) : Object.entries(rules).filter(([key]) => key !== "productIds").map(([key, value]) => <input key={key} type="hidden" name={key} value={value ?? ""} />)}

          <label className="adw-field" style={{ maxWidth: 460 }}><span className="adw-label">List name</span>
            <input className="adw-input" name="name" value={name ?? uniqueName(suggestedName(useRules ? rules : null), names)} onChange={event => setName(event.target.value)} maxLength={80} required /></label>
        </div>
        <div className="adw-card__footer">
          <p className="adw-list-count" role="status">
            {!useRules ? list ? "Only customers you add by hand are in this list." : picked.length ? <><strong>{formatCount(picked.length)} {picked.length === 1 ? "customer" : "customers"}</strong> selected for this list.</> : "Select customers above. You can add more later."
              : problem || (count === undefined ? "Counting customers…"
                : count === null ? "Customers could not be counted right now. You can still save the list."
                : count === 0 ? "No customers match right now. They join automatically once they do."
                : <><strong>{formatCount(count)} {count === 1 ? "customer" : "customers"}</strong> {list ? "will be in this list." : `${count === 1 ? "matches" : "match"} right now. Others join automatically.`}</>)}
          </p>
          <div className="adw-row"><button type="button" className="adw-btn" onClick={onCancel}>Cancel</button><button type="submit" className="adw-btn adw-btn--primary" disabled={busy || Boolean(problem)}>{busy ? "Saving…" : list ? "Save list" : "Create list"}</button></div>
        </div>
      </Form>
    </div>
  );
}

// How many customers the unsaved rules give: undefined while counting, null if it failed.
// A read request, so trying out rules does not fill the store's audit history.
function useListCount(listId, rules) {
  const { data, load } = useFetcher();
  const key = rules ? JSON.stringify({ listId: listId || "", rules: { ...rules, ...(rules.productIds ? { productIds: rules.productIds.map(({ id }) => ({ id })) } : {}) } }) : "";
  useEffect(() => {
    if (!key) return undefined;
    const timer = setTimeout(() => load(`/app/customer-lists?${new URLSearchParams({ preview: key })}`), 300);
    return () => clearTimeout(timer);
  }, [key, load]);
  return data?.preview?.key === key ? data.preview.count : undefined;
}

function Rule({ name, value, onChange, onRemove }) {
  const { label, before, after, max } = RULES[name];
  const pick = async () => {
    try {
      const picked = await window.shopify?.resourcePicker({ type: "product", multiple: 25, selectionIds: value.map(product => ({ id: `gid://shopify/Product/${product.id}` })) });
      if (picked) onChange(picked.map(product => ({ id: String(product.id).split("/").pop(), title: product.title })));
    } catch { /* The picker was closed. */ }
  };
  return (
    <div className="adw-rule">
      <div className="adw-row" style={{ flex: 1 }}>
        {max && <label className="adw-row"><span>{before}</span><input className="adw-input" type="number" min="0" max={max} step="1" required name={name} value={value ?? ""} onChange={event => onChange(event.target.value)} /><span>{after}</span></label>}
        {name === "bought" && <select className="adw-select" name="bought" aria-label={label} value={value} onChange={event => onChange(event.target.value)}><option value="yes">Has bought through the wishlist</option><option value="no">Has never bought through the wishlist</option></select>}
        {name === "productIds" && <>
          <span>Saved any of</span>
          {value.map(product => (
            <span className="adw-badge adw-badge--plain" key={product.id}>{product.title || `Product ${product.id}`}
              <button type="button" className="adw-btn adw-btn--plain adw-btn--small" style={{ minHeight: 18, padding: 0 }} onClick={() => onChange(value.filter(entry => entry.id !== product.id))} aria-label={`Remove ${product.title || product.id}`}><AdwIcon name="close" size={12} /></button>
            </span>
          ))}
          <button type="button" className="adw-btn adw-btn--small" onClick={pick}>{value.length ? "Change products" : "Choose products"}</button>
        </>}
      </div>
      <button type="button" className="adw-btn adw-btn--plain adw-btn--small" onClick={onRemove} aria-label={`Remove rule: ${label}`}><AdwIcon name="close" size={14} /></button>
    </div>
  );
}

CustomerListForm.propTypes = { list: PropTypes.object, startWith: PropTypes.string, names: PropTypes.arrayOf(PropTypes.string).isRequired, busy: PropTypes.bool, onCancel: PropTypes.func.isRequired };
Rule.propTypes = { name: PropTypes.string.isRequired, value: PropTypes.any, onChange: PropTypes.func.isRequired, onRemove: PropTypes.func.isRequired };
