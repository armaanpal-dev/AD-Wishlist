import { boundary } from "@shopify/shopify-app-react-router/server";
import { useLoaderData, useActionData, useNavigation, useRevalidator, Form, Link } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import PropTypes from "prop-types";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { hasIntegrationAccess } from "../utils/planLimit.server";
import { adjustPoints, displayFields, ensureRewardsPage, loyaltyProgram, loyaltySummary, programFields, rewardsPage } from "../utils/loyalty.server";
import { AdwIcon } from "../components/AdwIcon";

const ADMIN_DETAILS = `#graphql
  query LoyaltyAdmin($ids: [ID!]!) { shop { currencyCode } nodes(ids: $ids) { ... on Customer { id displayName } } }`;
const SHOP_CURRENCY = `#graphql
  query LoyaltyShopCurrency { shop { currencyCode } }`;
const CUSTOMER_BY_EMAIL = `#graphql
  query LoyaltyCustomerByEmail($query: String!) { customers(first: 1, query: $query) { nodes { id displayName } } }`;
const EMAIL = /^[^\s@"]+@[^\s@"]+\.[^\s@"]+$/;

export const loader = async ({ request }) => {
  const { admin, session, scopes } = await authenticate.admin(request);
  const shop = session.shop;
  const [row, paid, summary] = await Promise.all([
    db.loyaltyProgram.findUnique({ where: { shop } }),
    hasIntegrationAccess(shop).catch(() => false),
    loyaltySummary(db, shop),
  ]);
  // Discount codes need the optional write_discounts permission, which the merchant grants here.
  let granted;
  try { granted = (await scopes.query()).granted; } catch { granted = String(session.scope || "").split(","); }
  const ids = [...new Set([...summary.members, ...summary.recent].map(entry => `gid://shopify/Customer/${entry.customerId}`))];
  let currency = loyaltyProgram(row).currency, names = new Map();
  try {
    const json = await (await admin.graphql(ADMIN_DETAILS, { variables: { ids } })).json();
    currency = json.data?.shop?.currencyCode || currency;
    names = new Map((json.data?.nodes || []).filter(Boolean).map(node => [node.id.split("/").pop(), node.displayName]));
  } catch { /* Names are optional; IDs are shown instead. */ }
  const named = entry => ({ ...entry, name: names.get(entry.customerId) || `Customer ${entry.customerId}` });
  // The Rewards page can be renamed or deleted in Shopify; show what is there now.
  let page = null;
  if (row?.rewardsPageId) {
    try {
      const live = await rewardsPage(admin, row.rewardsPageId);
      page = live ? { handle: live.handle, title: live.title, missing: false } : { handle: row.rewardsPageHandle, title: null, missing: true };
      if (live && live.handle !== row.rewardsPageHandle) await db.loyaltyProgram.update({ where: { shop }, data: { rewardsPageHandle: live.handle } }).catch(() => {});
    } catch { page = { handle: row.rewardsPageHandle, title: null, missing: false }; }
  }
  return {
    program: loyaltyProgram(row), currency, paid, discountsAllowed: granted.includes("write_discounts"), discountReadsAllowed: granted.includes("read_discounts"), rewardsPage: page,
    storeHandle: shop.replace(/\.myshopify\.com$/, ""),
    summary: { ...summary, members: summary.members.map(named), recent: summary.recent.map(named) },
  };
};

const DISPLAY_SAVED = {
  widget: "Saved. Shoppers see a Rewards button on every page of your store.",
  none: "Saved. Shoppers see their points only in their customer accounts.",
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") || "");
  if (intent === "save") {
    const { values, error } = programFields(form);
    if (error) return { error };
    if (values.enabled && !await hasIntegrationAccess(shop)) return { error: "The loyalty program needs an active paid plan with usage remaining." };
    const saved = await db.loyaltyProgram.findUnique({ where: { shop } });
    let currency = saved?.currency || "USD";
    try { currency = (await (await admin.graphql(SHOP_CURRENCY)).json()).data?.shop?.currencyCode || currency; } catch { /* Keep the saved currency. */ }
    // Orders placed before the program was switched on earn nothing.
    const data = { ...values, currency, ...(values.enabled && !saved?.enabled ? { enabledAt: new Date() } : {}) };
    await db.loyaltyProgram.upsert({ where: { shop }, create: { shop, ...data }, update: data });
    return { success: values.enabled ? "Loyalty program saved and on." : "Loyalty program saved. It is off." };
  }
  if (intent === "display") {
    const { values, error } = displayFields(form);
    if (error) return { error };
    let changes = values, message = DISPLAY_SAVED[values.storefrontDisplay];
    if (values.storefrontDisplay === "page") {
      const row = await db.loyaltyProgram.findUnique({ where: { shop } });
      let page = null;
      try { page = await ensureRewardsPage(admin, row?.rewardsPageId); } catch { page = null; }
      if (!page) return { error: "We couldn’t create the Rewards page in your store. Please try again." };
      changes = { ...values, rewardsPageId: page.id, rewardsPageHandle: page.handle };
      message = `Saved. Shoppers see the program on your Rewards page at /pages/${page.handle}. Add it to your store’s menu so they can find it.`;
    }
    await db.loyaltyProgram.upsert({ where: { shop }, create: { shop, ...changes }, update: changes });
    return { success: message };
  }
  if (intent === "adjust") {
    const email = String(form.get("email") || "").trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 254) return { error: "Enter the customer’s email address." };
    const json = await (await admin.graphql(CUSTOMER_BY_EMAIL, { variables: { query: `email:"${email}"` } })).json();
    const customer = json.data?.customers?.nodes?.[0];
    if (!customer) return { error: "No customer with that email address in this store." };
    return adjustPoints(db, shop, { customerId: customer.id, points: form.get("points"), note: form.get("note") });
  }
  return { error: "Unknown action." };
};

