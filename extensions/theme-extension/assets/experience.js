(function () {
  if (window.wishlistExperienceLoaded) return;
  window.wishlistExperienceLoaded = true;
  const API = "/apps/wishlist";
  let lists = [], items = [], selected = "", shared = false;
  let hidePrices = false;
  let cartAllowed = true, loginRequired = false;
  let recommendationsEnabled = false, suggestionPromise = null;
  let guestCaptureEnabled = false;
  const selectedCompare = new Set();
  let dialog, content, feedback;
  const element = (tag, text, attrs = {}) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  };
  const session = () => {
    let value = localStorage.getItem("wishlist_session_id");
    if (!value) { value = "guest_" + crypto.randomUUID(); localStorage.setItem("wishlist_session_id", value); }
    return value;
  };
  async function request(path, body) {
    const response = await fetch(API + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: session(), ...body }) } : undefined);
    const json = await response.json();
    if (!response.ok || json.error) throw new Error(json.error || "Unable to update wishlist. Please try again.");
    return json;
  }
  const notify = text => { feedback.textContent = text; };
  const button = (text, action) => {
    const node = element("button", text, { type: "button" });
    node.addEventListener("click", async () => {
      node.disabled = true;
      try { await action(); } catch (error) { notify(error.message); }
      finally { node.disabled = false; }
    });
    return node;
  };
  const changed = () => {
    // Existing renderer and header own their caches; ask them to reconcile server state.
    window.dispatchEvent(new CustomEvent("wishlist:changed"));
    document.dispatchEvent(new CustomEvent("wishlist:changed"));
    document.dispatchEvent(new CustomEvent("wishlist:updated"));
  };
  async function load() {
    const token = new URL(location.href).searchParams.get("list_token");
    const data = await request(token ? `/lists?token=${encodeURIComponent(token)}` : `/lists?sessionId=${encodeURIComponent(session())}`);
    shared = Boolean(data.shared);
    if (shared) { lists = [{ ...data.shared, id: "shared" }]; selected = "shared"; items = data.shared.entries.map((entry, i) => ({ ...entry.item, id: String(i), registryEntryId: entry.id, desired: entry.desired, purchased: entry.purchased || 0 })); }
    else { lists = data.lists; items = data.items; if (selected && !lists.some(list => list.id === selected)) selected = ""; }
    suggestionPromise = null;
    render();
  }
  async function mutate(body) { await request("/lists", body); await load(); }
  function shareLinks(list) {
    const box = element("div", null, { class: "wg-experience-actions" });
    const url = new URL("/pages/wishlist", location.origin);
    url.searchParams.set("list_token", list.shareToken);
    box.append(button("Copy link", async () => { await navigator.clipboard.writeText(url.href); notify("Link copied."); }));
    if (navigator.share) box.append(button("Share", async () => { try { await navigator.share({ title: list.name, url: url.href }); } catch (error) { if (error.name !== "AbortError") throw error; } }));
    for (const [label, href] of [["WhatsApp", `https://wa.me/?text=${encodeURIComponent(list.name + " " + url.href)}`], ["Facebook", `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url.href)}`], ["Email", `mailto:?subject=${encodeURIComponent(list.name)}&body=${encodeURIComponent(url.href)}`], ["SMS", `sms:?body=${encodeURIComponent(url.href)}`]]) box.append(element("a", label, { href, target: "_blank", rel: "noopener noreferrer" }));
    return box;
  }
  function comparison(rows) {
    const wrapper = element("div", null, { class: "wg-experience-comparison" });
    const table = element("table");
    for (const [label, fn] of [["Product", item => item.variantItem.product_title], ["Variant", item => item.variantItem.variant_title], ...(!hidePrices ? [["Price", item => item.variantItem.price != null ? (item.variantItem.price / 100).toFixed(2) : "Unknown"]] : []), ["Availability", item => item.variantItem.available ? "In stock" : "Sold out"]]) {
      const tr = element("tr"); tr.append(element("th", label, { scope: "row" })); rows.forEach(item => tr.append(element("td", fn(item)))); table.append(tr);
    }
    wrapper.append(table); return wrapper;
  }
  function render() {
    content.replaceChildren();
    const list = lists.find(row => row.id === selected);
    if (!shared) {
      const select = element("select", null, { "aria-label": "Choose wishlist" });
      select.append(element("option", "All saved products", { value: "" }));
      lists.forEach(row => select.append(element("option", row.name, { value: row.id })));
      select.value = selected; select.addEventListener("change", () => { selected = select.value; selectedCompare.clear(); render(); }); content.append(select);
      const form = element("form", null, { class: "wg-experience-actions" });
      const name = element("input", null, { placeholder: "New list name", "aria-label": "New list name", maxlength: 80, required: true });
      const kind = element("select", null, { "aria-label": "List type" });
      for (const [value, label] of [["favorites", "Favorites"], ["wedding", "Wedding registry"], ["bridal", "Bridal registry"], ["birthday", "Birthday registry"], ["baby", "Baby shower registry"], ["gift", "Gift ideas"]]) kind.append(element("option", label, { value }));
      const submit = element("button", "Create list", { type: "submit" }); form.append(name, kind, submit);
      form.addEventListener("submit", async event => { event.preventDefault(); submit.disabled = true; try { await mutate({ action: "create", name: name.value, kind: kind.value }); } catch (error) { notify(error.message); } finally { submit.disabled = false; } }); content.append(form);
    }
    if (list) {
      content.append(element("h3", list.name));
      if (!shared) {
        const rename = element("form", null, { class: "wg-experience-actions" });
        const name = element("input", null, { value: list.name, "aria-label": "Rename list", maxlength: 80, required: true });
        const save = element("button", "Rename", { type: "submit" }); rename.append(name, save); rename.addEventListener("submit", async e => { e.preventDefault(); save.disabled = true; try { await mutate({ action: "rename", listId: list.id, name: name.value }); } catch (error) { notify(error.message); } finally { save.disabled = false; } }); content.append(rename);
        content.append(button(list.visibility === "public" ? "Make private" : "Make public", () => mutate({ action: list.visibility === "public" ? "private" : "publish", listId: list.id })));
        if (list.visibility === "public") { content.append(shareLinks(list)); content.append(button("Replace share link", () => mutate({ action: "rotate", listId: list.id }))); }
        content.append(button("Delete list", async () => { if (window.confirm(`Delete “${list.name}”? Saved products will remain in your wishlist.`)) await mutate({ action: "delete", listId: list.id }); }));
      }
    }
    const rows = shared ? items : list ? items.filter(item => list.entries.some(entry => entry.itemId === item.id)) : items;
    if (!rows.length) content.append(element("p", "No saved products in this list yet."));
    rows.forEach(item => {
      const card = element("article", null, { class: "wg-experience-card" });
      const data = item.variantItem || {};
      const url = `/products/${encodeURIComponent(data.product_handle || "")}?variant=${encodeURIComponent(item.variantId)}`;
      card.append(element("a", data.product_title || "View product", { href: url }), element("p", data.variant_title || ""));
      if (!shared) {
        const label = element("label", "Compare ");
        const check = element("input", null, { type: "checkbox", "aria-label": `Compare ${data.product_title || "product"}` }); check.checked = selectedCompare.has(item.id);
        check.addEventListener("change", () => { if (check.checked && selectedCompare.size >= 4) { check.checked = false; notify("Compare up to four products."); return; } if (check.checked) selectedCompare.add(item.id); else selectedCompare.delete(item.id); render(); }); label.append(check); card.append(label);
        if (list) {
          const entry = list.entries.find(row => row.itemId === item.id);
          if (list.kind !== "favorites") card.append(element("p", `Purchased through this list: ${entry.purchased || 0} of ${entry.desired} requested.`));
          const quantity = element("input", null, { type: "number", min: 1, max: 100, value: entry.desired, "aria-label": "Desired quantity" });
          card.append(quantity, button("Save quantity", () => mutate({ action: "add", listId: list.id, itemId: item.id, desired: Number(quantity.value) })), button("Remove from list", () => mutate({ action: "remove", listId: list.id, itemId: item.id })));
        } else if (lists.length) {
          const destination = element("select", null, { "aria-label": `List for ${data.product_title || "product"}` }); lists.forEach(row => destination.append(element("option", row.name, { value: row.id })));
          card.append(destination, button("Add to list", () => mutate({ action: "add", listId: destination.value, itemId: item.id })));
        }
      } else card.append(element("p", `Requested: ${item.desired}. Purchased through this list: ${item.purchased || 0}.`));
      const giftEntry = list?.kind !== "favorites" ? (shared ? item.registryEntryId : list?.entries?.find(row => row.itemId === item.id)?.id) : null;
      const filled = Boolean(shared && list.kind !== "favorites" && item.purchased >= item.desired);
      const cartButton = button(filled ? "Requested quantity reached" : data.available === false ? "Sold out" : "Add to cart", async () => {
        const properties = { ...(!shared ? { _eventType: "PURCHASE", _wishlistId: item.wishlistId } : {}), ...(giftEntry ? { _wgRegistryEntry: giftEntry } : {}) };
        const campaignToken = !shared && await window.wishlistCampaignToken?.(item.wishlistId);
        if (campaignToken) properties._wgCampaignTouch = campaignToken;
        const response = await fetch("/cart/add.js", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: [{ id: item.variantId, quantity: 1, properties }] }) });
        if (!response.ok) throw new Error("Unable to add this item to cart.");
        document.dispatchEvent(new CustomEvent("cart:refresh")); notify("Added to cart.");
      });
      cartButton.disabled = data.available === false || filled;
      if (cartAllowed) card.append(cartButton);
      else card.append(element("a", loginRequired ? "Log in to add to cart" : "View product", { href: loginRequired ? "/account/login" : url }));
      content.append(card);
    });
    const compare = rows.filter(item => selectedCompare.has(item.id));
    if (compare.length > 1) content.append(comparison(compare));
    if (!shared) {
      renderRecent();
      if (recommendationsEnabled) {
        const region = element("section", null, { class: "wg-experience-recommendations", "aria-label": "Recommended products" });
        content.append(region); renderSuggestions(region);
      }
    }
  }
  async function renderSuggestions(region) {
    try {
      const root = window.Shopify?.routes?.root || "/";
      suggestionPromise ||= (async () => {
        const result = await request(`/recommendations?sessionId=${encodeURIComponent(session())}`);
        const groups = [];
        const together = await Promise.all((result.recommendations || []).map(async row => {
          const response = await fetch(`${root}products/${encodeURIComponent(row.handle)}.js`);
          if (!response.ok) return null;
          const product = await response.json();
          return product.available ? { handle: product.handle, title: product.title } : null;
        }));
        if (together.some(Boolean)) groups.push({ title: "Inspired by saved products", products: together.filter(Boolean) });
        if (result.sourceProductId) for (const intent of ["related", "complementary"]) {
          const response = await fetch(`${root}recommendations/products.json?product_id=${encodeURIComponent(result.sourceProductId)}&limit=4&intent=${intent}`);
          if (!response.ok) continue;
          const json = await response.json();
          const savedIds = new Set(items.map(item => item.productId));
          const products = (json.products || []).filter(product => product.available && !savedIds.has(String(product.id)));
          if (products.length) groups.push({ title: intent === "complementary" ? "Complete the look" : "You may also like", products });
        }
        return groups;
      })();
      const groups = await suggestionPromise;
      if (!region.isConnected) return;
      const seen = new Set();
      for (const group of groups) {
        const products = group.products.filter(product => !seen.has(product.handle));
        if (!products.length) continue;
        region.append(element("h3", group.title));
        const links = element("div", null, { class: "wg-experience-actions" });
        for (const product of products) { seen.add(product.handle); links.append(element("a", product.title, { href: `${root}products/${encodeURIComponent(product.handle)}` })); }
        region.append(links);
      }
    } catch { /* Suggestions are optional; saving and list management remain usable. */ }
  }
  function renderRecent() {
    let recent = []; try { recent = JSON.parse(localStorage.getItem("wishlist_recently_viewed") || "[]"); } catch { /* Ignore corrupt optional browser data. */ }
    if (!Array.isArray(recent) || !recent.length) return;
    content.append(element("h3", "Recently viewed"));
    const links = element("div", null, { class: "wg-experience-actions" });
    recent.filter(row => typeof row.handle === "string").slice(0, 12).forEach(row => links.append(element("a", row.title || row.handle, { href: `/products/${encodeURIComponent(row.handle)}` }))); content.append(links);
  }
  async function open() {
    if (!dialog.open) dialog.showModal();
    notify("Loading wishlist…");
    try { await load(); notify(""); } catch (error) { notify(error.message); }
  }
  function showGuestCapture() {
    if (!guestCaptureEnabled || window.wishlist_experience_customer?.id || document.querySelector("#wg-guest-dialog[open]")) return;
    let capture = document.getElementById("wg-guest-dialog");
    if (!capture) {
      capture = element("dialog", null, { id: "wg-guest-dialog", class: "wg-experience", "aria-labelledby": "wg-guest-title" });
      capture.append(element("h2", "Keep your wishlist", { id: "wg-guest-title" }));
      const close = element("button", "Continue shopping", { type: "button" }); close.addEventListener("click", () => capture.close()); capture.append(close);
      capture.append(element("p", "Sign in through Shopify to keep your saved products across devices."));
      const form = document.getElementById("wg-guest-capture-form");
      if (form) { form.hidden = false; capture.append(form); }
      const login = new URL("/customer_authentication/login", location.origin);
      login.searchParams.set("return_to", (window.Shopify?.routes?.root || "/") + "pages/wishlist");
      capture.append(element("a", "Sign in to save across devices", { href: login.href }));
      document.body.append(capture);
    }
    // Avoid stacked modal dialogs; the shopper can reopen wishlist management later.
    if (dialog?.open) dialog.close();
    capture.showModal();
  }
  async function boot() {
    const config = await request("/customization");
    recommendationsEnabled = Boolean(config.recommendationsEnabled);
    guestCaptureEnabled = Boolean(config.guestCaptureEnabled);
    const customer = window.wishlist_experience_customer || {};
    hidePrices = Boolean(config.hidePriceGuest && !customer.id);
    if (config.storeType === "wholesale") {
      loginRequired = !customer.id;
      let tags = []; try { tags = JSON.parse(config.allowCustomer || "[]"); } catch { /* Missing allowed tags deny cart access. */ }
      cartAllowed = Boolean(customer.id && Array.isArray(tags) && (customer.tags || []).some(tag => tags.some(allowed => String(allowed).toLowerCase() === String(tag).toLowerCase())));
    }
    if (config.customCss) { const style = element("style"); style.textContent = config.customCss; document.head.append(style); }
    document.documentElement.classList.toggle("wg-sticky-mobile", Boolean(config.stickyMobile));
    dialog = element("dialog", null, { class: "wg-experience", "aria-labelledby": "wg-experience-title" });
    dialog.append(element("h2", "My Wishlists", { id: "wg-experience-title" }), button("Close", () => dialog.close()));
    feedback = element("p", "", { role: "status", "aria-live": "polite" }); content = element("div"); dialog.append(feedback, content); document.body.append(dialog);
    if (guestCaptureEnabled && !customer.id) {
      dialog.append(button("Keep wishlist across devices", showGuestCapture));
      document.addEventListener("wishlist:saved", () => {
        try { if (sessionStorage.getItem("wg-guest-prompted")) return; sessionStorage.setItem("wg-guest-prompted", "1"); } catch { return; }
        showGuestCapture();
      });
      if (document.querySelector("#wg-guest-capture-form [role=alert], #wg-guest-capture-form [role=status]")) showGuestCapture();
    }
    if (config.floatingLauncher) {
      const launcher = button("♡ Wishlist", () => config.wishlistDrawer ? open() : location.assign("/pages/wishlist")); launcher.className = "wg-experience-launcher"; document.body.append(launcher);
    }
    if (document.querySelector("#wishlist-grid-container")) {
      const manage = button("Manage lists, gifts & compare", open); manage.className = "wg-experience-manage"; document.querySelector("#wishlist-grid-container").before(manage);
    }
    if (new URL(location.href).searchParams.has("list_token")) await open();
    if (location.pathname.startsWith("/cart")) await cartSaveButtons();
    const match = location.pathname.match(/\/products\/([^/]+)/);
    if (match) {
      const response = await fetch(`/products/${encodeURIComponent(decodeURIComponent(match[1]))}.js`);
      if (response.ok) {
        const product = await response.json();
        let recent = []; try { recent = JSON.parse(localStorage.getItem("wishlist_recently_viewed") || "[]"); } catch { /* Optional cache. */ }
        if (!Array.isArray(recent)) recent = [];
        localStorage.setItem("wishlist_recently_viewed", JSON.stringify([{ handle: product.handle, title: product.title }, ...recent.filter(row => row.handle !== product.handle)].slice(0, 12)));
        const viewKey = `wishlist_view_${product.id}`;
        if (!sessionStorage.getItem(viewKey) && product.variants?.length) {
          const variant = product.variants.find(row => String(row.id) === new URL(location.href).searchParams.get("variant")) || product.variants[0];
          await request("/activity", { productId: String(product.id), variantId: String(variant.id) }); sessionStorage.setItem(viewKey, "1");
        }
      }
    }
  }
  async function cartSaveButtons() {
    const response = await fetch("/cart.js"); if (!response.ok) return;
    const cart = await response.json();
    const region = element("section", null, { class: "wg-experience-cart" }); region.append(element("h2", "Save for later"));
    for (const item of cart.items) region.append(button(`Save ${item.product_title} for later`, async () => {
      await request("/wishlist", { status: "added", productId: String(item.product_id), variantId: String(item.variant_id) });
      const removal = await fetch("/cart/change.js", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.key, quantity: 0 }) });
      if (!removal.ok) throw new Error("Saved to wishlist. Cart removal failed; the item remains in your cart.");
      changed(); location.reload();
    }));
    const main = document.querySelector("main") || document.body; main.append(region);
  }
  const start = () => boot().catch(error => { if (feedback) notify(error.message); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true }); else start();
})();
