/* Admin home page: shows technical system status from /api/health/ready.
   This is a foundation check only, not a business dashboard. */
(function (global, document) {
  "use strict";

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
    if (checked) checked.textContent = new Date().toLocaleString();
  }

  function init() {
    var refresh = document.querySelector("[data-refresh-status]");
    if (refresh) refresh.addEventListener("click", loadStatus);
    loadStatus();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(window, document);
