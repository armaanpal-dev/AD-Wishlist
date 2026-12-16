import { boundary } from "@shopify/shopify-app-react-router/server";
import { useLoaderData, useFetcher, Link } from "react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { hasIntegrationAccess } from "../utils/planLimit.server";
import { ensureAutomations, sampleItems, sendTestEmail, sendingStatus, shopProfile } from "../utils/marketing-emails.server";
import {
  ADDABLE_BLOCKS, ALERT_KINDS, BLOCK_TYPES, EMAIL_KINDS, FONT_OPTIONS, KIND_INFO, PLACEHOLDERS, SOCIAL_NETWORKS,
  defaultDesign, delayMinutes, delayParts, newBlock, normalizeDesign, renderMarketingEmail,
} from "../utils/marketing-email";
import { AdwIcon } from "../components/AdwIcon";

const MAX_DESIGN_BYTES = 200_000;
const MAX_BLOCKS = 30;

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const requested = new URL(request.url).searchParams.get("kind");
  const kind = EMAIL_KINDS.includes(requested) ? requested : EMAIL_KINDS[0];
  const [automations, settings, lists, profile, paid] = await Promise.all([
    ensureAutomations(db, shop), db.settings.findUnique({ where: { shop } }),
    db.customerList.findMany({ where: { shop }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
    shopProfile(admin, shop), hasIntegrationAccess(shop).catch(() => false),
  ]);
  const automation = automations.find(row => row.kind === kind);
  return {
    kind, lists, paid, sending: sendingStatus(settings),
    shop: { name: profile.name, url: profile.url },
    samples: await sampleItems(admin, profile),
    defaults: defaultDesign(kind),
    automation: { active: automation.active, delayMinutes: automation.delayMinutes, grouping: automation.grouping, listId: automation.listId || "", design: normalizeDesign(automation.design, kind) },
  };
};

function parseDesign(form, kind) {
  const text = String(form.get("design") || "");
  if (!text || text.length > MAX_DESIGN_BYTES) return null;
  try { return normalizeDesign(JSON.parse(text), kind); } catch { return null; }
}

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") || "");
  const kind = String(form.get("kind") || "");
  if (!EMAIL_KINDS.includes(kind)) return { intent, error: "Choose an email." };
  const design = parseDesign(form, kind);
  if (!design) return { intent, error: "The email design could not be read. Refresh the page and try again." };
  if (intent === "test") return { intent, ...await sendTestEmail({ client: db, admin, shop, kind, design, to: String(form.get("to") || "") }) };
  if (intent !== "save") return { intent, error: "Unknown action." };

  const listId = String(form.get("listId") || "");
  if (listId && !await db.customerList.findFirst({ where: { id: listId, shop }, select: { id: true } })) return { intent, error: "That customer list no longer exists. Choose another audience." };
  const grouping = form.get("grouping") === "item" ? "item" : "customer";
  const delay = delayMinutes(form.get("delayAmount"), String(form.get("delayUnit") || "minutes"));
  if (!ALERT_KINDS.includes(kind) && delay < 5) return { intent, error: "Reminders must wait at least 5 minutes after an item is saved." };
  const [current] = await ensureAutomations(db, shop).then(rows => rows.filter(row => row.kind === kind));
  let active = form.get("active") === "true", warning = "";
  if (active && !current.active) {
    const settings = await db.settings.findUnique({ where: { shop } });
    if (!sendingStatus(settings).ready) { active = false; warning = "Saved, but the email stays off until you connect your email account on the Email marketing page."; }
    else if (!await hasIntegrationAccess(shop)) { active = false; warning = "Saved, but the email stays off: wishlist emails need an active paid plan."; }
  }
  // Turning an email on starts from now, so items saved while it was off are not emailed.
  await db.emailAutomation.updateMany({ where: { shop, kind }, data: { design, delayMinutes: delay, grouping, listId: listId || null, active,
    ...(active && !current.active ? { activatedAt: new Date() } : {}) } });
  return { intent, success: warning ? "" : `${KIND_INFO[kind].label} saved.`, warning, saved: { design, active } };
};

