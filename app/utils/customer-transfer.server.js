import { GET_CUSTOMERS_BY_IDS } from "../graphQl/query.js";
import { customerStats, rawCustomerId } from "./customer-insights.server.js";
import { attachCustomerItems } from "./wishlist-customers.server.js";
import { validEmail } from "./email.server.js";
import { marketingLabel } from "./customer-format.js";

// One file for both directions: export writes it, import reads its "Saved item" rows.
export const EXPORT_COLUMNS = ["Row type", "Customer ID", "First name", "Last name", "Email", "Email marketing", "Saved now", "Ever saved",
  "Bought through wishlist (items)", "Bought through wishlist (value)", "Product ID", "Variant ID", "Product", "Variant", "Date", "Price", "Currency", "Order ID"];
export const MAX_EXPORT_CUSTOMERS = 5000;
export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_BYTES = 2_000_000;

export { marketingLabel };
const isoDate = value => { const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toISOString() : ""; };
const moneyText = list => list.map(row => `${row.amount} ${row.currency}`).join("; ");

export async function buildCustomerExport({ db, admin, shop }) {
  const stats = await customerStats(db, shop);
  const ids = [...stats.keys()].sort((a, b) => stats.get(b).savedNow - stats.get(a).savedNow || a.localeCompare(b));
  if (ids.length > MAX_EXPORT_CUSTOMERS) throw new Response(`Exports are limited to ${MAX_EXPORT_CUSTOMERS} customers.`, { status: 400 });
  const rows = [EXPORT_COLUMNS];
  for (let start = 0; start < ids.length; start += 100) {
    const batch = ids.slice(start, start + 100);
    const response = await admin.graphql(GET_CUSTOMERS_BY_IDS, { variables: { ids: batch.map(id => `gid://shopify/Customer/${id}`) } });
    const json = await response.json();
    if (json.errors?.length || !Array.isArray(json.data?.nodes)) throw new Response("Customer details could not be loaded from Shopify. Try again.", { status: 502 });
    const nodes = new Map(json.data.nodes.filter(node => node?.id).map(node => [rawCustomerId(node.id), node]));
    const customers = batch.filter(id => nodes.has(id)).map(id => {
      const node = nodes.get(id), row = stats.get(id);
      return { id, firstName: node.firstName || "", lastName: node.lastName || "", email: node.defaultEmailAddress?.emailAddress || "",
        marketing: node.defaultEmailAddress?.marketingState || (node.defaultEmailAddress?.emailAddress ? "UNKNOWN" : "NO_EMAIL"), stats: row, items: [], purchases: [] };
    });
    if (!customers.length) continue;
    await attachCustomerItems({ db, admin, shop, customers });
    for (const customer of customers) {
      const base = [customer.id, customer.firstName, customer.lastName, customer.email, marketingLabel(customer.marketing),
        customer.stats.savedNow, customer.stats.everSaved, customer.stats.boughtItems, moneyText(customer.stats.bought)];
      rows.push(["Customer", ...base, "", "", "", "", "", "", "", ""]);
      for (const item of customer.items) rows.push(["Saved item", ...base, item.productId, item.variantId, item.productTitle, item.variantTitle, isoDate(item.savedAt), item.currentPrice ?? "", "", ""]);
      for (const item of customer.purchases) rows.push(["Purchase", ...base, item.productId, item.variantId, item.productTitle, item.variantTitle, isoDate(item.purchasedAt), item.paid ?? "", item.currency || "", item.orderId || ""]);
    }
  }
  return rows;
}

