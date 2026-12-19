/* AD Wishlist loyalty program on the online store. Three places, one renderer:
   - "panel": the box on the wishlist page (hidden when the store chose customer accounts only);
   - "widget": a floating Rewards button on every page that opens a panel;
   - "page": the store's Rewards page.
   The app embed loads this file only when the store shows the program (it sets
   window.wishlist_loyalty_mode). Data comes from the app proxy, where Shopify signs the shop
   and the signed-in customer. All text is set with textContent. */
(function () {
  "use strict";
  if (window.ADWishlistLoyalty) { window.ADWishlistLoyalty.start(); return; }

  var DEFAULTS = {
    title: "Your rewards",
    balance: "You have {points} points",
    pending: "{points} more points on the way",
    progress: "{points} more points to a {reward} reward",
    earn: "Earn {points} points for every {amount} you spend.",
    sign_in: "Sign in to earn points on every order.",
    redeem: "Get {reward} off for {points} points",
    redeem_points: "Points to redeem",
    redeem_minimum: "Redeem at least {points} points.",
    redeem_too_many: "You only have {points} available points.",
    delete: "Delete",
    deleting: "Deleting…",
    deleted: "Coupon deleted. {points} points were returned.",
    code: "{reward} off: {code}",
    expires: "Use by {date}",
    copy: "Copy code",
    copied: "Copied",
    error: "Something went wrong. Please try again.",
    button: "Rewards",
    close: "Close",
    how_title: "How it works",
    rule_reward: "{points} points = {reward} off your order",
    rule_pending: "Points can be used {days} days after your order is paid.",
    rule_expiry: "Points expire after {months} months without earning or spending.",
    expires_on: "Your points expire on {date} unless you earn or spend some before then.",
    sign_in_link: "Sign in or create an account"
  };

  function root() { return String(window.wishlist_root_url || "/").replace(/\/?$/, "/"); }
  function endpoint() { return root() + "apps/wishlist/loyalty"; }
  function locale() { return window.wishlist_locale_iso || undefined; }
  // Shopify's `t` filter HTML-escapes translations (You&#39;ll); this text is set with
  // textContent, so turn the entities back into characters.
  function decode(value) { return String(value).replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos);/gi, function (match, code) { var named = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" }[code.toLowerCase()]; if (named) return named; var number = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10); return number > 0 && number < 0x110000 ? String.fromCodePoint(number) : match; }); }
  function text(key, values) {
    var translations = window.wishlist_loyalty_translations || {};
    var own = translations[key];
    var template = decode(String(own && own.indexOf("translation missing") === -1 ? own : DEFAULTS[key] || ""));
    return template.replace(/\{(\w+)\}/g, function (match, name) {
      return values && Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match;
    });
  }
  function money(amount, currency) {
    try {
      var currencyDigits = new Intl.NumberFormat(locale(), { style: "currency", currency: currency }).resolvedOptions().maximumFractionDigits;
      return new Intl.NumberFormat(locale(), { style: "currency", currency: currency, maximumFractionDigits: amount % 1 ? currencyDigits : 0 }).format(amount);
    } catch (error) {
      return amount + " " + currency;
    }
  }
  function count(value) {
    try { return new Intl.NumberFormat(locale()).format(value); } catch (error) { return String(value); }
  }
  function day(value) {
    try { return new Date(value).toLocaleDateString(locale()); } catch (error) { return String(value).slice(0, 10); }
  }

  // What is shown, kept apart from the page so it can be tested.
  function model(state, variant) {
    if (!state || !state.enabled) return null;
    if (variant === "panel" && state.display === "none") return null;
    var reward = money(state.rewardValue, state.currency);
    var earn = text("earn", { points: count(state.pointsPerUnit), amount: money(1, state.currency) });
    var rules = [earn, text("rule_reward", { points: count(state.rewardPoints), reward: reward })];
    if (state.pendingDays > 0) rules.push(text("rule_pending", { days: count(state.pendingDays) }));
    if (state.pointsExpiryMonths > 0) rules.push(text("rule_expiry", { months: count(state.pointsExpiryMonths) }));
    if (!state.signedIn) return { title: text("title"), lines: [earn, text("sign_in")], progress: null, action: null, codes: [], rules: rules, signedIn: false };
    var available = Math.max(0, Number(state.balance && state.balance.available) || 0);
    var pending = Math.max(0, Number(state.balance && state.balance.pending) || 0);
    var needed = Math.max(0, state.rewardPoints - available);
    var lines = [text("balance", { points: count(available) })];
    if (pending > 0) lines.push(text("pending", { points: count(pending) }));
    lines.push(needed > 0 ? text("progress", { points: count(needed), reward: reward }) : earn);
    if (state.pointsExpireOn && available > 0) lines.push(text("expires_on", { date: day(state.pointsExpireOn) }));
    return {
      title: text("title"),
      lines: lines,
      progress: Math.min(100, Math.round(available / state.rewardPoints * 100)),
      action: needed === 0 && state.canRedeem ? text("redeem", { reward: reward, points: count(state.rewardPoints) }) : null,
      codes: (state.rewards || []).map(function (item) {
        return { code: item.code, label: text("code", { reward: money(item.value, item.currency), code: item.code }), reward: money(item.value, item.currency), expires: text("expires", { date: day(item.expiresAt) }) };
      }),
      rules: rules,
      signedIn: true
    };
  }

  function element(tag, className, content) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = content;
    return node;
  }

  function render(container, state, message, variant) {
    var view = model(state, variant || "panel");
    container.textContent = "";
    if (!view) { container.hidden = true; return; }
    container.hidden = false;
    container.appendChild(element(variant === "page" ? "h2" : "h3", "wishlist-loyalty__title", view.title));
    view.lines.forEach(function (line, index) { container.appendChild(element("p", "wishlist-loyalty__line wishlist-loyalty__line--" + index, line)); });
    if (view.progress !== null) {
      var bar = element("div", "wishlist-loyalty__bar");
      bar.setAttribute("role", "progressbar");
      bar.setAttribute("aria-valuemin", "0");
      bar.setAttribute("aria-valuemax", "100");
      bar.setAttribute("aria-valuenow", String(view.progress));
      var fill = element("span", "wishlist-loyalty__fill");
      fill.style.width = view.progress + "%";
      bar.appendChild(fill);
      container.appendChild(bar);
    }
    if (view.action) {
      var pointsInput = element("input", "wishlist-loyalty__points");
      pointsInput.id = "adw-loyalty-points-" + variant;
      pointsInput.type = "number";
      pointsInput.min = String(state.rewardPoints);
      pointsInput.max = String(Math.floor(Number(state.balance && state.balance.available) || 0));
      pointsInput.step = "1";
      pointsInput.value = pointsInput.max;
      pointsInput.setAttribute("aria-label", text("redeem_points"));
      var pointsLabel = element("label", "wishlist-loyalty__points-label", text("redeem_points"));
      pointsLabel.htmlFor = pointsInput.id;
      container.appendChild(pointsLabel);
      container.appendChild(pointsInput);
      var pointsError = element("p", "wishlist-loyalty__validation");
      pointsError.setAttribute("role", "alert");
      pointsError.hidden = true;
      container.appendChild(pointsError);
      var button = element("button", "wishlist-loyalty__redeem button", view.action);
      button.type = "button";
      function updateRedeemLabel() {
        var points = Number(pointsInput.value);
        var value = points * Number(state.rewardValue) / Number(state.rewardPoints);
        pointsError.textContent = points > Number(pointsInput.max)
          ? text("redeem_too_many", { points: count(Number(pointsInput.max)) })
          : points > 0 && points < Number(state.rewardPoints) ? text("redeem_minimum", { points: count(state.rewardPoints) }) : "";
        pointsError.hidden = !pointsError.textContent;
        button.textContent = Number.isSafeInteger(points) && points >= Number(state.rewardPoints) && points <= Number(pointsInput.max)
          ? text("redeem", { reward: money(value, state.currency), points: count(points) }) : view.action;
        button.disabled = !Number.isSafeInteger(points) || points < Number(state.rewardPoints) || points > Number(pointsInput.max);
      }
      pointsInput.addEventListener("input", updateRedeemLabel);
      button.addEventListener("click", function () { redeem(container, button, variant, pointsInput.value); });
      updateRedeemLabel();
      container.appendChild(button);
    }
    if (message) {
      var note = element("p", "wishlist-loyalty__message", message);
      note.setAttribute("role", "status");
      container.appendChild(note);
    }
    view.codes.forEach(function (item) {
      var row = element("div", "wishlist-loyalty__code");
      row.appendChild(element("span", "wishlist-loyalty__coupon-value", item.reward + " off"));
      row.appendChild(element("span", "wishlist-loyalty__code-text", item.code));
      row.appendChild(element("span", "wishlist-loyalty__code-expiry", item.expires));
      var controls = element("div", "wishlist-loyalty__coupon-actions");
      var copy = element("button", "wishlist-loyalty__copy", text("copy"));
      copy.type = "button";
      copy.addEventListener("click", function () {
        if (navigator.clipboard) navigator.clipboard.writeText(item.code).then(function () { copy.textContent = text("copied"); }).catch(function () {});
      });
      controls.appendChild(copy);
      var remove = element("button", "wishlist-loyalty__delete", text("delete"));
      remove.type = "button";
      remove.setAttribute("aria-label", text("delete") + " " + item.code);
      remove.addEventListener("click", function () { deleteReward(container, remove, item.code, variant); });
      controls.appendChild(remove);
      row.appendChild(controls);
      container.appendChild(row);
    });
    if (!view.signedIn && window.wishlist_loyalty_login_url && variant !== "panel") {
      var link = element("a", "wishlist-loyalty__sign-in button", text("sign_in_link"));
      link.href = window.wishlist_loyalty_login_url;
      container.appendChild(link);
    }
    if (variant === "widget" || variant === "page") {
      container.appendChild(element(variant === "page" ? "h3" : "h4", "wishlist-loyalty__how", text("how_title")));
      var list = element("ul", "wishlist-loyalty__rules");
      view.rules.forEach(function (rule) { list.appendChild(element("li", null, rule)); });
      container.appendChild(list);
    }
  }

  function load(container, message, variant) {
    return fetch(endpoint(), { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (response) { if (!response.ok) throw new Error("Rewards unavailable"); return response.json(); })
      .then(function (state) { render(container, state, message, variant); return state; })
      .catch(function () { container.hidden = variant !== "widget"; if (variant === "widget") container.textContent = text("error"); return null; });
  }

  function redeem(container, button, variant, points) {
    button.disabled = true;
    fetch(endpoint(), { method: "POST", credentials: "same-origin", headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: "intent=redeem&points=" + encodeURIComponent(points) })
      .then(function (response) { return response.json().catch(function () { return {}; }); })
      .then(function (result) { return load(container, result && result.error ? result.error : null, variant); })
      .catch(function () { load(container, text("error"), variant); });
  }

  // No confirmation: deleting an unused coupon only returns its points. The button shows a
  // spinner and every coupon action waits until the list reloads.
  function deleteReward(container, button, code, variant) {
    Array.prototype.forEach.call(container.querySelectorAll(".wishlist-loyalty__delete, .wishlist-loyalty__copy, .wishlist-loyalty__redeem"), function (control) { control.disabled = true; });
    button.classList.add("is-loading");
    button.setAttribute("aria-busy", "true");
    button.textContent = text("deleting");
    fetch(endpoint(), { method: "POST", credentials: "same-origin", headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: "intent=delete&code=" + encodeURIComponent(code) })
      .then(function (response) { return response.json().catch(function () { return {}; }); })
      .then(function (result) { return load(container, result && result.error ? result.error : result && result.deleted ? text("deleted", { points: count(result.points) }) : null, variant); })
      .catch(function () { load(container, text("error"), variant); });
  }

  // Floating button. The panel's content loads on first open, so pages stay light.
  function startWidget(mode) {
    if (document.getElementById("adw-loyalty-launcher")) return;
    var side = mode.position === "right" ? "right" : "left";
    var launcher = element("button", "adw-loyalty-launcher adw-loyalty-launcher--" + side);
    launcher.id = "adw-loyalty-launcher";
    launcher.type = "button";
    launcher.setAttribute("aria-expanded", "false");
    launcher.setAttribute("aria-controls", "adw-loyalty-panel");
    launcher.appendChild(element("span", "adw-loyalty-launcher__icon"));
    launcher.appendChild(element("span", "adw-loyalty-launcher__label", text("button")));
    var panel = element("section", "adw-loyalty-panel adw-loyalty-panel--" + side);
    panel.id = "adw-loyalty-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", text("title"));
    panel.hidden = true;
    var close = element("button", "adw-loyalty-panel__close", "×");
    close.type = "button";
    close.setAttribute("aria-label", text("close"));
    var body = element("div", "wishlist-loyalty wishlist-loyalty--widget");
    body.setAttribute("aria-live", "polite");
    panel.appendChild(close);
    panel.appendChild(body);
    var loaded = false;
    function setOpen(open) {
      panel.hidden = !open;
      launcher.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        close.focus();
        // A failed load is tried again the next time the panel opens.
        if (!loaded) { loaded = true; load(body, null, "widget").then(function (state) { loaded = Boolean(state); }); }
      } else {
        launcher.focus();
      }
    }
    launcher.addEventListener("click", function () { setOpen(panel.hidden); });
    close.addEventListener("click", function () { setOpen(false); });
    document.addEventListener("keydown", function (event) { if (event.key === "Escape" && !panel.hidden) setOpen(false); });
    document.body.appendChild(launcher);
    document.body.appendChild(panel);
  }

  // Rewards page: the program goes under the page title, like the wishlist page.
  function startPage() {
    if (document.getElementById("adw-loyalty-page")) return;
    var section = element("section", "wishlist-loyalty wishlist-loyalty--page");
    section.id = "adw-loyalty-page";
    section.setAttribute("aria-live", "polite");
    var main = document.querySelector("#MainContent, main") || document.body;
    var title = main.querySelector(".main-page-title, .page-title, h1");
    var host = title && (title.closest(".shopify-section") || title.parentElement);
    if (host && host.parentElement && host.insertAdjacentElement) host.insertAdjacentElement("afterend", section);
    else if (main.prepend) main.prepend(section);
    else main.appendChild(section);
    load(section, null, "page");
  }

  function start() {
    var panel = document.getElementById("wishlist-loyalty");
    if (panel && !panel.getAttribute("data-started")) { panel.setAttribute("data-started", "true"); load(panel, null, "panel"); }
    var mode = window.wishlist_loyalty_mode;
    if (mode && mode.display === "widget") startWidget(mode);
    if (mode && mode.display === "page") startPage();
  }

  window.ADWishlistLoyalty = { model: model, render: render, start: start };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
