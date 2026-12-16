import { createHash, randomBytes, randomUUID } from "node:crypto";
import db from "../db.server";
import { unauthenticated } from "../shopify.server";
import { hasIntegrationAccess } from "./planLimit.server";
import { validEmail } from "./email.server";
import { customerInList } from "./customer-lists.server";
import { rawCustomerId } from "./customer-insights.server";
import { ACCOUNT_PROBLEMS, BREVO_PROBLEMS, brevoKey, brevoProblem } from "./brevo-account.server.js";
import { EMAIL_KINDS, KIND_INFO, REMINDER_KINDS, SAMPLE_ITEMS, defaultDesign, normalizeDesign, renderMarketingEmail } from "./marketing-email.js";
import { alertThresholds } from "./marketing-queue.server.js";

export const MAX_ATTEMPTS = 3;
export const TEST_SENDS_PER_DAY = 20;
const REMINDER_LOOKBACK_MS = 2 * 86400000;
// An email that could not go out within three days of its send time is dropped, not sent late.
export const EXPIRE_AFTER_MS = 3 * 86400000;
// How long a store's emails wait when Brevo turns its whole account away.
const ACCOUNT_RETRY_MS = 3600000;
const BATCH_MESSAGES = 50;
const DAY_MS = 86400000;
// Alert emails that a customer could get several times in a row are capped at one a day per kind.
const DAILY_ALERT_KINDS = ["price_drop", "low_stock"];

const senderName = value => String(value || "").replace(/["<>\r\n]/g, "").trim().slice(0, 70);
const dayKey = now => now.toISOString().slice(0, 10);

// Every store sends through the Brevo account it connected, from a sender verified there.
// There is no shared account to fall back on; sending limits are those of the store's Brevo plan.
export function sendingAccount(settings, profile = {}) {
  const name = senderName(settings?.marketingSenderName) || senderName(profile.name) || "Your store";
  const replyTo = validEmail(settings?.marketingReplyTo) ? settings.marketingReplyTo : validEmail(profile.contactEmail) ? profile.contactEmail : "";
  const apiKey = brevoKey(settings);
  if (!apiKey || !validEmail(settings.emailSender)) return null;
  return { apiKey, senderEmail: settings.emailSender, senderName: name, replyTo };
}

export function sendingStatus(settings) {
  const connected = Boolean(brevoKey(settings));
  return { connected, ready: connected && validEmail(settings.emailSender) };
}

// Why Brevo is holding up this store's waiting emails, if it is.
export async function sendingProblem(client, shop) {
  const job = await client.marketingEmailJob.findFirst({ where: { shop, status: "pending", reason: { in: ACCOUNT_PROBLEMS } }, select: { reason: true } });
  return job?.reason || null;
}
// After the merchant connects an account, emails held up by the old one go out on the next run.
export const releaseWaitingEmails = (client, shop, now = new Date()) =>
  client.marketingEmailJob.updateMany({ where: { shop, status: "pending", reason: { in: ACCOUNT_PROBLEMS } }, data: { reason: null, nextAttemptAt: now } });

export async function sendBrevoMarketing(account, { to, toName, subject, html, text, unsubscribeUrl, idempotencyKey }, transport = fetch) {
  if (!account?.apiKey || !validEmail(account.senderEmail) || !validEmail(to) || !subject || !html) return { ok: false };
  try {
    const response = await transport("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { "api-key": account.apiKey, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { email: account.senderEmail, name: account.senderName },
        ...(validEmail(account.replyTo) ? { replyTo: { email: account.replyTo } } : {}),
        to: [{ email: to, ...(toName ? { name: senderName(toName) } : {}) }],
        subject, htmlContent: html, textContent: text,
        headers: { ...(unsubscribeUrl ? { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : {}), ...(idempotencyKey ? { IdempotencyKey: idempotencyKey } : {}) },
      }),
    });
    // Never log provider response bodies, recipient email or credentials.
    let reply = null;
    try { reply = await response.json(); } catch { /* Accepted or refused without a body. */ }
    // An earlier attempt with this key got through even though its answer never reached us.
    const repeated = !response.ok && Boolean(idempotencyKey) && ["duplicate_parameter", "duplicate_request"].includes(reply?.code);
    const ok = response.ok || repeated;
    return { ok, messageId: reply?.messageId || null, ...(ok ? {} : { problem: brevoProblem(response.status, reply) }) };
  } catch { return { ok: false, uncertain: true }; }
}