// RFC 4180 CSV with optional BOM. Values exported with a formula-guard apostrophe are restored.
export function parseCsv(text) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += char;
    if (rows.length > MAX_IMPORT_ROWS + 1) throw new Response(`Import files are limited to ${MAX_IMPORT_ROWS} rows.`, { status: 400 });
  }
  if (quoted) throw new Response("The file has an unclosed quote. Save it again as CSV and retry.", { status: 400 });
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter(cells => cells.some(cell => cell.trim() !== "")).map(cells => cells.map(cell => cell.replace(/^'(?=\s*[=+\-@])/, "").trim()));
}

const header = name => name.toLowerCase().replace(/[^a-z]/g, "");
export function importRows(rows) {
  if (!rows.length) throw new Response("The file is empty.", { status: 400 });
  const columns = rows[0].map(header);
  const index = names => columns.findIndex(column => names.includes(column));
  const at = { type: index(["rowtype", "type"]), customer: index(["customerid", "customer"]), email: index(["email", "emailaddress", "customeremail"]),
    variant: index(["variantid", "variant"]), product: index(["productid"]), date: index(["date", "savedat", "saveddate"]) };
  if (at.variant < 0 || (at.customer < 0 && at.email < 0)) throw new Response("The file needs a Variant ID column and a Customer ID or Email column.", { status: 400 });
  const parsed = [], skipped = [];
  let ignored = 0;
  rows.slice(1).forEach((cells, offset) => {
    const line = offset + 2;
    const type = at.type >= 0 ? (cells[at.type] || "").toLowerCase() : "saved item";
    if (type && type !== "saved item") { ignored++; return; }
    const variantId = String(cells[at.variant] || "").replace(/^gid:\/\/shopify\/ProductVariant\//, "");
    const customerId = at.customer >= 0 ? rawCustomerId(cells[at.customer] || "") : "";
    const email = at.email >= 0 ? String(cells[at.email] || "").trim().toLowerCase() : "";
    const productId = at.product >= 0 ? String(cells[at.product] || "").replace(/^gid:\/\/shopify\/Product\//, "") : "";
    const date = at.date >= 0 && cells[at.date] ? new Date(cells[at.date]) : null;
    if (!/^\d+$/.test(variantId)) { skipped.push({ line, reason: "Missing or invalid Variant ID" }); return; }
    if (!/^\d+$/.test(customerId) && !validEmail(email)) { skipped.push({ line, reason: "Missing customer ID or valid email" }); return; }
    parsed.push({ line, variantId, productId: /^\d+$/.test(productId) ? productId : "", customerId: /^\d+$/.test(customerId) ? customerId : "", email, savedAt: date && Number.isFinite(date.getTime()) ? date : null });
  });
  return { parsed, skipped, ignored };
}

const CUSTOMERS_BY_EMAIL = `#graphql
  query WishlistImportCustomers($query: String!) {
    customers(first: 100, query: $query) { nodes { id defaultEmailAddress { emailAddress } } }
  }`;
const IMPORT_VARIANTS = `#graphql
  query WishlistImportVariants($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant {
        id title price inventoryQuantity inventoryPolicy inventoryItem { tracked }
        image { url } selectedOptions { name value }
        product { id title handle tags featuredImage { url } }
      }
    }
  }`;

async function resolveCustomers(admin, rows) {
  const byId = new Map();
  const ids = [...new Set(rows.map(row => row.customerId).filter(Boolean))];
  for (let start = 0; start < ids.length; start += 100) {
    const response = await admin.graphql(GET_CUSTOMERS_BY_IDS, { variables: { ids: ids.slice(start, start + 100).map(id => `gid://shopify/Customer/${id}`) } });
    const json = await response.json();
    if (json.errors?.length) throw new Response("Customers could not be checked with Shopify. Try again.", { status: 502 });
    for (const node of json.data?.nodes || []) if (node?.id) byId.set(rawCustomerId(node.id), rawCustomerId(node.id));
  }
  const byEmail = await customerIdsByEmail(admin, rows.filter(row => !row.customerId).map(row => row.email));
  return row => row.customerId ? byId.get(row.customerId) : byEmail.get(row.email);
}

// Map(lowercase email -> customer ID) for customers of this store. Unknown emails are absent.
export async function customerIdsByEmail(admin, list) {
  const byEmail = new Map();
  const emails = [...new Set(list.map(email => String(email || "").trim().toLowerCase()).filter(Boolean))];
  for (let start = 0; start < emails.length; start += 25) {
    const batch = emails.slice(start, start + 25);
    const response = await admin.graphql(CUSTOMERS_BY_EMAIL, { variables: { query: batch.map(email => `email:${JSON.stringify(email)}`).join(" OR ") } });
    const json = await response.json();
    if (json.errors?.length) throw new Response("Customers could not be checked with Shopify. Try again.", { status: 502 });
    for (const node of json.data?.customers?.nodes || []) {
      const email = node.defaultEmailAddress?.emailAddress?.toLowerCase();
      if (email && batch.includes(email) && !byEmail.has(email)) byEmail.set(email, rawCustomerId(node.id));
    }
  }
  return byEmail;
}

async function resolveVariants(admin, rows) {
  const ids = [...new Set(rows.map(row => row.variantId))];
  const variants = new Map();
  for (let start = 0; start < ids.length; start += 100) {
    const response = await admin.graphql(IMPORT_VARIANTS, { variables: { ids: ids.slice(start, start + 100).map(id => `gid://shopify/ProductVariant/${id}`) } });
    const json = await response.json();
    if (json.errors?.length) throw new Response("Products could not be checked with Shopify. Try again.", { status: 502 });
    for (const node of json.data?.nodes || []) {
      if (!node?.id || !node.product) continue;
      const price = Number(node.price);
      variants.set(node.id.split("/").pop(), {
        productId: node.product.id.split("/").pop(), lastPrice: Number.isFinite(price) ? price : null, lastInventoryCount: node.inventoryQuantity ?? null,
        variantItem: { product_title: node.product.title, product_handle: node.product.handle, product_image: node.image?.url || node.product.featuredImage?.url || "",
          variant_title: node.title, title: node.title, tags: node.product.tags || [], options: node.selectedOptions || [], price: Math.round((Number.isFinite(price) ? price : 0) * 100),
          available: !node.inventoryItem?.tracked || node.inventoryPolicy === "CONTINUE" || node.inventoryQuantity > 0 },
      });
    }
  }
  return variants;
}

// Recreates saved items for existing Shopify customers of this store. Imported items
// are marked "imported": they do not count toward plan usage and never trigger reminders.
export async function importCustomerWishlists({ db, admin, shop, text, now = new Date() }) {
  if (new TextEncoder().encode(String(text || "")).byteLength > MAX_IMPORT_BYTES) throw new Response("Choose a CSV file smaller than 2 MB.", { status: 400 });
  const { parsed, skipped, ignored } = importRows(parseCsv(text));
  const customerFor = await resolveCustomers(admin, parsed);
  const variants = await resolveVariants(admin, parsed);
  const grouped = new Map();
  for (const row of parsed) {
    const customerId = customerFor(row);
    if (!customerId) { skipped.push({ line: row.line, reason: "Customer not found in this store" }); continue; }
    const variant = variants.get(row.variantId);
    if (!variant || (row.productId && row.productId !== variant.productId)) { skipped.push({ line: row.line, reason: "Product variant not found in this store" }); continue; }
    const items = grouped.get(customerId) || new Map();
    if (items.has(row.variantId)) { skipped.push({ line: row.line, reason: "Duplicate of an earlier row" }); continue; }
    items.set(row.variantId, { ...variant, variantId: row.variantId, createdAt: row.savedAt && row.savedAt <= now ? row.savedAt : now });
    grouped.set(customerId, items);
  }
  let imported = 0, alreadySaved = 0;
  for (const [customerId, items] of grouped) {
    const existing = await db.wishlist.findFirst({ where: { shop, customerId: { in: [customerId, `gid://shopify/Customer/${customerId}`] } }, select: { id: true } });
    const wishlist = existing || await db.wishlist.create({ data: { shop, customerId }, select: { id: true } });
    const result = await db.wishlistItem.createMany({ data: [...items.values()].map(item => ({ wishlistId: wishlist.id, productId: item.productId, variantId: item.variantId,
      variantItem: item.variantItem, status: "imported", lastPrice: item.lastPrice, lastInventoryCount: item.lastInventoryCount, createdAt: item.createdAt })), skipDuplicates: true });
    imported += result.count;
    alreadySaved += items.size - result.count;
  }
  return { imported, alreadySaved, customers: grouped.size, ignored, skipped: skipped.sort((a, b) => a.line - b.line) };
}
