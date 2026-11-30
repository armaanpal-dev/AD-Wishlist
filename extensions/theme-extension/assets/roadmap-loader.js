(function () {
  const source = document.currentScript;
  if (!source || window.wishlistRoadmapLoading) return;
  window.wishlistRoadmapLoading = true;
  const template = source.previousElementSibling;
  const script = url => new Promise((resolve, reject) => {
    const node = document.createElement("script");
    node.src = url; node.onload = resolve; node.onerror = reject; document.head.append(node);
  });
  async function start() {
    const response = await fetch("/apps/wishlist/customization", { credentials: "same-origin" });
    if (!response.ok) throw new Error("Configuration unavailable");
    const config = await response.json();
    if (config.roadmapFeaturesEnabled !== true) return;
    let tags = []; try { tags = JSON.parse(source.dataset.wgTags || "[]"); } catch { /* Missing tags do not grant access. */ }
    window.wishlist_experience_customer = { id: source.dataset.wgCustomer || "", tags: Array.isArray(tags) ? tags : [] };
    if (!document.getElementById("wg-guest-capture-form") && template?.matches("template[data-wg-guest-capture]")) document.body.append(template.content.cloneNode(true));
    const style = document.createElement("link"); style.rel = "stylesheet"; style.href = source.dataset.wgStyle; document.head.append(style);
    if (!window.wishlistMarket) await script(source.dataset.wgMarkets);
    await script(source.dataset.wgExperience);
    await script(source.dataset.wgCampaign);
  }
  const boot = () => start().catch(() => { window.wishlistRoadmapLoading = false; console.warn("Optional wishlist features could not load."); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true }); else boot();
})();
