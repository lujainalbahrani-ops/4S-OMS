/* Audit Log page. Requires audit.view (checked by the server). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var PAGE_SIZE = 50;
  var state = { page: 1, filters: {} };

  var ACTION_LABELS = {
    "auth.login": ["Signed in", "success"],
    "auth.login_failed": ["Sign-in failed", "danger"],
    "user.created": ["User created", "neutral"],
    "user.updated": ["User changed", "neutral"],
    "user.password_reset": ["Password reset", "warning"],
    "user.password_changed": ["Password changed", "neutral"],
    "role.created": ["Role created", "neutral"],
    "role.updated": ["Role changed", "neutral"],
    "role.deleted": ["Role deleted", "warning"],
    "technician.created": ["Technician added", "neutral"],
    "technician.updated": ["Technician changed", "neutral"],
  };

  function fmt(v) {
    if (v === null || v === undefined || v === "") return "–";
    if (Array.isArray(v)) return v.length ? v.join(", ") : "none";
    if (typeof v === "boolean") return v ? "yes" : "no";
    return String(v);
  }

  /** Before → after, only for the fields that changed (or all "after" fields for a creation). */
  function changes(item) {
    var before = item.before || {};
    var after = item.after || {};
    var keys = Object.keys(Object.assign({}, before, after));
    var list = el("ul", { className: "change-list" });
    keys.forEach(function (k) {
      var b = JSON.stringify(before[k]);
      var a = JSON.stringify(after[k]);
      if (item.before && b === a) return;
      list.appendChild(el("li", {}, [
        el("span", { className: "change-list__key", text: k + ": " }),
        item.before ? el("span", { className: "change-list__old", text: fmt(before[k]) }) : null,
        item.before ? " → " : null,
        el("span", { text: fmt(after[k]) }),
      ]));
    });
    var out = el("div", {}, []);
    if (item.reason) out.appendChild(el("div", { className: "muted small", text: item.reason }));
    if (list.childNodes.length) out.appendChild(list);
    return out;
  }

  function render(data) {
    var body = ui.clear(document.querySelector("[data-body]"));
    document.querySelector("[data-count]").textContent = data.total + " entr" + (data.total === 1 ? "y" : "ies");
    if (!data.items.length) body.appendChild(el("tr", {}, [el("td", { colspan: "5", className: "table__empty", text: "No entries match." })]));
    data.items.forEach(function (it) {
      var label = ACTION_LABELS[it.action] || [it.action, "neutral"];
      body.appendChild(el("tr", { "data-audit-row": it.action }, [
        el("td", { className: "nowrap", text: ui.formatDateTime(it.at) }),
        el("td", { text: it.actor.label }),
        el("td", {}, [ui.badge(label[0], label[1])]),
        el("td", {}, [el("div", { text: it.entityLabel || "–" }), el("div", { className: "muted small", text: it.entityType })]),
        el("td", {}, [changes(it)]),
      ]));
    });

    var pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
    var pager = ui.clear(document.querySelector("[data-pager]"));
    var prev = el("button", { className: "btn btn--secondary btn--small", type: "button", text: "Previous", disabled: state.page <= 1 });
    var next = el("button", { className: "btn btn--secondary btn--small", type: "button", text: "Next", disabled: state.page >= pages });
    prev.addEventListener("click", function () { state.page -= 1; load(); });
    next.addEventListener("click", function () { state.page += 1; load(); });
    pager.appendChild(prev);
    pager.appendChild(el("span", { className: "muted", text: "Page " + state.page + " of " + pages }));
    pager.appendChild(next);
  }

  async function load() {
    var params = new URLSearchParams({ page: String(state.page), pageSize: String(PAGE_SIZE) });
    Object.keys(state.filters).forEach(function (k) { if (state.filters[k]) params.set(k, state.filters[k]); });
    try {
      render(await global.ItsApi.get("/api/admin/audit?" + params.toString()));
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
    }
  }

  global.addEventListener("its:ready", function () {
    var form = document.querySelector("[data-filters]");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      state.filters = { q: form.q.value.trim(), entityType: form.entityType.value, from: form.from.value, to: form.to.value };
      state.page = 1;
      load();
    });
    load();
  });
})(window, document);
