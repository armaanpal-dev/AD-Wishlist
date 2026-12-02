// Local synthetic browser fixture. Never authenticates Shopify or uses a database.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "..");
const assetRoot = path.join(root, "extensions/theme-extension/assets");
const block = await readFile(path.join(root, "extensions/theme-extension/blocks/wishlist_page.liquid"), "utf8");
const scripts = [...block.matchAll(/src="\{\{ '([^']+)' \| asset_url \}\}"[^>]*>/g)].map(match => `<script src="/assets/${match[1]}" defer></script>`).join("");
const sourceSession = "guest_source_fixture_1234567890";
const fixtureItem = { id: "fixture-item", wishlistId: "source-wishlist", productId: "1", variantId: "11", variantItem: { product_title: 'Silk "Dress" <sample>', title: "Black / Small", product_handle: "fixture-dress", price: 4900, available: true } };
const lists = new Map([[sourceSession, { id: "source-wishlist", items: [fixtureItem] }]]);
lists.set("guest_large_fixture_1234567890", { id: "large-wishlist", items: Array.from({ length: 101 }, (_, i) => ({ ...fixtureItem, id: `large-${i}`, variantId: String(11 + i), wishlistId: "large-wishlist", variantItem: { ...fixtureItem.variantItem, title: `Size ${i}` } })) });
const importSizes = [];
let removalAttempts = 0;
let cart = [];
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1:4185");
    const ref = new URL(req.headers.referer || url.href);
    const json = (body, status = 200) => { res.statusCode = status; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); };
    if (url.pathname.startsWith("/assets/")) {
      const name = path.basename(url.pathname);
      res.setHeader("Content-Type", name.endsWith(".css") ? "text/css" : "text/javascript");
      return res.end(await readFile(path.join(assetRoot, name)));
    }
    if (url.pathname === "/cart.js") return json({ items: cart, currency: "CAD" });
    if (url.pathname === "/products/fixture-dress.js") return json({ tags: [], variants: Array.from({ length: 101 }, (_, i) => ({ id: 11 + i, price: 6400, compare_at_price: null, available: true })) });
    if (url.pathname === "/fixture-import-sizes") return json(importSizes);
    if (url.pathname === "/apps/wishlist/customization") return json({ shareBtnPosition: "bottom-right" });
    if (url.pathname === "/apps/wishlist/wishlist") {
      if (req.method === "POST") {
        let raw = ""; for await (const chunk of req) raw += chunk;
        const body = JSON.parse(raw);
        if (ref.searchParams.get("fail") === "remove-once" && body.status === "remove") {
          removalAttempts++;
          await new Promise(resolve => setTimeout(resolve, 250));
          if (removalAttempts === 1) return json({ error: "Synthetic removal outage" }, 503);
        }
        if (body.status === "bulk_add") {
          importSizes.push(body.items.length);
          if (body.items.length > 100) return json({ error: "Fixture request too large" }, 400);
          if (ref.searchParams.get("fail") === "second-batch" && body.items.length === 1) return json({ error: "Fixture later-batch rejection" }, 403);
        }
        if (ref.searchParams.get("fail") === "import" && body.status === "bulk_add") return json({ error: "Fixture quota reached" }, 403);
        let list = lists.get(body.sessionId);
        if (!list) { list = { id: `fixture-${lists.size}`, items: [] }; lists.set(body.sessionId, list); }
        if (body.status === "bulk_add") for (const item of body.items) if (!list.items.some(row => row.variantId === item.variantId)) list.items.push({ ...fixtureItem, ...item, wishlistId: list.id });
        if (body.status === "remove") list.items = list.items.filter(item => item.variantId !== body.variantId);
        return json({ success: true, items: list.items, wishlistId: list.id });
      }
      if (url.searchParams.has("sharedId")) {
        const source = [...lists.values()].find(list => list.id === url.searchParams.get("sharedId"));
        return json({ items: source?.items || [], wishlistId: source?.id || null });
      }
      if (ref.searchParams.get("fail") === "load") return json({ error: "Fixture outage" }, 503);
      const session = url.searchParams.get("sessionId");
      if (!lists.has(session)) lists.set(session, { id: `fixture-${lists.size}`, items: [] });
      const list = lists.get(session);
      return json({ items: list.items, wishlistId: list.id });
    }
    if (url.pathname === "/cart/add.js") { cart = [{ variant_id: 11, quantity: 1 }]; return json({ items: cart }); }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Core wishlist fixture</title><link rel="stylesheet" href="/assets/wishlist.css"><style>body{margin:24px;font:16px Arial}#wishlist-grid-container{max-width:900px;margin:auto}#fixture-chat{position:fixed;right:24px;bottom:24px;width:70px;height:70px;z-index:2147483646}</style><main><div id="wishlist-grid-container"></div></main><button id="fixture-chat" aria-label="Fixture chat">Chat</button><script>
      window.wishlist_shop_domain='fixture.myshopify.com';window.wishlist_currency_iso='CAD';window.wishlist_locale_iso='en-CA';window.wishlist_root_url='/';
      window.fixtureAlerts=[];window.alert=message=>window.fixtureAlerts.push(message);
      const params=new URL(location.href).searchParams;
      if(params.get('fixture')==='source')localStorage.setItem('wishlist_session_id',${JSON.stringify(sourceSession)});
      if(params.get('fail')==='clipboard')Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw new DOMException('Fixture denied','NotAllowedError')}},configurable:true});
      if(params.get('fail')==='native')Object.defineProperty(navigator,'share',{value:async()=>{throw new DOMException('Fixture denied','NotAllowedError')},configurable:true});
    </script>${scripts}`);
  } catch (error) { res.statusCode = 500; res.end(`Synthetic fixture error: ${error.message}`); }
});
server.listen(4185, "127.0.0.1", () => console.log("Core fixture: http://127.0.0.1:4185/pages/wishlist?fixture=source (optional fail=load,import,clipboard,native)"));
