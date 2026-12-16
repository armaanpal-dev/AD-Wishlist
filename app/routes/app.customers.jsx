import { boundary } from "@shopify/shopify-app-react-router/server";
import { useLoaderData, useNavigate, useSubmit, useNavigation, useFetcher, Link } from "react-router";
import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { wishlistCustomers } from "../utils/wishlist-customers.server";
import { customerStats, storeTotals } from "../utils/customer-insights.server";
import { listsWithCounts, addCustomersToList, DEFAULT_RULES, MAX_LISTS } from "../utils/customer-lists.server";
import { loyaltyBalances } from "../utils/loyalty.server";
import { buildCustomerExport, importCustomerWishlists, MAX_IMPORT_BYTES } from "../utils/customer-transfer.server";
import { csv } from "../utils/reports";
import { spreadsheet } from "../utils/spreadsheet.server";
import { AdminDownload } from "../components/AdminDownload";
import { AdwIcon } from "../components/AdwIcon";
import { formatMoney, formatMoneyList, formatDate, formatCount, initials, marketingLabel, paymentLabel, plural, MARKETING_TONES } from "../utils/customer-format";

const FILE_TYPES = { csv: "text/csv; charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };

// The export holds only wishlist-app data: saved items and purchases made through the wishlist.
async function customerDownload({ admin, shop, format }) {
  if (!Object.hasOwn(FILE_TYPES, format)) throw new Response("Unknown format", { status: 400, headers: { "Cache-Control": "private, no-store" } });
  const rows = await buildCustomerExport({ db, admin, shop });
  const date = new Date().toISOString().slice(0, 10);
  return new Response(format === "xlsx" ? spreadsheet(rows) : csv(rows), { headers: {
    "Content-Type": FILE_TYPES[format], "Content-Disposition": `attachment; filename="wishlist-customers-${date}.${format}"`, "Cache-Control": "private, no-store",
  } });
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);
  if (url.searchParams.has("download")) return customerDownload({ admin, shop, format: url.searchParams.get("format") || "csv" });
  const search = (url.searchParams.get("search") || "").trim().slice(0, 200);
  const cursor = Number(url.searchParams.get("cursor") || 1);
  const page = Number.isSafeInteger(cursor) && cursor > 0 ? Math.min(cursor, 10000) : 1;
  const view = url.searchParams.get("view") === "points" ? "points" : "wishlist";
  const empty = { customers: [], pageInfo: { hasNextPage: false, hasPreviousPage: page > 1, startCursor: String(Math.max(1, page - 1)) } };
  let stats, totals = null, lists = [], result = empty, customerError = null;
  try {
    stats = await customerStats(db, shop);
    [totals, lists] = await Promise.all([storeTotals(db, shop, stats), listsWithCounts(db, shop, stats)]);
  } catch { stats = undefined; }
  let loyalty = null, program = null;
  try {
    [program, loyalty] = await Promise.all([db.loyaltyProgram.findUnique({ where: { shop }, select: { enabled: true } }), loyaltyBalances(db, shop)]);
  } catch { /* The page works without points; they are left out instead of shown as zero. */ }
  try {
    if (view === "points" && !loyalty) throw new Error("Loyalty points unavailable");
    result = await wishlistCustomers({ db, admin, shop, search, page, stats, loyalty, view });
  } catch {
    customerError = "Customer details could not be loaded. Refresh to retry, and check that the app has access to customer data.";
  }
  let shopCurrency = null;
  try {
    const response = await admin.graphql(`query WishlistCustomerCurrency { shop { currencyCode } }`);
    const json = await response.json();
    shopCurrency = json.data?.shop?.currencyCode || null;
  } catch { /* Do not invent a currency if Shopify is unavailable. */ }
  return { ...result, shop, searchQuery: search, shopCurrency, customerError, totals, view,
    showLoyalty: Boolean(loyalty && (program?.enabled || loyalty.size)), pointsCustomers: loyalty ? [...loyalty.values()].filter(row => row.points > 0).length : 0,
    lists: lists.map(list => ({ id: list.id, name: list.name, count: list.count })) };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  if (Number(request.headers.get("Content-Length") || 0) > MAX_IMPORT_BYTES + 65536) return { intent: "import", error: "Choose a CSV file smaller than 2 MB." };
  const form = await request.formData();
  const intent = String(form.get("intent") || "");
  if (intent === "import") {
    const file = form.get("file");
    if (!file || typeof file.text !== "function" || !file.size) return { intent, error: "Choose the CSV file to import." };
    if (file.size > MAX_IMPORT_BYTES) return { intent, error: "Choose a CSV file smaller than 2 MB." };
    try {
      return { intent, result: await importCustomerWishlists({ db, admin, shop, text: await file.text() }) };
    } catch (error) {
      return { intent, error: error instanceof Response ? await error.text() : "The file could not be imported. Check that it is a CSV file and try again." };
    }
  }
  if (intent === "addToList") {
    const customerIds = String(form.get("customerIds") || "").split(",").map(id => id.trim()).filter(id => /^\d+$/.test(id));
    if (!customerIds.length) return { intent, error: "Select at least one customer." };
    let listId = String(form.get("listId") || "");
    let name = "";
    if (listId === "new") {
      name = String(form.get("newListName") || "").trim().slice(0, 80);
      if (!name) return { intent, error: "Name the new list." };
      if (await db.customerList.count({ where: { shop } }) >= MAX_LISTS) return { intent, error: `A store can have up to ${MAX_LISTS} lists.` };
      listId = (await db.customerList.create({ data: { shop, name, useRules: false, rules: DEFAULT_RULES }, select: { id: true } })).id;
    } else {
      const list = await db.customerList.findFirst({ where: { id: listId, shop }, select: { name: true } });
      if (!list) return { intent, error: "Choose a list." };
      name = list.name;
    }
    const added = await addCustomersToList(db, shop, listId, customerIds);
    return { intent, success: `Added ${added} ${added === 1 ? "customer" : "customers"} to ${name}.` };
  }
  return { intent, error: "Unknown action." };
};