export async function ensureAutomations(client, shop) {
  const existing = await client.emailAutomation.findMany({ where: { shop } });
  const missing = EMAIL_KINDS.filter(kind => !existing.some(row => row.kind === kind));
  if (missing.length) {
    await client.emailAutomation.createMany({ data: missing.map(kind => ({ shop, kind, active: false, delayMinutes: KIND_INFO[kind].defaultDelayMinutes, grouping: "customer", design: defaultDesign(kind) })), skipDuplicates: true });
    return client.emailAutomation.findMany({ where: { shop } }).then(rows => EMAIL_KINDS.map(kind => rows.find(row => row.kind === kind)).filter(Boolean));
  }
  return EMAIL_KINDS.map(kind => existing.find(row => row.kind === kind)).filter(Boolean);
}

// The same emails always get the same key, so a retry of one Brevo already accepted is dropped.
// Brevo's examples use UUIDs, so the key has that shape.
function emailKey(kind, jobs) {
  const hash = createHash("sha256").update(`${kind}:${jobs.map(job => job.id).sort().join(",")}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

const SHOP_PROFILE = `#graphql
  query MarketingShopProfile { shop { name contactEmail currencyCode primaryDomain { url } } }`;
export async function shopProfile(admin, shop) {
  try {
    const json = await (await admin.graphql(SHOP_PROFILE)).json();
    const value = json.data?.shop;
    if (value) return { name: value.name || shop, contactEmail: value.contactEmail || "", currency: value.currencyCode || "USD", url: (value.primaryDomain?.url || `https://${shop}`).replace(/\/$/, "") };
  } catch { /* Fall back to the myshopify domain. */ }
  return { name: shop, contactEmail: "", currency: "USD", url: `https://${shop}`, unavailable: true };
}

const formatPrice = (amount, currency) => {
  const number = Number(amount);
  if (!Number.isFinite(number)) return "";
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(number); }
  catch { return `${number.toFixed(2)} ${currency}`; }
};

// InventoryItem needs read_inventory or read_products (Shopify docs); the app has read_products.
const SEND_VARIANTS = `#graphql
  query MarketingVariants($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant { id title price availableForSale inventoryQuantity inventoryPolicy inventoryItem { tracked } image { url } product { title handle status featuredImage { url } } }
    }
  }`;
async function sendableVariants(admin, variantIds, profile) {
  const ids = [...new Set(variantIds.map(String))].filter(id => /^\d+$/.test(id));
  const result = new Map();
  for (let start = 0; start < ids.length; start += 100) {
    const json = await (await admin.graphql(SEND_VARIANTS, { variables: { ids: ids.slice(start, start + 100).map(id => `gid://shopify/ProductVariant/${id}`) } })).json();
    if (json.errors?.length) throw new Error("Product details unavailable");
    for (const node of json.data?.nodes || []) {
      if (!node?.id || !node.product) continue;
      const id = node.id.split("/").pop();
      result.set(id, { available: Boolean(node.availableForSale) && node.product.status === "ACTIVE", title: node.product.title, variantTitle: node.title,
        imageUrl: node.image?.url || node.product.featuredImage?.url || "", price: formatPrice(node.price, profile.currency), amount: Number(node.price),
        inventory: Number.isInteger(node.inventoryQuantity) ? node.inventoryQuantity : null, stockCounts: node.inventoryItem?.tracked !== false && node.inventoryPolicy !== "CONTINUE",
        url: `${profile.url}/products/${encodeURIComponent(node.product.handle)}?variant=${id}` });
    }
  }
  return result;
}

const SAMPLE_PRODUCTS = `#graphql
  query MarketingSampleProducts { products(first: 3, sortKey: UPDATED_AT, reverse: true, query: "status:active") { nodes { title handle featuredImage { url } variants(first: 1) { nodes { id title price } } } } }`;
