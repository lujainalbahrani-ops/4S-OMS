/* AI Lookup (CR-13). Requires lookup.run (System Administrator by default). Each import is compared
   with the system; differences are confirmed one by one or all at once, like a change on the asset
   profile (history, audit log, FMS Updates task). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var KIND = {
    department: { label: "Department Lookup", file: "Department file", template: "/admin/templates/department-lookup-template.xlsx", templateName: "DEPARTMENT LOOKUP TEMPLATE.xlsx", value: "Department / project" },
    driver: { label: "Driver Lookup", file: "Driver file", template: "/admin/templates/driver-lookup-template.xlsx", templateName: "DRIVER LOOKUP TEMPLATE.xlsx", value: "Driver" },
  };
  var state = { kind: "department", runId: null };

  // A tile with a target (and something to show) is a button that scrolls to its table.
  function tile(value, label, tone, target) {
    var link = target && Number(value) > 0;
    var t = el(link ? "button" : "div", { className: "result-tile" + (tone ? " result-tile--" + tone : "") + (link ? " result-tile--link" : ""), type: link ? "button" : undefined, title: link ? "Show in the table" : undefined }, [el("div", { className: "result-tile__value", text: Number(value || 0).toLocaleString() }), el("div", { className: "result-tile__label", text: label })]);
    if (link) t.addEventListener("click", function () { goTo(target); });
    return t;
  }

  function goTo(target) {
    var section = document.querySelector("[data-section=" + target + "]");
    if (!section) return;
    section.scrollIntoView({ behavior: "smooth", block: "start" });
    section.classList.remove("is-flash");
    void section.offsetWidth; // restart the highlight
    section.classList.add("is-flash");
  }

  function renderRun(run, message) {
    var box = ui.clear(document.querySelector("[data-run-body]"));
    if (!run) {
      box.appendChild(el("p", { className: "muted", text: "No " + KIND[state.kind].file.toLowerCase() + " imported yet." + (global.ItsSession.can("lookup.run") ? " Import one to compare it with the system." : "") }));
      return;
    }
    var k = run.counts;
    var open = run.differences.filter(function (x) { return x.status === "open"; });
    document.querySelector("[data-run-note]").textContent = run.fileName + " · " + ui.formatDateTime(run.uploadedAt) + (run.uploadedBy ? " by " + run.uploadedBy : "");
    if (message) box.appendChild(el("div", { className: "inline-alert inline-alert--warning stack-note" }, [ui.icon("triangle-alert"), el("p", {}, [message + " ", el("a", { className: "link", href: "/admin/drivers.html", text: "Open Duplicate Drivers" })])]));
    var tiles = [tile(k.rowsRead, "Rows read"), tile(open.length, "Differences to confirm", open.length ? "warn" : null, "differences"), tile(run.differences.length - open.length, "Confirmed", "ok", "differences"), tile(k.matching, "Already matching"), tile(k.problems, "Problems — not applied", k.problems ? "bad" : null, "problems"), tile(k.onlyInFile, "Only in the file (ignored)")];
    if (state.kind === "driver") tiles.push(tile(k.skippedEmpty, "Empty badge (skipped)"));
    box.appendChild(el("div", { className: "lookup-tiles" }, tiles));

    // Importing and confirming need lookup.run; lookup.view (View Only) shows the run without these buttons.
    var canRun = global.ItsSession.can("lookup.run");
    var confirmAll = canRun ? el("button", { type: "button", className: "btn btn--primary btn--small", "data-confirm-all": "", text: "Confirm all (" + open.length + ")", disabled: !open.length }) : null;
    if (confirmAll) confirmAll.addEventListener("click", function () { openConfirmAll(run, open.length); });
    box.appendChild(el("div", { className: "lookup-head", "data-section": "differences" }, [el("div", { className: "dialog__section", text: "Differences" }), confirmAll]));
    var rows = run.differences.map(function (x) {
      var action = x.status === "open"
        ? (canRun ? el("button", { type: "button", className: "btn btn--secondary btn--small", "data-confirm": x.assetNo, text: "Confirm" }) : ui.badge("To confirm", "warning"))
        : el("span", {}, [ui.badge("Confirmed", "success"), el("span", { className: "cell-sub", text: (x.appliedBy || "—") + " · " + ui.formatDateTime(x.appliedAt) }), x.note ? el("span", { className: "cell-sub", text: x.note }) : null]);
      if (x.status === "open" && canRun) action.addEventListener("click", function () { confirmOne(x, action); });
      return el("tr", { "data-diff": x.assetNo }, [
        el("td", {}, [el("a", { className: "link mono", href: "/admin/asset.html?id=" + encodeURIComponent(x.assetId), text: x.assetNo })]),
        el("td", { className: "muted", text: x.systemValue || "None" }),
        el("td", {}, [el("strong", { text: x.importedValue }), x.fileValue ? el("span", { className: "cell-sub", title: "Matched by name (short name, alias or typo)", text: "File says “" + x.fileValue + "”" }) : null]),
        el("td", { className: "table__actions" }, [action]),
      ]);
    });
    box.appendChild(el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact" }, [
      el("thead", {}, [el("tr", {}, ["Asset No.", "In the system", "In the file", ""].map(function (h) { return el("th", { text: h }); }))]),
      el("tbody", {}, rows.length ? rows : [ui.emptyState("circle-check", "No difference: the system already matches the file.", 4)]),
    ])]));

    if (run.problems.length) {
      var exportProblems = el("a", { className: "btn btn--secondary btn--small", href: "/api/admin/lookups/" + encodeURIComponent(run.id) + "/problems/export", download: "" }, [ui.icon("download"), el("span", { text: "Export" })]);
      box.appendChild(el("div", { className: "lookup-head", "data-section": "problems" }, [el("div", { className: "dialog__section", text: "Problems — not applied (" + run.problems.length + ")" }), exportProblems]));
      box.appendChild(el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact" }, [
        el("thead", {}, [el("tr", {}, ["Row", "Asset No.", KIND[state.kind].value + " in the file", "Reason"].map(function (h) { return el("th", { text: h }); }))]),
        el("tbody", {}, run.problems.slice(0, 500).map(function (p) {
          return el("tr", {}, [el("td", { className: "mono", text: String(p.row) }), el("td", { className: "mono", text: p.assetNo || "—" }), el("td", { text: p.value || "—" }), el("td", { text: p.reason })]);
        })),
      ])]));
    }
  }

  async function confirmOne(x, btn, cancelOthers) {
    btn.disabled = true;
    try {
      var body = cancelOthers === undefined ? {} : { cancelOthers: cancelOthers };
      var run = await global.ItsApi.post("/api/admin/lookups/differences/" + x.id + "/confirm", body);
      ui.toast(x.assetNo + " updated — FMS update created");
      renderRun(run);
      loadRuns(run.id).catch(function () {});
    } catch (err) {
      btn.disabled = false;
      if (err.code === "DRIVER_ON_OTHER_ASSETS") return askDuplicate(x, btn, (err.errors && err.errors.assets) || []);
      ui.toast(ui.errorText(err), "danger");
    }
  }

  function askDuplicate(x, btn, others) {
    var list = others.join(", ");
    var d = ui.openDialog({
      title: "Driver already assigned",
      icon: "users",
      submitLabel: "Cancel " + list + " assignment",
      onSubmit: async function () { d.close(); await confirmOne(x, btn, true); return true; },
    });
    d.body.appendChild(el("p", { text: "This driver is assigned to asset " + list + ". Do you want to cancel the existing assignment?" }));
    var keep = el("button", { type: "button", className: "btn btn--secondary", text: "Keep both" });
    keep.addEventListener("click", function () { d.close(); confirmOne(x, btn, false); });
    var actions = d.dialog.querySelector(".dialog__actions");
    actions.insertBefore(keep, actions.lastChild);
  }

  function openConfirmAll(run, n) {
    var d = ui.openDialog({
      title: "Confirm all " + n + " differences?",
      icon: "circle-check",
      submitLabel: "Confirm all",
      onSubmit: async function () {
        var res = await global.ItsApi.post("/api/admin/lookups/" + run.id + "/confirm-all", {});
        var r = res.result;
        ui.toast(r.applied + " change(s) applied — FMS updates created" + (r.failed.length ? " · " + r.failed.length + " could not be applied" : ""));
        renderRun(res, r.message);
        loadRuns(res.id).catch(function () {});
      },
    });
    d.body.appendChild(el("p", { text: "Each change updates the asset as if it were changed on its profile, and creates an FMS update." }));
    if (state.kind === "driver") d.body.appendChild(el("p", { className: "field__hint", text: "Drivers already on another asset keep both assignments; they will appear in Duplicate Drivers." }));
  }

  async function loadRun(id) {
    renderRun(id ? await global.ItsApi.get("/api/admin/lookups/" + id) : null);
  }

  async function loadRuns(selectId) {
    var list = await global.ItsApi.get("/api/admin/lookups?kind=" + state.kind);
    var sel = ui.clear(document.querySelector("[data-run]"));
    sel.hidden = !list.length;
    document.querySelector("[for=lookup-run]").hidden = !list.length;
    document.querySelector("[data-run-note]").textContent = "";
    list.forEach(function (r) {
      sel.appendChild(el("option", { value: r.id, text: ui.formatDateTime(r.uploadedAt) + " · " + r.fileName + (r.open ? " · " + r.open + " to confirm" : " · done") }));
    });
    state.runId = selectId || (list[0] && list[0].id) || null;
    if (state.runId) sel.value = state.runId;
    if (!selectId) await loadRun(state.runId);
  }

  function selectKind(kind) {
    state.kind = kind;
    document.querySelectorAll("[data-kind]").forEach(function (t) { t.setAttribute("aria-selected", String(t.getAttribute("data-kind") === kind)); });
    document.querySelector("[data-import-label]").textContent = "Import " + KIND[kind].file.toLowerCase();
    var tpl = document.querySelector("[data-template]");
    tpl.setAttribute("href", KIND[kind].template);
    tpl.setAttribute("download", KIND[kind].templateName);
    loadRuns().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
  }

  function importFile() {
    var input = el("input", { type: "file", accept: ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", className: "visually-hidden" });
    input.addEventListener("change", async function () {
      var f = input.files[0];
      input.remove();
      if (!f) return;
      try {
        var run = await global.ItsApi.uploadFile("/api/admin/lookups/" + state.kind + "/import", f);
        ui.toast(f.name + " compared — " + run.counts.differences + " difference(s), " + run.counts.problems + " problem(s)");
        await loadRuns(run.id);
        renderRun(run);
      } catch (err) {
        ui.toast(f.name + " — " + ui.errorText(err), "danger");
      }
    });
    document.body.appendChild(input);
    input.click();
  }

  global.addEventListener("its:ready", function () {
    document.querySelectorAll("[data-kind]").forEach(function (t) { t.addEventListener("click", function () { selectKind(t.getAttribute("data-kind")); }); });
    var importButton = document.querySelector("[data-import]");
    if (global.ItsSession.can("lookup.run")) importButton.addEventListener("click", importFile);
    else importButton.hidden = true;
    document.querySelector("[data-run]").addEventListener("change", function (e) { state.runId = e.target.value; loadRun(state.runId).catch(function (err) { ui.toast(ui.errorText(err), "danger"); }); });
    selectKind("department");
  });
})(window, document);