export default function CustomersPage() {
  const { customers, pageInfo, searchQuery, shopCurrency, shop, customerError, totals, lists = [], view = "wishlist", showLoyalty = false, pointsCustomers = 0 } = useLoaderData();
  const navigate = useNavigate();
  const submit = useSubmit();
  const navigation = useNavigation();
  const listFetcher = useFetcher();
  const importFetcher = useFetcher();
  const loading = navigation.state !== "idle";
  const [searchValue, setSearchValue] = useState(searchQuery);
  const [selected, setSelected] = useState([]);
  const [target, setTarget] = useState(lists[0]?.id || "new");
  const [newListName, setNewListName] = useState("");
  const [openCustomer, setOpenCustomer] = useState(null);
  const [showImport, setShowImport] = useState(false);
  // Results of our own search arrive while the merchant may still be typing; only a search
  // that came from elsewhere (the Back button, a link) may replace what is in the box.
  const submitted = useRef(null);
  useEffect(() => { if (submitted.current === searchQuery) submitted.current = null; else setSearchValue(searchQuery); }, [searchQuery]);
  useEffect(() => setSelected([]), [customers]);
  useEffect(() => {
    const timer = setTimeout(() => { const search = searchValue.trim().slice(0, 200); if (search !== searchQuery) { submitted.current = search; submit({ search, ...(view === "points" ? { view } : {}) }, { method: "get" }); } }, 450);
    return () => clearTimeout(timer);
  }, [searchValue, searchQuery, submit, view]);
  useEffect(() => { if (listFetcher.data?.success) setNewListName(""); }, [listFetcher.data]);

  const go = cursor => navigate(`?${new URLSearchParams({ cursor, search: searchQuery, ...(view === "points" ? { view } : {}) })}`);
  const allSelected = customers.length > 0 && selected.length === customers.length;
  const toggle = id => setSelected(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  const addToList = () => listFetcher.submit({ intent: "addToList", listId: target, newListName, customerIds: selected.join(",") }, { method: "post" });
  const people = totals ? totals.customers + totals.guests : null;
  const importResult = importFetcher.data;

  return (
    <s-page heading="Customers">
      <div className="adw-page">
        <header className="adw-header">
          <div>
            <h1>Wishlist customers</h1>
            <p className="adw-header__subtitle">Signed-in customers of {shop} who saved products. Guests appear in aggregate analytics and in the totals, but have no customer profile to open.</p>
          </div>
          <div className="adw-header__actions">
            <button type="button" className="adw-btn" onClick={() => setShowImport(value => !value)} aria-expanded={showImport}><AdwIcon name="upload" />Import</button>
            <AdminDownload className="adw-btn" href="?download=1&format=csv">Export CSV</AdminDownload>
            <AdminDownload className="adw-btn" href="?download=1&format=xlsx">Export Excel</AdminDownload>
          </div>
        </header>

        <section className="adw-stats" aria-label="Wishlist totals">
          <Stat icon="users" label="People with wishlists" value={people == null ? "Unavailable" : formatCount(people)}
            hint={totals ? `${formatCount(totals.customers)} signed in · ${formatCount(totals.guests)} guests` : "Totals could not be loaded"} />
          <Stat icon="heart" tone="" label="Items in wishlists" value={totals ? formatCount(totals.savedItems) : "Unavailable"} hint="Saved right now, across every wishlist" />
          <Stat icon="tag" tone="blue" label="Value of wishlisted items" value={totals ? formatMoney(totals.savedValue, shopCurrency) || formatCount(totals.savedValue) : "Unavailable"}
            hint={totals?.unpricedItems ? `${plural(totals.unpricedItems, "item has", "items have")} no recorded price yet` : "At each item's last recorded price"} />
          <Stat icon="bag" tone="green" label="Bought through wishlists" value={totals ? formatMoneyList(totals.bought, formatMoney(0, shopCurrency) || "0") : "Unavailable"}
            hint={totals ? [`${plural(totals.boughtItems, "item")} in ${plural(totals.purchaseEvents, "wishlist purchase")}`, totals.unpaidPurchases ? `${formatCount(totals.unpaidPurchases)} not paid yet` : ""].filter(Boolean).join(" · ") : "Totals could not be loaded"} />
        </section>

        {showImport && <ImportCard fetcher={importFetcher} result={importResult} onClose={() => setShowImport(false)} />}
        {!showImport && importResult?.result && <div className="adw-banners"><div className="adw-banner adw-banner--success" role="status"><span>Imported {plural(importResult.result.imported, "saved item")}.</span></div></div>}

        <div className="adw-card">
          {(showLoyalty || view === "points") && (
            <div className="adw-tabs" role="tablist" aria-label="Customers to show">
              <button type="button" role="tab" className="adw-tab" aria-selected={view === "wishlist"} onClick={() => navigate("/app/customers")}>With a wishlist</button>
              <button type="button" role="tab" className="adw-tab" aria-selected={view === "points"} onClick={() => navigate("/app/customers?view=points")}>With loyalty points ({formatCount(pointsCustomers)})</button>
            </div>
          )}
          <div className="adw-toolbar">
            <label className="adw-search">
              <AdwIcon name="search" />
              <input type="search" value={searchValue} onChange={event => setSearchValue(event.target.value)} placeholder={`Search by name, email or ${view === "points" ? "points" : "item count"}`}
                aria-label={view === "points" ? "Search customers with loyalty points by name, email or points" : "Search wishlist customers by name, email or item count"} />
            </label>
            <span className="adw-muted adw-small" aria-live="polite">{loading ? "Loading…" : customerError ? "" : `${customers.length} shown on this page`}</span>
          </div>

          {view === "points" && <p className="adw-bulkbar adw-muted">Most points first, including customers who have no wishlist. To add or remove points, use the Loyalty page.</p>}

          {selected.length > 0 && (
            <div className="adw-bulkbar" role="region" aria-label="Selected customers">
              <strong>{selected.length} selected</strong>
              <span className="adw-muted">Add to list</span>
              <select className="adw-select" style={{ width: "auto", minWidth: 180 }} value={target} onChange={event => setTarget(event.target.value)} aria-label="Customer list">
                {lists.map(list => <option key={list.id} value={list.id}>{list.name} ({list.count})</option>)}
                <option value="new">New list…</option>
              </select>
              {target === "new" && <input className="adw-input" style={{ width: 200 }} value={newListName} onChange={event => setNewListName(event.target.value)} placeholder="New list name" aria-label="New list name" maxLength={80} />}
              <button type="button" className="adw-btn adw-btn--primary adw-btn--small" onClick={addToList} disabled={listFetcher.state !== "idle"}>{listFetcher.state !== "idle" ? "Adding…" : "Add to list"}</button>
              <button type="button" className="adw-btn adw-btn--plain adw-btn--small" onClick={() => setSelected([])}>Clear</button>
            </div>
          )}
          {listFetcher.data?.error && <div className="adw-bulkbar"><span className="adw-badge adw-badge--critical" role="alert">{listFetcher.data.error}</span></div>}
          {listFetcher.data?.success && <div className="adw-bulkbar"><span className="adw-badge adw-badge--success" role="status">{listFetcher.data.success}</span><Link to="/app/customer-lists" className="adw-btn adw-btn--plain adw-btn--small">Open customer lists</Link></div>}

          {customerError ? (
            <div className="adw-card__body"><div className="adw-banner adw-banner--critical" role="alert"><span><strong>Unavailable.</strong> {customerError}</span></div></div>
          ) : customers.length === 0 ? (
            <div className="adw-empty">
              <span className="adw-empty__icon"><AdwIcon name="heart" size={22} /></span>
              <p className="adw-empty__title">{searchQuery ? `No ${view === "points" ? "" : "wishlist "}customers match “${searchQuery}”.` : view === "points" ? "No customers have loyalty points yet." : "No signed-in customers with wishlist activity yet."}</p>
              <p>{searchQuery ? `Try a different name, email or ${view === "points" ? "number of points" : "item count"}.` : view === "points" ? "Customers appear here after their first paid order with the loyalty program on." : "When signed-in shoppers save products, they appear here with what they saved and bought."}</p>
            </div>
          ) : (
            <div className="adw-table-wrap">
              <table className="adw-table">
                <thead>
                  <tr>
                    <th className="adw-table__check"><input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? [] : customers.map(customer => customer.id))} aria-label="Select every customer on this page" /></th>
                    <th>Customer</th>
                    <th>Email marketing</th>
                    <th className="adw-num">Saved now</th>
                    <th className="adw-num">Ever saved</th>
                    <th className="adw-num">Bought</th>
                    <th className="adw-num">Spent through wishlist</th>
                    {showLoyalty && <th className="adw-num">Loyalty points</th>}
                    <th>Last saved</th>
                    <th><span className="adw-muted">Details</span></th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map(customer => (
                    <tr key={customer.id}>
                      <td><input type="checkbox" checked={selected.includes(customer.id)} onChange={() => toggle(customer.id)} aria-label={`Select ${customer.name}`} /></td>
                      <td>
                        <div className="adw-person">
                          <span className="adw-avatar" aria-hidden="true">{initials(customer.name)}</span>
                          <div style={{ minWidth: 0 }}><div className="adw-person__name">{customer.name}</div><div className="adw-person__meta">{customer.email || "No email address"}</div></div>
                        </div>
                      </td>
                      <td><MarketingBadge state={customer.marketing} /></td>
                      <td className="adw-num">{formatCount(customer.savedNow)}</td>
                      <td className="adw-num">{formatCount(customer.everSaved)}</td>
                      <td className="adw-num">{formatCount(customer.boughtItems)}</td>
                      <td className="adw-num">{formatMoneyList(customer.bought)}</td>
                      {showLoyalty && <td className="adw-num">{formatCount(customer.loyalty?.points)}{customer.loyalty?.pending > 0 && <div className="adw-muted adw-small adw-nowrap">{formatCount(customer.loyalty.pending)} still waiting</div>}</td>}
                      <td className="adw-nowrap">{formatDate(customer.lastSavedAt)}</td>
                      <td><button type="button" className="adw-btn adw-btn--small" onClick={() => setOpenCustomer(customer)}>View</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {(pageInfo.hasPreviousPage || pageInfo.hasNextPage) && (
            <div className="adw-pagination">
              <span>Page {pageInfo.hasPreviousPage ? Number(pageInfo.startCursor) + 1 : 1}</span>
              <div className="adw-row">
                <button type="button" className="adw-btn adw-btn--small" disabled={!pageInfo.hasPreviousPage || loading} onClick={() => go(pageInfo.startCursor)}>Previous</button>
                <button type="button" className="adw-btn adw-btn--small" disabled={!pageInfo.hasNextPage || loading} onClick={() => go(pageInfo.endCursor)}>Next</button>
              </div>
            </div>
          )}
        </div>
        {openCustomer && <CustomerDetails customer={openCustomer} shop={shop} showLoyalty={showLoyalty} currency={shopCurrency} onClose={() => setOpenCustomer(null)} />}
      </div>
    </s-page>
  );
}

function Stat({ icon, tone = "", label, value, hint }) {
  return (
    <div className="adw-stat">
      <p className="adw-stat__label"><span className={`adw-stat__icon${tone ? ` adw-stat__icon--${tone}` : ""}`}><AdwIcon name={icon} /></span>{label}</p>
      <p className="adw-stat__value">{value}</p>
      <p className="adw-stat__hint">{hint}</p>
    </div>
  );
}

function MarketingBadge({ state }) {
  const tone = MARKETING_TONES[state];
  return <span className={`adw-badge${tone ? ` adw-badge--${tone}` : ""}`}>{marketingLabel(state)}</span>;
}

function ImportCard({ fetcher, result, onClose }) {
  const busy = fetcher.state !== "idle";
  return (
    <div className="adw-card" style={{ marginBottom: 16 }}>
      <div className="adw-card__header">
        <div><h2 className="adw-card__title">Import customer wishlists</h2><p className="adw-card__subtitle">Bring in saved items from this page’s export or from another wishlist app’s customer export, such as Simpll.</p></div>
        <button type="button" className="adw-btn adw-btn--plain" onClick={onClose}>Close</button>
      </div>
      <div className="adw-card__body adw-grid-2">
        <ol className="adw-steps">
          <li><strong>Use a CSV file.</strong> From this page’s export only “Saved item” rows are read. Other apps’ files need an email or customer ID column and a products column: variant ID, product ID, handle, or product names separated by “;”.</li>
          <li><strong>Customers must already exist in this store.</strong> They are matched by customer ID, then email. Guests and unknown emails are skipped.</li>
          <li><strong>Products must exist in this store.</strong> Names are matched exactly (capitals ignored) and saved as the product’s first option. Anything not found is listed below.</li>
          <li><strong>Imported items don’t trigger emails</strong> and don’t count toward your plan’s monthly saves.</li>
        </ol>
        <fetcher.Form method="post" encType="multipart/form-data" className="adw-stack">
          <input type="hidden" name="intent" value="import" />
          <label className="adw-field"><span className="adw-label">CSV file (up to 2 MB, 5,000 rows)</span><input className="adw-input" style={{ paddingTop: 6 }} type="file" name="file" accept=".csv,text/csv" required /></label>
          <div><button type="submit" className="adw-btn adw-btn--primary" disabled={busy}>{busy ? "Importing…" : "Import saved items"}</button></div>
          {result?.error && <div className="adw-banner adw-banner--critical" role="alert">{result.error}</div>}
          {result?.result && (
            <div className="adw-banner adw-banner--success" role="status">
              <div>
                <strong>Imported {plural(result.result.imported, "saved item")} for {plural(result.result.customers, "customer")}.</strong>
                {result.result.alreadySaved > 0 && <p>{plural(result.result.alreadySaved, "item was", "items were")} already in their wishlists.</p>}
                {result.result.empty > 0 && <p>{plural(result.result.empty, "customer in the file has", "customers in the file have")} no saved products.</p>}
                {result.result.byProduct > 0 && <p>{plural(result.result.byProduct, "item was", "items were")} listed by product, so each was saved as the product’s first option.</p>}
                {result.result.skipped.length > 0 && (
                  <details style={{ marginTop: 6 }}>
                    <summary>{plural(result.result.skipped.length, "entry", "entries")} skipped</summary>
                    <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{result.result.skipped.slice(0, 50).map(row => <li key={`${row.line}-${row.reason}`}>Line {row.line}: {row.reason}</li>)}</ul>
                    {result.result.skipped.length > 50 && <p>Showing the first 50.</p>}
                  </details>
                )}
              </div>
            </div>
          )}
        </fetcher.Form>
      </div>
    </div>
  );
}

function CustomerDetails({ customer, shop, showLoyalty, currency, onClose }) {
  const [tab, setTab] = useState("saved");
  useEffect(() => {
    const close = event => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  const rows = tab === "saved" ? customer.items : customer.purchases;
  return (
    <div className="adw-modal" role="dialog" aria-modal="true" aria-labelledby="customer-details-title">
      <button type="button" className="adw-modal__scrim" aria-label="Close customer details" onClick={onClose} />
      <div className="adw-modal__panel">
        <div className="adw-modal__header">
          <div className="adw-person">
            <span className="adw-avatar" style={{ width: 44, height: 44, fontSize: ".9rem" }} aria-hidden="true">{initials(customer.name)}</span>
            <div style={{ minWidth: 0 }}>
              <h2 id="customer-details-title" style={{ fontSize: "1.1rem" }}>{customer.name}</h2>
              <div className="adw-row" style={{ marginTop: 4 }}><span className="adw-muted adw-small">{customer.email || "No email address"}</span><MarketingBadge state={customer.marketing} /></div>
            </div>
          </div>
          <button type="button" className="adw-btn adw-btn--icon adw-btn--plain" onClick={onClose} aria-label="Close"><AdwIcon name="close" /></button>
        </div>
        <div className="adw-modal__body">
          <div className="adw-metrics">
            <Metric label="Ever wishlisted" value={formatCount(customer.everSaved)} />
            <Metric label="Still in wishlist" value={formatCount(customer.savedNow)} />
            <Metric label="Bought through wishlist" value={formatCount(customer.boughtItems)} />
            <Metric label="Spent through wishlist" value={formatMoneyList(customer.bought, formatMoney(0, currency) || "0")} />
            {showLoyalty && customer.loyalty && (
              <div className="adw-metric" style={{ gridColumn: "1 / -1" }}>
                <p className="adw-metric__label">Loyalty points</p><p className="adw-metric__value">{formatCount(customer.loyalty.points)}</p>
                {customer.loyalty.pending > 0 && <p className="adw-muted adw-small">{formatCount(Math.max(0, customer.loyalty.points - customer.loyalty.pending))} can be spent now · {formatCount(customer.loyalty.pending)} still in the waiting period</p>}
              </div>
            )}
          </div>
          <p className="adw-muted adw-small" style={{ marginTop: 10 }}>Email marketing: {marketingLabel(customer.marketing)}{customer.marketing === "SUBSCRIBED" ? ". Wishlist emails can be sent to this customer." : ". Wishlist emails are only sent to subscribed customers."}</p>
          {customer.marketing === "NOT_SUBSCRIBED" && (
            <div className="adw-row" style={{ marginTop: 8 }}>
              <a className="adw-btn adw-btn--small" href={`https://admin.shopify.com/store/${shop.replace(/\.myshopify\.com$/, "")}/customers/${customer.id}`} target="_blank" rel="noreferrer">Open in Shopify to subscribe</a>
              <span className="adw-muted adw-small">If they agreed to marketing emails, choose “Edit marketing settings” there.</span>
            </div>
          )}
          <div className="adw-tabs" role="tablist" style={{ margin: "14px -20px 0" }}>
            <button type="button" role="tab" className="adw-tab" aria-selected={tab === "saved"} onClick={() => setTab("saved")}>Still in wishlist ({customer.items.length})</button>
            <button type="button" role="tab" className="adw-tab" aria-selected={tab === "bought"} onClick={() => setTab("bought")}>Bought ({customer.purchases.length})</button>
          </div>
          <div role="tabpanel">
            {rows.length === 0 ? (
              <p className="adw-empty" style={{ padding: "28px 10px" }}>{tab === "saved" ? "Nothing is saved right now." : "No purchases through the wishlist yet."}</p>
            ) : rows.map((item, index) => (
              <div className="adw-item" key={`${item.variantId}-${item.orderId || ""}-${index}`}>
                <span className="adw-thumb">{item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" /> : "No image"}</span>
                <div className="adw-item__body">
                  <div className="adw-item__title">{item.productTitle}</div>
                  <div className="adw-item__meta">
                    {[item.variantTitle && item.variantTitle !== "Default Title" ? item.variantTitle : null,
                      tab === "saved" ? `Saved ${formatDate(item.savedAt)}` : `Bought ${formatDate(item.purchasedAt)}`,
                      tab === "bought" && item.quantity ? `Qty ${item.quantity}` : null,
                      !item.available ? "No longer in your catalog" : null].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="adw-item__side">
                  {tab === "saved" ? (
                    <><div className="adw-strong">{formatMoney(item.currentPrice, currency) || "Unavailable"}</div><div className="adw-muted adw-small">Current price</div></>
                  ) : (
                    <><div className="adw-strong">{formatMoney(item.paid, item.currency) || "Unavailable"}</div><div className="adw-muted adw-small">{paymentLabel(item.financialStatus, item.refunded) || `${formatMoney(item.refunded, item.currency)} refunded`}</div></>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Metric({ label, value }) {
  return <div className="adw-metric"><p className="adw-metric__label">{label}</p><p className="adw-metric__value">{value}</p></div>;
}

Stat.propTypes = { icon: PropTypes.string.isRequired, tone: PropTypes.string, label: PropTypes.string.isRequired, value: PropTypes.node, hint: PropTypes.node };
MarketingBadge.propTypes = { state: PropTypes.string };
ImportCard.propTypes = { fetcher: PropTypes.object.isRequired, result: PropTypes.object, onClose: PropTypes.func.isRequired };
CustomerDetails.propTypes = { customer: PropTypes.object.isRequired, shop: PropTypes.string.isRequired, showLoyalty: PropTypes.bool, currency: PropTypes.string, onClose: PropTypes.func.isRequired };
Metric.propTypes = { label: PropTypes.string.isRequired, value: PropTypes.node };

export const headers = boundary.headers;