export async function sampleItems(admin, profile) {
  try {
    const json = await (await admin.graphql(SAMPLE_PRODUCTS)).json();
    const items = (json.data?.products?.nodes || []).map(product => {
      const variant = product.variants?.nodes?.[0];
      return { title: product.title, variantTitle: variant?.title || "", imageUrl: product.featuredImage?.url || "", price: variant ? formatPrice(variant.price, profile.currency) : "",
        url: `${profile.url}/products/${encodeURIComponent(product.handle)}${variant ? `?variant=${variant.id.split("/").pop()}` : ""}` };
    }).filter(item => item.title);
    if (items.length) return items.slice(0, 2);
  } catch { /* Use neutral samples. */ }
  return SAMPLE_ITEMS.map(item => ({ ...item, url: profile.url }));
}

// Atomic per-store daily allowance for test emails.
export async function reserveTestSend(client, shop, now = new Date()) {
  const today = dayKey(now);
  await client.settings.upsert({ where: { shop }, create: { shop }, update: {} });
  const fresh = await client.settings.updateMany({ where: { shop, marketingTestDate: { not: today } }, data: { marketingTestDate: today, marketingTestCount: 1 } });
  if (fresh.count) return true;
  const counted = await client.settings.updateMany({ where: { shop, marketingTestDate: today, marketingTestCount: { lt: TEST_SENDS_PER_DAY } }, data: { marketingTestCount: { increment: 1 } } });
  return counted.count > 0;
}

export async function sendTestEmail({ client = db, admin, shop, kind, design, to, now = new Date(), transport = fetch }) {
  if (!EMAIL_KINDS.includes(kind)) return { error: "Choose an email to test." };
  if (!validEmail(String(to || "").trim())) return { error: "Enter a valid email address for the test." };
  const settings = await client.settings.findUnique({ where: { shop } });
  const profile = await shopProfile(admin, shop);
  const account = sendingAccount(settings, profile);
  if (!account) return { error: "Connect your email account on the Email marketing page first." };
  if (!await reserveTestSend(client, shop, now)) return { error: `You can send up to ${TEST_SENDS_PER_DAY} test emails per day. Try again tomorrow.` };
  const message = renderMarketingEmail({ design: normalizeDesign(design, kind), kind, shopName: profile.name, shopUrl: profile.url, unsubscribeUrl: profile.url,
    customer: { firstName: "Alex", lastName: "Sample" }, items: await sampleItems(admin, profile) });
  const result = await sendBrevoMarketing(account, { to: String(to).trim(), subject: `[Test] ${message.subject}`, html: message.html, text: message.text, unsubscribeUrl: profile.url }, transport);
  return result.ok ? { success: `Test email accepted by Brevo for ${String(to).trim()}. Check the inbox (and spam folder) in a minute.` } : { error: BREVO_PROBLEMS[result.problem] || "Brevo did not accept the test email. Check your sender address in Brevo and try again." };
}

