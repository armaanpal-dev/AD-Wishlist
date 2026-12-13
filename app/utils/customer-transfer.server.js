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
// Header names this app's export and other wishlist apps' exports use, best match first.
const COLUMN_NAMES = {
  type: ["rowtype", "type"],
  customer: ["customerid", "shopifycustomerid", "customer"],
  email: ["email", "emailaddress", "customeremail"],
  variant: ["variantid", "shopifyvariantid", "variant"],
  product: ["productid", "shopifyproductid"],
  handle: ["producthandle", "handle"],
  titles: ["wishlistedproducts", "wishlistproducts", "savedproducts", "products", "producttitles", "productnames", "producttitle", "productname", "product"],
  date: ["date", "savedat", "saveddate", "dateadded", "addedat", "createdat", "lastwishlisted", "capturedon"],
};
export const MAX_IMPORT_ITEMS = 20000;
const normalTitle = value => String(value || "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
// Product lists in one cell ("Dress; Skirt") as other wishlist apps export them.
const splitTitles = value => String(value || "").split(/[;|\n]/).map(title => title.replace(/\s+/g, " ").trim()).filter(Boolean);

// Reads saved items from this app's export (one "Saved item" row per product) or from
// another app's export (one row per customer, products listed by name). Each parsed row
// keeps its customer and the products it names, as variant ID, product ID, handle or title.
export function importRows(rows) {
  if (!rows.length) throw new Response("The file is empty.", { status: 400 });
  const columns = rows[0].map(header);
  const at = Object.fromEntries(Object.entries(COLUMN_NAMES).map(([key, names]) => [key, names.map(name => columns.indexOf(name)).find(position => position >= 0) ?? -1]));
  if (at.customer < 0 && at.email < 0) throw new Response("The file needs a Customer ID or Email column.", { status: 400 });
  if (at.variant < 0 && at.product < 0 && at.handle < 0 && at.titles < 0) throw new Response("The file needs a column with the saved products: Variant ID, Product ID, handle or product name.", { status: 400 });
  const parsed = [], skipped = [];
  let ignored = 0, empty = 0, items = 0;
  rows.slice(1).forEach((cells, offset) => {
    const line = offset + 2;
    const cell = key => at[key] >= 0 ? String(cells[at[key]] || "").trim() : "";
    const type = at.type >= 0 ? cell("type").toLowerCase() : "saved item";
    if (type && type !== "saved item") { ignored++; return; }
    const customerId = rawCustomerId(cell("customer"));
    const email = cell("email").toLowerCase();
    if (!/^\d+$/.test(customerId) && !validEmail(email)) { skipped.push({ line, reason: "Missing customer ID or valid email" }); return; }
    const variantId = cell("variant").replace(/^gid:\/\/shopify\/ProductVariant\//, "");
    const productId = cell("product").replace(/^gid:\/\/shopify\/Product\//, "");
    const handle = cell("handle").toLowerCase();
    let refs;
    if (/^\d+$/.test(variantId)) refs = [{ variantId, productId: /^\d+$/.test(productId) ? productId : "" }];
    else if (/^\d+$/.test(productId)) refs = [{ productId }];
    else if (/^[a-z0-9][a-z0-9_-]*$/.test(handle)) refs = [{ handle }];
    else refs = splitTitles(cell("titles")).map(title => ({ title }));
    // A customer row from another app whose wishlist is empty: nothing to import, not an error.
    if (!refs.length && at.titles >= 0 && at.type < 0 && !variantId && !productId && !handle) { empty++; return; }
    if (!refs.length) { skipped.push({ line, reason: "No product (variant ID, product ID, handle or product name)" }); return; }
    items += refs.length;
    if (items > MAX_IMPORT_ITEMS) throw new Response(`Imports are limited to ${MAX_IMPORT_ITEMS.toLocaleString("en-US")} saved items.`, { status: 400 });
    const date = cell("date") ? new Date(cell("date")) : null;
    parsed.push({ line, refs, customerId: /^\d+$/.test(customerId) ? customerId : "", email, savedAt: date && Number.isFinite(date.getTime()) ? date : null });
  });
  return { parsed, skipped, ignored, empty };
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

const IMPORT_PRODUCTS = `#graphql
  query WishlistImportProducts($query: String!, $after: String) {
    products(first: 100, query: $query, after: $after) { nodes { id title handle status variants(first: 1) { nodes { id } } } pageInfo { hasNextPage endCursor } }
  }`;
const IMPORT_PRODUCT_NODES = `#graphql
  query WishlistImportProductNodes($ids: [ID!]!) {
    nodes(ids: $ids) { ... on Product { id title handle status variants(first: 1) { nodes { id } } } }
  }`;
const firstVariant = product => product?.variants?.nodes?.[0]?.id?.split("/").pop() || null;

async function searchProducts(admin, query) {
  const found = [];
  let after = null;
  for (let page = 0; page < 5; page++) {
    const response = await admin.graphql(IMPORT_PRODUCTS, { variables: { query, after } });
    const json = await response.json();
    if (json.errors?.length || !json.data?.products) throw new Response("Products could not be checked with Shopify. Try again.", { status: 502 });
    found.push(...json.data.products.nodes);
    if (!json.data.products.pageInfo?.hasNextPage) break;
    after = json.data.products.pageInfo.endCursor;
  }
  return found;
}

// One product per exact name (case and spacing ignored). When several products share
// a name, the only active one wins; otherwise the name is ambiguous and is skipped.
function pickByTitle(candidates) {
  if (candidates.length <= 1) return candidates[0] || null;
  const active = candidates.filter(product => product.status === "ACTIVE");
  return active.length === 1 ? active[0] : "ambiguous";
}

// Turns product IDs, handles and names into each product's first variant, which is
// what the storefront saves when a shopper adds a product without choosing options.
async function resolveProducts(admin, refs) {
  const byId = new Map(), byHandle = new Map(), byTitle = new Map();
  const ids = [...new Set(refs.filter(ref => ref.productId && !ref.variantId).map(ref => ref.productId))];
  for (let start = 0; start < ids.length; start += 100) {
    const response = await admin.graphql(IMPORT_PRODUCT_NODES, { variables: { ids: ids.slice(start, start + 100).map(id => `gid://shopify/Product/${id}`) } });
    const json = await response.json();
    if (json.errors?.length) throw new Response("Products could not be checked with Shopify. Try again.", { status: 502 });
    for (const node of json.data?.nodes || []) if (node?.id) byId.set(node.id.split("/").pop(), node);
  }
  const handles = [...new Set(refs.filter(ref => ref.handle).map(ref => ref.handle))];
  for (let start = 0; start < handles.length; start += 25) {
    const batch = handles.slice(start, start + 25);
    for (const node of await searchProducts(admin, batch.map(handle => `handle:${JSON.stringify(handle)}`).join(" OR "))) if (batch.includes(node.handle)) byHandle.set(node.handle, node);
  }
  const titles = new Map();
  for (const ref of refs) if (ref.title) titles.set(normalTitle(ref.title), ref.title);
  const keys = [...titles.keys()];
  for (let start = 0; start < keys.length; start += 10) {
    const batch = keys.slice(start, start + 10);
    const candidates = new Map(batch.map(key => [key, []]));
    for (const node of await searchProducts(admin, batch.map(key => `title:${JSON.stringify(titles.get(key))}`).join(" OR "))) {
      const list = candidates.get(normalTitle(node.title));
      if (list && !list.some(item => item.id === node.id)) list.push(node);
    }
    for (const [key, list] of candidates) byTitle.set(key, pickByTitle(list));
  }
  return ref => {
    if (ref.variantId) return { variantId: ref.variantId, productId: ref.productId };
    const product = ref.productId ? byId.get(ref.productId) : ref.handle ? byHandle.get(ref.handle) : byTitle.get(normalTitle(ref.title));
    const name = ref.productId ? `Product ID ${ref.productId}` : ref.handle ? `Handle "${ref.handle}"` : `"${ref.title}"`;
    if (product === "ambiguous") return { error: `More than one active product is named ${name}` };
    if (!product) return { error: `${name}: no such product in this store` };
    const variantId = firstVariant(product);
    if (!variantId) return { error: `${name}: product has no variants` };
    return { variantId, productId: product.id.split("/").pop(), byProduct: true };
  };
}

async function resolveCustomers(admin, rows) {
  const byId = new Map();
  const ids = [...new Set(rows.map(row => row.customerId).filter(Boolean))];
  for (let start = 0; start < ids.length; start += 100) {
    const response = await admin.graphql(GET_CUSTOMERS_BY_IDS, { variables: { ids: ids.slice(start, start + 100).map(id => `gid://shopify/Customer/${id}`) } });
    const json = await response.json();
    if (json.errors?.length) throw new Response("Customers could not be checked with Shopify. Try again.", { status: 502 });
    for (const node of json.data?.nodes || []) if (node?.id) byId.set(rawCustomerId(node.id), rawCustomerId(node.id));
  }
  // An ID that no longer exists falls back to the email on the same row.
  const byEmail = await customerIdsByEmail(admin, rows.filter(row => !byId.has(row.customerId) && validEmail(row.email)).map(row => row.email));
  return row => byId.get(row.customerId) || byEmail.get(row.email);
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
  const { parsed, skipped, ignored, empty } = importRows(parseCsv(text));
  const customerFor = await resolveCustomers(admin, parsed);
  const known = parsed.filter(row => customerFor(row));
  for (const row of parsed) if (!customerFor(row)) skipped.push({ line: row.line, reason: "Customer not found in this store (by customer ID or email)" });
  const productFor = await resolveProducts(admin, known.flatMap(row => row.refs));
  const variants = await resolveVariants(admin, known.flatMap(row => row.refs.map(productFor)).filter(ref => ref.variantId));
  const grouped = new Map();
  let byProduct = 0;
  for (const row of known) {
    const customerId = customerFor(row);
    for (const ref of row.refs) {
      const target = productFor(ref);
      if (target.error) { skipped.push({ line: row.line, reason: target.error }); continue; }
      const variant = variants.get(target.variantId);
      if (!variant || (target.productId && target.productId !== variant.productId)) { skipped.push({ line: row.line, reason: ref.title ? `"${ref.title}": product variant not found in this store` : "Product variant not found in this store" }); continue; }
      const items = grouped.get(customerId) || new Map();
      if (items.has(target.variantId)) { skipped.push({ line: row.line, reason: ref.title ? `"${ref.title}" is listed twice for this customer` : "Duplicate of an earlier row" }); continue; }
      if (target.byProduct) byProduct++;
      items.set(target.variantId, { ...variant, variantId: target.variantId, createdAt: row.savedAt && row.savedAt <= now ? row.savedAt : now });
      grouped.set(customerId, items);
    }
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
  return { imported, alreadySaved, customers: grouped.size, byProduct, ignored, empty, skipped: skipped.sort((a, b) => a.line - b.line) };
}
