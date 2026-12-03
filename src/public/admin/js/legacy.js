/* Legacy Data (Sprint 8, go-live). Requires legacy.import (System Administrator only).
   The old Installations Tracking workbook is checked first (nothing written), then the ticked
   parts are imported in one go. The workbook is sent again for the import: the server checks
   it again against the system as it is at that moment. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var state = { file: null, check: null };
  var SECTION_TEXT = {
    cancelled_sims: "Cancelled SIMs",
    installation_dates: "Installation dates",
    repeat_installations: "Repetitive installations",
    consumption: "Weekly consumption",
    old_private_sims: "Old Private GPS SIMs",
  };

  function tile(value, label, tone) {
    return el("div", { className: "result-tile" + (tone ? " result-tile--" + tone : "") }, [el("div", { className: "result-tile__value", text: Number(value || 0).toLocaleString() }), el("div", { className: "result-tile__label", text: label })]);
  }

  function section(key, title, note, tiles, opts) {
    var o = opts || {};
    var box = el("input", { type: "checkbox", "data-section": key, checked: !!o.checked, disabled: !!o.disabled });
    var head = o.reportOnly
      ? el("div", { className: "legacy-section__head" }, [ui.icon("info"), el("span", { text: title }), ui.badge("Report only", "neutral")])
      : el("label", { className: "legacy-section__head" }, [box, el("span", { text: title }), o.missing ? ui.badge("Sheet not found", "warning") : null]);
    return el("div", { className: "legacy-section", "data-legacy-section": key }, [
      head,
      el("p", { className: "legacy-section__note", text: note }),
      tiles ? el("div", { className: "lookup-tiles" }, tiles) : null,
      o.extra || null,
    ]);
  }

  function blocksTable(blocks) {
    if (!blocks.length) return null;
    var rows = blocks.map(function (b) {
      var can = b.importable && !b.alreadyImported && b.matched > 0;
      var box = el("input", { type: "checkbox", "data-block": String(b.index), disabled: !can, "aria-label": "Import " + b.label });
      var date = el("input", { type: "date", className: "input", "data-block-till": String(b.index), value: b.proposedTill || "", disabled: !can, "aria-label": "Usage till for " + b.label });
      box.addEventListener("change", function () {
        var any = document.querySelector("[data-block]:checked");
        var sec = document.querySelector('[data-section="consumption"]');
        if (sec) sec.checked = !!any;
      });
      var note = !b.importable ? b.reason : b.alreadyImported ? "Already imported" : !b.matched ? "No ICCID in the inventory" : b.proposedTill ? "" : "Give the usage-till date";
      return el("tr", { "data-block-row": String(b.index) }, [
        el("td", {}, [box]),
        el("td", { text: b.label }),
        el("td", { className: "num", text: Number(b.rows).toLocaleString() }),
        el("td", { className: "num", text: Number(b.matched).toLocaleString() }),
        el("td", { className: "num", text: Number(b.unmatched).toLocaleString() }),
        el("td", {}, [date]),
        el("td", { className: "muted", text: note }),
      ]);
    });
    return el("div", { className: "table-wrap legacy-blocks" }, [el("table", { className: "table table--compact" }, [
      el("thead", {}, [el("tr", {}, ["", "Block (as labelled in the workbook)", "Rows", "In the inventory", "Not in the inventory", "Usage till", ""].map(function (h, i) { return el("th", { className: i >= 2 && i <= 4 ? "num" : null, text: h }); }))]),
      el("tbody", {}, rows),
    ])]);
  }

  function renderCheck(c) {
    var box = ui.clear(document.querySelector("[data-check-body]"));
    if (!c) return;
    var cs = c.cancelled_sims;
    var g = c.installation_dates.gps;
    var d = c.installation_dates.dashcam;
    var r = c.repeat_installations;
    var op = c.old_private_sims;
    var list = el("div", { className: "legacy-sections" }, [
      section("cancelled_sims", "Cancelled SIMs", "Sheet “CANCELLED SIMs”. Kept as a history of SIMs cancelled before 4S-OMS (listed on the Cancellation Batches page). They are not added to the inventory; a SIM that is in the inventory is left as it is.", [
        tile(cs.rows, "Rows read"), tile(cs.toAdd, "To add (GPS " + cs.byCategory.gps + " · Dashcam " + cs.byCategory.dashcam + ")", cs.toAdd ? "ok" : null),
        tile(cs.alreadyImported, "Already imported"), tile(cs.inInventory, "In the inventory (left as they are)", cs.inInventory ? "warn" : null), tile(cs.invalid + cs.duplicates, "Invalid / duplicate rows", cs.invalid + cs.duplicates ? "bad" : null),
      ], { checked: cs.toAdd > 0, disabled: !cs.toAdd, missing: !cs.found }),
      section("installation_dates", "Installation dates", "Sheets “GPS Record” and “Dashcam Record”. Fills the installation date of current installations that have none, when the same device is on the same asset. A different date in the system is kept and listed as an exception.", [
        tile(g.toFill, "GPS dates to fill", g.toFill ? "ok" : null), tile(d.toFill, "Dashcam dates to fill", d.toFill ? "ok" : null),
        tile(g.sameDate + d.sameDate, "Same date already"), tile(g.conflicts + d.conflicts, "Different date in the system (kept)", g.conflicts + d.conflicts ? "warn" : null),
        tile(g.unknownDevices + d.unknownDevices, "Device not in the system", g.unknownDevices + d.unknownDevices ? "bad" : null), tile(g.notInstalledNow + d.notInstalledNow, "Device not installed now (skipped)"),
      ], { checked: g.toFill + d.toFill > 0, disabled: !(g.toFill + d.toFill), missing: !g.found && !d.found }),
      section("repeat_installations", "Repetitive installations", "Sheet “Repetitive Installations”. The 1st to 5th GPS installation dates of assets installed several times, shown on each asset profile.", [
        tile(r.assets, "Assets"), tile(r.toAdd, "Dates to add", r.toAdd ? "ok" : null), tile(r.alreadyImported, "Already imported"), tile(r.unknownAssets, "Assets not in the Assets module", r.unknownAssets ? "warn" : null),
      ], { checked: r.toAdd > 0, disabled: !r.toAdd, missing: !r.found }),
      section("consumption", "Weekly consumption", "Sheet “SIM Data Consumption”. Tick the weekly blocks to keep and check each “usage till” date. Each block becomes a consumption import for its date. Only tick blocks whose figures run from the 28th (month-to-date); older weekly figures would give wrong weekly usage.", null, {
        checked: false, disabled: !(c.consumption.blocks || []).some(function (b) { return b.importable && !b.alreadyImported && b.matched; }), missing: !c.consumption.found, extra: blocksTable(c.consumption.blocks || []),
      }),
      section("old_private_sims", "Old Private GPS SIMs", "Sheet “Old Private GPS SIMs”. Nothing is imported from it: the exception report lists the SIMs that are not in the inventory.", [
        tile(op.rows, "Rows read"), tile(op.inInventory, "In the inventory"), tile(op.notInInventory, "Not in the inventory", op.notInInventory ? "warn" : null),
      ], { reportOnly: true }),
    ]);
    box.appendChild(list);

    var total = Object.keys(c.exceptionCounts || {}).reduce(function (n, k) { return n + c.exceptionCounts[k]; }, 0);
    if (total) {
      box.appendChild(el("div", { className: "dialog__section", text: "Exceptions (" + total.toLocaleString() + ")" }));
      box.appendChild(el("p", { className: "legacy-section__note", text: Object.keys(c.exceptionCounts).map(function (k) { return (SECTION_TEXT[k] || k) + ": " + c.exceptionCounts[k].toLocaleString(); }).join(" · ") + ". The first rows are below; download the report for all of them." }));
      box.appendChild(el("ul", { className: "problem-list" }, c.exceptions.slice(0, 300).map(function (e) {
        return el("li", {}, [el("span", { className: "problem-list__row", text: (e.sheet || "") + (e.row ? " row " + e.row : "") }), el("span", { className: "mono", text: e.key || "" }), el("span", { text: e.reason })]);
      })));
    }

    var report = el("button", { type: "button", className: "btn btn--secondary", "data-report": "" }, [ui.icon("download"), "Download exception report"]);
    report.addEventListener("click", function () { downloadReport(report); });
    var go = el("button", { type: "button", className: "btn btn--primary", "data-import": "" }, [ui.icon("upload"), "Import ticked parts"]);
    go.addEventListener("click", confirmImport);
    box.appendChild(el("div", { className: "legacy-actions" }, [go, report]));
  }

  function choices() {
    var sections = Array.prototype.map.call(document.querySelectorAll("[data-section]:checked"), function (x) { return x.getAttribute("data-section"); });
    var blocks = Array.prototype.map.call(document.querySelectorAll("[data-block]:checked"), function (x) {
      var i = x.getAttribute("data-block");
      return { index: Number(i), usageTill: document.querySelector('[data-block-till="' + i + '"]').value };
    });
    if (!blocks.length) sections = sections.filter(function (k) { return k !== "consumption"; });
    return { sections: sections, blocks: blocks };
  }

  async function downloadReport(btn) {
    btn.disabled = true;
    try {
      var res = await fetch("/api/admin/legacy/preview/report", {
        method: "POST", credentials: "same-origin", body: state.file,
        headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(state.file.name), Accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
      });
      if (!res.ok) {
        var body = null;
        try { body = await res.json(); } catch (e) { /* not JSON */ }
        throw new Error((body && body.message) || "The report could not be made (" + res.status + ")");
      }
      var blob = await res.blob();
      var a = el("a", { href: URL.createObjectURL(blob), download: "Legacy data - exception report (check).xlsx" });
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
    } finally {
      btn.disabled = false;
    }
  }

  function confirmImport() {
    var ch = choices();
    if (!ch.sections.length) return ui.toast("Tick at least one part to import", "danger");
    var missing = ch.blocks.filter(function (b) { return !b.usageTill; });
    if (missing.length) return ui.toast("Give the “usage till” date of every ticked consumption block", "danger");
    var c = state.check;
    var lines = ch.sections.map(function (k) {
      if (k === "cancelled_sims") return c.cancelled_sims.toAdd.toLocaleString() + " cancelled SIMs added to the history";
      if (k === "installation_dates") return (c.installation_dates.gps.toFill + c.installation_dates.dashcam.toFill).toLocaleString() + " blank installation dates filled";
      if (k === "repeat_installations") return c.repeat_installations.toAdd.toLocaleString() + " earlier GPS installation dates added";
      return ch.blocks.length + " weekly consumption block" + (ch.blocks.length === 1 ? "" : "s") + " stored as consumption imports (" + ch.blocks.map(function (b) { return b.usageTill; }).join(", ") + ")";
    });
    var d = ui.openDialog({
      title: "Import the ticked parts?",
      icon: "upload",
      submitLabel: "Import",
      onSubmit: async function () {
        var run = await global.ItsApi.request("POST", "/api/admin/legacy/import", { file: state.file, headers: { "X-Import-Options": encodeURIComponent(JSON.stringify(ch)) } });
        ui.toast("Imported — " + summaryText(run.applied));
        state.check = null;
        renderCheck(null);
        document.querySelector("[data-check-body]").appendChild(el("div", { className: "inline-alert inline-alert--success inline-alert--spaced" }, [
          ui.icon("circle-check"), el("p", {}, ["Imported: " + summaryText(run.applied) + ". ", el("a", { className: "link", href: "/api/admin/legacy/runs/" + run.id + "/report", download: "", text: "Download the exception report" })]),
        ]));
        loadRuns().catch(showError);
      },
    });
    d.body.appendChild(el("ul", { className: "import-notes" }, lines.map(function (t) { return el("li", { text: t }); })));
    d.body.appendChild(el("p", { className: "field__hint", text: "The workbook is checked again against the system first. Everything is imported together, or nothing is." }));
  }

  function summaryText(a) {
    var parts = [];
    if (!a) return "nothing";
    if (a.cancelled_sims) parts.push(a.cancelled_sims.added + " cancelled SIM" + (a.cancelled_sims.added === 1 ? "" : "s"));
    if (a.installation_dates) parts.push(a.installation_dates.filled + " installation date" + (a.installation_dates.filled === 1 ? "" : "s"));
    if (a.repeat_installations) parts.push(a.repeat_installations.added + " earlier installation date" + (a.repeat_installations.added === 1 ? "" : "s"));
    if (a.consumption) parts.push(a.consumption.imported + " consumption week" + (a.consumption.imported === 1 ? "" : "s"));
    return parts.join(" · ") || "nothing";
  }

  async function check() {
    var btn = document.querySelector("[data-check]");
    btn.disabled = true;
    var box = ui.clear(document.querySelector("[data-check-body]"));
    box.appendChild(el("p", { className: "muted", text: "Reading the workbook and comparing it with the system…" }));
    try {
      state.check = await global.ItsApi.uploadFile("/api/admin/legacy/preview", state.file);
      renderCheck(state.check);
    } catch (err) {
      ui.clear(box);
      box.appendChild(el("div", { className: "inline-alert inline-alert--danger inline-alert--spaced" }, [ui.icon("circle-alert"), el("p", { text: ui.errorText(err) })]));
    } finally {
      btn.disabled = false;
    }
  }

  async function loadRuns() {
    var res = await global.ItsApi.get("/api/admin/legacy");
    var t = res.totals;
    document.querySelector("[data-totals]").textContent = "In the system: " + (t.cancelledGps + t.cancelledDashcam).toLocaleString() + " cancelled SIMs · " + t.repeatDates.toLocaleString() + " earlier installation dates (" + t.repeatAssets + " assets)";
    var body = ui.clear(document.querySelector("[data-runs]"));
    if (!res.runs.length) return void body.appendChild(ui.emptyState("layers", "Nothing imported yet.", 5));
    res.runs.forEach(function (r) {
      body.appendChild(el("tr", {}, [
        el("td", {}, [el("span", { className: "nowrap", text: ui.formatDateTime(r.importedAt) }), r.by ? el("span", { className: "cell-sub", text: r.by }) : null]),
        el("td", { text: r.fileName }),
        el("td", { text: summaryText(r.applied) }),
        el("td", { className: "num", text: Number(r.exceptions).toLocaleString() }),
        el("td", { className: "table__actions" }, [el("a", { className: "btn btn--secondary btn--small", href: "/api/admin/legacy/runs/" + r.id + "/report", download: "" }, [ui.icon("download"), "Report"])]),
      ]));
    });
  }

  function showError(err) { ui.toast(ui.errorText(err), "danger"); }

  global.addEventListener("its:ready", function () {
    if (!global.ItsSession.can("legacy.import")) return;
    var input = document.querySelector("[data-file]");
    input.addEventListener("change", function () {
      state.file = input.files && input.files[0] ? input.files[0] : null;
      state.check = null;
      renderCheck(null);
      document.querySelector("[data-file-name]").textContent = state.file ? state.file.name + " (" + (state.file.size / 1048576).toFixed(1) + " MB)" : "No file chosen";
      document.querySelector("[data-check]").disabled = !state.file;
    });
    document.querySelector("[data-check]").addEventListener("click", check);
    loadRuns().catch(showError);
  });
})(window, document);
