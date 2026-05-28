(function () {
  const WISHLIST_KEY = "shopify_wishlist";
  const SESSION_KEY = "wishlist_session_id";
  const APP_URL = "https://ctrl-annually-lawsuit-warranty.trycloudflare.com";
  const SHOP =
    window.wishlist_shop_domain ||
    (window.Shopify && window.Shopify.shop) ||
    "";
  const CUSTOMER_ID = window.wishlist_customer_id || null;

  const getSessionId = () => localStorage.getItem(SESSION_KEY);

  let currentCartIds = [];
  let currentWishlistId = null;
  let customConfig = {
    wishlistPageTitle: "My Wishlist",
    wishlistPageBtnLabel: "Add to Cart",
    wishlistPageAddedBtnLabel: "Added to Cart",
    wishlistPageBtnBgColor: "#000000",
    wishlistPageAddedBtnBgColor: "#4CAF50",
    wishlistPageBtnTextColor: "#ffffff",
    wishlistPageRemoveIconColor: "#ff4d4d"
  };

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
 
  async function fetchCustomization() {
    try {
      const res = await fetch(`${APP_URL}/api/customization?shop=${SHOP}`);
      const data = await res.json();
      if (data.id) {
        customConfig = data;
        const root = document.documentElement;
        root.style.setProperty('--wishlist-page-btn-bg', data.wishlistPageBtnBgColor);
        root.style.setProperty('--wishlist-page-btn-text', data.wishlistPageBtnTextColor);
        root.style.setProperty('--wishlist-page-added-bg', data.wishlistPageAddedBtnBgColor);
        root.style.setProperty('--wishlist-page-remove-color', data.wishlistPageRemoveIconColor);
        root.style.setProperty('--wishlist-share-bg', data.shareBtnBgColor);
        root.style.setProperty('--wishlist-share-icon', data.shareBtnIconColor);
        root.style.setProperty('--wishlist-page-font', data.wishlistPageFont || 'inherit');
        root.style.setProperty('--grid-mobile', data.productCardGridMobile || 2);
        root.style.setProperty('--grid-tablet', data.productCardGridTablet || 3);
        root.style.setProperty('--grid-desktop', data.productCardGridDesktop || 4);
        root.style.setProperty('--grid-gap', (data.productCardGridGap || 5) + 'px');
      }
    } catch (err) { console.error("Customization Fetch Error:", err); }
  }

  async function fetchWishlist() {
    await fetchCustomization(); // Load styles first
    const sid = getSessionId();
    try {
      // 1. Fetch Cart first to check for existing items
      const cartRes = await fetch("/cart.js");
      const cartData = await cartRes.json();
      currentCartIds = cartData.items.map((item) => item.variant_id.toString());

      // 2. Fetch Wishlist
      const res = await fetch(
        `${APP_URL}/api/wishlist?shop=${SHOP}&customerId=${CUSTOMER_ID || ""}&sessionId=${sid || ""}`,
      );
      const data = await res.json();
      currentWishlistId = data.wishlistId;
      renderWishlist(data.items || []);

      // 3. Handle Shared Wishlist if present in URL
      handleSharedWishlist();
    } catch (err) {
      console.error("Wishlist Fetch Error:", err);
      const container = document.getElementById("wishlist-grid-container");
      if (container) {
        container.innerHTML = '<p class="wishlist__empty-message">Error loading wishlist. Please try again.</p>';
      }
    }
  }

  async function handleSharedWishlist() {
    const urlParams = new URLSearchParams(window.location.search);
    const sharedId = urlParams.get('shared_id');

    if (sharedId && sharedId !== currentWishlistId) {
      try {
        // 1. Fetch items of the shared wishlist
        const res = await fetch(`${APP_URL}/api/wishlist?shop=${SHOP}&sharedId=${sharedId}`);
        const data = await res.json();

        if (data.items && data.items.length > 0) {
          // 2. Bulk add them to the current user's wishlist
          await fetch(`${APP_URL}/api/wishlist?shop=${SHOP}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              customerId: CUSTOMER_ID,
              sessionId: getSessionId(),
              status: "bulk_add",
              items: data.items
            }),
          });

          // 3. Clean up URL
          const newUrl = new URL(window.location.href);
          newUrl.searchParams.delete('shared_id');
          window.history.replaceState({}, document.title, newUrl.toString());

          // 4. Refresh to show new items
          fetchWishlist();
        }
      } catch (err) {
        console.error("Shared Wishlist Import Error:", err);
      }
    }
  }

  window.handleShare = () => {
    if (!currentWishlistId) {
      alert("Please add some items to your wishlist first before sharing!");
      return;
    }

    const shareUrl = new URL(window.location.href);
    shareUrl.searchParams.set('shared_id', currentWishlistId);

    if (navigator.share) {
      navigator.share({
        title: customConfig.wishlistPageTitle || "My Wishlist",
        text: "Check out my wishlist!",
        url: shareUrl.toString()
      }).catch((err) => {
        if (err.name !== "AbortError") console.error("Share Error:", err);
      });
    } else {
      navigator.clipboard.writeText(shareUrl.toString()).then(() => {
        alert("Wishlist link copied to clipboard!");
      }).catch(err => {
        console.error("Clipboard Error:", err);
        alert("Failed to copy link. Please copy it from the address bar.");
      });
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
  // Fix for Dawn/Horizon themes: Injecting HTML via JS often breaks <link media="print" onload="...">
  if (window.location.pathname.includes('/pages/')) {
      // 1. Force all cart AJAX requests to fetch sections from a page that definitely has the perfect cart-drawer (like /collections/all)
      const originalFetch = window.fetch;
      window.fetch = async function() {
          const url = arguments[0];
          if (url && typeof url === 'string' && (url.includes('/cart/change') || url.includes('/cart/add') || url.includes('/cart/update'))) {
              if (arguments[1] && arguments[1].body) {
                  if (arguments[1].body instanceof FormData) {
                      arguments[1].body.set('sections_url', '/collections/all');
                  } else if (typeof arguments[1].body === 'string') {
                      try {
                          let json = JSON.parse(arguments[1].body);
                          if (json.sections || json.sections_url) {
                              json.sections_url = '/collections/all';
                              arguments[1].body = JSON.stringify(json);
                          }
                      } catch(e) {}
                  }
              }
          }
          return originalFetch.apply(this, arguments);
      };

      // 2. Fix all unstyled CSS links injected by Shopify Section API
      setInterval(() => {
          document.querySelectorAll('link[media="print"]').forEach(link => {
              if (link.href && (link.href.includes('cart') || link.href.includes('component'))) {
                  link.media = 'all';
              }
          });
      }, 500);
  }

  const container = document.getElementById("wishlist-page-container");
    const shareBtn = document.getElementById('wishlist-share-btn');
    if (shareBtn) {
      shareBtn.addEventListener('click', window.handleShare);
    }
  });

  // Also try to attach immediately if DOM is already loaded
  const shareBtn = document.getElementById('wishlist-share-btn');
  if (shareBtn) {
    shareBtn.addEventListener('click', window.handleShare);
  }

  function formatPrice(priceInCents) {
    const isoCode = window.wishlist_currency_iso || "USD";
    const localeCode = window.wishlist_locale_iso || undefined;
    return new Intl.NumberFormat(localeCode, {
      style: 'currency',
      currency: isoCode,
      currencyDisplay: 'narrowSymbol'
    }).format(priceInCents / 100);
  }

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

  function renderWishlist(items) {
    const container = document.getElementById("wishlist-grid-container");
    if (!container) {
      console.error("Wishlist Container #wishlist-grid-container NOT found in DOM!");
      return;
    }

    const title = getTranslation('page_title', customConfig.wishlistPageTitle);
    const emptyMsg = getTranslation('empty_message', 'Your wishlist is empty.');
    const shopNow = getTranslation('shop_now', 'Shop Now');

    if (!items || items.length === 0) {
      container.innerHTML = `
            <header class="section-header text-center" style="margin-bottom: 30px;">
                <h1 class="wishlist__title-page">${title}</h1>
            </header>
            <div class="wishlist__empty-message">${emptyMsg} <br><br> <a href="/collections/all" class="button button--primary">${shopNow}</a></div>`;
      return;
    }

    container.innerHTML = `
            <header class="section-header text-center" style="margin-bottom: 30px;">
                <h1 class="wishlist__title-page">${title}</h1>
            </header>
            <div class="wishlist__grid" style="--wishlist-card-border-color: ${customConfig.productCardBorderColor || '#e8e8e8'}; --wishlist-card-border-style: ${customConfig.productCardBorderStyle || 'solid'}; --wishlist-card-border-width: ${customConfig.productCardBorderWidth !== undefined ? customConfig.productCardBorderWidth : 1}px; --wishlist-card-border-radius: ${customConfig.productCardBorderRadius !== undefined ? customConfig.productCardBorderRadius : 8}px;">
                ${items
        .map((item) => {
          const data = item.variantItem || {};
          const imgSrc = formatImageUrl(data.product_image);
          const isInCart = currentCartIds.includes(
            item.variantId.toString(),
          );
          const isAvailable = data.available !== false;

          const btnAdded = getTranslation('added_btn_label', customConfig.wishlistPageAddedBtnLabel);
          const btnLabel = getTranslation('btn_label', customConfig.wishlistPageBtnLabel);
          const soldOut = getTranslation('sold_out', 'Sold out');
          let buttonHtml = '';
          if (!isAvailable) {
            buttonHtml = `
              <button class="wishlist__add-to-cart sold-out" disabled>
                ${soldOut}
              </button>
            `;
          } else if (customConfig.storeType === 'wholesale' && !CUSTOMER_ID) {
            buttonHtml = `
              <button class="wishlist__add-to-cart" 
                  style="background: ${customConfig.wishlistPageBtnBgColor}; color: ${customConfig.wishlistPageBtnTextColor}" 
                  onclick="window.location.href='/account/login'">
                  LogIn to add to cart
              </button>
            `;
          } else {
            buttonHtml = `
              <button class="wishlist__add-to-cart" 
                  style="background: ${isInCart ? customConfig.wishlistPageAddedBtnBgColor : customConfig.wishlistPageBtnBgColor}; color: ${customConfig.wishlistPageBtnTextColor}" 
                  onclick="toggleCart('${item.variantId}', this, ${isInCart})">
                  ${isInCart ? btnAdded : btnLabel}
              </button>
            `;
          }

          return `
                        <div class="wishlist__item" data-variant-id="${item.variantId}">
                            <button class="wishlist__remove-btn" onclick="removeFromWishlist('${item.variantId}')" style="color: ${customConfig.wishlistPageRemoveIconColor}">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                            </button>
                            <div class="wishlist__image-wrapper">
                                <img src="${imgSrc}" class="wishlist__image" alt="${data.product_title}">
                            </div>
                            <div class="wishlist__content">
                                <a href="/products/${data.product_handle}" class="wishlist__title">${data.product_title}</a>
                                <p class="wishlist__variant-title">${data.title !== "Default Title" ? data.title : ""}</p>
                                <div class="wishlist__price">${formatPrice(data.price)}</div>
                                ${buttonHtml}
                            </div>
                        </div>
                    `;
        })
        .join("")}
            </div>
        `;
  }

  window.removeFromWishlist = async (variantId) => {
    const itemEl = document.querySelector(
      `.wishlist__item[data-variant-id="${variantId}"]`,
    );
    if (itemEl) itemEl.style.opacity = "0.5";

    try {
      await fetch(`${APP_URL}/api/wishlist?shop=${SHOP}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: CUSTOMER_ID,
          sessionId: getSessionId(),
          variantId: variantId,
          status: "remove",
        }),
      });

      // Update local storage and UI
      let wishlist = JSON.parse(localStorage.getItem(WISHLIST_KEY)) || [];
      wishlist = wishlist.filter((id) => id !== variantId);
      localStorage.setItem(WISHLIST_KEY, JSON.stringify(wishlist));
      window.dispatchEvent(new CustomEvent("wishlist:changed"));

      fetchWishlist(); // Re-render
    } catch (err) {
      console.error("Remove Error:", err);
      if (itemEl) itemEl.style.opacity = "1";
    }
  };

  window.toggleCart = async (variantId, btn, isInCart) => {
    btn.disabled = true;
    btn.innerText = isInCart ? "Removing..." : "Adding...";

    try {
      const url = isInCart ? "/cart/change.js" : "/cart/add.js";
      let bodyData = isInCart
        ? { id: variantId.toString(), quantity: 0 }
        : {
            id: parseInt(variantId),
            quantity: 1,
            properties: { _eventType: "PURCHASE" }
          };

      // Try to find Dawn's drawer/popup to request appropriate sections
      let cartComponent = null;
      let formData = new FormData();
      
      if (isInCart) {
          formData.append('id', variantId.toString());
          formData.append('quantity', '0');
      } else {
          formData.append('id', variantId.toString());
          formData.append('quantity', '1');
          formData.append('properties[_eventType]', 'PURCHASE');
      }

      if (!isInCart) {
        cartComponent = document.querySelector('cart-notification') || document.querySelector('cart-drawer');
        if (cartComponent && typeof cartComponent.getSectionsToRender === 'function') {
          try {
            const sections = cartComponent.getSectionsToRender().map(s => s.id);
            formData.append('sections', sections.join(','));
            const safeUrl = window.location.pathname.includes('/pages/') ? '/collections/all' : window.location.pathname;
            formData.append('sections_url', safeUrl);
          } catch(e) {}
        }
      }

      const response = await fetch(url, {
        method: "POST",
        headers: { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" },
        body: formData,
      });

      if (response.ok) {
        const parsedState = await response.json();
        
        const btnAdded = getTranslation('added_btn_label', customConfig.wishlistPageAddedBtnLabel);
        btn.innerText = isInCart ? "Removed!" : btnAdded;
        if (!isInCart) {
          btn.style.background = customConfig.wishlistPageAddedBtnBgColor;
          // Log to Analytics silently
          fetch(`${APP_URL}/api/wishlist?shop=${SHOP}`, {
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
          btn.style.background = "";
        }
        btn.disabled = false;
        btn.setAttribute('onclick', `toggleCart('${variantId}', this, ${!isInCart})`);

        // Trigger UI Updates
        if (!isInCart && cartComponent && typeof cartComponent.renderContents === 'function') {
            // Fix for Horizon/Dawn: Ensure the drawer knows it's not empty before rendering
            // Otherwise, async trapFocus will look for .drawer__inner-empty and crash on null
            if (cartComponent.classList.contains('is-empty')) {
                cartComponent.classList.remove('is-empty');
            }
            
            cartComponent.renderContents(parsedState);
        } else {
            // Other Themes: Dispatch standard events
            fetch('/cart.js').then(r=>r.json()).then(cart => {
                document.documentElement.dispatchEvent(new CustomEvent('cart:updated', { bubbles: true, detail: { cart } }));
                document.documentElement.dispatchEvent(new CustomEvent('cart:refresh', { bubbles: true, detail: { cart } }));
                window.dispatchEvent(new Event('cart:refresh'));
                
                if (!isInCart) {
                    document.dispatchEvent(new CustomEvent('ajaxProduct:added', { detail: { product: cart } }));
                    document.dispatchEvent(new CustomEvent('cart:build', { bubbles: true }));
                    document.dispatchEvent(new CustomEvent('cart:open', { bubbles: true }));
                    
                    // Force open the cart drawer if available
                    setTimeout(() => {
                        const cartIcon = document.querySelector('a[href*="cart"], button[aria-controls*="cart"], button[class*="cart"], .cart-icon, .header__icon--cart, .site-header__cart, .header-cart');
                        if (cartIcon && !document.querySelector('.drawer.is-open, .cart-drawer.is-active, .cart-drawer.is-open')) {
                            cartIcon.click();
                        }
                    }, 100);
                }
            });
        }
      } else {
        throw new Error("Cart Update Failed");
      }
    } catch (err) {
      console.error("Cart Toggle Error:", err);
      btn.innerText = "Error";
      setTimeout(() => {
        btn.disabled = false;
        const btnAdded = getTranslation('added_btn_label', customConfig.wishlistPageAddedBtnLabel);
        const btnLabel = getTranslation('btn_label', customConfig.wishlistPageBtnLabel);
        btn.innerText = isInCart ? btnAdded : btnLabel;
      }, 2000);
    }
  };

  fetchWishlist();
})();
