// Shared by the admin editor (live preview) and the sender, so the preview and the
// delivered email are produced by the same code. Everything a merchant enters is
// validated here and escaped when rendered; nothing is inserted into HTML raw.

export const EMAIL_KINDS = ["first_reminder", "second_reminder", "back_in_stock", "price_drop", "low_stock"];
// Reminders are timed from the save; alerts are triggered by a product change.
export const REMINDER_KINDS = ["first_reminder", "second_reminder"];
export const ALERT_KINDS = ["back_in_stock", "price_drop", "low_stock"];

export const KIND_INFO = {
  first_reminder: {
    label: "First reminder",
    summary: "Sent a short time after a customer saves an item.",
    trigger: "after an item is saved",
    defaultDelayMinutes: 60,
  },
  second_reminder: {
    label: "Second reminder",
    summary: "A follow-up a few days later for items still in the wishlist.",
    trigger: "after an item is saved",
    defaultDelayMinutes: 3 * 24 * 60,
  },
  back_in_stock: {
    label: "Back in stock",
    summary: "Sent when an out-of-stock wishlist item can be bought again.",
    trigger: "after the item is back in stock",
    defaultDelayMinutes: 0,
  },
  price_drop: {
    label: "Price drop",
    summary: "Sent when a saved item's price falls by at least the percentage set in Settings.",
    trigger: "after the price drops",
    defaultDelayMinutes: 0,
  },
  low_stock: {
    label: "Low stock",
    summary: "Sent when a saved item is running low, at the stock level set in Settings.",
    trigger: "after stock runs low",
    defaultDelayMinutes: 0,
  },
};

