// Local-only UI fixture. Never uses Shopify sessions, real customers, or provider keys.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { renderAdmin } from "./helpers/render-admin.mjs";
import { root } from "./helpers/modules.mjs";
import { summarizeReports } from "../app/utils/reports.js";
import { summarizeCohorts } from "../app/utils/cohorts.js";
import { summarizeCustomerValue } from "../app/utils/customer-value.server.js";
import { campaignProfit } from "../app/utils/campaign-profit.server.js";
const profitEvents = [{ id: "synthetic-purchase", orderId: "1", variantId: "22", currency: "USD", quantity: 1, netRevenue: "100.000001", refundedRevenue: "0", financialStatus: "paid" }];
const profitCosts = { currency: "USD", investment: "20", goodsCosts: "30", otherCosts: "10", revision: 1, reviewedAt: "2026-12-01T00:00:00Z", sourceFingerprint: campaignProfit(profitEvents, "USD").fingerprint };
const fixtureItems = [1, 2].map(i => ({ id: `item${i}`, wishlistId: "fixture-owner", productId: String(i), variantId: String(i + 10), variantItem: { product_title: i === 1 ? 'Silk Dress <script>alert("x")</script>' : "Evening Dress", product_handle: `dress-${i}`, variant_title: i === 1 ? "Red / Small" : "Blue / Medium", price: i * 2500, available: true } }));
let lists = [];
let sequence = 0;
const adminBase = '<style>body{margin:0;background:#f1f1f1;font-family:Arial,sans-serif;color:#303030}main{max-width:1200px;margin:32px auto;padding:24px}s-page,s-section{display:block} s-section{background:white;border:1px solid #ddd;border-radius:12px;padding:20px;margin:20px 0}s-button{display:inline-block;padding:10px 16px;border:1px solid #aaa;border-radius:8px;background:white}s-banner{display:block;padding:16px;background:#eaf4ff;border-radius:8px;margin:16px 0}nav{padding:20px;background:white;display:flex;gap:20px}</style>';
const pages = {};
for (const [route, data] of [
  ["app.campaign-profit", { campaigns: [{ id: "campaign1", name: "Synthetic campaign" }], campaignId: "campaign1", currency: "USD", days: 30, from: "2026-11-01T00:00:00Z", asOf: "2026-12-01T00:00:00Z", reviews: [], canManage: true, report: { campaign: { id: "campaign1", name: "Synthetic campaign" }, costs: profitCosts, result: campaignProfit(profitEvents, "USD", profitCosts) } }],
  ["app.analytics", { stats: { totalWishlists: 5, guestSessions: 1, conversion: 25 }, topProducts: [], recentActivity: [], limitStatus: { used: 4, type: "lifetime", limit: 500 }, revenue: { totals: [{ currency: "USD", amount: "18.000000" }], unpricedPurchases: 0, reconciled: [{ currency: "USD", amount: "9.000000" }], unreconciledPurchases: 1 } }],
  ["app.reports", { ...summarizeReports([], [{ variantId: "11", productId: "1", title: "Silk Dress", count: 8, inventory: 0 }], 30), days: 30, cohorts: summarizeCohorts([
    { wishlistId: "fixture-one", variantId: "11", eventType: "ADD", createdAt: "2026-11-01T12:00:00Z" },
    { wishlistId: "fixture-one", variantId: "11", eventType: "ADD_TO_CART", createdAt: "2026-11-02T12:00:00Z" },
    { wishlistId: "fixture-one", variantId: "11", eventType: "PURCHASE", netRevenue: "25", createdAt: "2026-11-03T12:00:00Z" },
    { wishlistId: "fixture-two", variantId: "12", eventType: "ADD", createdAt: "2026-11-29T12:00:00Z" },
  ], { from: "2026-11-01T00:00:00Z", to: "2026-11-30T12:00:00Z" }) }],
  ["app.experience", { floatingLauncher: true, wishlistDrawer: true, stickyMobile: true }],
  ["app.team", { configured: true, members: [{ id: "m1", staffId: "123", role: "owner" }], access: { role: "owner" } }],
  ["app.security", { policy: { enabled: false } }],
  ["app.offers", { enabled: false, percent: 10, hours: 24, cap: 10, access: false, grants: 0 }],
  ["app.connections", { shop: "fixture.myshopify.com", posUsers: "12", headlessEnabled: false, posEnabled: false, vaultReady: false }],
  ["app.advertising", { connections: [], canConnect: true, canManage: true, vaultReady: false }],
  ["app.branding", { portal: null, target: null }],
  ["app.agency", { rows: [], writable: ["fixture.myshopify.com"], canBill: true }],
  ["app.creators", { creators: [{ id: "creator1", publicName: "Style Studio", active: true, rate: 10, commissionBps: 1000, link: "https://example.test/pages/wishlist", balances: [{ currency: "USD", earned: "12.300001", paid: "5.000000", balance: "7.300001", held: false }] }], lists: [{ id: "list1", name: "Summer styles" }], canManage: true, canPay: true, operationId: "12345678-1234-1234-1234-123456789abc" }],
  ["app.audit", { entries: [], page: 1, action: "", hasNext: false }],
  ["app.organization", { stores: [], writable: ["fixture.myshopify.com"], operationId: "12345678-1234-1234-1234-123456789abc" }],
  ["app.insights", { demand: [], model: { available: false, reason: "More mature history is needed before evaluating predictions." }, truncated: false }],
  ["app.report-schedules", { schedules: [], flowEnabled: false, nextDefault: "2026-10-28T12:00" }],
  ["app.segments", { segment: "wishlist", rows: [], total: 0, truncated: false, counts: {} }],
  ["app.customer-value", { ...summarizeCustomerValue([{ id: "fixture-owner", customerId: "42", _count: { items: 2 } }, { id: "fixture-second", customerId: "43", _count: { items: 1 } }], [{ id: "gid://shopify/Customer/42", amountSpent: { amount: "125.500001", currencyCode: "USD" }, numberOfOrders: "3" }], []), incomplete: false, after: "", hasNext: false }],
  ["app.collection-reports", { days: 30, collections: [{ collectionId: "123", title: "Evening dresses", products: 2, views: 20, adds: 10, carts: 5, purchases: 2, conversion: 20, revenue: [{ currency: "USD", amount: "50.000001" }], netRevenue: [{ currency: "USD", amount: "40.000001" }], refunds: [], unreconciled: 0 }], incomplete: false, mapped: 2, requested: 2 }],
  ["app.campaigns", { days: 30, shop: "fixture.myshopify.com", canManage: true, campaigns: [{ id: "campaign1", name: "Wishlist reminder", provider: "shopify", active: true, linkToken: "a".repeat(48), visits: 10, purchases: 2, revenue: [{ currency: "USD", amount: "50" }], netRevenue: [{ currency: "USD", amount: "40" }], refunds: [], unreconciled: 0 }] }],
  ["app.recovery", { enabled: false, connected: false, brevoConnected: false, provider: "shopify", jobs: [{ status: "pending", _count: { _all: 4 } }] }],
]) pages[`/${route}`] = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/styles/analytics.css"><link rel="stylesheet" href="/styles/settings.css">${adminBase}<nav><a href="/app.reports">Reports</a><a href="/app.experience">Experience</a><a href="/app.recovery">Recovery</a><a href="/pages/wishlist">Storefront</a></nav><main>${await renderAdmin(route, data)}</main></html>`;
for (const provider of ["mailchimp", "omnisend", "twilio", "push"]) {
  const markup = await renderAdmin("app.recovery", { provider, enabled: false, jobs: [], mailchimpAudienceId: "abc123" });
  pages[`/app.recovery-${provider}`] = pages["/app.recovery"].replace(/<main>[\s\S]*<\/main>/, () => `<main>${markup}</main>`);
}
let fixtureCart = null;
const fixturePush = [];
const server = createServer(async (req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  try {
    const url = new URL(req.url, "http://127.0.0.1:4179");
    const json = body => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); };
    if (url.pathname === "/apps/wishlist/customization") return json({ roadmapFeaturesEnabled: !String(req.headers.referer).includes("rollout-disabled"), floatingLauncher: true, wishlistDrawer: true, stickyMobile: true, guestCaptureEnabled: true });
    if (url.pathname === "/apps/wishlist/branding") return json({ shareOrigin: null });
    if (url.pathname === "/cart.js") return json({ currency: "USD" });
    if (/^\/products\/dress-[12]\.js$/.test(url.pathname)) { const index = Number(url.pathname.match(/dress-(\d)/)[1]); return json({ tags: [], variants: [{ id: index + 10, price: index * 2500, available: true }] }); }
    if (url.pathname === "/apps/wishlist/push") {
      if (req.method === "POST") { let raw = ""; for await (const chunk of req) raw += chunk; fixturePush.push(JSON.parse(raw)); return json({ success: true }); }
      return json({ enabled: true, publicKey: "B" + "A".repeat(86) });
    }
    if (url.pathname === "/fixture-push-state") return json(fixturePush);
    if (url.pathname === "/apps/wishlist/lists") {
      if (req.method === "GET" && url.searchParams.has("token")) return json({ shared: { name: "Creator picks", kind: "favorites", creator: { name: "Style Studio", linkToken: "a".repeat(48) }, entries: fixtureItems.map(item => ({ id: item.id, desired: 1, purchased: 0, item })) } });
      if (req.method === "POST") {
        let raw = ""; for await (const chunk of req) raw += chunk; const body = JSON.parse(raw);
        const list = lists.find(row => row.id === body.listId);
        if (body.action === "create") lists.push({ id: `list${++sequence}`, name: body.name.trim(), kind: body.kind, visibility: "private", shareToken: "a".repeat(48), entries: [] });
        if (body.action === "rename") list.name = body.name;
        if (body.action === "add") { const entry = list.entries.find(row => row.itemId === body.itemId); if (entry) entry.desired = body.desired || 1; else list.entries.push({ itemId: body.itemId, desired: body.desired || 1 }); }
        if (body.action === "remove") list.entries = list.entries.filter(row => row.itemId !== body.itemId);
        if (body.action === "publish") list.visibility = "public";
        if (body.action === "private") { list.visibility = "private"; list.shareToken = "b".repeat(48); }
        if (body.action === "delete") lists = lists.filter(row => row.id !== body.listId);
        return json({ success: true });
      }
      return json({ lists, items: fixtureItems });
    }
    if (url.pathname === "/apps/wishlist/campaign") return json({ token: "b".repeat(48), wishlistId: "fixture-buyer", expiresAt: new Date(Date.now() + 86400000).toISOString() });
    if (url.pathname === "/cart/add.js") { let raw = ""; for await (const chunk of req) raw += chunk; fixtureCart = JSON.parse(raw); return json({ success: true }); }
    if (url.pathname === "/fixture-cart-state") return json(fixtureCart);
    if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/styles/")) {
      const filename = path.basename(url.pathname);
      const file = url.pathname.startsWith("/assets/") ? path.join(root, "extensions/theme-extension/assets", filename) : path.join(root, "app/styles", filename);
      res.setHeader("Content-Type", filename.endsWith(".css") ? "text/css" : "text/javascript"); res.end(await readFile(file)); return;
    }
    if (pages[url.pathname]) { res.end(pages[url.pathname]); return; }
    if (url.pathname.startsWith("/pages/rollout-")) {
      const loader = '<template data-wg-guest-capture><div id="wg-guest-capture-form" hidden><form><input type="email" aria-label="Fixture email"></form></div></template><script src="/assets/roadmap-loader.js" defer data-wg-markets="/assets/markets.js" data-wg-experience="/assets/experience.js" data-wg-campaign="/assets/campaign.js" data-wg-style="/assets/experience.css" data-wg-customer="42" data-wg-tags="[]"></script>';
      return res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><main><h1>Store rollout fixture</h1><div id="wishlist-grid-container"></div></main>' + loader + loader + '</html>');
    }
    const pushFixture = url.pathname === "/pages/push-fixture" ? `<script>
      window.wishlist_experience_customer = { id: "42" }; window.fixtureConsent = false; window.fixturePermissionCalls = 0; window.fixtureRegisterCalls = 0;
      window.Shopify = { customerPrivacy: { marketingAllowed: () => window.fixtureConsent } }; window.PushManager = function(){};
      Object.defineProperty(window, "Notification", { value: { requestPermission: async () => { window.fixturePermissionCalls++; return "granted"; } } });
      const fixtureSubscription = { toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/fixture", keys: { p256dh: "B" + "A".repeat(86), auth: "A".repeat(22) } }), unsubscribe: async () => true };
      const fixtureRegistration = { active: true, pushManager: { getSubscription: async () => null, subscribe: async () => fixtureSubscription } };
      Object.defineProperty(navigator, "serviceWorker", { value: { register: async () => { window.fixtureRegisterCalls++; return fixtureRegistration; }, getRegistration: async () => fixtureRegistration } });
    </script>` : "";
    res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/assets/wishlist.css"><link rel="stylesheet" href="/assets/experience.css"><style>body{font-family:Arial,sans-serif;margin:30px;--wishlist-page-btn-bg:#4f46e5;--wishlist-page-btn-text:white}button,input,select{font:inherit}</style><main><h1>Wishlist UI fixture</h1><div id="wishlist-grid-container"></div></main>' + pushFixture + '<script src="/assets/experience.js" defer></script><script src="/assets/campaign.js" defer></script></html>');
  } catch { res.statusCode = 500; res.end("Fixture failed"); }
});
server.listen(4179, "127.0.0.1", () => console.log("Local synthetic UI fixtures: http://127.0.0.1:4179/pages/wishlist"));
