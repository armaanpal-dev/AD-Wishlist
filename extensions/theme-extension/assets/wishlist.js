(function () {
  const WISHLIST_KEY = "shopify_wishlist";
  const SESSION_KEY = "wishlist_session_id";
  const APP_URL = "https://correct-betting-participants-greg.trycloudflare.com";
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

  // Attach event listener to the floating share button
  document.addEventListener('DOMContentLoaded', () => {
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

    if (!items || items.length === 0) {
      container.innerHTML = `
            <header class="section-header text-center" style="margin-bottom: 30px;">
                <h1 class="wishlist__title-page">${customConfig.wishlistPageTitle}</h1>
            </header>
            <div class="wishlist__empty-message">Your wishlist is empty. <br><br> <a href="/collections/all" class="button button--primary">Shop Now</a></div>`;
      return;
    }

    container.innerHTML = `
            <header class="section-header text-center" style="margin-bottom: 30px;">
                <h1 class="wishlist__title-page">${customConfig.wishlistPageTitle}</h1>
            </header>
            <div class="wishlist__grid">
                ${items
        .map((item) => {
          const data = item.variantItem || {};
          const imgSrc = formatImageUrl(data.product_image);
          const isInCart = currentCartIds.includes(
            item.variantId.toString(),
          );
          const isAvailable = data.available !== false;

          let buttonHtml = '';
          if (!isAvailable) {
            buttonHtml = `
              <button class="wishlist__add-to-cart sold-out" disabled>
                Sold out
              </button>
            `;
          } else {
            buttonHtml = `
              <button class="wishlist__add-to-cart" 
                  style="background: ${isInCart ? customConfig.wishlistPageAddedBtnBgColor : customConfig.wishlistPageBtnBgColor}; color: ${customConfig.wishlistPageBtnTextColor}" 
                  onclick="toggleCart('${item.variantId}', this, ${isInCart})">
                  ${isInCart ? customConfig.wishlistPageAddedBtnLabel : customConfig.wishlistPageBtnLabel}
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
                                <div class="wishlist__price">$${(data.price / 100).toFixed(2)}</div>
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
      const body = isInCart
        ? JSON.stringify({ id: variantId.toString(), quantity: 0 })
        : JSON.stringify({
          items: [
            {
              id: parseInt(variantId),
              quantity: 1,
              properties: { _eventType: "PURCHASE" },
            },
          ],
        });

      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body,
      });

      if (response.ok) {
        btn.innerText = isInCart ? "Removed!" : customConfig.wishlistPageAddedBtnLabel;
        if (!isInCart) {
          btn.style.background = customConfig.wishlistPageAddedBtnBgColor;
          // Log to Analytics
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
        } else btn.style.background = "";

        // Refresh page to update cart state
        setTimeout(() => {
          window.location.reload();
        }, 500);
      } else {
        throw new Error("Cart Update Failed");
      }
    } catch (err) {
      console.error("Cart Toggle Error:", err);
      btn.innerText = "Error";
      setTimeout(() => {
        btn.disabled = false;
        btn.innerText = isInCart ? customConfig.wishlistPageAddedBtnLabel : customConfig.wishlistPageBtnLabel;
      }, 2000);
    }
  };

  fetchWishlist();
})();
