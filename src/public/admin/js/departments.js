/* Departments & Projects. Requires settings.manage (checked by the server). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var items = [];

  function openDialog(d) {
    var isNew = !d;
    var name = el("input", { className: "input", type: "text", maxlength: "80", value: d ? d.name : "", required: true, placeholder: "e.g. Jafurah Project" });
    var dlg = ui.openDialog({
      title: isNew ? "Add department / project" : "Rename department / project",
      icon: isNew ? "plus" : "pencil",
      submitLabel: isNew ? "Add" : "Save",
      onSubmit: async function () {
        if (isNew) await global.ItsApi.post("/api/admin/departments", { name: name.value });
        else await global.ItsApi.patch("/api/admin/departments/" + d.id, { name: name.value });
        await load();
        ui.toast(isNew ? "Department / project added" : "Changes saved");
      },
    });
    dlg.body.appendChild(ui.field("Name", name, "Each name must be unique. Renaming changes the name everywhere, history included."));
    name.focus();
  }

  async function toggle(d) {
    try {
      await global.ItsApi.patch("/api/admin/departments/" + d.id, { isActive: !d.isActive });
      await load();
      ui.toast(d.name + (d.isActive ? " is now inactive" : " is active again"));
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
    }
  }

  function render() {
    var body = ui.clear(document.querySelector("[data-body]"));
    if (!items.length) return void body.appendChild(ui.emptyState("building-2", "No departments yet. Add the first one.", 4));
    items.forEach(function (d) {
      body.appendChild(el("tr", { "data-department-row": d.name }, [
        el("td", {}, [el("div", { className: "person" }, [el("span", { className: "stat__icon stat__icon--slate" }, [ui.icon("building-2")]), el("span", { className: "person__name", text: d.name })])]),
        el("td", { className: "mono", text: String(d.assetCount) }),
        el("td", {}, [d.isActive ? ui.badge("Active", "success") : ui.badge("Inactive", "neutral")]),
        el("td", {}, [el("div", { className: "row-actions" }, [
          ui.iconButton("pencil", "Rename", "btn btn--secondary btn--small", function () { openDialog(d); }),
          ui.iconButton(d.isActive ? "circle-x" : "circle-check", d.isActive ? "Make inactive" : "Make active", "btn btn--ghost btn--small", function () { toggle(d); }),
        ])]),
      ]));
    });
  }

  async function load() {
    items = await global.ItsApi.get("/api/admin/departments");
    render();
  }

  global.addEventListener("its:ready", function () {
    document.querySelector("[data-add]").addEventListener("click", function () { openDialog(null); });
    load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
  });
})(window, document);
