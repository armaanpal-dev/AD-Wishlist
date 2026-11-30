(function () {
  if (window.wishlistMarket) return;
  function root() {
    const value = window.Shopify?.routes?.root || window.wishlist_root_url || "/";
    const normalized = value.endsWith("/") ? value : value + "/";
    return /^\/(?:[A-Za-z0-9-]+\/)*$/.test(normalized) ? normalized : "/";
  }
  function format(price, currency = window.wishlist_currency_iso) {
    if (price == null || !Number.isFinite(price) || price < 0 || !/^[A-Z]{3}$/.test(currency || "")) return "Price unavailable";
    try { return new Intl.NumberFormat(window.wishlist_locale_iso || undefined, { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(price / 100); } catch { return "Price unavailable"; }
  }
  async function hydrate(items) {
    let currency = window.wishlist_currency_iso;
    try {
      const response = await fetch(root() + "cart.js", { credentials: "same-origin", signal: AbortSignal.timeout(5000) });
      const cart = response.ok ? await response.json() : null;
      if (/^[A-Z]{3}$/.test(cart?.currency || "")) currency = cart.currency;
    } catch { /* Liquid presentment currency remains the safe fallback. */ }
    if (/^[A-Z]{3}$/.test(currency || "")) window.wishlist_currency_iso = currency;
    const handles = [...new Set(items.map(item => item.variantItem?.product_handle).filter(handle => typeof handle === "string" && handle.length <= 255))];
    const products = new Map(); let offset = 0;
    await Promise.all(Array.from({ length: Math.min(6, handles.length) }, async () => {
      while (offset < handles.length) {
        const handle = handles[offset++];
        try { const response = await fetch(root() + `products/${encodeURIComponent(handle)}.js`, { credentials: "same-origin", signal: AbortSignal.timeout(5000) }); if (response.ok) products.set(handle, await response.json()); } catch { /* Never invent a converted fallback price. */ }
      }
    }));
    return items.map(item => {
      const data = item.variantItem || {}, product = products.get(data.product_handle), variant = product?.variants?.find(row => String(row.id) === String(item.variantId));
      const price = variant && Number.isSafeInteger(variant.price) && variant.price >= 0 ? variant.price : null;
      const tags = Array.isArray(product?.tags) ? product.tags : typeof product?.tags === "string" ? product.tags.split(",") : data.tags || [];
      return { ...item, price, currency, compare_at_price: variant?.compare_at_price || null, available: variant?.available ?? data.available,
        hasSaleTag: Array.isArray(tags) && tags.some(tag => String(tag).trim().toLowerCase() === "sale"),
        variantItem: { ...data, price, available: variant?.available ?? data.available }, marketPrice: format(price, currency) };
    });
  }
  window.wishlistMarket = { root, format, hydrate };
})();