export const FONT_OPTIONS = {
  helvetica: { label: "Helvetica / Arial", css: "Helvetica, Arial, sans-serif" },
  georgia: { label: "Georgia (serif)", css: "Georgia, 'Times New Roman', serif" },
  trebuchet: { label: "Trebuchet", css: "'Trebuchet MS', Helvetica, sans-serif" },
  verdana: { label: "Verdana", css: "Verdana, Geneva, sans-serif" },
  system: { label: "System UI", css: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" },
  courier: { label: "Courier (monospace)", css: "'Courier New', Courier, monospace" },
};

export const BLOCK_TYPES = {
  logo: { label: "Logo", removable: false },
  navigation: { label: "Header links", removable: false },
  heading: { label: "Heading", removable: true },
  text: { label: "Text", removable: true },
  products: { label: "Products", removable: false },
  button: { label: "Button", removable: true },
  image: { label: "Image", removable: true },
  discount: { label: "Discount code", removable: true },
  divider: { label: "Divider", removable: true },
  spacer: { label: "Spacer", removable: true },
  social: { label: "Social links", removable: false },
  footer: { label: "Footer", removable: false },
};
export const ADDABLE_BLOCKS = ["heading", "text", "button", "image", "discount", "divider", "spacer"];
export const SOCIAL_NETWORKS = ["facebook", "instagram", "tiktok", "x", "pinterest", "youtube"];
const SOCIAL_LABELS = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", x: "X", pinterest: "Pinterest", youtube: "YouTube" };

export const PLACEHOLDERS = [
  ["{{customer_first_name}}", "Customer's first name (\"there\" when unknown)"],
  ["{{customer_name}}", "Customer's full name"],
  ["{{shop_name}}", "Your store name"],
  ["{{item_count}}", "Number of items in the email"],
  ["{{product_title}}", "First product's title"],
  ["{{wishlist_url}}", "Link to the customer's wishlist page"],
  ["{{shop_url}}", "Link to your storefront"],
  ["{{product_url}}", "Link to the first product"],
  ["{{product_price}}", "First product's current price"],
  ["{{product_old_price}}", "First product's earlier price (price drop emails)"],
];

const MAX_BLOCKS = 30;
const HEX = /^#[0-9a-f]{6}$/i;
const ALIGN = ["left", "center", "right"];

const clean = (value, max, fallback = "") => {
  const text = typeof value === "string" ? value : value == null ? fallback : String(value);
  // Strip control characters except newlines/tabs; merchants type plain text.
  return [...text].filter(char => { const code = char.codePointAt(0); return code >= 32 || code === 9 || code === 10; }).join("").slice(0, max);
};
const color = (value, fallback) => HEX.test(String(value || "")) ? String(value).toLowerCase() : fallback;
const optionalColor = value => HEX.test(String(value || "")) ? String(value).toLowerCase() : "";
const integer = (value, min, max, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : fallback;
};
const bool = (value, fallback) => typeof value === "boolean" ? value : value === "true" ? true : value === "false" ? false : fallback;
const pick = (value, options, fallback) => options.includes(value) ? value : fallback;
// Links may be placeholders, absolute http(s) URLs, mailto: or store-relative paths.
export function cleanLink(value) {
  const text = clean(value, 500).trim();
  if (!text) return "";
  if (/^\{\{(wishlist_url|shop_url|product_url)\}\}$/.test(text)) return text;
  if (/^https?:\/\/[^\s"'<>]+$/i.test(text)) return text;
  if (/^mailto:[^\s"'<>]+$/i.test(text)) return text;
  if (/^\/[^\s"'<>]*$/.test(text) && !text.startsWith("//")) return text;
  return "";
}
const imageUrl = value => {
  const text = clean(value, 1000).trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(text) ? text : "";
};

let sequence = 0;
export const blockId = type => `${type}-${Date.now().toString(36)}-${(sequence++).toString(36)}`;

export function newBlock(type) {
  const id = blockId(type);
  switch (type) {
    case "heading": return { id, type, visible: true, text: "A new heading", size: 24, align: "center", color: "" };
    case "text": return { id, type, visible: true, text: "Write your message here.", size: 15, align: "center", color: "" };
    case "button": return { id, type, visible: true, label: "Shop now", url: "{{shop_url}}", align: "center", background: "", textColor: "" };
    case "image": return { id, type, visible: true, imageUrl: "", alt: "", link: "", width: 100 };
    case "discount": return { id, type, visible: true, title: "A little something for you", code: "WISHLIST10", text: "Use this code at checkout.", background: "#f4f4f5" };
    case "divider": return { id, type, visible: true, color: "#e5e7eb" };
    case "spacer": return { id, type, visible: true, height: 24 };
    default: return null;
  }
}

const COMMON_BLOCKS = () => [
  { id: "logo", type: "logo", visible: true, logoUrl: "", width: 160, align: "center", background: "" },
  { id: "navigation", type: "navigation", visible: false, links: [
    { label: "New arrivals", url: "/collections/all" }, { label: "Best sellers", url: "/collections/all" }, { label: "Sale", url: "/collections/all" },
  ] },
];
const TAIL_BLOCKS = () => [
  { id: "social", type: "social", visible: false, facebook: "", instagram: "", tiktok: "", x: "", pinterest: "", youtube: "" },
  { id: "footer", type: "footer", visible: true, text: "You're receiving this email because you saved items at {{shop_name}} and agreed to receive marketing emails.", address: "", unsubscribeLabel: "Unsubscribe" },
];

const DEFAULT_COPY = {
  first_reminder: {
    subject: "You left something you love",
    preheader: "The items you saved at {{shop_name}} are waiting for you.",
    heading: "Still thinking it over?",
    text: "Hi {{customer_first_name}}, the pieces you saved at {{shop_name}} are still here. Take another look before they're gone.",
    button: "View my wishlist",
    productButton: "View item",
  },
  second_reminder: {
    subject: "Your wishlist is waiting",
    preheader: "Your favorites won't be around forever.",
    heading: "Your favorites are still here",
    text: "Hi {{customer_first_name}}, you have {{item_count}} saved item(s) waiting at {{shop_name}}. Popular pieces sell out fast.",
    button: "Shop my wishlist",
    productButton: "Shop now",
  },
  price_drop: {
    subject: "Price drop: {{product_title}} now costs less",
    preheader: "Something on your wishlist just got cheaper.",
    heading: "A price just dropped",
    text: "Hi {{customer_first_name}}, an item on your wishlist at {{shop_name}} now costs less than when you saved it.",
    button: "Shop the new price",
    productButton: "Buy now",
  },
  low_stock: {
    subject: "Running low: {{product_title}}",
    preheader: "An item on your wishlist is almost gone.",
    heading: "Almost gone",
    text: "Hi {{customer_first_name}}, an item on your wishlist at {{shop_name}} is running low. Get it before it sells out.",
    button: "Get it now",
    productButton: "Buy now",
  },
  back_in_stock: {
    subject: "Good news: {{product_title}} is back in stock",
    preheader: "Something on your wishlist is available again.",
    heading: "It's back!",
    text: "Hi {{customer_first_name}}, an item on your wishlist is available again. Grab it before it sells out.",
    button: "Shop now",
    productButton: "Buy now",
  },
};

export function defaultDesign(kind) {
  const copy = DEFAULT_COPY[kind] || DEFAULT_COPY.first_reminder;
  return {
    subject: copy.subject,
    preheader: copy.preheader,
    style: {
      pageBackground: "#f4f4f5", contentBackground: "#ffffff", textColor: "#1f2937", mutedColor: "#6b7280",
      headingColor: "#111827", accentColor: "#111827", buttonTextColor: "#ffffff", linkColor: "#111827",
      font: "helvetica", radius: 8, contentWidth: 600,
    },
    blocks: [
      ...COMMON_BLOCKS(),
      { id: "heading", type: "heading", visible: true, text: copy.heading, size: 28, align: "center", color: "" },
      { id: "text", type: "text", visible: true, text: copy.text, size: 16, align: "center", color: "" },
      { id: "products", type: "products", visible: true, layout: "list", showPrice: true, showVariant: true, showButton: true, buttonLabel: copy.productButton, maxItems: 6 },
      { id: "button", type: "button", visible: true, label: copy.button, url: ALERT_KINDS.includes(kind) ? "{{product_url}}" : "{{wishlist_url}}", align: "center", background: "", textColor: "" },
      ...TAIL_BLOCKS(),
    ],
  };
}

function normalizeBlock(input) {
  if (!input || typeof input !== "object" || !Object.hasOwn(BLOCK_TYPES, input.type)) return null;
  const id = /^[a-z0-9-]{1,60}$/i.test(String(input.id || "")) ? String(input.id) : blockId(input.type);
  const visible = bool(input.visible, true);
  const base = { id, type: input.type, visible };
  switch (input.type) {
    case "logo": return { ...base, logoUrl: imageUrl(input.logoUrl), width: integer(input.width, 40, 400, 160), align: pick(input.align, ALIGN, "center"), background: optionalColor(input.background) };
    case "navigation": return { ...base, links: (Array.isArray(input.links) ? input.links : []).slice(0, 6).map(link => ({ label: clean(link?.label, 40).trim(), url: cleanLink(link?.url) })) };
    case "heading": return { ...base, text: clean(input.text, 200), size: integer(input.size, 16, 48, 28), align: pick(input.align, ALIGN, "center"), color: optionalColor(input.color) };
    case "text": return { ...base, text: clean(input.text, 2000), size: integer(input.size, 11, 24, 16), align: pick(input.align, ALIGN, "center"), color: optionalColor(input.color) };
    case "products": return { ...base, layout: pick(input.layout, ["list", "grid"], "list"), showPrice: bool(input.showPrice, true), showVariant: bool(input.showVariant, true), showButton: bool(input.showButton, true), buttonLabel: clean(input.buttonLabel, 40) || "View item", maxItems: integer(input.maxItems, 1, 12, 6) };
    case "button": return { ...base, label: clean(input.label, 60) || "Shop now", url: cleanLink(input.url) || "{{shop_url}}", align: pick(input.align, ALIGN, "center"), background: optionalColor(input.background), textColor: optionalColor(input.textColor) };
    case "image": return { ...base, imageUrl: imageUrl(input.imageUrl), alt: clean(input.alt, 200), link: cleanLink(input.link), width: integer(input.width, 10, 100, 100) };
    case "discount": return { ...base, title: clean(input.title, 120), code: clean(input.code, 60).trim(), text: clean(input.text, 400), background: color(input.background, "#f4f4f5") };
    case "divider": return { ...base, color: color(input.color, "#e5e7eb") };
    case "spacer": return { ...base, height: integer(input.height, 4, 120, 24) };
    case "social": return { ...base, ...Object.fromEntries(SOCIAL_NETWORKS.map(network => [network, /^https:\/\/[^\s"'<>]+$/i.test(clean(input[network], 500).trim()) ? clean(input[network], 500).trim() : ""])) };
    case "footer": return { ...base, visible: true, text: clean(input.text, 1000), address: clean(input.address, 300), unsubscribeLabel: clean(input.unsubscribeLabel, 60) || "Unsubscribe" };
    default: return null;
  }
}

// Returns a complete, safe design. Fixed blocks that are missing are restored, and the
// footer (which carries the unsubscribe link) can never be removed or hidden.
export function normalizeDesign(input, kind = "first_reminder") {
  const fallback = defaultDesign(kind);
  const source = input && typeof input === "object" ? input : {};
  const style = source.style && typeof source.style === "object" ? source.style : {};
  const blocks = [];
  const seen = new Set();
  for (const raw of Array.isArray(source.blocks) ? source.blocks.slice(0, MAX_BLOCKS) : fallback.blocks) {
    const block = normalizeBlock(raw);
    if (!block) continue;
    if (!BLOCK_TYPES[block.type].removable && seen.has(block.type)) continue;
    if (seen.has(`id:${block.id}`)) block.id = blockId(block.type);
    seen.add(block.type); seen.add(`id:${block.id}`);
    blocks.push(block);
  }
  for (const required of fallback.blocks.filter(block => !BLOCK_TYPES[block.type].removable)) {
    if (!seen.has(required.type)) {
      if (required.type === "footer" || required.type === "social") blocks.push({ ...required });
      else blocks.splice(required.type === "logo" ? 0 : required.type === "navigation" ? 1 : Math.max(0, blocks.length - 2), 0, { ...required });
    }
  }
  // Keep the footer last so the unsubscribe link always closes the email.
  const footerIndex = blocks.findIndex(block => block.type === "footer");
  if (footerIndex !== blocks.length - 1) blocks.push(...blocks.splice(footerIndex, 1));
  return {
    subject: clean(source.subject, 200).trim() || fallback.subject,
    preheader: clean(source.preheader, 250),
    style: {
      pageBackground: color(style.pageBackground, fallback.style.pageBackground),
      contentBackground: color(style.contentBackground, fallback.style.contentBackground),
      textColor: color(style.textColor, fallback.style.textColor),
      mutedColor: color(style.mutedColor, fallback.style.mutedColor),
      headingColor: color(style.headingColor, fallback.style.headingColor),
      accentColor: color(style.accentColor, fallback.style.accentColor),
      buttonTextColor: color(style.buttonTextColor, fallback.style.buttonTextColor),
      linkColor: color(style.linkColor, fallback.style.linkColor),
      font: Object.hasOwn(FONT_OPTIONS, style.font) ? style.font : fallback.style.font,
      radius: integer(style.radius, 0, 24, fallback.style.radius),
      contentWidth: integer(style.contentWidth, 480, 720, fallback.style.contentWidth),
    },
    blocks,
  };
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function fillText(template, values) {
  return String(template || "").replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, key) => Object.hasOwn(values, key) ? String(values[key] ?? "") : match);
}
function resolveUrl(link, values) {
  const url = cleanLink(link);
  if (!url) return "";
  if (url === "{{wishlist_url}}") return values.wishlist_url;
  if (url === "{{shop_url}}") return values.shop_url;
  if (url === "{{product_url}}") return values.product_url || values.shop_url;
  if (url.startsWith("/")) return `${values.shop_url.replace(/\/$/, "")}${url}`;
  return url;
}
const textHtml = (template, values) => escapeHtml(fillText(template, values)).replace(/\n/g, "<br>");

function button({ label, href, background, textColor, radius, align, font }) {
  if (!href) return "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="${align}" style="margin:0 ${align === "center" ? "auto" : "0"};"><tr><td style="border-radius:${radius}px;background:${background};"><a href="${escapeHtml(href)}" style="display:inline-block;padding:13px 26px;font-family:${font};font-size:15px;font-weight:600;line-height:1.2;color:${textColor};text-decoration:none;border-radius:${radius}px;">${escapeHtml(label)}</a></td></tr></table>`;
}

function productCell(item, block, style, font, values) {
  const image = item.imageUrl ? `<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title)}" width="${block.layout === "grid" ? 240 : 110}" style="display:block;width:100%;max-width:${block.layout === "grid" ? 240 : 110}px;height:auto;border-radius:${Math.min(style.radius, 12)}px;border:0;">` : `<div style="width:${block.layout === "grid" ? 240 : 110}px;max-width:100%;height:${block.layout === "grid" ? 240 : 110}px;background:#f3f4f6;border-radius:${Math.min(style.radius, 12)}px;"></div>`;
  const variant = block.showVariant && item.variantTitle && item.variantTitle !== "Default Title" ? `<div style="margin-top:4px;font-family:${font};font-size:13px;color:${style.mutedColor};">${escapeHtml(item.variantTitle)}</div>` : "";
  const was = item.oldPrice ? `<span style="margin-right:8px;font-weight:400;color:${style.mutedColor};text-decoration:line-through;">${escapeHtml(item.oldPrice)}</span>` : "";
  const price = block.showPrice && item.price ? `<div style="margin-top:6px;font-family:${font};font-size:15px;font-weight:600;color:${style.textColor};">${was}${escapeHtml(item.price)}</div>` : "";
  const note = item.note ? `<div style="margin-top:6px;font-family:${font};font-size:13px;font-weight:600;color:#b42318;">${escapeHtml(item.note)}</div>` : "";
  const cta = block.showButton && item.url ? `<div style="margin-top:12px;"><a href="${escapeHtml(item.url)}" style="font-family:${font};font-size:14px;font-weight:600;color:${style.linkColor};text-decoration:underline;">${escapeHtml(fillText(block.buttonLabel, values))}</a></div>` : "";
  const title = `<div style="font-family:${font};font-size:16px;font-weight:600;line-height:1.35;color:${style.headingColor};">${item.url ? `<a href="${escapeHtml(item.url)}" style="color:${style.headingColor};text-decoration:none;">${escapeHtml(item.title)}</a>` : escapeHtml(item.title)}</div>`;
  if (block.layout === "grid") return `<td valign="top" width="50%" style="padding:8px;"><a href="${escapeHtml(item.url || values.shop_url)}" style="text-decoration:none;">${image}</a><div style="padding-top:10px;">${title}${variant}${price}${note}${cta}</div></td>`;
  return `<tr><td style="padding:10px 0;border-bottom:1px solid #eef0f2;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="110" valign="top" style="padding-right:16px;">${item.url ? `<a href="${escapeHtml(item.url)}">${image}</a>` : image}</td><td valign="middle">${title}${variant}${price}${note}${cta}</td></tr></table></td></tr>`;
}

function renderBlock(block, context) {
  const { style, values, items, shopName, unsubscribeUrl } = context;
  const font = FONT_OPTIONS[style.font].css;
  const pad = "padding:12px 32px;";
  if (!block.visible) return "";
  switch (block.type) {
    case "logo": {
      const inner = block.logoUrl
        ? `<img src="${escapeHtml(block.logoUrl)}" alt="${escapeHtml(shopName)}" width="${block.width}" style="display:inline-block;width:${block.width}px;max-width:100%;height:auto;border:0;">`
        : `<span style="font-family:${font};font-size:22px;font-weight:700;letter-spacing:.04em;color:${style.headingColor};">${escapeHtml(shopName)}</span>`;
      return `<tr><td align="${block.align}" style="padding:28px 32px 12px;${block.background ? `background:${block.background};` : ""}"><a href="${escapeHtml(values.shop_url)}" style="text-decoration:none;">${inner}</a></td></tr>`;
    }
    case "navigation": {
      const links = block.links.filter(link => link.label && link.url).map(link => `<a href="${escapeHtml(resolveUrl(link.url, values))}" style="display:inline-block;margin:0 10px;font-family:${font};font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${style.mutedColor};text-decoration:none;">${escapeHtml(link.label)}</a>`);
      return links.length ? `<tr><td align="center" style="padding:4px 32px 16px;">${links.join("")}</td></tr>` : "";
    }
    case "heading":
      return block.text ? `<tr><td align="${block.align}" style="${pad}"><h1 style="margin:0;font-family:${font};font-size:${block.size}px;line-height:1.25;font-weight:700;color:${block.color || style.headingColor};">${textHtml(block.text, values)}</h1></td></tr>` : "";
    case "text":
      return block.text ? `<tr><td align="${block.align}" style="${pad}font-family:${font};font-size:${block.size}px;line-height:1.6;color:${block.color || style.textColor};">${textHtml(block.text, values)}</td></tr>` : "";
    case "products": {
      const shown = items.slice(0, block.maxItems);
      if (!shown.length) return "";
      const more = items.length > shown.length ? `<p style="margin:12px 0 0;font-family:${font};font-size:13px;color:${style.mutedColor};">+ ${items.length - shown.length} more saved item(s)</p>` : "";
      if (block.layout === "grid") {
        const rows = [];
        for (let i = 0; i < shown.length; i += 2) rows.push(`<tr>${shown.slice(i, i + 2).map(item => productCell(item, block, style, font, values)).join("")}${shown.length - i === 1 ? '<td width="50%"></td>' : ""}</tr>`);
        return `<tr><td style="padding:8px 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows.join("")}</table>${more}</td></tr>`;
      }
      return `<tr><td style="padding:8px 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${shown.map(item => productCell(item, block, style, font, values)).join("")}</table>${more}</td></tr>`;
    }
    case "button":
      return `<tr><td align="${block.align}" style="padding:20px 32px;">${button({ label: fillText(block.label, values), href: resolveUrl(block.url, values), background: block.background || style.accentColor, textColor: block.textColor || style.buttonTextColor, radius: style.radius, align: block.align, font })}</td></tr>`;
    case "image": {
      if (!block.imageUrl) return "";
      const img = `<img src="${escapeHtml(block.imageUrl)}" alt="${escapeHtml(block.alt)}" style="display:block;width:${block.width}%;max-width:100%;height:auto;margin:0 auto;border:0;border-radius:${Math.min(style.radius, 12)}px;">`;
      const href = resolveUrl(block.link, values);
      return `<tr><td align="center" style="${pad}">${href ? `<a href="${escapeHtml(href)}">${img}</a>` : img}</td></tr>`;
    }
    case "discount":
      return block.code ? `<tr><td style="${pad}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:20px;background:${block.background};border-radius:${style.radius}px;border:1px dashed ${style.mutedColor};">${block.title ? `<div style="font-family:${font};font-size:16px;font-weight:600;color:${style.headingColor};">${textHtml(block.title, values)}</div>` : ""}<div style="margin:10px 0;font-family:'Courier New',monospace;font-size:22px;font-weight:700;letter-spacing:.12em;color:${style.headingColor};">${escapeHtml(block.code)}</div>${block.text ? `<div style="font-family:${font};font-size:13px;color:${style.mutedColor};">${textHtml(block.text, values)}</div>` : ""}</td></tr></table></td></tr>` : "";
    case "divider":
      return `<tr><td style="padding:12px 32px;"><div style="height:1px;line-height:1px;background:${block.color};">&nbsp;</div></td></tr>`;
    case "spacer":
      return `<tr><td style="height:${block.height}px;line-height:${block.height}px;font-size:1px;">&nbsp;</td></tr>`;
    case "social": {
      const links = SOCIAL_NETWORKS.filter(network => block[network]).map(network => `<a href="${escapeHtml(block[network])}" style="display:inline-block;margin:0 8px;font-family:${font};font-size:13px;font-weight:600;color:${style.linkColor};text-decoration:none;">${SOCIAL_LABELS[network]}</a>`);
      return links.length ? `<tr><td align="center" style="padding:16px 32px 4px;">${links.join("")}</td></tr>` : "";
    }
    case "footer":
      return `<tr><td align="center" style="padding:20px 32px 32px;font-family:${font};font-size:12px;line-height:1.6;color:${style.mutedColor};">${block.text ? `<p style="margin:0 0 8px;">${textHtml(block.text, values)}</p>` : ""}${block.address ? `<p style="margin:0 0 8px;">${textHtml(block.address, values)}</p>` : ""}<p style="margin:0;"><a href="${escapeHtml(unsubscribeUrl)}" style="color:${style.mutedColor};text-decoration:underline;">${escapeHtml(block.unsubscribeLabel)}</a></p></td></tr>`;
    default:
      return "";
  }
}

// items: [{ title, variantTitle, imageUrl, price (already formatted), oldPrice?, note?, url }]
export function renderMarketingEmail({ design, kind = "first_reminder", shopName = "Your store", shopUrl = "https://example.com", wishlistUrl, unsubscribeUrl = "#", customer = {}, items = [] }) {
  const safe = normalizeDesign(design, kind);
  const first = String(customer.firstName || "").trim();
  const values = {
    customer_first_name: first || "there",
    customer_name: `${first} ${String(customer.lastName || "").trim()}`.trim() || "there",
    shop_name: shopName,
    item_count: String(items.length),
    product_title: items[0]?.title || "your saved item",
    wishlist_url: wishlistUrl || `${shopUrl.replace(/\/$/, "")}/pages/wishlist`,
    shop_url: shopUrl,
    product_url: items[0]?.url || "",
    product_price: items[0]?.price || "",
    product_old_price: items[0]?.oldPrice || "",
  };
  const style = safe.style;
  const font = FONT_OPTIONS[style.font].css;
  const subject = fillText(safe.subject, values).replace(/\s+/g, " ").trim().slice(0, 250);
  const preheader = fillText(safe.preheader, values).trim();
  const body = safe.blocks.map(block => renderBlock(block, { style, values, items, shopName, unsubscribeUrl })).join("");
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:0;background:${style.pageBackground};">${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>` : ""}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${style.pageBackground};"><tr><td align="center" style="padding:24px 12px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:${style.contentWidth}px;background:${style.contentBackground};border-radius:${style.radius}px;font-family:${font};">${body}</table></td></tr></table></body></html>`;
  const textParts = [];
  for (const block of safe.blocks.filter(block => block.visible)) {
    if (block.type === "heading" || block.type === "text") textParts.push(fillText(block.text, values));
    if (block.type === "products") for (const item of items.slice(0, block.maxItems)) textParts.push(`- ${item.title}${block.showVariant && item.variantTitle && item.variantTitle !== "Default Title" ? ` (${item.variantTitle})` : ""}${block.showPrice && item.price ? ` ${item.price}${item.oldPrice ? ` (was ${item.oldPrice})` : ""}` : ""}${item.note ? ` - ${item.note}` : ""}${item.url ? `\n  ${item.url}` : ""}`);
    if (block.type === "button") textParts.push(`${fillText(block.label, values)}: ${resolveUrl(block.url, values)}`);
    if (block.type === "discount" && block.code) textParts.push(`${fillText(block.title, values)} ${block.code}`.trim());
    if (block.type === "footer") textParts.push(`${fillText(block.text, values)}\n${block.unsubscribeLabel}: ${unsubscribeUrl}`);
  }
  return { subject, preheader, html, text: textParts.filter(Boolean).join("\n\n") };
}

export const SAMPLE_ITEMS = [
  { title: "Linen Wrap Midi Dress", variantTitle: "Sage / M", imageUrl: "", price: "$89.00", url: "" },
  { title: "Satin Slip Skirt", variantTitle: "Black / S", imageUrl: "", price: "$54.00", url: "" },
];

export function delayParts(minutes) {
  const value = Number(minutes) || 0;
  if (value && value % 1440 === 0) return { amount: value / 1440, unit: "days" };
  if (value && value % 60 === 0) return { amount: value / 60, unit: "hours" };
  return { amount: value, unit: "minutes" };
}
export function delayMinutes(amount, unit) {
  const number = Math.max(0, Math.round(Number(amount) || 0));
  const minutes = unit === "days" ? number * 1440 : unit === "hours" ? number * 60 : number;
  return Math.min(minutes, 525600);
}
export function describeDelay(minutes) {
  const { amount, unit } = delayParts(minutes);
  if (!amount) return "immediately";
  return `${amount} ${amount === 1 ? unit.replace(/s$/, "") : unit}`;
}
