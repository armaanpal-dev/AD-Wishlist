/* global globalThis */
(function () {
  // The Wishlist Page block and the app-embed fallback may both load this asset.
  if (window.__adWishlistPageAssetLoaded) return;
  window.__adWishlistPageAssetLoaded = true;

  const WISHLIST_KEY = "shopify_wishlist";
  const SESSION_KEY = "wishlist_session_id";
  // Market and language prefix, for example "/" or "/fr/".
  const STORE_ROOT = (window.wishlist_root_url || "/").replace(/\/?$/, "/");
  const APP_URL = `${STORE_ROOT}apps/wishlist`;
  // Browsers that block storage throw on every access. Keep the page working from memory.
  const localStorage = window.__adWishlistStorage = window.__adWishlistStorage || (() => {
    try {
      const store = globalThis.localStorage;
      store.setItem("wishlist_storage_test", "1");
      store.removeItem("wishlist_storage_test");
      return store;
    } catch {
      const memory = new Map();
      return { getItem: key => memory.has(key) ? memory.get(key) : null, setItem: (key, value) => { memory.set(key, String(value)); }, removeItem: key => { memory.delete(key); } };
    }
  })();
  // Keep store links inside the shopper's language and market.
  const storeLink = path => STORE_ROOT !== "/" && /^\/(?!\/)/.test(path) && !path.startsWith(STORE_ROOT) ? STORE_ROOT + path.slice(1) : path;
  const SHOP =
    window.wishlist_shop_domain ||
    (window.Shopify && window.Shopify.shop) ||
    "";
  const CUSTOMER_ID = window.wishlist_customer_id || null;

  const LAST_CUSTOMER_KEY = "wishlist_last_customer_id";

  const getSessionId = () => {
    let sid = localStorage.getItem(SESSION_KEY);
    if (!sid) {
      sid = "guest_" + crypto.randomUUID();
      localStorage.setItem(SESSION_KEY, sid);
    }
    return sid;
  };

  const checkCustomerSession = () => {
    const lastCustomerId = localStorage.getItem(LAST_CUSTOMER_KEY);
    const currentCustId = CUSTOMER_ID ? CUSTOMER_ID.toString() : "";

    // Case A: Customer Logged Out
    if (lastCustomerId && !currentCustId) {
      console.log("[Wishlist] Customer Logout Detected! Clearing session & storage.");
      localStorage.removeItem(WISHLIST_KEY);
      localStorage.removeItem(WISHLIST_KEY + "_handles");
      localStorage.removeItem("shopify_wishlist_data");
      localStorage.removeItem(LAST_CUSTOMER_KEY);
      localStorage.removeItem(SESSION_KEY);
      return getSessionId();
    }
    // Case B: Customer Switched
    else if (currentCustId && lastCustomerId && lastCustomerId !== currentCustId) {
      console.log("[Wishlist] Customer Switch Detected! Clearing previous cached items.");
      localStorage.removeItem(WISHLIST_KEY);
      localStorage.removeItem(WISHLIST_KEY + "_handles");
      localStorage.removeItem("shopify_wishlist_data");
      localStorage.setItem(LAST_CUSTOMER_KEY, currentCustId);
    }
    // Case C: Customer Logged In
    else if (currentCustId) {
      localStorage.setItem(LAST_CUSTOMER_KEY, currentCustId);
    }
    return getSessionId();
  };

  let currentCartIds = [];
  let currentWishlistId = null;
  const pendingRemovals = new Set();
  let customConfig = {
    wishlistPageTitle: "My Wishlist",
    wishlistPageTitleAlignment: "center",
    wishlistPageBtnLabel: "Add to Cart",
    wishlistPageAddedBtnLabel: "Added to Cart",
    wishlistPageBtnBgColor: "#000000",
    wishlistPageAddedBtnBgColor: "#4CAF50",
    wishlistPageBtnTextColor: "#ffffff",
    wishlistPageRemoveIconColor: "#ff4d4d",
    emptyWishlistText: "Your wishlist is empty.",
    emptyWishlistTextColor: "#555555",
    shopNowBtnText: "Shop Now",
    shopNowBtnUrl: "/collections/all",
    shopNowBtnBgColor: "#000000",
    shopNowBtnTextColor: "#ffffff",
    productCardGridMobile: 2,
    productCardGridTablet: 3,
    productCardGridDesktop: 4,
    productCardGridGap: 16,
    productCardBorderColor: "#e8e8e8",
    productCardBorderStyle: "solid",
    productCardBorderWidth: 1,
    productCardBorderRadius: 8,
    wishlistPageCardMaxWidth: 320,
    wishlistPageImageRatio: "square",
    wishlistPageImageFit: "contain",
    wishlistPageCardBgColor: "#ffffff",
    wishlistPageCardTextColor: "#202223",
  };

  function safeCssColor(value, fallback) {
    return /^#[0-9a-f]{6}$/i.test(String(value || "")) ? value : fallback;
  }

  function boundedStyleInteger(value, fallback, min, max) {
    const number = Number.parseInt(value, 10);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
  }

  function getWishlistGridStyle(itemCount) {
    const bounded = boundedStyleInteger;
    const columns = [
      bounded(customConfig.productCardGridMobile, 2, 1, 2),
      bounded(customConfig.productCardGridTablet, 3, 2, 4),
      bounded(customConfig.productCardGridDesktop, 4, 2, 5),
    ].map(value => Math.max(1, Math.min(value, Math.max(1, itemCount))));
    const cardWidth = bounded(customConfig.wishlistPageCardMaxWidth, 320, 220, 420);
    const gap = bounded(customConfig.productCardGridGap, 16, 4, 32);
    const borderWidth = bounded(customConfig.productCardBorderWidth, 1, 0, 8);
    const borderRadius = bounded(customConfig.productCardBorderRadius, 8, 0, 32);
    const borderStyle = ["solid", "dashed", "dotted", "none"].includes(customConfig.productCardBorderStyle)
      ? customConfig.productCardBorderStyle : "solid";
    const ratio = { square: "1 / 1", portrait: "4 / 5", landscape: "4 / 3" }[customConfig.wishlistPageImageRatio] || "1 / 1";
    const fit = ["contain", "cover"].includes(customConfig.wishlistPageImageFit) ? customConfig.wishlistPageImageFit : "contain";
    const width = cols => `${cols * cardWidth + Math.max(0, cols - 1) * gap}px`;
    return `--grid-mobile:${columns[0]};--grid-tablet:${columns[1]};--grid-desktop:${columns[2]};--grid-gap:${gap}px;--wishlist-grid-width-mobile:${width(columns[0])};--wishlist-grid-width-tablet:${width(columns[1])};--wishlist-grid-width-desktop:${width(columns[2])};--wishlist-card-max-width:${cardWidth}px;--wishlist-image-ratio:${ratio};--wishlist-image-fit:${fit};--wishlist-card-bg:${safeCssColor(customConfig.wishlistPageCardBgColor, "#ffffff")};--wishlist-card-text:${safeCssColor(customConfig.wishlistPageCardTextColor, "#202223")};--wishlist-card-border-color:${safeCssColor(customConfig.productCardBorderColor, "#e8e8e8")};--wishlist-card-border-style:${borderStyle};--wishlist-card-border-width:${borderWidth}px;--wishlist-card-border-radius:${borderRadius}px;`;
  }

  function applyCustomizationProperties(data) {
    if (!data) return;
    const root = document.documentElement;
    if (data.wishlistPageBtnBgColor)
      root.style.setProperty(
        "--wishlist-page-btn-bg",
        data.wishlistPageBtnBgColor,
      );
    if (data.wishlistPageBtnTextColor)
      root.style.setProperty(
        "--wishlist-page-btn-text",
        data.wishlistPageBtnTextColor,
      );
    if (data.wishlistPageAddedBtnBgColor)
      root.style.setProperty(
        "--wishlist-page-added-bg",
        data.wishlistPageAddedBtnBgColor,
      );
    if (data.wishlistPageRemoveIconColor)
      root.style.setProperty(
        "--wishlist-page-remove-color",
        data.wishlistPageRemoveIconColor,
      );
    const styleColors = {
      "--wishlist-page-bg": data.wishlistPageBgColor,
      "--wishlist-share-dialog-bg": data.shareDialogBgColor,
      "--wishlist-share-dialog-text": data.shareDialogTextColor,
      "--wishlist-share-dialog-button-bg": data.shareDialogButtonBgColor,
      "--wishlist-share-dialog-button-text": data.shareDialogButtonTextColor,
      "--wishlist-pdp-btn-font-size": `${boundedStyleInteger(data.pdpBtnFontSize, 14, 10, 24)}px`,
      "--wishlist-pdp-btn-font-weight": boundedStyleInteger(data.pdpBtnFontWeight, 600, 300, 800),
      "--wishlist-page-title-size": `${boundedStyleInteger(data.wishlistPageTitleFontSize, 32, 18, 56)}px`,
      "--wishlist-page-title-weight": boundedStyleInteger(data.wishlistPageTitleFontWeight, 600, 300, 800),
      "--wishlist-page-text-size": `${boundedStyleInteger(data.wishlistPageTextFontSize, 14, 10, 24)}px`,
      "--wishlist-page-text-weight": boundedStyleInteger(data.wishlistPageTextFontWeight, 400, 300, 700),
      "--wishlist-card-icon-bg": data.cardIconBgColor,
      "--wishlist-card-icon-inactive": data.cardIconInactiveColor,
      "--wishlist-card-icon-size": `${boundedStyleInteger(data.cardIconSize, 22, 16, 40)}px`,
    };
    Object.entries(styleColors).forEach(([name, value]) => {
      if (value !== undefined) {
        const isColor = name.endsWith("-bg") || name.endsWith("-text") || name.endsWith("-inactive");
        root.style.setProperty(name, isColor ? safeCssColor(value, "#ffffff") : value);
      }
    });
    if (data.shareBtnBgColor)
      root.style.setProperty("--wishlist-share-bg", data.shareBtnBgColor);
    if (data.shareBtnIconColor)
      root.style.setProperty("--wishlist-share-icon", data.shareBtnIconColor);

    const pos = data.shareBtnPosition || "bottom-right";
    const offsetX =
      (data.shareBtnOffsetX !== undefined ? data.shareBtnOffsetX : 30) + "px";
    const offsetY =
      (data.shareBtnOffsetY !== undefined ? data.shareBtnOffsetY : 30) + "px";

    if (pos.includes("top")) {
      root.style.setProperty("--wishlist-share-top", offsetY);
      root.style.setProperty("--wishlist-share-bottom", "auto");
    } else {
      root.style.setProperty("--wishlist-share-bottom", offsetY);
      root.style.setProperty("--wishlist-share-top", "auto");
    }

    if (pos.includes("left")) {
      root.style.setProperty("--wishlist-share-left", offsetX);
      root.style.setProperty("--wishlist-share-right", "auto");
    } else {
      root.style.setProperty("--wishlist-share-right", offsetX);
      root.style.setProperty("--wishlist-share-left", "auto");
    }
    root.style.setProperty(
      "--wishlist-page-font",
      data.wishlistPageFont || "inherit",
    );
    const cssId = "wishlist-growth-custom-css";
    document.getElementById(cssId)?.remove();
    if (typeof data.customCss === "string" && data.customCss.length <= 20000 && !/@import|url\s*\(|expression\s*\(|<\/?style\b/i.test(data.customCss)) {
      const customStyle = document.createElement("style");
      customStyle.id = cssId;
      customStyle.textContent = data.customCss;
      document.head.append(customStyle);
    }
    root.style.setProperty("--grid-mobile", data.productCardGridMobile ?? 2);
    root.style.setProperty("--grid-tablet", data.productCardGridTablet ?? 3);
    root.style.setProperty("--grid-desktop", data.productCardGridDesktop ?? 4);
    root.style.setProperty("--grid-gap", (data.productCardGridGap ?? 16) + "px");
  }

  // Instant hydration of customConfig from localStorage
  try {
    const cachedCfg = localStorage.getItem("wishlist_custom_config");
    if (cachedCfg) {
      customConfig = Object.assign({}, customConfig, JSON.parse(cachedCfg));
      applyCustomizationProperties(customConfig);
    }
  } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }

  function getTranslation(key, customVal) {
    if (window.wishlist_is_primary_locale) {
      return customVal;
    }
    const translations = window.wishlist_translations || {};
    const trans = translations[key];
    if (trans && !trans.includes("translation missing")) {
      return trans;
    }
    return customVal;
  }

  function updateHeaderCartCount(count) {
    const itemCount = parseInt(count);
    if (isNaN(itemCount)) return;

    // Expand selectors to catch all standard, custom, and Web Component theme cart badge elements
    const countSelectors = [
      ".cart-count",
      "[data-cart-count]",
      ".cart-count-bubble span:not(.visually-hidden)",
      ".cart-count-bubble",
      ".header__cart-count",
      ".site-header__cart-count",
      ".cart-link__bubble",
      ".cart-bubble",
      ".cart-badge",
      ".cart-icon-bubble span:not(.visually-hidden)",
      'a[href*="/cart"] span',
      'a[href*="/cart"] [class*="count"]',
      'a[href*="/cart"] [class*="bubble"]',
      'a[href*="/cart"] [class*="badge"]',
      'button[aria-controls*="cart"] span',
      'button[aria-controls*="Cart"] span',
      ".header__icon--cart span",
      ".site-header__cart span",
    ];

    // These selectors also match cart icons, labels and totals. Only change text that is a count.
    document.querySelectorAll(countSelectors.join(", ")).forEach((el) => {
      if (el.children.length) return;
      const text = el.textContent.trim();
      if (/^\d+ items?$/i.test(text)) el.textContent = `${itemCount} item${itemCount === 1 ? "" : "s"}`;
      else if (/^\(?\d+\+?\)?$/.test(text)) el.textContent = text.replace(/\d+\+?/, itemCount);
      else if (!text && el.matches('.cart-count-bubble span, .cart-icon-bubble span, [data-cart-count], [class*="count"], [class*="bubble"], [class*="badge"]')) el.textContent = itemCount;
    });

    // Update or toggle visibility of count bubbles and parent badge wrappers
    const bubbleSelectors = [
      ".cart-count-bubble",
      ".cart-count-badge",
      ".cart-bubble",
      ".cart-badge",
      ".cart-link__bubble",
      "[data-cart-count-bubble]",
    ];
    document.querySelectorAll(bubbleSelectors.join(", ")).forEach((bubble) => {
      if (itemCount === 0) {
        bubble.style.display = "none";
        bubble.classList.add("is-empty", "hidden", "hide");
      } else {
        bubble.style.display = "";
        bubble.classList.remove("is-empty", "hidden", "hide");
      }
    });

    // Toggle parent badge containers inside cart icons if present
    document
      .querySelectorAll(
        'a[href*="/cart"], button[aria-controls*="cart"], button[aria-controls*="Cart"], .header__icon--cart',
      )
      .forEach((parent) => {
        const badge = parent.querySelector(
          '.cart-count-bubble, .cart-bubble, .cart-badge, [class*="bubble"], [class*="badge"], [class*="count"]',
        );
        if (badge) {
          if (itemCount === 0) {
            badge.style.display = "none";
            badge.classList.add("is-empty", "hidden", "hide");
          } else {
            badge.style.display = "";
            badge.classList.remove("is-empty", "hidden", "hide");
          }
        }
      });
  }

  // Intercept Cart AJAX requests to keep wishlist buttons in sync with theme cart drawer
  let isSyncing = false;
  async function syncCartState() {
    if (isSyncing) return;
    isSyncing = true;
    try {
      // Use standard fetch instead of originalFetch to avoid Illegal Invocation errors
      const cartRes = await fetch(`${STORE_ROOT}cart.js`);
      const cartData = await cartRes.json();
      currentCartIds = cartData.items.map((item) => item.variant_id.toString());

      if (cartData.item_count !== undefined) {
        updateHeaderCartCount(cartData.item_count);
      }

      document.querySelectorAll(".wishlist__item").forEach((itemEl) => {
        const variantId = itemEl.getAttribute("data-variant-id");
        const btn = itemEl.querySelector(".wishlist__add-to-cart");
        if (
          btn &&
          !btn.disabled &&
          btn.getAttribute("onclick") &&
          btn.getAttribute("onclick").includes("toggleCart")
        ) {
          const isInCart = currentCartIds.includes(variantId);
          const btnAdded = getTranslation(
            "added_btn_label",
            customConfig.wishlistPageAddedBtnLabel,
          );
          const btnLabel = getTranslation(
            "btn_label",
            customConfig.wishlistPageBtnLabel,
          );

          btn.innerText = isInCart ? btnAdded : btnLabel;
          btn.style.background = isInCart
            ? customConfig.wishlistPageAddedBtnBgColor
            : customConfig.wishlistPageBtnBgColor;
          btn.setAttribute(
            "onclick",
            `toggleCart('${variantId}', this, ${isInCart})`,
          );
        }
      });
    } catch (e) {
      console.error("Wishlist Cart Sync Error", e);
    }
    setTimeout(() => (isSyncing = false), 500);
  }

  // Fallback: Mutation Observer & Global Click Listener for Cart Drawer actions
  function observeCartDOM() {
    const drawer = document.querySelector(
      "cart-drawer, #CartDrawer, .drawer, .cart-drawer, #cart-notification",
    );
    if (drawer && !window.wishlistCartObserved) {
      window.wishlistCartObserved = true;
      const observer = new MutationObserver((mutations) => {
        let shouldSync = false;
        for (const m of mutations) {
          if (
            (m.type === "childList" &&
              (m.removedNodes.length > 0 || m.addedNodes.length > 0)) ||
            m.type === "attributes"
          ) {
            shouldSync = true;
          }
        }
        if (shouldSync) setTimeout(syncCartState, 400);
      });
      observer.observe(drawer, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "open"],
      });
    }
  }
  document.addEventListener("DOMContentLoaded", observeCartDOM);
  setTimeout(observeCartDOM, 2000); // Check again after 2s in case it was injected late

  // Global click listener for drawer links (e.g. <a href="/cart/change?id=...&quantity=0">Remove</a>)
  document.addEventListener("click", function (e) {
    const target = e.target.closest(
      'a, button, [role="button"], .line-item__remove-link',
    );
    if (!target) return;

    const href = target.getAttribute("href") || "";
    const action = target.getAttribute("formaction") || "";
    const isCartAction =
      href.includes("/cart") ||
      action.includes("/cart") ||
      target.closest("cart-drawer, .cart-drawer, #CartDrawer, #cart-drawer");

    if (isCartAction) {
      setTimeout(syncCartState, 500);
      setTimeout(syncCartState, 1500);
    }
  });

  // Intercept Fetch
  if (!window.wishlistFetchIntercepted) {
    window.wishlistFetchIntercepted = true;
    const originalFetch = window.fetch;
    window.fetch = async function () {
      const response = await originalFetch.apply(this, arguments);
      const url =
        arguments[0] && typeof arguments[0] === "string"
          ? arguments[0]
          : arguments[0] && arguments[0].url
            ? arguments[0].url
            : "";
      if (
        url &&
        (url.includes("cart/add") ||
          url.includes("cart/change") ||
          url.includes("cart/update") ||
          url.includes("cart/clear"))
      ) {
        setTimeout(syncCartState, 500);
      }
      return response;
    };
  }

  // Intercept XMLHttpRequest
  if (!window.wishlistXHRIntercepted) {
    window.wishlistXHRIntercepted = true;
    // Extend the browser's own class. Replacing it loses constants such as XMLHttpRequest.DONE
    // that themes and other apps rely on.
    const proto = window.XMLHttpRequest?.prototype;
    const originalOpen = proto?.open;
    if (originalOpen) proto.open = function (method, url) {
      if (/cart\/(add|change|update|clear)/.test(String(url))) this.addEventListener("load", () => setTimeout(syncCartState, 500), { once: true });
      return originalOpen.apply(this, arguments);
    };
  }
  function hasAllowedTag() {
    if (!customConfig.allowCustomer) return false;
    try {
      const allowedTags = JSON.parse(customConfig.allowCustomer);
      if (!Array.isArray(allowedTags) || allowedTags.length === 0) return false;
      const customerTags = window.wishlist_customer_tags || [];
      return customerTags.some((userTag) =>
        allowedTags.some(
          (allowedTag) => allowedTag.toLowerCase() === userTag.toLowerCase(),
        ),
      );
    } catch (e) {
      return false;
    }
  }

  async function fetchCustomization() {
    try {
      const res = await fetch(`${APP_URL}/customization`);
      const data = await res.json();
      if (data.id) {
        customConfig = data;
        try {
          localStorage.setItem("wishlist_custom_config", JSON.stringify(data));
        } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }
        applyCustomizationProperties(data);
      }
    } catch (err) {
      console.error("Customization Fetch Error:", err);
    }
  }

  function getShareButtonHtml() {
    const iconStyle = customConfig.shareIconStyle || "nodes";

    if (iconStyle === "arrow_up") {
      const color = customConfig.fixedShareIconColor || "#000000";
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-share"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>`;
      return `<button id="wishlist-share-btn" aria-label="Share Wishlist" style="position: absolute; right: 0; top: 50%; transform: translateY(-50%); background: transparent; border: none; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: opacity 0.2s; padding: 10px;" onmouseover="this.style.opacity=0.6" onmouseout="this.style.opacity=1">${svg}</button>`;
    } else {
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-share-2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>';
      return `<button class="wishlist__share-floating-btn" id="wishlist-share-btn" aria-label="Share Wishlist">${svg}</button>`;
    }
  }

  function bindShareButton() {
    const button = document.getElementById("wishlist-share-btn");
    if (button) button.addEventListener("click", window.handleShare);
    scheduleSharePosition();
  }

  let sharePositionPending = false;
  function scheduleSharePosition() {
    if (sharePositionPending) return;
    sharePositionPending = true;
    requestAnimationFrame(() => {
      sharePositionPending = false;
      if (document.querySelector("dialog[open]")) return;
      const button = document.getElementById("wishlist-share-btn");
      if (!button?.classList.contains("wishlist__share-floating-btn") || button.classList.contains("wishlist__share-in-header")) return;
      const rect = button.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      // Other apps can occupy the same floating position. Keep sharing reachable
      // in this page's header instead of covering or fighting their controls.
      if (!hit || !button.contains(hit)) button.classList.add("wishlist__share-in-header");
    });
  }
  window.addEventListener("resize", scheduleSharePosition);
  new MutationObserver(scheduleSharePosition).observe(document.body, { childList: true, subtree: true });

  async function fetchWishlist(importShared = true) {
    // Resolve login/logout/account changes before reading cache so another account's
    // cached products are never rendered while the server request is in flight.
    const sid = checkCustomerSession();
    // Show skeleton loaders instantly based on localStorage count
    const container = document.getElementById("wishlist-grid-container");
    let localFallbackItems = null;
    if (container) {
      try {
        const localWishlistData = JSON.parse(
          localStorage.getItem("shopify_wishlist_data"),
        );
        const localWishlist =
          JSON.parse(localStorage.getItem(WISHLIST_KEY)) || [];

        // Strict cache validation: Ensure cached items possess full variant details
        const isValidCache =
          localWishlistData &&
          Array.isArray(localWishlistData) &&
          localWishlistData.length > 0 &&
          localWishlistData.length === localWishlist.length &&
          localWishlistData.every(
            (item) =>
              item &&
              item.variantItem &&
              item.variantItem.product_title &&
              item.variantItem.product_handle,
          );

        if (isValidCache) {
          // If we have complete cached data, render it immediately!
          localFallbackItems = localWishlistData;
          renderWishlist(localWishlistData);
        } else if (localWishlist.length > 0) {
          const title = getTranslation(
            "page_title",
            customConfig.wishlistPageTitle || "My Wishlist",
          );

          container.innerHTML = `
              <header class="section-header" style="position: relative; text-align: ${customConfig.wishlistPageTitleAlignment || "center"}; margin-bottom: 30px;">
                  <h1 class="wishlist__title-page" style=" padding-right: 50px;">${escapeHtml(title)}</h1>
                  ${getShareButtonHtml()}
              </header>
              <div class="wishlist__grid" style="${getWishlistGridStyle(localWishlist.length)}">
                  ${Array(localWishlist.length)
                    .fill(
                      `
                  <div class="skel-card">
                      <div class="skel-img">&nbsp;</div>
                      <div class="skel-content">
                          <div class="skel-line" style="height: 18px; width: 80%;">&nbsp;</div>
                          <div class="skel-line" style="height: 14px; width: 50%;">&nbsp;</div>
                          <div class="skel-line" style="height: 20px; width: 40%;">&nbsp;</div>
                          <div class="skel-line" style="height: 44px; width: 100%; margin-top: 8px;">&nbsp;</div>
                      </div>
                  </div>
                  `,
                    )
                    .join("")}
              </div>
           `;
          bindShareButton();
        }
      } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }
    }

    let cartData = { items: [] };
    let data = { items: [] };

    try {
      // 1. Fetch Customization, Cart, and Wishlist concurrently!
      const [cartRes, res] = await Promise.all([
        fetch(`${STORE_ROOT}cart.js`)
          .then((r) => r.json())
          .catch(() => ({ items: [] })),
        fetch(
          `${APP_URL}/wishlist?customerId=${CUSTOMER_ID || ""}&sessionId=${sid || ""}`,
        )
          .then(async (response) => {
            const result = await response.json();
            if (!response.ok || result.error || !Array.isArray(result.items)) throw new Error("Wishlist could not be loaded");
            return result;
          }),
        fetchCustomization(),
      ]);

      cartData = cartRes;
      data = res;

      currentCartIds = (cartData.items || []).map((item) =>
        item.variant_id.toString(),
      );
      if (cartData.currency) {
        window.wishlist_currency_iso = cartData.currency;
      }

      currentWishlistId = data.wishlistId;

      let items = data.items || [];

      // Shopify Ajax product values already use the active presentment currency.
      // Resolve the exact variant; never estimate its conversion from product minima.
      if (items.length && window.wishlistMarket) items = await window.wishlistMarket.hydrate(items);
      else items = items.map(item => ({ ...item, price: null, compare_at_price: null }));

      localStorage.setItem("shopify_wishlist_data", JSON.stringify(items));
      renderWishlist(items);
      // The list is now tied to the signed-in shopper, so email-updates.js can ask about it.
      window.ADWishlistLoaded = true;
      document.dispatchEvent(new CustomEvent("wishlist:loaded"));

      // Trigger 3rd party currency converters immediately
      setTimeout(triggerCurrencyApps, 500);

      // 4. Handle Shared Wishlist if present in URL
      if (importShared) handleSharedWishlist();
    } catch (err) {
      console.error("Wishlist Fetch Error:", err);
      const container = document.getElementById("wishlist-grid-container");
      if (container) {
        if (localFallbackItems?.length) {
          renderWishlist(localFallbackItems);
          const notice = document.createElement("p");
          notice.className = "wishlist__sync-notice";
          notice.setAttribute("role", "status");
          notice.textContent = "Showing items saved on this device. We couldn't sync your wishlist just now.";
          container.prepend(notice);
        } else {
          container.innerHTML =
            '<div class="wishlist__empty-message" role="alert">We couldn\'t connect to your wishlist. Your saved items have not been removed. <button type="button" onclick="window.location.reload()">Try again</button></div>';
        }
      }
    }
  }

  async function handleSharedWishlist() {
    const urlParams = new URLSearchParams(window.location.search);
    const sharedId = urlParams.get("shared_id");

    if (sharedId && sharedId !== currentWishlistId) {
      try {
        // 1. Fetch items of the shared wishlist
        const res = await fetch(
          `${APP_URL}/wishlist?sharedId=${encodeURIComponent(sharedId)}`,
        );
        const data = await res.json();
        if (!res.ok || data.error || !Array.isArray(data.items)) throw new Error("This shared wishlist could not be loaded. Please try again.");

        if (data.items && data.items.length > 0) {
          // 2. Bulk add them to the current user's wishlist
          // The API accepts at most 100 variants per request. Retrying is safe:
          // existing saved variants are deduplicated by the server.
          for (let offset = 0; offset < data.items.length; offset += 100) {
            try {
              const imported = await fetch(`${APP_URL}/wishlist`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  customerId: CUSTOMER_ID,
                  sessionId: getSessionId(),
                  status: "bulk_add",
                  items: data.items.slice(offset, offset + 100),
                }),
              });
              const result = await imported.json();
              if (!imported.ok || result.error) throw new Error("Import rejected");
            } catch {
              if (offset) await fetchWishlist(false);
              throw new Error(offset ? "Some products may already be saved. Check your plan limit and reopen this link to finish importing." : "Unable to import wishlist. Check your plan limit and try again.");
            }
          }

          // 3. Clean up URL
          const newUrl = new URL(window.location.href);
          newUrl.searchParams.delete("shared_id");
          window.history.replaceState({}, document.title, newUrl.toString());

          // 4. Refresh to show new items
          fetchWishlist();
        } else {
          const newUrl = new URL(window.location.href);
          newUrl.searchParams.delete("shared_id");
          window.history.replaceState({}, document.title, newUrl.toString());
          alert("This shared wishlist is empty or no longer available.");
        }
      } catch (err) {
        console.error("Shared Wishlist Import Error:", err);
        alert(err.message);
      }
    }
  }

  window.handleShare = () => {
    if (!currentWishlistId) {
      alert("Please add some items to your wishlist first before sharing!");
      return;
    }

    const shareUrl = new URL(`${window.wishlistMarket?.root() || "/"}pages/wishlist`, window.location.origin);
    shareUrl.searchParams.set("shared_id", currentWishlistId);
    if (document.getElementById("wishlist-share-dialog")) return;
    const opener = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.id = "wishlist-share-dialog";
    dialog.className = "wishlist__share-dialog";
    dialog.setAttribute("aria-labelledby", "wishlist-share-heading");
    dialog.innerHTML = '<h2 id="wishlist-share-heading">Share your wishlist</h2><p>Anyone with this link can view and save these products.</p><label for="wishlist-share-link">Wishlist link</label><input id="wishlist-share-link" type="url" readonly><p role="status" aria-live="polite"></p><div class="wishlist__share-actions"><button type="button" data-copy>Copy link</button><button type="button" data-native>Share using your device</button><button type="button" data-close>Close</button></div>';
    const input = dialog.querySelector("input");
    input.value = shareUrl.href;
    const status = dialog.querySelector('[role="status"]');
    input.addEventListener("click", () => input.select());
    dialog.querySelector("[data-copy]").addEventListener("click", async () => {
      try {
        if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
        await navigator.clipboard.writeText(shareUrl.href);
        status.textContent = "Wishlist link copied.";
      } catch {
        input.focus(); input.select();
        status.textContent = "Copy the selected link to share your wishlist.";
      }
    });
    const native = dialog.querySelector("[data-native]");
    native.hidden = typeof navigator.share !== "function";
    native.addEventListener("click", async () => {
      try { await navigator.share({ title: customConfig.wishlistPageTitle || "My Wishlist", text: "Check out my wishlist!", url: shareUrl.href }); }
      catch (error) { if (error.name !== "AbortError") status.textContent = "Device sharing is unavailable. Use Copy link or copy the link above."; }
    });
    dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => { dialog.remove(); if (opener?.isConnected) opener.focus(); }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    input.focus(); input.select();
  };

  console.log("🔥 Wishlist JS Loaded - Version 3.0 (with price details)");

  document.addEventListener("DOMContentLoaded", () => {
    // Fix for Shopify Section API: dynamically injected CSS via innerHTML gets stuck on media="print"
    if (window.location.pathname.includes("/pages/")) {
      const fixPrintStyles = () => {
        document.querySelectorAll('link[media="print"]').forEach((link) => {
          if (
            link.href &&
            link.href.includes("cdn.shopify.com") &&
            (link.href.includes("component") ||
              link.href.includes("section") ||
              link.href.includes("cart"))
          ) {
            link.media = "all";
          }
        });
      };

      fixPrintStyles(); // Initial check

      const observer = new MutationObserver((mutations) => {
        let shouldFix = false;
        mutations.forEach((mutation) => {
          if (mutation.addedNodes.length > 0) shouldFix = true;
        });
        if (shouldFix) fixPrintStyles();
      });

      observer.observe(document.body, { childList: true, subtree: true });
    }

    bindShareButton();
  });

  // Also try to attach immediately if DOM is already loaded
  bindShareButton();

  function formatPrice(priceInCents) {
    if (priceInCents == null || !Number.isFinite(priceInCents)) return '<span class="money price-item">Price unavailable</span>';
    const isoCode = window.wishlist_currency_iso || "USD";
    const localeCode = window.wishlist_locale_iso || undefined;
    const formatted = new Intl.NumberFormat(localeCode, {
      style: "currency",
      currency: isoCode,
      currencyDisplay: "narrowSymbol",
    }).format(priceInCents / 100);

    // Include both money and price-item to cover all major currency apps.
    // Wrap the raw amount so apps can parse it easily.
    return `<span class="money price-item price-item--regular" data-currency="${isoCode}" data-currency-${isoCode}="${formatted}">${formatted}</span>`;
  }

  // Helper to trigger 3rd party currency apps on our dynamic content
  function triggerCurrencyApps() {
    if (
      typeof window.Currency !== "undefined" &&
      window.Currency.convertAll &&
      window.shopCurrency
    ) {
      try {
        let targetCurrency = window.Currency.currentCurrency;
        const picker = document.querySelector("[name=currencies]");
        if (picker) targetCurrency = picker.value;
        window.Currency.convertAll(window.shopCurrency, targetCurrency);
      } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }
    }
    if (typeof window.doubly !== "undefined" && window.doubly.init) {
      try {
        window.doubly.init();
      } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }
    }
    document.dispatchEvent(new CustomEvent("currency:update"));
    document.dispatchEvent(new CustomEvent("doubly:reload"));
  }

  // 3rd party currency apps often cache DOM elements on load.
  // When the user changes the dropdown, they don't know about our dynamically injected wishlist prices.
  // This mutation observer watches for changes on the body (like class="currency-sar") or currency pickers
  // to forcefully re-trigger conversion on our wishlist.
  document.addEventListener("click", (e) => {
    // If user clicks anything resembling a currency/country dropdown
    if (
      e.target.closest("select") ||
      e.target.closest(".disclosure") ||
      e.target.closest(".currency-picker") ||
      e.target.closest('form[action="/localization"]')
    ) {
      setTimeout(triggerCurrencyApps, 500);
      setTimeout(triggerCurrencyApps, 1500);
    }
  });

  function formatImageUrl(url) {
    if (!url)
      return "//cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-image_600x.png";
    if (url.startsWith("http")) return url;
    if (url.startsWith("//")) return "https:" + url;

    // Modern Shopify CDN format: https://shop-domain/cdn/shop/files/xyz.jpg
    const shop = SHOP || (window.Shopify && window.Shopify.shop);
    const cleanUrl = url.startsWith("/") ? url.slice(1) : url;

    return `https://${shop}/cdn/shop/${cleanUrl}`;
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  }

  function getShopNowUrl() {
    return storeLink(/^(\/(?!\/)|https?:\/\/)/i.test(customConfig.shopNowBtnUrl || "") ? customConfig.shopNowBtnUrl : "/collections/all");
  }

  function encodeHandle(value) {
    return encodeURIComponent(String(value || "")).replaceAll("'", "%27");
  }

  function renderWishlist(items) {
    items = (items || []).filter(item => /^\d+$/.test(String(item.variantId)));
    const container = document.getElementById("wishlist-grid-container");
    if (!container) {
      console.error(
        "Wishlist Container #wishlist-grid-container NOT found in DOM!",
      );
      return;
    }

    const title = getTranslation("page_title", customConfig.wishlistPageTitle);
    const emptyMsg = getTranslation(
      "empty_message",
      customConfig.emptyWishlistText || "Your wishlist is empty.",
    );
    const shopNow = getTranslation(
      "shop_now",
      customConfig.shopNowBtnText || "Shop Now",
    );
    const shopNowUrl = getShopNowUrl();
    const emptyTextColor = customConfig.emptyWishlistTextColor || "#555555";
    const shopNowBg = customConfig.shopNowBtnBgColor || "#000000";
    const shopNowText = customConfig.shopNowBtnTextColor || "#ffffff";

    if (!items || items.length === 0) {
      container.innerHTML = `
            <header class="section-header" style="position: relative; text-align: ${customConfig.wishlistPageTitleAlignment || "center"}; margin-bottom: 30px;">
                <h1 class="wishlist__title-page" style=" padding-right: 50px;">${escapeHtml(title)}</h1>
                ${getShareButtonHtml()}
            </header>
            <div class="wishlist__empty-message" style="color: ${emptyTextColor};">${escapeHtml(emptyMsg)} <br><br> <a href="${escapeHtml(shopNowUrl)}" class="button button--primary" style="background-color: ${shopNowBg}; color: ${shopNowText}; border-color: ${shopNowBg};">${escapeHtml(shopNow)}</a></div>`;

      bindShareButton();
      return;
    }

    container.innerHTML = `
            <header class="section-header" style="position: relative; text-align: ${customConfig.wishlistPageTitleAlignment || "center"}; margin-bottom: 30px;">
                <h1 class="wishlist__title-page" style=" padding-right: 50px;">${escapeHtml(title)}</h1>
                ${getShareButtonHtml()}
            </header>
            <div class="wishlist__grid" style="${getWishlistGridStyle(items.length)}">
                ${items
                  .map((item) => {
                    const data = item.variantItem || {};
                    // Open the saved size or color, not the product's first one.
                    const productUrl = `${STORE_ROOT}products/${encodeHandle(data.product_handle)}?variant=${item.variantId}`;
                    const imgSrc = formatImageUrl(data.product_image);
                    const isInCart = currentCartIds.includes(
                      item.variantId.toString(),
                    );
                    const isAvailable =
                      item.available !== undefined
                        ? item.available
                        : data.available !== false;

                    const compareAtPrice =
                      item.compare_at_price !== undefined
                        ? item.compare_at_price
                        : data.compare_at_price;
                    const price =
                      item.price !== undefined ? item.price : data.price;
                    const isDiscounted =
                      compareAtPrice &&
                      parseFloat(compareAtPrice) > parseFloat(price);

                    let hasSaleTag = item.hasSaleTag;
                    if (hasSaleTag === undefined) {
                      const rawTags = data.tags || item.tags;
                      if (Array.isArray(rawTags)) {
                        hasSaleTag = rawTags.some(
                          (t) =>
                            t && t.toString().trim().toLowerCase() === "sale",
                        );
                      } else if (typeof rawTags === "string") {
                        hasSaleTag = rawTags
                          .split(",")
                          .some(
                            (t) =>
                              t && t.toString().trim().toLowerCase() === "sale",
                          );
                      }
                    }
                    const showSaleBadge = !!hasSaleTag;

                    const btnAdded = getTranslation(
                      "added_btn_label",
                      customConfig.wishlistPageAddedBtnLabel,
                    );
                    const btnLabel = getTranslation(
                      "btn_label",
                      customConfig.wishlistPageBtnLabel,
                    );
                    const soldOut = getTranslation("sold_out", "Sold out");
                    let buttonHtml = "";
                    if (!isAvailable) {
                      buttonHtml = `
              <button class="wishlist__add-to-cart sold-out" disabled>
                ${escapeHtml(soldOut)}
              </button>
            `;
                    } else if (
                      customConfig.storeType === "wholesale" &&
                      !CUSTOMER_ID
                    ) {
                      buttonHtml = `
              <button class="wishlist__add-to-cart" 
                  style="background: ${customConfig.wishlistPageBtnBgColor}; color: ${customConfig.wishlistPageBtnTextColor}" 
                  onclick="window.location.href='${STORE_ROOT}account/login'">
                  LogIn to add to cart
              </button>
            `;
                    } else if (
                      customConfig.storeType === "wholesale" &&
                      CUSTOMER_ID &&
                      !hasAllowedTag()
                    ) {
                      buttonHtml = `
              <button class="wishlist__add-to-cart" 
                  style="background: ${customConfig.wishlistPageBtnBgColor}; color: ${customConfig.wishlistPageBtnTextColor}" 
                  onclick="window.location.href='${productUrl}'">
                  Quick View
              </button>
            `;
                    } else {
                      buttonHtml = `
              <button class="wishlist__add-to-cart" 
                  style="background: ${isInCart ? customConfig.wishlistPageAddedBtnBgColor : customConfig.wishlistPageBtnBgColor}; color: ${customConfig.wishlistPageBtnTextColor}" 
                  onclick="toggleCart('${item.variantId}', this, ${isInCart})">
                  ${escapeHtml(isInCart ? btnAdded : btnLabel)}
              </button>
            `;
                    }

                    const variantTitle = data.title || data.variant_title;
                    const removeLabel = `Remove ${[data.product_title || "item", variantTitle !== "Default Title" && variantTitle].filter(Boolean).join(" — ")} from wishlist`;
                    return `
                        <div class="wishlist__item" data-variant-id="${item.variantId}" style="cursor: pointer;" onclick="if(!event.target.closest('button') && !event.target.closest('a')) window.location.href='${productUrl}'">
                            <button type="button" class="wishlist__remove-btn" aria-label="${escapeHtml(removeLabel)}" onclick="removeFromWishlist('${item.variantId}')" style="color: ${customConfig.wishlistPageRemoveIconColor}">
                                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                            </button>
                            <div class="wishlist__image-wrapper">
                                ${showSaleBadge ? '<span class="wishlist__sale-badge">ON SALE</span>' : ""}
                                <img src="${escapeHtml(imgSrc)}" class="wishlist__image" alt="${escapeHtml(data.product_title)}" width="600" height="900" loading="lazy">
                            </div>
                            <div class="wishlist__content">
                                <a href="${productUrl}" class="wishlist__title">${escapeHtml(data.product_title)}</a>
                                <p class="wishlist__variant-title">${escapeHtml(data.title !== "Default Title" ? data.title : "")}</p>
                                <div class="wishlist__price-wrapper" style="margin-bottom: 10px;">
                                    ${customConfig.storeType === "wholesale" && customConfig.hidePriceGuest && !CUSTOMER_ID ? "" : item.price_html_override ? item.price_html_override : `<div class="wishlist__price"><span class="wishlist__price--current">${formatPrice(price)}</span>${isDiscounted ? `<s class="wishlist__price--compare" style="margin-left: 8px; color: #888; text-decoration: line-through; font-size: 0.9em;">${formatPrice(compareAtPrice)}</s>` : ""}</div>`}
                                </div>
                                ${buttonHtml}
                            </div>
                        </div>
                    `;
                  })
                  .join("")}
            </div>
        `;

    bindShareButton();
  }

  // Cart errors are shown on the card that caused them, so they are seen on a long list.
  function showActionError(message, button) {
    const container = document.getElementById("wishlist-grid-container");
    if (!container) return;
    container.querySelector(".wishlist__action-error")?.remove();
    const error = document.createElement("p");
    error.className = "wishlist__action-error";
    error.setAttribute("role", "alert");
    error.textContent = message;
    if (button) button.insertAdjacentElement("beforebegin", error);
    else container.prepend(error);
  }

  window.removeFromWishlist = async (variantId) => {
    const removalKey = String(variantId);
    if (pendingRemovals.has(removalKey)) return;
    pendingRemovals.add(removalKey);
    const itemEl = document.querySelector(
      `.wishlist__item[data-variant-id="${variantId}"]`,
    );
    const removeButton = itemEl?.querySelector(".wishlist__remove-btn");
    const container = document.getElementById("wishlist-grid-container");
    container?.querySelector(".wishlist__action-error")?.remove();
    if (removeButton) { removeButton.disabled = true; removeButton.setAttribute("aria-busy", "true"); }
    if (itemEl) itemEl.style.opacity = "0.5";

    try {
      let removedHandle = null;
      try {
        const cachedItems = JSON.parse(localStorage.getItem('shopify_wishlist_data')) || [];
        const match = cachedItems.find(i => i.variantId && i.variantId.toString() === variantId.toString());
        if (match && match.variantItem) {
          removedHandle = match.variantItem.product_handle;
        }
      } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }

      const res = await fetch(`${APP_URL}/wishlist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: CUSTOMER_ID,
          sessionId: getSessionId(),
          variantId: variantId,
          status: "remove",
        }),
      });

      const responseData = await res.json().catch(() => ({}));
      if (!res.ok || responseData.error) throw new Error(responseData.error || "Unable to remove item");

      // Update local storage and UI
      let wishlist = JSON.parse(localStorage.getItem(WISHLIST_KEY)) || [];
      wishlist = wishlist.filter((id) => id.toString() !== variantId.toString());
      
      let wishlistHandles = JSON.parse(localStorage.getItem(WISHLIST_KEY + '_handles')) || [];
      if (removedHandle) {
        wishlistHandles = wishlistHandles.filter((h) => h !== removedHandle);
      }

      let cachedData = JSON.parse(localStorage.getItem('shopify_wishlist_data')) || [];
      cachedData = cachedData.filter((i) => i && i.variantId && i.variantId.toString() !== variantId.toString());

      // If backend returned items, keep synced with database
      if (responseData.items && Array.isArray(responseData.items)) {
        wishlist = responseData.items.map(i => i.variantId.toString());
        wishlistHandles = responseData.items.map(i => i.variantItem?.product_handle).filter(Boolean);
        // Keep the prices already shown; the server's copy is in the store's base currency.
        const left = new Set(wishlist);
        cachedData = cachedData.filter(i => left.has(i.variantId.toString()));
      }

      localStorage.setItem(WISHLIST_KEY, JSON.stringify(wishlist));
      localStorage.setItem(WISHLIST_KEY + '_handles', JSON.stringify(wishlistHandles));
      localStorage.setItem('shopify_wishlist_data', JSON.stringify(cachedData));

      // Update header count badges
      document.querySelectorAll('.wishlist-count-badge, .header-wishlist-count, [data-wishlist-count]').forEach(badge => {
        badge.textContent = wishlist.length;
        badge.style.display = wishlist.length > 0 ? 'flex' : 'none';
      });

      window.dispatchEvent(new CustomEvent("wishlist:changed"));
      document.dispatchEvent(new CustomEvent("wishlist:changed"));
      document.dispatchEvent(new CustomEvent("wishlist:updated"));

      // Instantly remove from UI instead of reloading everything
      if (itemEl) {
        itemEl.remove();
      }

      // If no items left, show the empty message
      if (wishlist.length === 0) {
        const container = document.getElementById("wishlist-grid-container");
        if (container) {
          const title = getTranslation(
            "page_title",
            customConfig.wishlistPageTitle || "My Wishlist",
          );
          const emptyMsg = getTranslation(
            "empty_message",
            customConfig.emptyWishlistText || "Your wishlist is empty.",
          );
          const shopNow = getTranslation(
            "shop_now",
            customConfig.shopNowBtnText || "Shop Now",
          );
          const shopNowUrl = getShopNowUrl();
          const emptyTextColor =
            customConfig.emptyWishlistTextColor || "#555555";
          const shopNowBg = customConfig.shopNowBtnBgColor || "#000000";
          const shopNowText = customConfig.shopNowBtnTextColor || "#ffffff";

          container.innerHTML = `
            <header class="section-header" style="text-align: ${customConfig.wishlistPageTitleAlignment || "center"}; margin-bottom: 30px;">
                <h1 class="wishlist__title-page">${escapeHtml(title)}</h1>
            </header>
            <div class="wishlist__empty-message" style="color: ${emptyTextColor};">${escapeHtml(emptyMsg)} <br><br> <a href="${escapeHtml(shopNowUrl)}" class="button button--primary" style="background-color: ${shopNowBg}; color: ${shopNowText}; border-color: ${shopNowBg};">${escapeHtml(shopNow)}</a></div>`;
        }
      }
    } catch (err) {
      console.error("Remove Error:", err);
      if (itemEl) itemEl.style.opacity = "1";
      const translated = window.wishlist_translations?.remove_error;
      // `t` HTML-escapes the text (Couldn&#39;t); showActionError sets textContent, so decode it.
      const decoded = typeof translated === "string" ? translated.replace(/&#39;|&#x27;|&apos;/gi, "'").replace(/&quot;/gi, '"').replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&amp;/gi, "&") : "";
      showActionError(decoded && !decoded.includes("translation missing") ? decoded : "Couldn't remove this item. Please try again.");
    } finally {
      pendingRemovals.delete(removalKey);
      if (removeButton?.isConnected) { removeButton.disabled = false; removeButton.removeAttribute("aria-busy"); }
    }
  };

  window.toggleCart = async (variantId, btn, isInCart) => {
    btn.disabled = true;
    btn.innerText = isInCart ? "Removing..." : "Adding...";
    btn.parentElement?.querySelector(".wishlist__action-error")?.remove();

    try {
      const url = `${STORE_ROOT}cart/${isInCart ? "change" : "add"}.js`;

      // Try to find Dawn's drawer/popup to request appropriate sections
      let cartComponent = null;
      let formData = new FormData();

      if (isInCart) {
        formData.append("id", variantId.toString());
        formData.append("quantity", "0");
      } else {
        formData.append("id", variantId.toString());
        formData.append("quantity", "1");
        formData.append("properties[_eventType]", "PURCHASE");
        if (currentWishlistId) {
          formData.append("properties[_wishlistId]", currentWishlistId);
        }
      }

      cartComponent =
        document.querySelector("cart-drawer") ||
        document.querySelector("cart-notification") ||
        document.querySelector("#CartDrawer") ||
        document.querySelector(".cart-drawer") ||
        document.querySelector(".drawer--cart");

      let sectionsToFetch = [];
      if (
        cartComponent &&
        typeof cartComponent.getSectionsToRender === "function"
      ) {
        try {
          sectionsToFetch = cartComponent
            .getSectionsToRender()
            .map((s) => s.id);
        } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }
      }
      if (!sectionsToFetch || sectionsToFetch.length === 0) {
        sectionsToFetch = [
          "cart-drawer",
          "cart-icon-bubble",
          "cart-live-region-text",
        ];
      }
      formData.append("sections", sectionsToFetch.join(","));
      formData.append("sections_url", window.location.pathname);

      const response = await fetch(url, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: formData,
      });

      if (response.ok) {
        const parsedState = await response.json();

        const btnAdded = getTranslation(
          "added_btn_label",
          customConfig.wishlistPageAddedBtnLabel,
        );
        const btnAdd = getTranslation(
          "btn_label",
          customConfig.wishlistPageBtnLabel,
        );
        btn.innerText = isInCart ? btnAdd : btnAdded;
        if (!isInCart) {
          btn.style.background = customConfig.wishlistPageAddedBtnBgColor;
          // Log to Analytics silently
          fetch(`${APP_URL}/wishlist`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              customerId: CUSTOMER_ID,
              sessionId: getSessionId(),
              variantId: variantId,
              status: "cart_add",
            }),
          }).catch((err) => console.error("Analytics Error:", err));
        } else {
          btn.style.background = customConfig.wishlistPageBtnBgColor;
        }
        btn.disabled = false;
        btn.setAttribute(
          "onclick",
          `toggleCart('${variantId}', this, ${!isInCart})`,
        );

        // 1. Safe Section HTML replacement (ONLY targeting cart drawer & icon elements, NEVER header)
        if (parsedState && parsedState.sections) {
          Object.entries(parsedState.sections).forEach(([sectionId, html]) => {
            if (sectionId.includes("header")) return; // NEVER touch header section

            const target =
              document.getElementById(`shopify-section-${sectionId}`) ||
              document.querySelector(`[data-section-id="${sectionId}"]`) ||
              (sectionId !== "header" && document.getElementById(sectionId)) ||
              document.querySelector(`.${sectionId}`);

            if (target) {
              const doc = new DOMParser().parseFromString(html, "text/html");
              const matchInDoc =
                doc.getElementById(target.id) ||
                doc.querySelector(`#${sectionId}`) ||
                doc.body.firstElementChild;
              if (matchInDoc) {
                target.innerHTML = matchInDoc.innerHTML;
              } else if (doc.body.innerHTML) {
                target.innerHTML = doc.body.innerHTML;
              }
            }
          });
        }

        // 2. Always update local cart IDs and Header Cart Count Badges
        if (parsedState.items) {
          currentCartIds = parsedState.items.map((item) =>
            item.variant_id.toString(),
          );
        }
        if (parsedState.item_count !== undefined) {
          updateHeaderCartCount(parsedState.item_count);
        }

        // 3. Handle empty state toggling for Web Components & theme drawers
        const drawers = document.querySelectorAll(
          "cart-drawer, #cart-drawer, #CartDrawer, .drawer--cart, .cart-drawer, #cart-notification, cart-notification",
        );
        drawers.forEach((drawer) => {
          if (parsedState.item_count === 0) {
            drawer.classList.add("is-empty");
          } else {
            drawer.classList.remove("is-empty");
          }
        });

        // 4. Trigger native cartComponent render if available
        if (
          cartComponent &&
          typeof cartComponent.renderContents === "function"
        ) {
          try {
            cartComponent.renderContents(parsedState);
          } catch (e) {
            console.error("renderContents Error:", e);
          }
        }

        // 5. ALWAYS dispatch cart events so theme drawers & badges update on both ADD and REMOVE
        try {
          document.dispatchEvent(
            new CustomEvent("cart:refresh", {
              bubbles: true,
              detail: { cart: parsedState },
            }),
          );
          document.dispatchEvent(
            new CustomEvent("cart:updated", {
              bubbles: true,
              detail: { cart: parsedState },
            }),
          );
          document.dispatchEvent(
            new CustomEvent("cart:change", {
              bubbles: true,
              detail: { cart: parsedState },
            }),
          );
          document.body.dispatchEvent(
            new CustomEvent("afterCartLoad.liquidAjaxCart", {
              detail: { cart: parsedState },
            }),
          );
        } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }

        // Schedule background syncCartState to guarantee 100% accurate button & count states
        setTimeout(syncCartState, 200);
        setTimeout(syncCartState, 800);

        // 6. Open Cart Drawer ONLY when adding item to cart
        if (!isInCart) {
          let openedNatively = false;
          if (cartComponent && typeof cartComponent.open === "function") {
            try {
              cartComponent.open(btn);
              openedNatively = true;
            } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }
          }

          if (drawers.length > 0 && !openedNatively) {
            drawers.forEach((drawer) => {
              if (typeof drawer.open === "function") {
                try {
                  drawer.open(btn);
                  openedNatively = true;
                } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }
              }
            });
          }

          if (!openedNatively) {
            const cartTrigger = document.querySelector(
              'a[href*="/cart"], button[aria-controls*="cart"], button[aria-controls*="Cart"], .header__icon--cart, .site-header__cart, [data-cart-drawer-toggle], .cart-link, .js-drawer-open-right',
            );
            if (cartTrigger) {
              try {
                cartTrigger.click();
              } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }
            }
          }

          try {
            document.dispatchEvent(
              new CustomEvent("cart:open", {
                bubbles: true,
                detail: { cart: parsedState, open: true },
              }),
            );
            document.dispatchEvent(
              new CustomEvent("cart-drawer:open", { bubbles: true }),
            );
            document.dispatchEvent(
              new CustomEvent("theme:cart:open", { bubbles: true }),
            );
          } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }
        }
      } else {
        let errDesc = "Cart Update Failed";
        try {
          const errData = await response.json();
          if (errData.description) errDesc = errData.description;
        } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }
        throw new Error(errDesc);
      }
    } catch (err) {
      console.error("Cart Toggle Error:", err);
      if (err.message && err.message.toLowerCase().includes("sold out")) {
        btn.innerText = getTranslation("sold_out", "Sold out");
        btn.classList.add("sold-out");
        btn.disabled = true;
        return;
      }
      btn.innerText = "Error";
      btn.classList.add("wishlist__add-to-cart--error");
      showActionError(err.message || "Cart Update Failed", btn);
      setTimeout(() => {
        btn.classList.remove("wishlist__add-to-cart--error");
        btn.disabled = false;
        const btnAdded = getTranslation(
          "added_btn_label",
          customConfig.wishlistPageAddedBtnLabel,
        );
        const btnLabel = getTranslation(
          "btn_label",
          customConfig.wishlistPageBtnLabel,
        );
        btn.innerText = isInCart ? btnAdded : btnLabel;
      }, 2000);
    }
  };

  fetchWishlist();
})();
