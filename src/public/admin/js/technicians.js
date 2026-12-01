/* Technician List page. Requires technicians.manage (checked by the server). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var state = { items: [], filter: "", q: "" };

  function openDialog(t) {
    var isNew = !t;
    var name = el("input", { className: "input", type: "text", maxlength: "100", value: t ? t.displayName : "", required: true });
    var d = ui.openDialog({
      title: isNew ? "Add technician" : "Rename technician",
      submitLabel: isNew ? "Add" : "Save",
      onSubmit: async function () {
        if (isNew) await global.ItsApi.post("/api/admin/technicians", { displayName: name.value });
        else await global.ItsApi.patch("/api/admin/technicians/" + t.id, { displayName: name.value });
        await load();
        ui.toast(isNew ? "Technician added" : "Saved");
      },
    });
    d.body.appendChild(ui.field("Name as shown in the technician form", name, "Each name must be unique."));
    name.focus();
  }

  async function toggleActive(t) {
    try {
      await global.ItsApi.patch("/api/admin/technicians/" + t.id, { isActive: !t.isActive });
      await load();
      ui.toast(t.displayName + (t.isActive ? " is now inactive" : " is active again"));
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
    }
  }

  function render() {
    var body = ui.clear(document.querySelector("[data-body]"));
    var q = state.q.toLowerCase();
    var rows = state.items.filter(function (t) {
      if (state.filter !== "" && String(t.isActive) !== state.filter) return false;
      return !q || t.displayName.toLowerCase().indexOf(q) !== -1;
    });
    document.querySelector("[data-count]").textContent = rows.length + " of " + state.items.length;
    if (!rows.length) {
      body.appendChild(el("tr", {}, [el("td", { colspan: "4", className: "table__empty", text: state.items.length ? "No technician matches." : "No technicians yet. Add the first one." })]));
      return;
    }
    rows.forEach(function (t) {
      body.appendChild(el("tr", { "data-technician-row": t.displayName }, [
        el("td", {}, [el("strong", { text: t.displayName })]),
        el("td", {}, [t.isActive ? ui.badge("Active", "success") : ui.badge("Inactive", "neutral")]),
        el("td", { text: ui.formatDateTime(t.createdAt) }),
        el("td", {}, [el("div", { className: "row-actions" }, [
          el("button", { className: "btn btn--secondary btn--small", type: "button", text: "Rename", onclick: function () { openDialog(t); } }),
          el("button", { className: "btn btn--ghost btn--small", type: "button", text: t.isActive ? "Make inactive" : "Make active", onclick: function () { toggleActive(t); } }),
        ])]),
      ]));
    });
  }

  async function load() {
    state.items = await global.ItsApi.get("/api/admin/technicians");
    render();
  }

  global.addEventListener("its:ready", function () {
    document.querySelector("[data-add]").addEventListener("click", function () { openDialog(null); });
    document.querySelector("[data-search]").addEventListener("input", function (e) {
      state.q = e.target.value.trim();
      render();
    });
    document.querySelectorAll("[data-filter]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.filter = b.getAttribute("data-filter");
        document.querySelectorAll("[data-filter]").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        render();
      });
    });
    load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
  });
})(window, document);
