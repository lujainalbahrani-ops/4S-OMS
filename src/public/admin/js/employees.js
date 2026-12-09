/* Employees (BQ EMP). Requires employees.view; importing requires employees.import.
   ID numbers and mobiles arrive masked from the server unless the user has employees.personal. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var state = { q: "", active: "true", page: 1, pageSize: 50 };
  var seq = 0;

  function renderStats(data) {
    var box = ui.clear(document.querySelector("[data-stats]"));
    box.appendChild(ui.stat("id-card", data.stats.total.toLocaleString(), "Employees on record"));
    box.appendChild(ui.stat("circle-check", data.stats.active.toLocaleString(), "Active (in the latest file)", "green"));
    box.appendChild(ui.stat("circle-x", data.stats.missing.toLocaleString(), "No longer in the file", "slate"));
    if (data.stats.added_in_app) box.appendChild(ui.stat("user-plus", data.stats.added_in_app.toLocaleString(), "Drivers added in the app (not in BQ EMP)", "amber"));
    var note = ui.clear(document.querySelector("[data-import-note]"));
    if (data.lastImport) {
      note.appendChild(el("div", { className: "inline-alert inline-alert--info" }, [ui.icon("file-check"), el("p", {}, [
        "Last import: ", el("strong", { text: data.lastImport.file_name }), " · " + ui.formatDateTime(data.lastImport.uploaded_at) + (data.lastImport.uploaded_by ? " by " + data.lastImport.uploaded_by : ""),
      ])]));
    }
    if (!data.canSeePersonal) {
      note.appendChild(el("div", { className: "inline-alert inline-alert--info" }, [ui.icon("lock"), el("p", { text: "ID numbers and mobile numbers are personal data and are partly hidden for your user type." })]));
    }
  }

  function render(data) {
    var body = ui.clear(document.querySelector("[data-body]"));
    document.querySelector("[data-count]").textContent = data.total.toLocaleString() + " employees";
    if (!data.items.length) {
      body.appendChild(ui.emptyState("id-card", data.stats.total ? "No employee matches." : "No employees yet. Import the BQ EMP Excel file to start.", 6));
      return;
    }
    data.items.forEach(function (e) {
      body.appendChild(el("tr", { "data-employee-row": e.badge }, [
        el("td", {}, [el("div", { className: "person" }, [ui.avatar(e.fullName), el("span", {}, [el("span", { className: "person__name", text: e.fullName }), el("span", { className: "cell-sub", text: e.position || "" })])])]),
        el("td", { className: "mono", text: e.badge }),
        el("td", { className: "mono nowrap", text: e.idNumber || "–" }),
        el("td", { className: "mono nowrap", text: e.mobile || "–" }),
        el("td", {}, [e.currentAssets.length ? el("div", { className: "chip-row" }, e.currentAssets.map(function (n) { return el("span", { className: "chip mono", text: n }); })) : el("span", { className: "muted", text: "–" })]),
        el("td", {}, [e.addedInApp ? ui.badge("Added in the app", "warning") : e.isActive ? ui.badge("Active", "success") : ui.badge("Not in latest file", "neutral")]),
      ]));
    });
  }

  async function load() {
    var mine = ++seq;
    var p = new URLSearchParams({ page: String(state.page), pageSize: String(state.pageSize) });
    if (state.q) p.set("q", state.q);
    if (state.active !== "") p.set("active", state.active);
    var data = await global.ItsApi.get("/api/admin/employees?" + p.toString());
    if (mine !== seq) return;
    renderStats(data);
    render(data);
    ui.pager(document.querySelector("[data-pager]"), data.page, data.pageSize, data.total, function (n) {
      state.page = n;
      reload();
    });
  }

  function reload() {
    load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
  }

  function tile(value, label) {
    return el("div", { className: "result-tile" }, [el("div", { className: "result-tile__value", text: String(value) }), el("div", { className: "result-tile__label", text: label })]);
  }

  function showResult(r) {
    var d = ui.openDialog({ title: "Import complete", icon: "file-check" });
    d.body.appendChild(el("p", { className: "muted", text: r.fileName + " · sheet " + r.sheet }));
    d.body.appendChild(el("div", { className: "result-grid" }, [
      tile(r.inserted, "New employees"), tile(r.updated, "Updated"), tile(r.unchanged, "Unchanged"),
      tile(r.notInFile, "No longer in the file"), tile(r.rejected, "Rows rejected"), tile(r.unusualMobiles, "Unusual mobile numbers"),
    ]));
    if (r.rejectedRows && r.rejectedRows.length) {
      d.body.appendChild(el("div", { className: "dialog__section", text: "Rejected rows" }));
      d.body.appendChild(el("ul", { className: "problem-list" }, r.rejectedRows.map(function (x) {
        return el("li", {}, [el("span", { className: "problem-list__row", text: "Row " + x.row }), el("span", { text: x.reason })]);
      })));
    }
  }

  function openImport() {
    var file = null;
    var input = el("input", { type: "file", accept: ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", className: "visually-hidden", id: "emp-file" });
    var chosen = el("span", { className: "dropzone__file", hidden: true });
    var zone = el("div", { className: "dropzone" }, [
      el("span", { className: "dropzone__icon" }, [ui.icon("file-spreadsheet")]),
      el("div", { className: "dropzone__title", text: "Drop the BQ EMP file here" }),
      el("div", { className: "muted small", text: "Excel .xlsx · columns BQ-Badge, ID, HR_CANDIDATE_FULL_NAME, PHONE NUMBER, POSITION" }),
      el("label", { className: "btn btn--secondary btn--small", for: "emp-file" }, [ui.icon("upload", "icon--sm"), "Choose file"]),
      chosen,
      input,
    ]);
    function pick(f) {
      if (!f) return;
      file = f;
      ui.clear(chosen).appendChild(ui.icon("circle-check", "icon--sm"));
      chosen.appendChild(document.createTextNode(f.name + " · " + Math.max(1, Math.round(f.size / 1024)) + " KB"));
      chosen.hidden = false;
    }
    input.addEventListener("change", function () { pick(input.files[0]); });
    ["dragenter", "dragover"].forEach(function (t) { zone.addEventListener(t, function (e) { e.preventDefault(); zone.classList.add("dropzone--over"); }); });
    ["dragleave", "drop"].forEach(function (t) { zone.addEventListener(t, function () { zone.classList.remove("dropzone--over"); }); });
    zone.addEventListener("drop", function (e) {
      e.preventDefault();
      pick(e.dataTransfer.files[0]);
    });

    var d = ui.openDialog({
      title: "Import BQ EMP file",
      icon: "upload",
      submitLabel: "Import",
      onSubmit: async function () {
        if (!file) throw new Error("Choose the BQ EMP Excel file first.");
        if (!/\.xlsx$/i.test(file.name)) throw new Error("The file must be an Excel .xlsx workbook.");
        var result = await global.ItsApi.uploadFile("/api/admin/employees/import", file);
        state.page = 1;
        reload();
        setTimeout(function () { showResult(result); }, 0);
      },
    });
    d.body.appendChild(zone);
    d.body.appendChild(el("p", { className: "field__hint", text: "Employees are matched by badge. Employees missing from the file are marked inactive, never deleted. The file itself is not stored." }));
  }

  global.addEventListener("its:ready", function () {
    var importBtn = document.querySelector("[data-import]");
    if (global.ItsSession.can("employees.import")) {
      importBtn.hidden = false;
      importBtn.addEventListener("click", openImport);
    }
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) {
      state.q = e.target.value.trim();
      state.page = 1;
      reload();
    }, 300));
    document.querySelectorAll("[data-filter]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.active = b.getAttribute("data-filter");
        state.page = 1;
        document.querySelectorAll("[data-filter]").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        reload();
      });
    });
    reload();
  });
})(window, document);
