/* Home page (the first page after sign-in for every user): welcome banner, the
   modules the signed-in user may open, the modules planned next, and, for System
   Administrators only, the technical system status (/api/health/ready). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;

  var LABELS = {
    ok: ["Connected", "success"],
    up_to_date: ["Up to date", "success"],
    pending: ["Pending migrations", "warning"],
    checksum_mismatch: ["Checksum mismatch", "danger"],
    not_configured: ["Not configured", "warning"],
    unavailable: ["Unavailable", "danger"],
    unknown: ["Unknown", "neutral"],
    error: ["Error", "danger"],
  };

  function setBadge(name, value) {
    var node = document.querySelector('[data-status="' + name + '"]');
    if (!node) return;
    var label = LABELS[value] || [value || "Unknown", "neutral"];
    node.textContent = label[0];
    node.className = "badge badge--" + label[1];
  }

  async function loadStatus() {
    setBadge("api", "unknown");
    try {
      await global.ItsApi.get("/api/health/live");
      setBadge("api", "ok");
    } catch (err) {
      setBadge("api", "unavailable");
    }
    var data;
    try {
      data = await global.ItsApi.get("/api/health/ready");
    } catch (err) {
      data = err.data; // 503 still carries the readiness detail
    }
    data = data || {};
    setBadge("database", data.database || "unknown");
    setBadge("migrations", data.migrations || "unknown");
    var checked = document.querySelector("[data-checked-at]");
    if (checked) checked.textContent = new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function greeting(name) {
    var h = new Date().getHours();
    var part = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    return part + ", " + String(name || "").split(/\s+/)[0];
  }

  function moduleCard(item, planned) {
    var children = [
      el("span", { className: "module__icon" }, [ui.icon(item.icon, "icon--lg")]),
      el("div", { className: "module__name", text: item.label }),
      el("div", { className: "module__desc", text: item.desc || "" }),
      el("div", { className: "module__foot" }, planned
        ? [el("span", { className: "badge badge--neutral badge--plain", text: "Sprint " + item.sprint })]
        : [el("span", { text: "Open" }), ui.icon("arrow-right")]),
    ];
    return planned
      ? el("div", { className: "module module--planned", "data-module": item.id }, children)
      : el("a", { className: "module", href: item.href, "data-module": item.id }, children);
  }

  function renderModules(principal) {
    var mine = ui.clear(document.querySelector("[data-modules]"));
    var planned = ui.clear(document.querySelector("[data-planned]"));
    var plannedCount = 0;
    (global.ItsNavRegistry || []).forEach(function (section) {
      section.items.forEach(function (item) {
        if (item.id === "home") return;
        if (item.permission && principal.permissions.indexOf(item.permission) === -1) return;
        if (item.available) mine.appendChild(moduleCard(item, false));
        else if (plannedCount < 8) {
          planned.appendChild(moduleCard(item, true));
          plannedCount += 1;
        }
      });
    });
    if (!mine.childNodes.length) mine.appendChild(el("p", { className: "muted", text: "No modules are available to your account yet." }));
    if (!plannedCount) document.querySelector("[data-planned-title]").hidden = true;
  }

  global.addEventListener("its:ready", function (e) {
    var h = document.querySelector("[data-greeting]");
    if (h) h.textContent = greeting(e.detail.displayName);
    renderModules(e.detail);
    // System status is for System Administrators only; other users never see or load it.
    var status = document.querySelector("[data-system-status]");
    if (status && (e.detail.roles || []).indexOf("system_administrator") !== -1) {
      status.hidden = false;
      var refresh = document.querySelector("[data-refresh-status]");
      if (refresh) refresh.addEventListener("click", loadStatus);
      loadStatus();
    }
  });
})(window, document);