const DISCOVERY_PAGE = 500, DISCOVERY_PAGES = 20;
async function discoverReminders(client, shop, automations, now) {
  for (const automation of automations.filter(row => REMINDER_KINDS.includes(row.kind) && row.activatedAt)) {
    const dueBefore = new Date(now.getTime() - automation.delayMinutes * 60000);
    const since = new Date(Math.max(new Date(automation.activatedAt).getTime(), dueBefore.getTime() - REMINDER_LOOKBACK_MS));
    if (since > dueBefore) continue;
    // Items that already have this email's job are passed over, so a busy store's newer
    // saves are not stuck behind the oldest 500 of the window.
    for (let page = 0; page < DISCOVERY_PAGES; page++) {
      const items = await client.wishlistItem.findMany({ where: { status: "added", createdAt: { gte: since, lte: dueBefore }, wishlist: { shop, customerId: { not: null } } },
        select: { id: true, wishlistId: true, productId: true, variantId: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip: page * DISCOVERY_PAGE, take: DISCOVERY_PAGE });
      const known = new Set((await client.marketingEmailJob.findMany({ where: { shop, kind: automation.kind, itemId: { in: items.map(item => item.id) } }, select: { itemId: true } })).map(row => row.itemId));
      const fresh = items.filter(item => !known.has(item.id));
      if (fresh.length) await client.marketingEmailJob.createMany({ data: fresh.map(item => ({ shop, kind: automation.kind, wishlistId: item.wishlistId, itemId: item.id,
        productId: item.productId, variantId: item.variantId, triggerKey: "saved", baseAt: item.createdAt, nextAttemptAt: now })), skipDuplicates: true });
      if (items.length < DISCOVERY_PAGE) break;
    }
  }
}

const finish = (client, ids, data) => ids.length ? client.marketingEmailJob.updateMany({ where: { id: { in: ids } }, data: { lockedUntil: null, ...data } }) : null;

// Recent orders catch items bought without the wishlist button (for example from the
// product page), which the app's own purchase records do not see.
const CUSTOMER = `#graphql
  query MarketingCustomer($id: ID!) {
    customer(id: $id) {
      firstName lastName defaultEmailAddress { emailAddress marketingState }
      orders(first: 10, sortKey: CREATED_AT, reverse: true) { nodes { createdAt cancelledAt lineItems(first: 20) { nodes { product { id } variant { id } } } } }
    }
  }`;
const lastPart = value => String(value || "").split("/").pop();

// "price:100>80" holds the price the alert compared with and the price that triggered it.
const alertPrices = triggerKey => {
  const match = /^price:(\d+(?:\.\d+)?)>(\d+(?:\.\d+)?)$/.exec(String(triggerKey || ""));
  return match ? { before: Number(match[1]), after: Number(match[2]) } : null;
};
// Price and stock are checked again just before sending, so a change that was undone sends nothing.
function alertStillTrue(kind, job, variant, thresholds) {
  if (kind === "price_drop") {
    const prices = alertPrices(job.triggerKey);
    return prices && Number.isFinite(variant.amount) && Math.round(variant.amount * 100) <= Math.round(prices.after * 100) ? "" : "price_back_up";
  }
  if (kind === "low_stock") return variant.stockCounts && variant.inventory > 0 && variant.inventory <= thresholds.lowStockThreshold ? "" : "not_low";
  return "";
}

async function deliverGroup({ client, admin, shop, automation, jobs, profile, account, settings, now, transport }) {
  const skip = (list, reason) => finish(client, list.map(job => job.id), { status: "skipped", reason });
  const wishlist = await client.wishlist.findFirst({ where: { id: jobs[0].wishlistId, shop }, include: { items: true, emailPreference: true } });
  const customerId = rawCustomerId(wishlist?.customerId);
  if (!/^\d+$/.test(customerId)) { await skip(jobs, "no_customer"); return { skipped: jobs.length }; }
  if (wishlist.emailPreference?.subscribed === false) { await skip(jobs, "unsubscribed"); return { skipped: jobs.length }; }
  if (automation.listId && !await customerInList(client, shop, automation.listId, customerId, now)) { await skip(jobs, "not_in_list"); return { skipped: jobs.length }; }
  if (DAILY_ALERT_KINDS.includes(automation.kind)) {
    const recent = await client.marketingEmailJob.findMany({ where: { shop, kind: automation.kind, wishlistId: wishlist.id, status: "sent", sentAt: { gte: new Date(now.getTime() - DAY_MS) } }, select: { sentAt: true } });
    if (recent.length) {
      // Waiting for tomorrow's slot is not a failed attempt.
      const last = Math.max(...recent.map(row => new Date(row.sentAt).getTime()));
      await finish(client, jobs.map(job => job.id), { status: "pending", reason: null, nextAttemptAt: new Date(last + DAY_MS), attempts: { decrement: 1 } });
      return { skipped: 0 };
    }
  }
  const json = await (await admin.graphql(CUSTOMER, { variables: { id: `gid://shopify/Customer/${customerId}` } })).json();
  if (json.errors?.length) throw new Error("Customer unavailable");
  const customer = json.data?.customer;
  const items = new Map(wishlist.items.map(item => [item.id, item]));
  const purchases = await client.analytics.findMany({ where: { shop, wishlistId: wishlist.id, eventType: "PURCHASE" }, select: { variantId: true, createdAt: true } });
  // Bought after saving, through the wishlist (any variant record) or in any order that was not cancelled (same product).
  const orderLines = (customer?.orders?.nodes || []).filter(order => !order.cancelledAt).flatMap(order => (order.lineItems?.nodes || []).map(line => ({ at: new Date(order.createdAt), product: lastPart(line.product?.id), variant: lastPart(line.variant?.id) })));
  const bought = item => purchases.some(event => String(event.variantId) === String(item.variantId) && new Date(event.createdAt) >= new Date(item.createdAt))
    || orderLines.some(line => line.at >= new Date(item.createdAt) && ((line.product && line.product === String(item.productId)) || (line.variant && line.variant === String(item.variantId))));
  const keep = [], removed = [], purchased = [];
  for (const job of jobs) {
    const item = items.get(job.itemId);
    if (!item) removed.push(job); else if (bought(item)) purchased.push(job); else keep.push(job);
  }
  await skip(removed, "removed"); await skip(purchased, "purchased");
  let skipped = removed.length + purchased.length;
  if (!keep.length) return { skipped };
  // One email per customer gathers every other eligible saved item that this email has not covered yet.
  if (automation.grouping === "customer" && REMINDER_KINDS.includes(automation.kind)) {
    const covered = new Set((await client.marketingEmailJob.findMany({ where: { shop, kind: automation.kind, wishlistId: wishlist.id }, select: { itemId: true } })).map(row => row.itemId));
    const dueBefore = new Date(now.getTime() - automation.delayMinutes * 60000);
    const extras = wishlist.items.filter(item => item.status === "added" && !covered.has(item.id) && new Date(item.createdAt) >= new Date(automation.activatedAt)
      && new Date(item.createdAt) <= dueBefore && !bought(item));
    if (extras.length) {
      await client.marketingEmailJob.createMany({ data: extras.map(item => ({ shop, kind: automation.kind, wishlistId: wishlist.id, itemId: item.id, productId: item.productId,
        variantId: item.variantId, triggerKey: "saved", baseAt: item.createdAt, status: "sending", attempts: 1, lockedUntil: jobs[0].lockedUntil, nextAttemptAt: now })), skipDuplicates: true });
      // Only rows this run created and holds; an overlapping run's rows carry its own lock time.
      keep.push(...await client.marketingEmailJob.findMany({ where: { shop, kind: automation.kind, wishlistId: wishlist.id, itemId: { in: extras.map(item => item.id) }, status: "sending", lockedUntil: jobs[0].lockedUntil } }));
    }
  }
  const email = customer?.defaultEmailAddress?.emailAddress;
  if (!customer || !validEmail(email || "")) { await skip(keep, "no_email"); return { skipped: skipped + keep.length }; }
  if (customer.defaultEmailAddress.marketingState !== "SUBSCRIBED") { await skip(keep, "not_subscribed"); return { skipped: skipped + keep.length }; }
  const variants = await sendableVariants(admin, keep.map(job => job.variantId), profile);
  const ready = [], unavailable = [], changed = new Map();
  const thresholds = alertThresholds(settings);
  for (const job of keep) {
    const variant = variants.get(String(job.variantId));
    const reason = variant?.available ? alertStillTrue(automation.kind, job, variant, thresholds) : "not_available";
    if (!reason) ready.push(job);
    else if (reason === "not_available") unavailable.push(job);
    else changed.set(reason, [...(changed.get(reason) || []), job]);
  }
  await skip(unavailable, "not_available");
  skipped += unavailable.length;
  for (const [reason, list] of changed) { await skip(list, reason); skipped += list.length; }
  if (!ready.length) return { skipped };
  const preference = wishlist.emailPreference || await client.emailPreference.upsert({ where: { wishlistId: wishlist.id }, update: {}, create: { wishlistId: wishlist.id, unsubscribeToken: randomBytes(24).toString("hex") } });
  // The primary domain: myshopify.com redirects there, and one-click unsubscribe requests do not follow redirects.
  const unsubscribeUrl = `${profile.url || `https://${shop}`}/apps/wishlist/unsubscribe?token=${preference.unsubscribeToken}`;
  const message = renderMarketingEmail({ design: automation.design, kind: automation.kind, shopName: profile.name, shopUrl: profile.url, unsubscribeUrl,
    customer: { firstName: customer.firstName, lastName: customer.lastName }, items: ready.map(job => {
      const item = { ...variants.get(String(job.variantId)) };
      const prices = automation.kind === "price_drop" ? alertPrices(job.triggerKey) : null;
      if (prices) item.oldPrice = formatPrice(prices.before, profile.currency);
      if (automation.kind === "low_stock") item.note = "Only a few left";
      return item;
    }) });
  const messageId = randomUUID();
  const result = await sendBrevoMarketing(account, { to: email, toName: `${customer.firstName || ""} ${customer.lastName || ""}`.trim(), subject: message.subject, html: message.html,
    text: message.text, unsubscribeUrl, idempotencyKey: emailKey(automation.kind, ready) }, transport);
  if (result.problem) {
    // Brevo turned the store's whole account away, so this is not a failed attempt and the
    // store's other emails would meet the same answer. They all wait for the merchant to fix it.
    const wait = { reason: result.problem, nextAttemptAt: new Date(now.getTime() + ACCOUNT_RETRY_MS) };
    await finish(client, ready.map(job => job.id), { status: "pending", attempts: { decrement: 1 }, ...wait });
    await client.marketingEmailJob.updateMany({ where: { shop, status: "pending", nextAttemptAt: { lt: wait.nextAttemptAt } }, data: wait });
    return { skipped, deferred: true };
  }
  if (!result.ok) throw Object.assign(new Error("Brevo rejected the email"), { jobs: ready, uncertain: result.uncertain });
  await finish(client, ready.map(job => job.id), { status: "sent", sentAt: now, messageId: result.messageId ? String(result.messageId).slice(0, 200) : messageId, reason: null });
  if (automation.kind === "price_drop") {
    // The next alert for these items needs a further drop from the price just announced.
    const announced = new Map();
    for (const job of ready) { const prices = alertPrices(job.triggerKey); if (prices) announced.set(prices.after, [...(announced.get(prices.after) || []), job.itemId]); }
    for (const [alertPrice, ids] of announced) await client.wishlistItem.updateMany({ where: { id: { in: ids }, wishlist: { shop } }, data: { alertPrice } });
  }
  return { skipped, sent: 1 };
}

export async function runMarketingEmails(shop, now = new Date(), { client = db, transport = fetch } = {}) {
  const result = { sent: 0, skipped: 0, failed: 0, deferred: 0 };
  const automations = await client.emailAutomation.findMany({ where: { shop, active: true } });
  if (!automations.length) return { ...result, disabled: "inactive" };
  // A worker that stopped mid-send releases its claim after five minutes.
  await client.marketingEmailJob.updateMany({ where: { shop, status: "sending", lockedUntil: { lte: now } }, data: { status: "pending", lockedUntil: null } });
  for (const automation of automations) {
    await client.marketingEmailJob.updateMany({ where: { shop, kind: automation.kind, status: "pending", baseAt: { lt: new Date(now.getTime() - automation.delayMinutes * 60000 - EXPIRE_AFTER_MS) } },
      data: { status: "skipped", reason: "expired", lockedUntil: null } });
  }
  await discoverReminders(client, shop, automations, now);
  const dueWhere = automation => ({ shop, kind: automation.kind, status: "pending", nextAttemptAt: { lte: now }, baseAt: { lte: new Date(now.getTime() - automation.delayMinutes * 60000) } });
  // Idle stores stop here, before any Shopify or plan lookups.
  if (!(await Promise.all(automations.map(automation => client.marketingEmailJob.count({ where: dueWhere(automation) })))).some(Boolean)) return result;
  if (!await hasIntegrationAccess(shop)) return { ...result, disabled: "plan" };
  const settings = await client.settings.findUnique({ where: { shop } });
  const { admin } = await unauthenticated.admin(shop);
  const profile = await shopProfile(admin, shop);
  // Without the store's details, prices would show in the wrong currency; try again next run.
  if (profile.unavailable) return { ...result, disabled: "shop" };
  const account = sendingAccount(settings, profile);
  if (!account) return { ...result, disabled: "sender" };
  const deadline = Date.now() + 60000;
  for (const automation of automations) {
    const due = await client.marketingEmailJob.findMany({ where: dueWhere(automation), orderBy: { baseAt: "asc" }, take: 200 });
    const groups = new Map();
    for (const job of due) {
      const key = automation.grouping === "customer" ? job.wishlistId : job.id;
      groups.set(key, [...(groups.get(key) || []), job]);
    }
    for (const jobs of groups.values()) {
      if (Date.now() >= deadline || result.sent + result.failed >= BATCH_MESSAGES) return result;
      const lockedUntil = new Date(now.getTime() + 300000);
      const claimed = await client.marketingEmailJob.updateMany({ where: { id: { in: jobs.map(job => job.id) }, status: "pending" }, data: { status: "sending", lockedUntil, attempts: { increment: 1 } } });
      if (!claimed.count) continue;
      const mine = await client.marketingEmailJob.findMany({ where: { id: { in: jobs.map(job => job.id) }, status: "sending", lockedUntil } });
      try {
        const outcome = await deliverGroup({ client, admin, shop, automation, jobs: mine, profile, account, settings, now, transport });
        result.sent += outcome.sent || 0; result.skipped += outcome.skipped || 0;
        if (outcome.deferred) { result.deferred++; return result; }
      } catch (error) {
        result.failed++;
        // After a timeout Brevo may already have sent the email, so the retry comes while Brevo
        // still remembers its key. Only rows still claimed here; rows already skipped inside the group keep their reason.
        const failedJobs = error?.jobs || mine;
        const release = (list, data) => list.length ? client.marketingEmailJob.updateMany({ where: { id: { in: list.map(job => job.id) }, status: "sending" }, data: { lockedUntil: null, ...data } }) : null;
        await release(failedJobs.filter(job => job.attempts >= MAX_ATTEMPTS), { status: "failed", reason: "provider_error" });
        await release(failedJobs.filter(job => job.attempts < MAX_ATTEMPTS), { status: "pending", nextAttemptAt: new Date(now.getTime() + (error?.uncertain ? 600000 : 1800000)), reason: "retrying" });
      }
    }
  }
  return result;
}

export const SKIP_REASONS = {
  no_customer: "the shopper was not signed in", unsubscribed: "the customer unsubscribed from wishlist emails", not_in_list: "the customer is not in the list chosen under “Send to”",
  removed: "the item was removed from the wishlist", purchased: "the customer already bought the item", no_email: "the customer has no email address in Shopify",
  not_subscribed: "the customer is not subscribed to email marketing in Shopify", not_available: "the item is sold out or not available",
  provider_error: "Brevo did not accept the email", retrying: "Brevo did not accept the email yet, trying again", expired: "it could not be sent in time",
  price_back_up: "the price went back up", not_low: "the item is no longer low in stock",
};

export async function marketingActivity(client, shop, now = new Date()) {
  const since = new Date(now.getTime() - 30 * 86400000);
  const [statuses, messages] = await Promise.all([
    client.marketingEmailJob.groupBy({ by: ["kind", "status", "reason"], where: { shop, createdAt: { gte: since } }, _count: { _all: true } }),
    client.marketingEmailJob.findMany({ where: { shop, status: "sent", sentAt: { gte: since } }, distinct: ["messageId"], select: { kind: true } }),
  ]);
  return Object.fromEntries(EMAIL_KINDS.map(kind => [kind, {
    emails: messages.filter(row => row.kind === kind).length,
    pending: statuses.filter(row => row.kind === kind && ["pending", "sending"].includes(row.status)).reduce((sum, row) => sum + row._count._all, 0),
    skipped: statuses.filter(row => row.kind === kind && row.status === "skipped").reduce((sum, row) => sum + row._count._all, 0),
    failed: statuses.filter(row => row.kind === kind && row.status === "failed").reduce((sum, row) => sum + row._count._all, 0),
    // Why saved items got no email, most common first. Account problems have their own message on the page.
    reasons: statuses.filter(row => row.kind === kind && row.status !== "sent" && Object.hasOwn(SKIP_REASONS, row.reason || ""))
      .map(row => ({ text: SKIP_REASONS[row.reason], count: row._count._all })).sort((a, b) => b.count - a.count),
  }]));
}
