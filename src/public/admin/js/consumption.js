/* SIM Consumption (CR-8; mockup "SIM Consumption"). Viewing needs consumption.view; importing the
   weekly file needs consumption.import (System Administrator by default). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var CAT = { gps: ["GPS", "neutral"], dashcam: ["Dashcam", "brand"] };
  var WARN_NOTE = {
    over100: "SIMs at or above their monthly allowance in the latest file. SIMs that got there in the first week are listed first.",
    over80: "SIMs between 80 % and 100 % of their monthly allowance. SIMs that got there in the first week are listed first.",
    installedZero: "SIMs installed on a device that used nothing this month: possibly an offline device, wiring or SIM problem.",
    review: "Usage lower than in an earlier file of the same month (kept for review; no negative week is counted).",
  };
  var TYPES = ["gps", "dashcam"];
  /** The module-wide SIM type filter ("" = all), kept in the address (?category=gps) like the SIM list. */
  var startType = new URLSearchParams(global.location.search).get("category");
  var state = { month: null, warn: "over100", data: null, category: TYPES.indexOf(startType) !== -1 ? startType : "" };
  function shownTypes() { return state.category ? [state.category] : TYPES; }
  function typeQuery(sep) { return state.category ? sep + "category=" + state.category : ""; }
  function catCell(cat, attrs) { attrs["data-cat-col"] = cat; return el("td", attrs); }

  function simCell(s) {
    return el("td", { className: "mono nowrap" }, [el("a", { className: "link", href: "/admin/sims.html?category=" + s.category + "&q=" + encodeURIComponent(s.iccid), text: s.iccid })]);
  }
  function installedCell(s) {
    if (!s.installed) return el("td", { className: "muted", text: "Not installed" });
    return el("td", {}, [el("a", { className: "link mono", href: "/admin/asset.html?id=" + encodeURIComponent(s.installed.assetId), text: s.installed.assetNo }), el("span", { className: "cell-sub mono", text: s.installed.imei })]);
  }
  function usageOf(s) { return { mb: s.usageMb, pct: s.pct, usageTill: state.data.month.usageTill }; }

  // ---- analysis
  function renderKpis(d) {
    var k = d.kpis;
    var box = ui.clear(document.querySelector("[data-kpis]"));
    var label = state.category ? CAT[state.category][0] + " SIMs in the latest file · " + ui.mb(state.category === "gps" ? k.gpsMb : k.dashcamMb)
      : "SIMs in the latest file · GPS " + ui.mb(k.gpsMb) + " · Dashcam " + ui.mb(k.dashcamMb);
    box.appendChild(ui.stat("card-sim", k.sims.toLocaleString(), label));
    box.appendChild(ui.stat("circle-x", k.over100.toLocaleString(), "At or above 100 %" + (k.over100FirstWeek ? " · " + k.over100FirstWeek + " in the first week" : ""), k.over100 ? "red" : null));
    box.appendChild(ui.stat("triangle-alert", k.over80.toLocaleString(), "Between 80 % and 100 %", k.over80 ? "amber" : null));
    box.appendChild(ui.stat("circle-dashed", k.installedZero.toLocaleString(), "Installed but 0 % used", k.installedZero ? "amber" : null));
  }

  function renderWarnings() {
    var d = state.data;
    var list = d.warnings[state.warn];
    document.querySelectorAll("[data-warn]").forEach(function (b) {
      var key = b.getAttribute("data-warn");
      b.setAttribute("aria-pressed", String(key === state.warn));
      b.textContent = b.textContent.replace(/ \(\d+\)$/, "") + " (" + d.warnings[key].length + ")";
    });
    document.querySelector("[data-warn-note]").textContent = WARN_NOTE[state.warn];
    var body = ui.clear(document.querySelector("[data-warn-body]"));
    if (!list.length) {
      body.appendChild(ui.emptyState("circle-check", "No SIM in this list.", 7));
      return;
    }
    list.slice(0, 300).forEach(function (s) {
      var reached = state.warn === "over100" ? s.reached100InWeek : state.warn === "over80" ? s.reached80InWeek : null;
      body.appendChild(el("tr", { "data-warn-row": s.iccid }, [
        simCell(s),
        el("td", { className: "mono nowrap", text: s.msisdn || "–" }),
        el("td", {}, [ui.badge(CAT[s.category][0], CAT[s.category][1])]),
        el("td", {}, [ui.usage(usageOf(s))]),
        el("td", { className: "nowrap", text: ui.mb(s.weekMb) }),
        el("td", {}, reached ? [reached === 1 ? ui.badge("Week 1", "danger") : el("span", { text: "Week " + reached })] : [el("span", { className: "muted", text: "–" })]),
        installedCell(s),
      ]));
    });
  }

  function pairChart(box, groups) {
    ui.clear(box);
    if (!groups.length) {
      box.appendChild(el("p", { className: "muted", text: "No data yet." }));
      return;
    }
    // GPS and Dashcam differ by about a thousand times, so each is scaled to its own largest value.
    var kinds = shownTypes();
    var max = {};
    kinds.forEach(function (kind) { max[kind] = Math.max.apply(null, [0.0001].concat(groups.map(function (g) { return g[kind]; }))); });
    box.appendChild(el("div", { className: "pair-chart", role: "img", "aria-label": kinds.map(function (kind) { return CAT[kind][0]; }).join(" and ") + " usage" }, groups.map(function (g) {
      var bar = function (kind) {
        var v = g[kind];
        var b = el("div", { className: "pair-chart__bar pair-chart__bar--" + kind, title: CAT[kind][0] + " " + ui.mb(v) });
        b.style.height = Math.max(v ? 2 : 0, (v / max[kind]) * 100) + "%";
        return b;
      };
      return el("div", { className: "pair-chart__group" }, [el("div", { className: "pair-chart__bars" }, kinds.map(bar)), el("div", { className: "pair-chart__label", text: g.label })]);
    })));
    if (kinds.length > 1) box.appendChild(el("p", { className: "field__hint", text: "GPS and Dashcam bars are each scaled to their own largest value; the figures are in the table below." }));
  }

  function renderWeeks(d) {
    pairChart(document.querySelector("[data-week-chart]"), d.weeks.map(function (w) { return { label: "W" + w.week, gps: w.gpsMb, dashcam: w.dashcamMb }; }));
    var body = ui.clear(document.querySelector("[data-week-body]"));
    d.weeks.forEach(function (w) {
      body.appendChild(el("tr", {}, [
        el("td", { text: "W" + w.week }), el("td", { className: "nowrap", text: ui.formatDate(w.usageTill) }),
        el("td", { className: "num", text: w.sims.toLocaleString() }), catCell("gps", { className: "num nowrap", text: ui.mb(w.gpsMb) }), catCell("dashcam", { className: "num nowrap", text: ui.mb(w.dashcamMb) }),
        el("td", { className: "num", text: String(w.over80) }), el("td", { className: "num", text: String(w.over100) }),
      ]));
    });
  }

  function renderBands(d) {
    var box = ui.clear(document.querySelector("[data-bands]"));
    var LABEL = { zero: "0 %", low: "1–79 %", high: "80–99 %", over: "≥ 100 %" };
    shownTypes().forEach(function (cat) {
      var b = d.bands[cat];
      var total = b.zero + b.low + b.high + b.over;
      var group = el("div", { className: "band-group" }, [el("div", { className: "band-group__title", text: CAT[cat][0] + " SIMs (" + total.toLocaleString() + ")" })]);
      ["zero", "low", "high", "over"].forEach(function (k) {
        var fill = el("i", { className: "band-row__fill band-row__fill--" + k });
        fill.style.width = (total ? (b[k] / total) * 100 : 0) + "%";
        group.appendChild(el("div", { className: "band-row" }, [el("span", { text: LABEL[k] }), el("span", { className: "band-row__track" }, [fill]), el("strong", { className: "num", text: b[k].toLocaleString() })]));
      });
      box.appendChild(group);
    });
  }

  function renderMonths(d) {
    pairChart(document.querySelector("[data-month-chart]"), d.history.map(function (h) { return { label: h.label.replace(" billing month", ""), gps: h.gpsMb, dashcam: h.dashcamMb }; }));
    var body = ui.clear(document.querySelector("[data-month-body]"));
    d.history.slice().reverse().forEach(function (h) {
      body.appendChild(el("tr", {}, [
        el("td", {}, [el("span", { text: h.label }), el("span", { className: "cell-sub", text: ui.formatDate(h.start) + " – " + ui.formatDate(h.end) })]),
        el("td", {}, [el("span", { className: "nowrap", text: ui.formatDate(h.usageTill) }), h.complete ? null : el("span", { className: "cell-sub", text: "month not complete" })]),
        catCell("gps", { className: "num", text: h.gpsSims.toLocaleString() }), catCell("gps", { className: "num nowrap", text: ui.mb(h.gpsMb) }),
        catCell("dashcam", { className: "num", text: h.dashcamSims.toLocaleString() }), catCell("dashcam", { className: "num nowrap", text: ui.mb(h.dashcamMb) }),
        el("td", { className: "num", text: String(h.over100) }),
      ]));
    });
  }

  function renderTop(d) {
    var body = ui.clear(document.querySelector("[data-top-body]"));
    if (!d.top.length) body.appendChild(ui.emptyState("activity", "No data yet.", 4));
    d.top.forEach(function (s) {
      body.appendChild(el("tr", {}, [simCell(s), el("td", {}, [ui.badge(CAT[s.category][0], CAT[s.category][1])]), el("td", {}, [ui.usage(usageOf(s))]), installedCell(s)]));
    });
  }

  function renderEmpty() {
    var panel = document.querySelector('[data-panel="analysis"]');
    Array.prototype.forEach.call(panel.children, function (n) { n.hidden = true; });
    var note = panel.querySelector("[data-empty-note]");
    if (!note) {
      note = el("section", { className: "card", "data-empty-note": "" }, [el("div", { className: "card__body" }, [el("p", { className: "muted", text: "No weekly consumption file has been imported yet." + (global.ItsSession.can("consumption.import") ? " Use Import weekly file to add the first one." : "") })])]);
      panel.appendChild(note);
    }
    note.hidden = false;
  }

  async function loadAnalysis() {
    var d = await global.ItsApi.get("/api/admin/consumption/analysis?month=" + encodeURIComponent(state.month || "") + typeQuery("&"));
    if (!d.month) return renderEmpty();
    var panel = document.querySelector('[data-panel="analysis"]');
    Array.prototype.forEach.call(panel.children, function (n) { n.hidden = n.hasAttribute("data-empty-note"); });
    state.data = d;
    state.month = d.month.start;
    var sel = ui.clear(document.querySelector("[data-month]"));
    d.months.forEach(function (m) { sel.appendChild(el("option", { value: m.start, text: m.label + " (" + ui.formatDate(m.start) + " – " + ui.formatDate(m.end) + ")", selected: m.start === d.month.start })); });
    document.querySelector("[data-month-note]").textContent = d.month.files + " file" + (d.month.files === 1 ? "" : "s") + " · latest usage till " + ui.formatDate(d.month.usageTill);
    renderKpis(d);
    renderWarnings();
    renderWeeks(d);
    renderBands(d);
    renderMonths(d);
    renderTop(d);
  }

  // ---- imports
  async function loadImports() {
    var list = await global.ItsApi.get("/api/admin/consumption/imports" + typeQuery("?"));
    document.querySelector("[data-count-imports]").textContent = list.length ? String(list.length) : "";
    var note = document.querySelector("[data-imports-type-note]");
    note.hidden = !state.category;
    note.textContent = state.category ? "Matched and To review count " + CAT[state.category][0] + " SIMs only. Unmatched, duplicate and invalid rows have no SIM in the inventory, so no type: they are the file's totals." : "";
    var body = ui.clear(document.querySelector("[data-imports-body]"));
    if (!list.length) body.appendChild(ui.emptyState("upload", "No file imported yet.", 10));
    list.forEach(function (i) {
      var dl = null;
      if (i.exceptions) {
        dl = el("button", { type: "button", className: "btn btn--secondary btn--small", text: "Exceptions (" + i.exceptions + ")" });
        dl.addEventListener("click", async function () {
          try {
            var ex = await global.ItsApi.get("/api/admin/consumption/imports/" + i.id + "/exceptions");
            global.ItsImport.downloadRows("Exceptions - " + ex.fileName.replace(/\.xlsx$/i, "") + ".csv", ex.headers, ex.rows, "Reason", function (r) { return r.reason; });
          } catch (err) { ui.toast(ui.errorText(err), "danger"); }
        });
      }
      body.appendChild(el("tr", { "data-import-row": i.usageTill }, [
        el("td", {}, [el("span", { text: i.billingMonth.label }), el("span", { className: "cell-sub", text: "usage till " + ui.formatDate(i.usageTill) })]),
        el("td", { text: i.status === "active" ? "W" + i.week : "–" }),
        el("td", { className: "cell-wrap", text: i.fileName }),
        el("td", {}, [el("span", { text: i.uploadedBy || "—" }), el("span", { className: "cell-sub", text: ui.formatDateTime(i.uploadedAt) })]),
        el("td", { className: "num", text: i.matched.toLocaleString() }),
        el("td", { className: "num", text: i.unmatched.toLocaleString() }),
        el("td", { className: "num", text: (i.duplicates + i.invalid).toLocaleString() }),
        el("td", { className: "num", text: String(i.review) }),
        el("td", {}, [i.status === "active" ? ui.badge("In use", "success") : ui.badge("Replaced", "neutral")]),
        el("td", { className: "table__actions" }, [dl]),
      ]));
    });
  }

  function openImport() {
    var till = el("input", { className: "input", type: "date", "data-field": "usageTill" });
    var dlg = global.ItsImport.open({
      title: "Import weekly consumption file",
      inputId: "consumption-file",
      dropTitle: "Drop the weekly consumption Excel file here",
      columnsText: "ICCID · MSISDN · IMSI · Service Profile · SIM Status · Sum of Total Volume Data (MB)",
      intro: ["Rows are matched to the SIM inventory by ICCID. The usage is the total since the 28th. Unmatched, duplicate and invalid rows are kept in an exception report. Nothing is saved until you press Import."],
      fields: [ui.field("Usage till (date in the file)", till, "Filled in from the file name when it holds the period (e.g. “28-10-2026 TO 14-11-2026”).")],
      previewUrl: function () { return "/api/admin/consumption/import/preview" + (till.value ? "?usageTill=" + till.value : ""); },
      importUrl: function (p) { return "/api/admin/consumption/import?usageTill=" + encodeURIComponent(p.usageTill) + (p.replaces ? "&replace=1" : ""); },
      onPreview: function (p) { if (!till.value) till.value = p.usageTill; },
      toImport: function (p) { return p.alreadyImported ? 0 : p.matched; },
      submitText: function (p) { return (p.replaces ? "Replace the file of " + ui.formatDate(p.replaces.usageTill) + " · " : "Import ") + p.matched.toLocaleString() + " SIM records"; },
      tiles: function (p) {
        return [[p.matched, "Matched SIMs", "ok"], [p.unmatched, "Unmatched ICCIDs", p.unmatched ? "warn" : null], [p.duplicates, "Duplicate rows", p.duplicates ? "warn" : null], [p.invalid, "Invalid rows", p.invalid ? "bad" : null], [p.over80 + p.over100, "SIMs at 80 % or more", null]];
      },
      notes: function (p) {
        var n = [p.billingMonth.label + " (" + ui.formatDate(p.billingMonth.start) + " – " + ui.formatDate(p.billingMonth.end) + "), usage till " + ui.formatDate(p.usageTill) + "."];
        n.push(p.previousUsageTill ? "This week's usage is compared with the file of " + ui.formatDate(p.previousUsageTill) + "." : "First file of this billing month: it is week 1.");
        if (p.noUsageAsZero) n.push(p.noUsageAsZero.toLocaleString() + " rows say “no data usage” and are read as 0 MB.");
        if (p.emptyUsageAsZero) n.push(p.emptyUsageAsZero.toLocaleString() + " rows have no usage and are read as 0 MB.");
        if (p.review) n.push(p.review + " SIM" + (p.review === 1 ? " shows" : "s show") + " less usage than the previous file; they are flagged for review.");
        if (p.packageDiffers) n.push(p.packageDiffers + " SIM" + (p.packageDiffers === 1 ? "'s" : "s'") + " Service Profile differs from the SIM inventory (GPS / Dashcam); the inventory is used.");
        (p.periodNotes || []).forEach(function (x) { n.push(x); });
        if (p.alreadyImported) n.push("This exact file was already imported (usage till " + ui.formatDate(p.alreadyImported.usageTill) + "). Nothing to import.");
        if (p.replaces) n.push("A file for this date was already imported (" + p.replaces.fileName + "). Importing replaces it; the earlier one stays in the history as replaced.");
        return n;
      },
      sections: function (p) {
        return [
          { title: "Unmatched ICCIDs", text: "Not in the SIM inventory. They are kept in the exception report.", rows: p.unmatchedRows, download: "Unmatched", lastHeader: "Reason", lastValue: function (r) { return r.reason; } },
          { title: "Lower than the previous file", text: "Kept for review; no negative week is counted.", rows: p.reviewRows, extra: [{ header: "Note", value: function (r) { return r.reason; } }] },
        ];
      },
      onImported: function (r) {
        ui.toast((r.replaced ? "File replaced" : "Imported") + " — week " + r.week + " of the " + r.billingMonth.label + ", " + r.matched.toLocaleString() + " SIMs");
        state.month = r.billingMonth.start;
        reloadAll();
      },
    });
    till.addEventListener("change", function () { dlg.refresh(); });
  }

  /** Apply the SIM type filter to the whole module: the buttons, the address, the hidden columns, then the data. */
  function setType(cat) {
    state.category = cat;
    document.querySelectorAll("[data-sim-type]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-sim-type") === cat)); });
    var content = document.getElementById("content");
    if (cat) content.setAttribute("data-sim-type-filter", cat);
    else content.removeAttribute("data-sim-type-filter");
    var typeNote = document.querySelector("[data-type-note]");
    typeNote.hidden = !cat;
    typeNote.textContent = cat ? "Every figure below counts " + CAT[cat][0] + " SIMs only (allowance " + (cat === "gps" ? "10 MB" : "10 GB") + " a month)." : "";
    var url = new URL(global.location.href);
    if (cat) url.searchParams.set("category", cat);
    else url.searchParams.delete("category");
    global.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }

  function reloadAll() {
    loadAnalysis().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
    loadImports().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
  }

  global.addEventListener("its:ready", function () {
    if (global.ItsSession.can("consumption.import")) {
      var btn = document.querySelector("[data-import]");
      btn.hidden = false;
      btn.addEventListener("click", openImport);
    }
    document.querySelectorAll("[data-tab]").forEach(function (t) {
      t.addEventListener("click", function () {
        var name = t.getAttribute("data-tab");
        document.querySelectorAll("[data-tab]").forEach(function (x) { x.setAttribute("aria-selected", String(x === t)); });
        document.querySelectorAll("[data-panel]").forEach(function (p) { p.hidden = p.getAttribute("data-panel") !== name; });
      });
    });
    document.querySelectorAll("[data-warn]").forEach(function (b) {
      b.addEventListener("click", function () { state.warn = b.getAttribute("data-warn"); renderWarnings(); });
    });
    document.querySelector("[data-month]").addEventListener("change", function (e) { state.month = e.target.value; reloadAll(); });
    document.querySelectorAll("[data-sim-type]").forEach(function (b) {
      b.addEventListener("click", function () {
        var cat = b.getAttribute("data-sim-type");
        if (cat === state.category) return;
        setType(cat);
        reloadAll();
      });
    });
    setType(state.category);
    reloadAll();
  });
})(window, document);
