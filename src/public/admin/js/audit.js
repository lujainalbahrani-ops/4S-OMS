/* Audit Log page. Requires audit.view (checked by the server). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var PAGE_SIZE = 50;
  var state = { page: 1, filters: {} };

  // action -> [label, tone, icon]
  var ACTIONS = {
    "auth.login": ["Signed in", "success", "circle-check"],
    "auth.login_failed": ["Sign-in failed", "danger", "triangle-alert"],
    "user.created": ["User created", "neutral", "user-plus"],
    "user.updated": ["User changed", "neutral", "user-cog"],
    "user.password_reset": ["Password reset", "warning", "key-round"],
    "user.password_changed": ["Password changed", "neutral", "key-round"],
    "role.created": ["Role created", "neutral", "shield"],
    "role.updated": ["Role changed", "neutral", "shield"],
    "role.deleted": ["Role deleted", "warning", "trash-2"],
    "technician.created": ["Technician added", "neutral", "hard-hat"],
    "technician.updated": ["Technician changed", "neutral", "hard-hat"],
    "wasl.form_status": ["WASL form status changed", "neutral", "file-check"],
    "wasl.form_remarks": ["WASL form remarks updated", "neutral", "pencil"],
    "employees.driver_added": ["Driver added (not in BQ EMP)", "neutral", "user-plus"],
    "data.exported": ["Exported data", "warning", "download"],
    "session.started": ["Session started", "success", "eye"],
    "session.ended": ["Session ended", "neutral", "log-out"],
  };

  function fmt(v) {
    if (v === null || v === undefined || v === "") return "–";
    if (Array.isArray(v)) return v.length ? v.join(", ") : "none";
    if (typeof v === "boolean") return v ? "yes" : "no";
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return ui.formatDateTime(v);
    return String(v);
  }

  /** Before → after, only for the fields that changed (or all "after" fields for a creation). */
  function changes(item) {
    var before = item.before || {};
    var after = item.after || {};
    var keys = Object.keys(Object.assign({}, before, after));
    var list = el("ul", { className: "change-list" });
    keys.forEach(function (k) {
      if (item.before && JSON.stringify(before[k]) === JSON.stringify(after[k])) return;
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
    if (!data.items.length) body.appendChild(ui.emptyState("scroll-text", "No entries match.", 5));
    data.items.forEach(function (it) {
      var a = ACTIONS[it.action] || [it.action, "neutral", "activity"];
      body.appendChild(el("tr", { "data-audit-row": it.action }, [
        el("td", { className: "nowrap", title: ui.formatDateTime(it.at) }, [
          el("div", { text: ui.relativeTime(it.at) }),
          el("div", { className: "muted small", text: ui.formatDateTime(it.at) }),
        ]),
        el("td", {}, [el("div", { className: "person" }, [ui.avatar(it.actor.label, true), el("span", { text: it.actor.label })])]),
        el("td", {}, [el("span", { className: "action action--" + a[1] }, [el("span", { className: "action__icon" }, [ui.icon(a[2])]), a[0]])]),
        el("td", {}, [el("div", { text: it.entityLabel || "–" }), el("div", { className: "muted small", text: it.entityType })]),
        el("td", {}, [changes(it)]),
      ]));
    });

    var pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
    var pager = ui.clear(document.querySelector("[data-pager]"));
    var prev = ui.iconButton("chevron-left", "Previous", "btn btn--secondary btn--small", function () { state.page -= 1; load(); });
    var next = ui.iconButton("chevron-right", "Next", "btn btn--secondary btn--small", function () { state.page += 1; load(); });
    prev.disabled = state.page <= 1;
    next.disabled = state.page >= pages;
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