const money = (value, currency) => {
  try { return new Intl.NumberFormat("en", { style: "currency", currency }).format(value); } catch { return `${value} ${currency}`; }
};
const dateText = value => new Date(value).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const KIND_LABELS = { order: "Order", redeem: "Reward", adjust: "Adjustment", expire: "Expired" };
const DISPLAY_OPTIONS = [
  { value: "widget", title: "Floating button", text: "A Rewards button in the corner of every page. It opens the shopper’s points, rewards and how to earn more." },
  { value: "page", title: "Rewards page", text: "A page at /pages/rewards that AD Wishlist creates in your store. Add it to your menu so shoppers can find it." },
  { value: "none", title: "Customer accounts only", text: "Nothing on your store’s pages. Customers see their points in their account." },
];

export default function LoyaltyPage() {
  const { program, currency, paid, discountsAllowed, discountReadsAllowed, summary, rewardsPage: page = null, storeHandle = "" } = useLoaderData();
  const result = useActionData();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const shopify = useAppBridge();
  const busy = navigation.state === "submitting";
  const reward = money(program.rewardValue, currency);
  const backPercent = Math.round(program.rewardValue / (program.rewardPoints / program.pointsPerUnit) * 1000) / 10;
  const allowDiscounts = async () => {
    try { await shopify.scopes.request(["read_discounts", "write_discounts"]); } finally { revalidator.revalidate(); }
  };

  return (
    <s-page heading="Loyalty program">
      <div className="adw-page">
        <header className="adw-header">
          <div>
            <p className="adw-header__eyebrow">Loyalty</p>
            <h1>Loyalty program</h1>
            <p className="adw-header__subtitle">Shoppers earn points on paid orders and turn them into discount codes. They see their points on your store and in their customer account.</p>
          </div>
          <div className="adw-header__actions"><span className={`adw-badge ${program.enabled ? "adw-badge--success" : ""}`}>{program.enabled ? "On" : "Off"}</span></div>
        </header>

        <div className="adw-banners">
          {result?.error && <div className="adw-banner adw-banner--critical" role="alert">{result.error}</div>}
          {result?.success && <div className="adw-banner adw-banner--success" role="status">{result.success}</div>}
          {!paid && <div className="adw-banner adw-banner--warning"><span><strong>The loyalty program needs a paid plan.</strong> You can set it up now and turn it on after upgrading. <Link to="/app/pricing">See plans</Link></span></div>}
          {(!discountsAllowed || !discountReadsAllowed) && (
            <div className="adw-banner adw-banner--warning">
              <span><strong>Allow discount access for loyalty rewards.</strong> AD Wishlist needs permission to create coupons and check whether a coupon was used before returning points for a deletion.</span>
              <button type="button" className="adw-btn adw-btn--primary" onClick={allowDiscounts}>Allow discount access</button>
            </div>
          )}
        </div>

        <section className="adw-stats" aria-label="Loyalty totals">
          <Stat icon="users" label="Members" value={summary.memberCount.toLocaleString("en")} hint="Customers with points" />
          <Stat icon="star" tone="amber" label="Points earned" value={summary.pointsEarned.toLocaleString("en")} hint="From paid orders, after refunds" />
          <Stat icon="gift" tone="green" label="Points spent" value={summary.pointsSpent.toLocaleString("en")} hint="Turned into discount codes" />
          <Stat icon="tag" tone="blue" label="Unused rewards" value={summary.activeRewards.toLocaleString("en")} hint="Codes not yet expired" />
        </section>

        <div className="adw-grid-2">
          <div className="adw-card">
            <Form method="post">
              <input type="hidden" name="intent" value="save" />
              <div className="adw-card__header"><div><h2 className="adw-card__title">Program settings</h2><p className="adw-card__subtitle">Now: {program.pointsPerUnit} points per {money(1, currency)} spent. {program.rewardPoints} points = {reward} off (about {backPercent}% back).</p></div></div>
              <div className="adw-card__body adw-stack">
                <label className="adw-switch"><input type="checkbox" name="enabled" aria-label="Loyalty program on" defaultChecked={program.enabled} disabled={!paid && !program.enabled} /><span className="adw-switch__track" />Shoppers earn and spend points</label>
                <div className="adw-inline-fields">
                  <Field name="pointsPerUnit" label={`Points per ${money(1, currency)} spent`} value={program.pointsPerUnit} min={1} max={100} />
                  <Field name="rewardPoints" label="Points for one reward" value={program.rewardPoints} min={10} max={100000} />
                  <Field name="rewardValue" label={`Reward amount (${currency})`} value={program.rewardValue} min={1} max={1000} />
                </div>
                <div className="adw-inline-fields">
                  <Field name="pendingDays" label="Days before points can be spent" value={program.pendingDays} min={0} max={60} help="Covers your return window, so refunded orders don’t leave spent points behind." />
                  <Field name="wishlistBonus" label="Wishlist bonus points" value={program.wishlistBonus} min={0} max={10000} help="Extra points when a paid order includes an item from the shopper’s wishlist. 0 turns it off." />
                  <Field name="rewardExpiryDays" label="Reward codes last (days)" value={program.rewardExpiryDays} min={7} max={365} />
                </div>
                <div className="adw-inline-fields">
                  <Field name="pointsExpiryMonths" label="Points expire after (months without activity)" value={program.pointsExpiryMonths} min={0} max={36} help="Earning or spending points resets the clock. 0 means points never expire." />
                </div>
              </div>
              <div className="adw-card__footer"><span className="adw-help">Changes apply to new orders. Points already earned keep their value.</span><button type="submit" className="adw-btn adw-btn--primary" disabled={busy}>Save program</button></div>
            </Form>
          </div>

          <div className="adw-card">
            <div className="adw-card__header"><div><h2 className="adw-card__title">How it works</h2><p className="adw-card__subtitle">What shoppers get, and how points follow refunds.</p></div></div>
            <ul className="adw-card__body adw-stack" style={{ margin: 0, paddingLeft: 20 }}>
              <li>Signed-in customers earn points when an order is paid, on the subtotal after discounts. Shipping and tax don’t earn points.</li>
              <li>New points can be spent after {program.pendingDays} {program.pendingDays === 1 ? "day" : "days"}.</li>
              <li>Refunds take back points in proportion. Cancelled orders lose their points.</li>
              <li>Shoppers turn {program.rewardPoints} points into a {reward} discount code on your store or in their account. Only they can use it, once, within {program.rewardExpiryDays} days.</li>
              <li>{program.pointsExpiryMonths ? `Points expire after ${program.pointsExpiryMonths} ${program.pointsExpiryMonths === 1 ? "month" : "months"} without earning or spending. Shoppers see the date.` : "Points never expire."} If you turn the program off, shoppers keep their points but can’t earn or spend them.</li>
            </ul>
          </div>
        </div>

        <div className="adw-grid-2">
          <div className="adw-card">
            <Form method="post">
              <input type="hidden" name="intent" value="display" />
              <div className="adw-card__header"><div><h2 className="adw-card__title">Where shoppers see it</h2><p className="adw-card__subtitle">Choose how the program appears on your online store.</p></div></div>
              <fieldset className="adw-card__body adw-stack adw-choices">
                <legend className="adw-sr-only">Show the loyalty program</legend>
                {DISPLAY_OPTIONS.map(option => (
                  <label key={option.value} className="adw-choice">
                    <input type="radio" name="storefrontDisplay" value={option.value} defaultChecked={program.storefrontDisplay === option.value} />
                    <strong>{option.title}</strong>
                    <span className="adw-help">{option.text}</span>
                  </label>
                ))}
                <label className="adw-field"><span className="adw-label">Button position</span>
                  <select className="adw-select" name="widgetPosition" defaultValue={program.widgetPosition}><option value="left">Bottom left</option><option value="right">Bottom right</option></select>
                  <span className="adw-help">Used by the floating button. Pick the side your chat or cookie banner doesn’t use.</span>
                </label>
                {page && (page.missing
                  ? <p className="adw-banner adw-banner--warning">Your Rewards page was deleted. Choose “Rewards page” and save to make a new one.</p>
                  : <p className="adw-help">Rewards page: /pages/{page.handle}{page.title ? ` (“${page.title}”)` : ""}</p>)}
              </fieldset>
              <div className="adw-card__footer"><span className="adw-help">The button and the page need the AD Wishlist app embed turned on in your theme.</span><button type="submit" className="adw-btn adw-btn--primary" disabled={busy}>Save</button></div>
            </Form>
          </div>

          <div className="adw-card">
            <div className="adw-card__header"><div><h2 className="adw-card__title">Customer accounts</h2><p className="adw-card__subtitle">Customers see their points, rewards and codes in their account, whichever option you pick.</p></div></div>
            <div className="adw-card__body adw-stack">
              <p>Add the block once: go to <strong>Settings › Customer accounts</strong>, click <strong>Customize</strong>, open the <strong>Orders</strong> page, add the <strong>AD Wishlist</strong> app block (Loyalty points) and save.</p>
              <p className="adw-help">Customers can also redeem points for a code there. They need to be signed in.</p>
              {storeHandle && <p><a className="adw-btn" href={`https://admin.shopify.com/store/${storeHandle}/settings/customer_accounts`} target="_top">Open customer account settings</a></p>}
            </div>
          </div>
        </div>

        <div className="adw-grid-2">
          <div className="adw-card">
            <div className="adw-card__header"><div><h2 className="adw-card__title">Top members</h2><p className="adw-card__subtitle">The 25 customers with the most points, including points still waiting. Everyone with points is on the Customers page, under “With loyalty points”.</p></div></div>
            {summary.members.length ? (
              <div className="adw-table-wrap"><table className="adw-table">
                <thead><tr><th scope="col">Customer</th><th scope="col">Points</th><th scope="col">Last activity</th></tr></thead>
                <tbody>{summary.members.map(member => <tr key={member.customerId}><td>{member.name}</td><td>{member.points.toLocaleString("en")}</td><td>{dateText(member.lastActivity)}</td></tr>)}</tbody>
              </table></div>
            ) : <div className="adw-empty"><span className="adw-empty__icon"><AdwIcon name="gift" /></span><p className="adw-empty__title">No members yet</p><p className="adw-muted adw-small">Customers appear here after their first paid order with the program on.</p></div>}
          </div>

          <div className="adw-card">
            <Form method="post">
              <input type="hidden" name="intent" value="adjust" />
              <div className="adw-card__header"><div><h2 className="adw-card__title">Adjust points</h2><p className="adw-card__subtitle">Add points as a thank-you, or remove points to correct a mistake. Changes apply right away.</p></div></div>
              <div className="adw-card__body adw-stack">
                <label className="adw-field"><span className="adw-label">Customer email</span><input className="adw-input" type="email" name="email" required maxLength={254} /></label>
                <div className="adw-inline-fields">
                  <label className="adw-field"><span className="adw-label">Points</span><input className="adw-input" type="number" name="points" required step="1" min="-100000" max="100000" placeholder="e.g. 100 or -50" /></label>
                  <label className="adw-field"><span className="adw-label">Reason</span><input className="adw-input" name="note" required maxLength={200} placeholder="e.g. Welcome gift" /></label>
                </div>
              </div>
              <div className="adw-card__footer"><span className="adw-help">The reason shows in the activity list below.</span><button type="submit" className="adw-btn" disabled={busy}>Adjust points</button></div>
            </Form>
          </div>
        </div>

        <div className="adw-card">
          <div className="adw-card__header"><div><h2 className="adw-card__title">Recent activity</h2><p className="adw-card__subtitle">Points earned, spent and adjusted, newest first.</p></div></div>
          {summary.recent.length ? (
            <div className="adw-table-wrap"><table className="adw-table">
              <thead><tr><th scope="col">Date</th><th scope="col">Customer</th><th scope="col">Type</th><th scope="col">Points</th><th scope="col">Details</th></tr></thead>
              <tbody>{summary.recent.map((entry, index) => <tr key={`${entry.customerId}-${entry.at}-${index}`}><td>{dateText(entry.at)}</td><td>{entry.name}</td><td>{KIND_LABELS[entry.kind] || entry.kind}</td><td>{entry.points > 0 ? `+${entry.points}` : entry.points}</td><td>{entry.note}</td></tr>)}</tbody>
            </table></div>
          ) : <p className="adw-card__body adw-muted">No activity yet.</p>}
        </div>
      </div>
    </s-page>
  );
}

function Field({ name, label, value, min, max, help }) {
  return (
    <label className="adw-field"><span className="adw-label">{label}</span>
      <input className="adw-input" type="number" name={name} defaultValue={value} min={min} max={max} step="1" required />
      {help && <span className="adw-help">{help}</span>}
    </label>
  );
}
Field.propTypes = { name: PropTypes.string.isRequired, label: PropTypes.string.isRequired, value: PropTypes.number, min: PropTypes.number, max: PropTypes.number, help: PropTypes.string };

function Stat({ icon, tone = "", label, value, hint }) {
  return (
    <div className="adw-stat">
      <p className="adw-stat__label"><span className={`adw-stat__icon${tone ? ` adw-stat__icon--${tone}` : ""}`}><AdwIcon name={icon} /></span>{label}</p>
      <p className="adw-stat__value">{value}</p>
      <p className="adw-stat__hint">{hint}</p>
    </div>
  );
}
Stat.propTypes = { icon: PropTypes.string.isRequired, tone: PropTypes.string, label: PropTypes.string.isRequired, value: PropTypes.node, hint: PropTypes.node };

export const headers = boundary.headers;
