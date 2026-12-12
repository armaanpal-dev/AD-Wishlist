// Local synthetic store. Runs the real theme snippet without Shopify/customer data.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../extensions/theme-extension/snippets/wishlistIconInProducts.liquid", import.meta.url), "utf8");
const snippet = source.replace(/window\.pageDataMap = window\.pageDataMap \|\| \{[\s\S]*?\n {4}\};/, "window.pageDataMap = {};")
  .replace(/\{\{ shop.permanent_domain \}\}/g, "fixture.myshopify.com")
  .replace(/\{\{ customer.tags[^}]*\}\}/g, "[]")
  .replace(/\{\{ request.locale.primary \}\}/g, "true")
  .replace(/\{\{[^}]*\}\}/g, "");
const state = { writes: [], products: [], failProduct: false, failSave: false, delay: false, items: [] };
const product = handle => ({ id: handle === "alpha" ? 1 : handle === "beta" ? 2 : 3, handle,
  title: `Fixture ${handle}`, featured_image: null,
  variants: [{ id: handle === "alpha" ? 11 : handle === "beta" ? 21 : 31, price: 1200, available: true },
    { id: handle === "alpha" ? 12 : handle === "beta" ? 22 : 32, price: 1300, available: true }],
});
const card = (handle, swatch = false) => `<article class="product-card" id="${handle}"><div class="product-image"><a href="/products/${handle}${swatch ? "?variant=22" : ""}">${handle} product</a></div></article>`;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:4186");
  const json = (body, status = 200) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  if (url.pathname === "/fixture-state") return json(state);
  if (url.pathname === "/fixture-control" && req.method === "POST") {
    let body = ""; for await (const chunk of req) body += chunk;
    Object.assign(state, JSON.parse(body)); return json({ ok: true });
  }
  if (/\/products\/[^/]+\.js$/.test(url.pathname)) {
    state.products.push(url.pathname);
    if (state.failProduct) return json({ error: "Fixture product outage" }, 503);
    return json(product(url.pathname.split("/").pop().replace(/\.js$/, "")));
  }
  if (url.pathname.endsWith("/customization")) return json({});
  if (url.pathname.endsWith("/plan-status")) return json({ isExceeded: false });
  if (url.pathname.endsWith("/wishlist")) {
    if (req.method === "POST") {
      let body = ""; for await (const chunk of req) body += chunk;
      const data = JSON.parse(body); state.writes.push(data);
      if (state.delay) await new Promise(resolve => setTimeout(resolve, 350));
      if (state.failSave) return json({ error: "Fixture quota reached" }, 403);
      state.items = state.items.filter(item => item.variantId !== data.variantId);
      if (data.status === "added") state.items.push({ variantId: data.variantId, variantItem: data.variantItem });
    }
    return json({ success: true, items: state.items });
  }
  if (url.pathname.endsWith("/handle/wishlist/page")) return json({ ok: true });
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Product-card regression fixture</title>
    <style>body{font:16px Arial;margin:24px}.products{display:flex;flex-wrap:wrap;gap:24px}.product-card{width:240px;height:200px;border:1px solid #ddd;position:relative}.product-image{height:180px;position:relative}.product-image a{display:block;padding:60px 20px}.product-image a:after{content:'';position:absolute;inset:0;z-index:2}</style>
    <header><div class="header__icons"></div></header>
    <main><h1>Product-card regression fixture</h1><form action="/cart/add"><input type="hidden" name="id" value="999"></form>
    <div class="products">${card("alpha")}${card("beta", true)}</div>
    <section class="shopify-section-main-product"><form action="/cart/add"><input type="hidden" name="id" value="32"><button name="add" type="submit">Add to cart</button></form><a href="/products/gamma">Gamma product</a></section>
    <button id="append-card" type="button">Load another product</button></main>
    <script>window.Shopify={routes:{root:'/fr/'}};window.fixtureThemeClicks=0;
    document.querySelector('.products').addEventListener('click',event=>{window.fixtureThemeClicks++;event.stopPropagation();event.preventDefault()});
    document.querySelector('#append-card').onclick=()=>document.querySelector('.products').insertAdjacentHTML('beforeend',${JSON.stringify(card("gamma"))});</script>
    ${snippet}</html>`);
});
server.listen(4186, "127.0.0.1", () => console.log("Product-card fixture: http://127.0.0.1:4186/products/gamma"));
