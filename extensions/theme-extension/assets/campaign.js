(function () {
  if (window.wishlistCampaignLoaded) return;
  window.wishlistCampaignLoaded = true;
  const KEY = "wg_campaign_touch";
  const allowed = () => window.Shopify?.customerPrivacy?.analyticsProcessingAllowed?.() === true && window.Shopify?.customerPrivacy?.marketingAllowed?.() === true;
  let pending = Promise.resolve();
  async function capture() {
    try {
      if (!allowed()) {
        const previous = JSON.parse(localStorage.getItem(KEY) || "null"), sessionId = localStorage.getItem("wishlist_session_id");
        localStorage.removeItem(KEY);
        if (previous?.token && sessionId) await fetch("/apps/wishlist/campaign", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ intent: "revoke", token: previous.token, sessionId }) });
        return;
      }
      const linkToken = new URL(location.href).searchParams.get("wg_campaign");
      if (!/^[a-f0-9]{48}$/.test(linkToken || "")) return;
      let sessionId = localStorage.getItem("wishlist_session_id");
      if (!sessionId) { sessionId = "guest_" + crypto.randomUUID(); localStorage.setItem("wishlist_session_id", sessionId); }
      const response = await fetch("/apps/wishlist/campaign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ linkToken, sessionId, analyticsConsent: true, marketingConsent: true }) });
      if (!response.ok) { localStorage.removeItem(KEY); return; }
      const touch = await response.json();
      if (allowed()) localStorage.setItem(KEY, JSON.stringify(touch));
    } catch { /* Optional attribution must not prevent wishlist or cart actions. */ }
  }
  function refresh() { pending = capture(); }
  window.wishlistCampaignToken = async wishlistId => {
    try {
      // Cart actions must stay usable if the optional attribution service is slow.
      await Promise.race([pending, new Promise(resolve => setTimeout(resolve, 500))]);
      if (!allowed()) { await capture(); return ""; }
      const touch = JSON.parse(localStorage.getItem(KEY) || "null");
      return touch?.wishlistId === wishlistId && new Date(touch.expiresAt).getTime() > Date.now() && /^[a-f0-9]{48}$/.test(touch.token) ? touch.token : "";
    } catch { return ""; }
  };
  document.addEventListener("visitorConsentCollected", refresh);
  document.addEventListener("shopifyCustomerPrivacyApiLoaded", refresh);
  if (window.Shopify?.customerPrivacy) refresh();
  else if (window.Shopify?.loadFeatures) window.Shopify.loadFeatures([{ name: "consent-tracking-api", version: "0.2" }], error => { if (!error) refresh(); });
})();