export default function EmailEditorPage() {
  const data = useLoaderData();
  return (
    <s-page heading="Email editor">
      <div className="adw-page">
        <header className="adw-header">
          <div>
            <p className="adw-header__eyebrow"><Link to="/app/marketing" style={{ color: "inherit" }}>Email marketing</Link> / Editor</p>
            <h1>{KIND_INFO[data.kind].label} email</h1>
            <p className="adw-header__subtitle">{KIND_INFO[data.kind].summary} Change any part of it on the left; the preview on the right updates as you type.</p>
          </div>
          <nav className="adw-preview-toggle adw-preview-toggle--scroll" aria-label="Choose an email">
            {EMAIL_KINDS.map(kind => <Link key={kind} to={`?kind=${kind}`} aria-current={kind === data.kind ? "page" : undefined} className="adw-btn adw-btn--small" style={kind === data.kind ? { background: "#fff" } : { background: "transparent", boxShadow: "none" }}>{KIND_INFO[kind].label}</Link>)}
          </nav>
        </header>
        <Editor key={data.kind} data={data} />
      </div>
    </s-page>
  );
}

function Editor({ data }) {
  const { kind, lists, sending, paid, shop, samples, defaults, automation } = data;
  const saver = useFetcher(), tester = useFetcher();
  const startDelay = delayParts(automation.delayMinutes);
  const [design, setDesign] = useState(automation.design);
  const [active, setActive] = useState(automation.active);
  const [amount, setAmount] = useState(startDelay.amount);
  const [unit, setUnit] = useState(startDelay.unit);
  const [grouping, setGrouping] = useState(automation.grouping);
  const [listId, setListId] = useState(automation.listId);
  const [baseline, setBaseline] = useState(() => JSON.stringify([automation.design, automation.active, automation.delayMinutes, automation.grouping, automation.listId]));
  const [view, setView] = useState("desktop");
  const [openBlock, setOpenBlock] = useState(null);
  const [testTo, setTestTo] = useState("");
  const [copied, setCopied] = useState("");
  const current = JSON.stringify([design, active, delayMinutes(amount, unit), grouping, listId]);
  const dirty = current !== baseline;
  const submitted = useRef(null);

  useEffect(() => {
    const saved = saver.data?.saved;
    if (!saved || !submitted.current) return;
    // Anything changed while the save was running stays on screen as an unsaved change.
    if (submitted.current === current) { setActive(saved.active); setDesign(saved.design); }
    setBaseline(JSON.stringify([saved.design, saved.active, ...JSON.parse(submitted.current).slice(2)]));
    // Only react to a new save result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saver.data]);

  const preview = useMemo(() => renderMarketingEmail({ design, kind, shopName: shop.name, shopUrl: shop.url, unsubscribeUrl: "#unsubscribe",
    customer: { firstName: "Alex", lastName: "Sample" }, items: samples }), [design, kind, shop, samples]);
  const frame = preview.html.replace("<head>", '<head><base target="_blank">');

  const setStyle = (key, value) => setDesign(current => ({ ...current, style: { ...current.style, [key]: value } }));
  const updateBlock = (id, changes) => setDesign(current => ({ ...current, blocks: current.blocks.map(block => block.id === id ? { ...block, ...changes } : block) }));
  const moveBlock = (index, step) => setDesign(current => {
    const blocks = [...current.blocks], target = index + step;
    if (target < 0 || target >= blocks.length || blocks[target].type === "footer" || blocks[index].type === "footer") return current;
    [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
    return { ...current, blocks };
  });
  const removeBlock = id => setDesign(current => ({ ...current, blocks: current.blocks.filter(block => block.id !== id) }));
  const addBlock = type => {
    const block = newBlock(type);
    if (!block) return;
    setDesign(current => {
      if (current.blocks.length >= MAX_BLOCKS) return current;
      const tail = current.blocks.findIndex(entry => entry.type === "social" || entry.type === "footer");
      const blocks = [...current.blocks];
      blocks.splice(tail < 0 ? blocks.length : tail, 0, block);
      return { ...current, blocks };
    });
    setOpenBlock(block.id);
  };
  const copy = async text => {
    try { await navigator.clipboard.writeText(text); setCopied(text); setTimeout(() => setCopied(""), 1500); } catch { setCopied(""); }
  };
  const save = () => { submitted.current = current; saver.submit({ intent: "save", kind, design: JSON.stringify(design), active: String(active), delayAmount: String(amount), delayUnit: unit, grouping, listId }, { method: "post" }); };
  const sendTest = () => tester.submit({ intent: "test", kind, design: JSON.stringify(design), to: testTo }, { method: "post" });
  const saving = saver.state !== "idle";

  return (
    <>
      <div className="adw-banners">
        {!sending.ready && <div className="adw-banner adw-banner--warning"><span><strong>Connect your email account first.</strong> You can design this email now. <Link to="/app/marketing">Connect your account</Link> to turn it on or send a test.</span></div>}
        {!paid && <div className="adw-banner adw-banner--warning"><span>Wishlist emails send on paid plans. <Link to="/app/pricing">See plans</Link></span></div>}
        {saver.data?.error && <div className="adw-banner adw-banner--critical" role="alert">{saver.data.error}</div>}
        {saver.data?.warning && <div className="adw-banner adw-banner--warning" role="status">{saver.data.warning}</div>}
        {saver.data?.success && !dirty && <div className="adw-banner adw-banner--success" role="status">{saver.data.success}</div>}
      </div>

      <div className="adw-editor">
        <div className="adw-stack">
          <div className="adw-card">
            <div className="adw-card__header">
              <label className="adw-switch"><input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} /><span className="adw-switch__track" />{active ? "Active" : "Inactive"}</label>
              <div className="adw-row">
                {dirty && <span className="adw-badge adw-badge--warning">Unsaved changes</span>}
                <button type="button" className="adw-btn adw-btn--primary" onClick={save} disabled={saving || !dirty}>{saving ? "Saving…" : "Save"}</button>
              </div>
            </div>

            <Section title="When and to whom" open>
              <div className="adw-field">
                <span className="adw-label">Send</span>
                <div className="adw-row" style={{ flexWrap: "nowrap" }}>
                  <input className="adw-input" style={{ width: 90 }} type="number" min="0" max="525600" value={amount} onChange={event => setAmount(event.target.value)} aria-label="Wait time" />
                  <select className="adw-select" style={{ width: 120 }} value={unit} onChange={event => setUnit(event.target.value)} aria-label="Wait unit"><option value="minutes">minutes</option><option value="hours">hours</option><option value="days">days</option></select>
                  <span className="adw-muted adw-small">{KIND_INFO[kind].trigger}</span>
                </div>
                <span className="adw-help">{ALERT_KINDS.includes(kind) ? "Use 0 to send as soon as the change happens. Price and stock are checked again just before sending." : "Reminders wait at least 5 minutes, and cover only items saved after the email is turned on. Items bought or removed before the send are left out."}</span>
              </div>
              <div className="adw-field">
                <span className="adw-label">Send to</span>
                <select className="adw-select" value={listId} onChange={event => setListId(event.target.value)}>
                  <option value="">All subscribed wishlist customers</option>
                  {lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
                </select>
                <span className="adw-help">Only signed-in customers subscribed to email marketing receive it. <Link to="/app/customer-lists?new=manual">Select customers for a new list</Link> or <Link to="/app/customer-lists">manage lists</Link>.</span>
              </div>
              <fieldset className="adw-field" style={{ border: 0, padding: 0, margin: "14px 0 0" }}>
                <legend className="adw-label" style={{ marginBottom: 6 }}>Grouping</legend>
                <label className="adw-check"><input type="radio" name="grouping" checked={grouping === "customer"} onChange={() => setGrouping("customer")} />One email per customer, listing all their items</label>
                <label className="adw-check"><input type="radio" name="grouping" checked={grouping === "item"} onChange={() => setGrouping("item")} />One email per item</label>
              </fieldset>
            </Section>

            <Section title="Subject and preview text" open>
              <TextField label="Subject line" value={design.subject} max={200} onChange={value => setDesign(current => ({ ...current, subject: value }))} />
              <TextField label="Preview text" help="Shown after the subject in most inboxes." value={design.preheader} max={250} onChange={value => setDesign(current => ({ ...current, preheader: value }))} />
              <div className="adw-field">
                <span className="adw-label">Personalize</span>
                <div className="adw-chips">{PLACEHOLDERS.map(([token, description]) => <button type="button" key={token} className="adw-chip" title={description} onClick={() => copy(token)}>{copied === token ? "Copied" : token}</button>)}</div>
                <span className="adw-help">Click to copy, then paste into any text. Links can also use {"{{wishlist_url}}"}, {"{{product_url}}"} or {"{{shop_url}}"}.</span>
              </div>
            </Section>

            <Section title="Colors and fonts">
              <div className="adw-inline-fields">
                {[["pageBackground", "Page background"], ["contentBackground", "Email background"], ["headingColor", "Headings"], ["textColor", "Text"], ["mutedColor", "Small text"], ["linkColor", "Links"], ["accentColor", "Buttons"], ["buttonTextColor", "Button text"]].map(([key, label]) => (
                  <ColorField key={key} label={label} value={design.style[key]} onChange={value => setStyle(key, value)} />
                ))}
              </div>
              <div className="adw-inline-fields" style={{ marginTop: 14 }}>
                <label className="adw-field"><span className="adw-label">Font</span><select className="adw-select" value={design.style.font} onChange={event => setStyle("font", event.target.value)}>{Object.entries(FONT_OPTIONS).map(([key, font]) => <option key={key} value={key}>{font.label}</option>)}</select></label>
                <RangeField label="Corner rounding" value={design.style.radius} min={0} max={24} suffix="px" onChange={value => setStyle("radius", value)} />
                <RangeField label="Email width" value={design.style.contentWidth} min={480} max={720} step={10} suffix="px" onChange={value => setStyle("contentWidth", value)} />
              </div>
            </Section>

            <Section title={`Sections (${design.blocks.length})`} open>
              <p className="adw-help" style={{ marginBottom: 10 }}>Open a section to edit it. Use the arrows to reorder, the eye to hide it. The footer, with the unsubscribe link, always stays at the bottom.</p>
              {design.blocks.map((block, index) => (
                <div key={block.id} className={`adw-block${block.visible ? "" : " adw-block--hidden"}`}>
                  <div className="adw-block__head">
                    <button type="button" className="adw-block__name" onClick={() => setOpenBlock(openBlock === block.id ? null : block.id)} aria-expanded={openBlock === block.id}>{BLOCK_TYPES[block.type].label}{blockHint(block)}</button>
                    <button type="button" className="adw-btn adw-btn--icon adw-btn--plain" onClick={() => moveBlock(index, -1)} disabled={index === 0 || block.type === "footer"} aria-label={`Move ${BLOCK_TYPES[block.type].label} up`}><AdwIcon name="up" /></button>
                    <button type="button" className="adw-btn adw-btn--icon adw-btn--plain" onClick={() => moveBlock(index, 1)} disabled={block.type === "footer" || design.blocks[index + 1]?.type === "footer"} aria-label={`Move ${BLOCK_TYPES[block.type].label} down`}><AdwIcon name="down" /></button>
                    {block.type !== "footer" && <button type="button" className="adw-btn adw-btn--icon adw-btn--plain" onClick={() => updateBlock(block.id, { visible: !block.visible })} aria-label={`${block.visible ? "Hide" : "Show"} ${BLOCK_TYPES[block.type].label}`}><AdwIcon name={block.visible ? "eye" : "eyeOff"} /></button>}
                    {BLOCK_TYPES[block.type].removable && <button type="button" className="adw-btn adw-btn--icon adw-btn--plain" onClick={() => removeBlock(block.id)} aria-label={`Remove ${BLOCK_TYPES[block.type].label}`}><AdwIcon name="trash" /></button>}
                  </div>
                  {openBlock === block.id && <div className="adw-block__body"><BlockFields block={block} onChange={changes => updateBlock(block.id, changes)} /></div>}
                </div>
              ))}
              <div className="adw-row" style={{ marginTop: 12 }}>
                <span className="adw-label">Add</span>
                {ADDABLE_BLOCKS.map(type => <button type="button" key={type} className="adw-btn adw-btn--small" onClick={() => addBlock(type)} disabled={design.blocks.length >= MAX_BLOCKS}><AdwIcon name="plus" />{BLOCK_TYPES[type].label}</button>)}
              </div>
            </Section>

            <div className="adw-card__footer">
              <button type="button" className="adw-btn adw-btn--plain" onClick={() => { setDesign(defaults); setOpenBlock(null); }}>Reset design to default</button>
              <button type="button" className="adw-btn adw-btn--primary" onClick={save} disabled={saving || !dirty}>{saving ? "Saving…" : "Save"}</button>
            </div>
          </div>
        </div>

        <div className="adw-editor__preview adw-stack">
          <div className="adw-card">
            <div className="adw-card__header">
              <div style={{ minWidth: 0 }}>
                <p className="adw-strong" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{preview.subject}</p>
                <p className="adw-muted adw-small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{shop.name} · {preview.preheader || "No preview text"}</p>
              </div>
              <div className="adw-preview-toggle" role="group" aria-label="Preview size">
                <button type="button" aria-pressed={view === "desktop"} onClick={() => setView("desktop")}>Desktop</button>
                <button type="button" aria-pressed={view === "mobile"} onClick={() => setView("mobile")}>Mobile</button>
              </div>
            </div>
            <div className={view === "mobile" ? "adw-preview-mobile" : undefined}>
              <iframe className="adw-preview-frame" title="Email preview" srcDoc={frame} sandbox="allow-popups allow-popups-to-escape-sandbox" />
            </div>
          </div>
          <div className="adw-card">
            <div className="adw-card__body">
              <p className="adw-label">Send a test email</p>
              <p className="adw-help" style={{ margin: "2px 0 10px" }}>Sends the design as it is now (saved or not), with sample products from your store and “[Test]” before the subject. Up to 20 tests a day.</p>
              <div className="adw-row" style={{ flexWrap: "nowrap" }}>
                <input className="adw-input" type="email" value={testTo} onChange={event => setTestTo(event.target.value)} placeholder="you@example.com" aria-label="Test email address" />
                <button type="button" className="adw-btn adw-btn--primary" onClick={sendTest} disabled={tester.state !== "idle" || !testTo.trim()}><AdwIcon name="send" />{tester.state !== "idle" ? "Sending…" : "Send test"}</button>
              </div>
              {tester.data?.error && <div className="adw-banner adw-banner--critical" role="alert" style={{ marginTop: 10 }}>{tester.data.error}</div>}
              {tester.data?.success && <div className="adw-banner adw-banner--success" role="status" style={{ marginTop: 10 }}>{tester.data.success}</div>}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function blockHint(block) {
  const text = block.text || block.label || block.title || block.code || "";
  const short = String(text).replace(/\s+/g, " ").slice(0, 32);
  return short ? <span className="adw-muted" style={{ fontWeight: 400 }}> · {short}{text.length > 32 ? "…" : ""}</span> : null;
}

function Section({ title, open = false, children }) {
  return <details className="adw-section" open={open}><summary>{title}</summary><div className="adw-section__body">{children}</div></details>;
}

function TextField({ label, value, onChange, max = 200, help, multiline = false, placeholder }) {
  return (
    <label className="adw-field">
      <span className="adw-label">{label}</span>
      {multiline
        ? <textarea className="adw-textarea" value={value} maxLength={max} placeholder={placeholder} onChange={event => onChange(event.target.value)} />
        : <input className="adw-input" value={value} maxLength={max} placeholder={placeholder} onChange={event => onChange(event.target.value)} />}
      {help && <span className="adw-help">{help}</span>}
    </label>
  );
}

function ColorField({ label, value, onChange, optional = false }) {
  const valid = /^#[0-9a-f]{6}$/i.test(value || "");
  return (
    <div className="adw-field">
      <span className="adw-label">{label}</span>
      <div className="adw-color">
        <input type="color" value={valid ? value : "#ffffff"} onChange={event => onChange(event.target.value)} aria-label={`${label} color`} />
        <input className="adw-input" value={value || ""} placeholder={optional ? "Theme" : "#000000"} maxLength={7} onChange={event => onChange(event.target.value.trim())} aria-label={`${label} hex value`} />
        {optional && value && <button type="button" className="adw-btn adw-btn--plain adw-btn--small" onClick={() => onChange("")}>Default</button>}
      </div>
    </div>
  );
}

function RangeField({ label, value, min, max, step = 1, suffix = "", onChange }) {
  return (
    <label className="adw-field">
      <span className="adw-label">{label}: {value}{suffix}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={event => onChange(Number(event.target.value))} />
    </label>
  );
}

function AlignField({ value, onChange }) {
  return (
    <label className="adw-field"><span className="adw-label">Alignment</span>
      <select className="adw-select" value={value} onChange={event => onChange(event.target.value)}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select>
    </label>
  );
}

function Toggle({ label, checked, onChange }) {
  return <label className="adw-check"><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />{label}</label>;
}

function BlockFields({ block, onChange }) {
  switch (block.type) {
    case "logo": return (<>
      <TextField label="Logo image URL" value={block.logoUrl} max={1000} placeholder="https://…" help="Paste an https image link, for example from Shopify admin › Content › Files. Leave empty to show your store name." onChange={logoUrl => onChange({ logoUrl })} />
      <div className="adw-inline-fields"><RangeField label="Width" value={block.width} min={40} max={400} suffix="px" onChange={width => onChange({ width })} /><AlignField value={block.align} onChange={align => onChange({ align })} /></div>
      <ColorField label="Background" optional value={block.background} onChange={background => onChange({ background })} />
    </>);
    case "navigation": return (<>
      {block.links.map((link, index) => (
        <div className="adw-inline-fields" key={index} style={{ alignItems: "end" }}>
          <TextField label={`Link ${index + 1} text`} value={link.label} max={40} onChange={label => onChange({ links: block.links.map((entry, at) => at === index ? { ...entry, label } : entry) })} />
          <TextField label="Link" value={link.url} max={500} placeholder="/collections/all" onChange={url => onChange({ links: block.links.map((entry, at) => at === index ? { ...entry, url } : entry) })} />
          <button type="button" className="adw-btn adw-btn--small adw-btn--plain" onClick={() => onChange({ links: block.links.filter((_, at) => at !== index) })}>Remove</button>
        </div>
      ))}
      {block.links.length < 6 && <button type="button" className="adw-btn adw-btn--small" style={{ marginTop: 10 }} onClick={() => onChange({ links: [...block.links, { label: "New link", url: "/collections/all" }] })}><AdwIcon name="plus" />Add link</button>}
    </>);
    case "heading": return (<>
      <TextField label="Heading" value={block.text} max={200} onChange={text => onChange({ text })} />
      <div className="adw-inline-fields"><RangeField label="Size" value={block.size} min={16} max={48} suffix="px" onChange={size => onChange({ size })} /><AlignField value={block.align} onChange={align => onChange({ align })} /></div>
      <ColorField label="Color" optional value={block.color} onChange={color => onChange({ color })} />
    </>);
    case "text": return (<>
      <TextField label="Text" multiline value={block.text} max={2000} onChange={text => onChange({ text })} />
      <div className="adw-inline-fields"><RangeField label="Size" value={block.size} min={11} max={24} suffix="px" onChange={size => onChange({ size })} /><AlignField value={block.align} onChange={align => onChange({ align })} /></div>
      <ColorField label="Color" optional value={block.color} onChange={color => onChange({ color })} />
    </>);
    case "products": return (<>
      <div className="adw-inline-fields">
        <label className="adw-field"><span className="adw-label">Layout</span><select className="adw-select" value={block.layout} onChange={event => onChange({ layout: event.target.value })}><option value="list">List</option><option value="grid">Two-column grid</option></select></label>
        <RangeField label="Show up to" value={block.maxItems} min={1} max={12} suffix=" items" onChange={maxItems => onChange({ maxItems })} />
      </div>
      <div className="adw-stack" style={{ gap: 6, marginTop: 12 }}>
        <Toggle label="Show price" checked={block.showPrice} onChange={showPrice => onChange({ showPrice })} />
        <Toggle label="Show variant (size, color)" checked={block.showVariant} onChange={showVariant => onChange({ showVariant })} />
        <Toggle label="Show a link under each item" checked={block.showButton} onChange={showButton => onChange({ showButton })} />
      </div>
      {block.showButton && <TextField label="Item link text" value={block.buttonLabel} max={40} onChange={buttonLabel => onChange({ buttonLabel })} />}
    </>);
    case "button": return (<>
      <TextField label="Button text" value={block.label} max={60} onChange={label => onChange({ label })} />
      <TextField label="Button link" value={block.url} max={500} help="{{wishlist_url}}, {{product_url}}, {{shop_url}}, a store path like /collections/sale, or a full https link." onChange={url => onChange({ url })} />
      <AlignField value={block.align} onChange={align => onChange({ align })} />
      <div className="adw-inline-fields"><ColorField label="Button color" optional value={block.background} onChange={background => onChange({ background })} /><ColorField label="Text color" optional value={block.textColor} onChange={textColor => onChange({ textColor })} /></div>
    </>);
    case "image": return (<>
      <TextField label="Image URL" value={block.imageUrl} max={1000} placeholder="https://…" help="Paste an https image link, for example from Shopify admin › Content › Files." onChange={imageUrl => onChange({ imageUrl })} />
      <TextField label="Description (alt text)" value={block.alt} max={200} onChange={alt => onChange({ alt })} />
      <TextField label="Link (optional)" value={block.link} max={500} onChange={link => onChange({ link })} />
      <RangeField label="Width" value={block.width} min={10} max={100} suffix="%" onChange={width => onChange({ width })} />
    </>);
    case "discount": return (<>
      <TextField label="Title" value={block.title} max={120} onChange={title => onChange({ title })} />
      <TextField label="Discount code" value={block.code} max={60} help="Create the code in Shopify admin › Discounts first. The same code is shown to every customer." onChange={code => onChange({ code })} />
      <TextField label="Details" value={block.text} max={400} onChange={text => onChange({ text })} />
      <ColorField label="Background" value={block.background} onChange={background => onChange({ background })} />
    </>);
    case "divider": return <ColorField label="Line color" value={block.color} onChange={color => onChange({ color })} />;
    case "spacer": return <RangeField label="Height" value={block.height} min={4} max={120} suffix="px" onChange={height => onChange({ height })} />;
    case "social": return (<>
      <p className="adw-help">Add the full https links of the profiles to show. Empty ones are hidden.</p>
      <div className="adw-inline-fields">{SOCIAL_NETWORKS.map(network => <TextField key={network} label={network === "x" ? "X" : network[0].toUpperCase() + network.slice(1)} value={block[network]} max={500} placeholder="https://…" onChange={value => onChange({ [network]: value })} />)}</div>
    </>);
    case "footer": return (<>
      <TextField label="Footer text" multiline value={block.text} max={1000} onChange={text => onChange({ text })} />
      <TextField label="Store address" value={block.address} max={300} help="Many countries require a postal address in marketing emails." onChange={address => onChange({ address })} />
      <TextField label="Unsubscribe link text" value={block.unsubscribeLabel} max={60} onChange={unsubscribeLabel => onChange({ unsubscribeLabel })} />
    </>);
    default: return null;
  }
}

Editor.propTypes = { data: PropTypes.object.isRequired };
Section.propTypes = { title: PropTypes.string.isRequired, open: PropTypes.bool, children: PropTypes.node };
TextField.propTypes = { label: PropTypes.string.isRequired, value: PropTypes.string, onChange: PropTypes.func.isRequired, max: PropTypes.number, help: PropTypes.string, multiline: PropTypes.bool, placeholder: PropTypes.string };
ColorField.propTypes = { label: PropTypes.string.isRequired, value: PropTypes.string, onChange: PropTypes.func.isRequired, optional: PropTypes.bool };
RangeField.propTypes = { label: PropTypes.string.isRequired, value: PropTypes.number.isRequired, min: PropTypes.number.isRequired, max: PropTypes.number.isRequired, step: PropTypes.number, suffix: PropTypes.string, onChange: PropTypes.func.isRequired };
AlignField.propTypes = { value: PropTypes.string, onChange: PropTypes.func.isRequired };
Toggle.propTypes = { label: PropTypes.string.isRequired, checked: PropTypes.bool, onChange: PropTypes.func.isRequired };
BlockFields.propTypes = { block: PropTypes.object.isRequired, onChange: PropTypes.func.isRequired };

export const headers = boundary.headers;
