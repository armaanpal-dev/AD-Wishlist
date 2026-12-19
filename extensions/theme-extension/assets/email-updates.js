/* "Email me about my saved items" for signed-in shoppers. Two places, one box:
   - on the wishlist page, above the list, where it can be ticked or unticked any time;
   - in a corner once after an item is saved, for shoppers who never chose. Closing it is final
     on this device.
   It is never ticked in advance. snippets/email-updates.liquid loads this file only when it may
   be needed. The server decides whether it is shown; Shopify signs who the shopper is. */
(function () {
  "use strict";
  if (window.ADWishlistEmailUpdates) return;
  var config = window.wishlist_email_updates;
  if (!config || !config.customer) return;

  var DEFAULTS = {
    label: "Email me about my saved items",
    detail: "You'll also get news and offers from {shop}. You can unsubscribe at any time.",
    preference: "This changes wishlist emails only. Your other email subscriptions stay the same.",
    on: "Done. We'll email you about your saved items.",
    off: "You won't get wishlist emails anymore.",
    error: "That didn't work. Please try again.",
    close: "Close"
  };
  var ANSWERED = "wishlist_email_answered_" + config.customer;
  var SKIP = "wishlist_email_skip_" + config.customer;
  var asking = false;

  function endpoint() { return String(config.root || "/").replace(/\/?$/, "/") + "apps/wishlist/email-updates"; }
  // Shopify's `t` filter HTML-escapes translations (You&#39;ll); this text is set with
  // textContent, so turn the entities back into characters.
  function decode(value) { return String(value).replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos);/gi, function (match, code) { var named = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" }[code.toLowerCase()]; if (named) return named; var number = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10); return number > 0 && number < 0x110000 ? String.fromCodePoint(number) : match; }); }
  function text(key) {
    var own = config.text && config.text[key];
    return decode(String(own && own.indexOf("translation missing") === -1 ? own : DEFAULTS[key])).replace("{shop}", function () { return config.shop || ""; });
  }
  // Browsers that block storage throw on every access; the box then only forgets.
  function recall(area, key) { try { return window[area].getItem(key); } catch (error) { return null; } }
  function keep(area, key) { try { window[area].setItem(key, "1"); } catch (error) { /* Storage is blocked. */ } }

  function load() {
    return fetch(endpoint(), { headers: { Accept: "application/json" } }).then(function (response) {
      if (!response.ok) throw new Error("Unavailable");
      return response.json();
    });
  }
  function save(on) {
    return fetch(endpoint(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: on }) }).then(function (response) {
      if (!response.ok) throw new Error("Not saved");
      return response.json();
    });
  }
  function element(tag, className, content) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = content;
    return node;
  }

  function box(on, saved, signup) {
    var root = element("section", "wishlist-email-updates");
    root.setAttribute("aria-label", text("label"));
    if (signup) {
      // Move the real Liquid form. Shopify handles CAPTCHA and confirmation.
      var form = document.getElementById(config.signupForm);
      if (!form) return null;
      root.appendChild(form);
      form.addEventListener("submit", function () { keep("localStorage", ANSWERED); });
      return root;
    }
    var label = element("label", "wishlist-email-updates__label");
    var input = element("input");
    input.type = "checkbox";
    input.checked = Boolean(on);
    label.appendChild(input);
    label.appendChild(element("span", null, text("label")));
    var status = element("p", "wishlist-email-updates__status");
    status.setAttribute("role", "status");
    input.addEventListener("change", function () {
      var wanted = input.checked;
      input.disabled = true;
      status.textContent = "";
      save(wanted).then(function () {
        status.textContent = text(wanted ? "on" : "off");
        keep("localStorage", ANSWERED);
        if (saved) saved(wanted);
      }).catch(function () {
        input.checked = !wanted;
        status.textContent = text("error");
      }).then(function () { input.disabled = false; });
    });
    root.appendChild(label);
    root.appendChild(element("p", "wishlist-email-updates__detail", text("preference")));
    root.appendChild(status);
    return root;
  }

  function showOnPage() {
    var list = document.getElementById("wishlist-grid-container");
    if (!list || document.getElementById("wishlist-email-updates")) return;
    load().then(function (state) {
      if (!state.show || document.getElementById("wishlist-email-updates")) return;
      var root = box(state.on, null, state.signup);
      if (!root) return;
      root.id = "wishlist-email-updates";
      // Below the list, so the page opens with the shopper's saved items and title.
      list.parentNode.insertBefore(root, list.nextSibling);
    }).catch(function () { /* The wishlist works without it. */ });
  }

  function ask() {
    if (asking || config.subscribed || document.getElementById("wishlist-grid-container")) return;
    if (recall("localStorage", ANSWERED) || recall("sessionStorage", SKIP)) return;
    asking = true;
    load().then(function (state) {
      // Once per visit, whatever the answer, so saving several items asks only once.
      keep("sessionStorage", SKIP);
      if (!state.show || !state.ask) return;
      var root = box(false, function (on) { if (on) setTimeout(function () { root.remove(); }, 5000); }, state.signup);
      if (!root) return;
      root.className += " wishlist-email-updates--ask";
      var close = element("button", "wishlist-email-updates__close", "×");
      close.type = "button";
      close.setAttribute("aria-label", text("close"));
      close.addEventListener("click", function () { keep("localStorage", ANSWERED); root.remove(); });
      root.appendChild(close);
      document.body.appendChild(root);
    }).catch(function () { asking = false; });
  }

  window.ADWishlistEmailUpdates = { ask: ask, showOnPage: showOnPage };
  document.addEventListener("wishlist:saved", ask);
  document.addEventListener("wishlist:loaded", showOnPage);
  // What happened while this file was still loading.
  if (config.saved) ask();
  if (window.ADWishlistLoaded) showOnPage();
})();
