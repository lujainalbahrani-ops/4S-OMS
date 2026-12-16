/* WASL & TGA (formerly Trucks Management; CR-9). Requires wasl.manage. The screens, the Create WASL
   form preview and the export follow the approved mockup: the vendor template is filled on the
   server exactly where the preview shows each value. Pictures are turned into JPEG in the browser
   (as in the mockup) before they are sent. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var STATUSES = ["Exported", "Sent to IOT", "Integration completed", "OC Printed"];
  var STATUS_TONE = { "Exported": "neutral", "Sent to IOT": "blue", "Integration completed": "info", "OC Printed": "success" };
  var WASL_MAP = [
    ["B1", "Title line — date replaced with the export date (Month/DD/YYYY)"],
    ["Sheet name", "Door number (template: “xxx-xx-xxx”)"],
    ["C15", "Vehicle Sequence Number — BQ FLEET Serial Registration No."],
    ["C16", "Plate Number — BQ FLEET plate"],
    ["C20", "Door Number — Asset No."],
    ["C21", "Tracking Device IMEI — active GPS"],
    ["C22", "Registration Type — BQ FLEET “Use”, as it is"],
    ["C23", "Wasl Activity — left empty"],
    ["C25 – C28", "Driver name, ID number, date of birth, mobile — from WASL drivers"],
    ["B30:B39", "Istimara picture (uploaded for this form only)"],
    ["C30:C39", "Driver ID (Iqama) picture — from WASL drivers"],
    ["B40 – C57", "Truck & trailer picture and C.R copy — left empty"],
  ];
  // One search text per tab (kept while switching tabs).
  // sel: trucks ticked for "Create WASL forms" (several at once), kept while switching tabs.
  var state = { tab: "new", qs: { new: "", exp: "", all: "", log: "" }, expF: { oc: [], reg: [], mvpi: [] }, logStatus: "", sel: {} };
  var seq = 0;
  var MAX_BATCH = 20;

  function badge(text, tone) { return el("span", { className: "badge badge--" + (tone || "neutral"), text: text }); }
  function ocBadge(o) { return badge(o.text, o.tone); }
  function statusBadge(s) { return badge(s, STATUS_TONE[s]); }
  function panel() { return ui.clear(document.querySelector("[data-panel-body]")); }
  function card(children) { return el("section", { className: "card" }, children); }
  function toolbar(children) { return el("div", { className: "toolbar" }, children); }
  function note(text) { return el("span", { className: "toolbar__note", text: text }); }
  function table(head, rows, emptyText) {
    return el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact" }, [
      el("thead", {}, [el("tr", {}, head.map(function (h) { return typeof h === "string" ? el("th", { text: h }) : h.nodeName === "TH" ? h : el("th", { className: "wasl-check" }, [h]); }))]),
      el("tbody", {}, rows.length ? rows : [ui.emptyState("circle-check", emptyText, head.length)]),
    ])]);
  }

  // ---- ticking trucks for several WASL forms at once
  var selBar = null; // the selection bar of the tab on screen
  function selCount() { return Object.keys(state.sel).length; }
  function updateSelBar() {
    syncExport();
    if (!selBar) return;
    var n = selCount();
    selBar.hidden = n === 0;
    ui.clear(selBar);
    if (!n) return;
    // Ticked trucks with a WASL request in progress can be exported, not given a new form.
    var busy = Object.keys(state.sel).map(function (k) { return state.sel[k]; }).filter(function (x) { return x.activeForm; });
    var batch = el("button", { type: "button", className: "btn btn--primary btn--small", "data-batch": "", text: "Create " + n + " WASL form" + (n === 1 ? "" : "s") + " in one file", onclick: openBatch });
    if (busy.length) {
      batch.disabled = true;
      batch.title = "Untick the trucks with a WASL request in progress to create forms";
    }
    selBar.append(
      el("span", { className: "wasl-selbar__text", text: n + (n === 1 ? " truck" : " trucks") + " ticked" + (n >= MAX_BATCH ? " (the most at once)" : "") + ": " + Object.keys(state.sel).map(function (k) { return state.sel[k].assetNo; }).join(", ") }),
      busy.length ? el("span", { className: "wasl-selbar__busy", "data-selbar-busy": "", text: "WASL request in progress: " + busy.map(function (x) { return x.assetNo + " (" + x.activeForm.reference + ")"; }).join(", ") + " — no new form for " + (busy.length === 1 ? "it" : "them") + "." }) : null,
      el("div", { className: "toolbar__end" }, [
        el("button", { type: "button", className: "btn btn--secondary btn--small", text: "Clear", onclick: function () { state.sel = {}; render(); } }),
        batch,
      ])
    );
  }
  function selectionBar() {
    selBar = el("div", { className: "toolbar wasl-selbar", "data-selbar": "" });
    updateSelBar();
    return selBar;
  }
  function tick(t, on) {
    if (on && !state.sel[t.id] && selCount() >= MAX_BATCH) { ui.toast("At most " + MAX_BATCH + " trucks at once", "danger"); return false; }
    if (on) state.sel[t.id] = { id: t.id, assetNo: t.assetNo, model: t.model, activeForm: t.activeForm || null };
    else delete state.sel[t.id];
    return true;
  }
  function selCell(t) {
    var box = el("input", { type: "checkbox", className: "checkbox", "aria-label": "Tick " + t.assetNo, "data-tick": t.assetNo, checked: Boolean(state.sel[t.id]) });
    box.addEventListener("change", function () {
      if (!tick(t, box.checked)) box.checked = false;
      updateSelBar();
      syncHead();
    });
    return el("td", { className: "wasl-check" }, [box]);
  }
  // Header box: tick or clear every truck shown.
  var headBox = null;
  var headList = [];
  function headCheck(list) {
    headList = list;
    headBox = el("input", { type: "checkbox", className: "checkbox", "aria-label": "Tick every truck shown", "data-tick-all": "" });
    headBox.addEventListener("change", function () {
      var on = headBox.checked;
      for (var i = 0; i < headList.length; i++) if (!tick(headList[i], on)) break;
      document.querySelectorAll("[data-tick]").forEach(function (b) { var t = headList.filter(function (x) { return x.assetNo === b.getAttribute("data-tick"); })[0]; if (t) b.checked = Boolean(state.sel[t.id]); });
      updateSelBar();
      syncHead();
    });
    setTimeout(syncHead, 0);
    return headBox;
  }
  function syncHead() {
    if (!headBox) return;
    var n = headList.filter(function (t) { return state.sel[t.id]; }).length;
    headBox.checked = headList.length > 0 && n === headList.length;
    headBox.indeterminate = n > 0 && n < headList.length;
  }
  function createBtn(t) {
    if (t.activeForm) {
      return el("button", {
        type: "button", className: "btn btn--secondary btn--small", "data-wasl": t.assetNo, "data-wasl-busy": "", disabled: true, text: "WASL request in progress",
        title: t.activeForm.reference + " · " + t.activeForm.status + " — a new form can be created once it is OC Printed",
      });
    }
    return el("button", { type: "button", className: "btn btn--primary btn--small", "data-wasl": t.assetNo, text: "Create WASL form", onclick: function () { openForm(t.id); } });
  }
  function doorCell(t) { return el("td", { className: "mono" }, [el("a", { className: "link", href: "/admin/asset.html?id=" + encodeURIComponent(t.id), text: t.assetNo })]); }
  function modelCell(t) { return el("td", {}, [el("span", { text: t.model || "—" }), t.brand ? el("span", { className: "muted", text: " " + t.brand }) : null]); }

  // ---- pictures → JPEG in the browser (the mockup's toJpeg)
  function toJpeg(file, max) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        var w = Math.round(img.naturalWidth * s);
        var h = Math.round(img.naturalHeight * s);
        var c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        var g = c.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, w, h);
        g.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        c.toBlob(function (blob) {
          if (!blob) return reject(new Error("The picture could not be read — use JPG or PNG"));
          resolve({ blob: blob, url: URL.createObjectURL(blob), w: w, h: h, name: file.name });
        }, "image/jpeg", 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("The picture could not be read — use JPG or PNG")); };
      img.src = url;
    });
  }
  async function download(url, name) {
    var res = await fetch(url, { credentials: "same-origin" });
    if (!res.ok) {
      var body = null;
      try { body = await res.json(); } catch (e) { /* not JSON */ }
      throw new Error((body && body.message) || "The download failed (" + res.status + ")");
    }
    if (!name) {
      // The server's file name (Content-Disposition filename*=UTF-8''…).
      var m = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get("Content-Disposition") || "");
      name = m ? decodeURIComponent(m[1]) : "WASL export.xlsx";
    }
    var blob = await res.blob();
    var a = el("a", { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
  }

  // ---- tabs
  async function loadCounts() {
    var o = await global.ItsApi.get("/api/admin/wasl/overview");
    document.querySelector("[data-count-new]").textContent = o.counts.newInstallations ? String(o.counts.newInstallations) : "";
    document.querySelector("[data-count-exp]").textContent = o.counts.expiring ? String(o.counts.expiring) : "";
  }

  // ---- search box and Excel export of a tab (the export follows the search)
  function qOf(tab) { return state.qs[tab] ? "?q=" + encodeURIComponent(state.qs[tab]) : ""; }
  // Export URL of a tab: its search, and on Expiring the chosen filter button.
  function exportQuery(tab) {
    var p = new URLSearchParams();
    if (state.qs[tab]) p.set("q", state.qs[tab]);
    if (tab === "exp") Object.keys(state.expF).forEach(function (k) { if (state.expF[k].length) p.set(k, state.expF[k].join(",")); });
    if (tab === "log" && state.logStatus) p.set("status", state.logStatus);
    var s = p.toString();
    return s ? "?" + s : "";
  }
  function searchBox(tab, placeholder, rerender) {
    var input = el("input", { className: "input", type: "search", placeholder: placeholder, value: state.qs[tab], "data-search": tab, "aria-label": placeholder });
    input.addEventListener("input", ui.debounce(function () {
      state.qs[tab] = input.value.trim();
      rerender().then(function () {
        var s = document.querySelector('[data-search="' + tab + '"]');
        if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
      }).catch(fail);
    }, 300));
    return el("div", { className: "input-wrap toolbar__search toolbar__search--wide" }, [ui.icon("search"), input]);
  }
  // The Export button of the tab on screen. On Expiring and All trucks (list given) it exports
  // only the ticked trucks among the rows shown, when there are any; otherwise every row shown.
  var expBtn = null;
  var expList = [];
  function tickedShown() { return expList.filter(function (t) { return state.sel[t.id]; }); }
  function syncExport() {
    if (!expBtn) return;
    var n = tickedShown().length;
    expBtn.querySelector("[data-wexport-label]").textContent = n ? "Export " + n + " ticked to Excel" : "Export to Excel";
    expBtn.title = n ? "Exports only the ticked trucks shown" : "Exports the rows shown (search and filter applied)";
  }
  function exportBtn(tab, kind, list) {
    var b = el("button", { type: "button", className: "btn btn--secondary", "data-wexport": kind }, [ui.icon("download"), el("span", { "data-wexport-label": "" })]);
    expBtn = b;
    expList = list || [];
    syncExport();
    b.addEventListener("click", function () {
      var ticked = tickedShown();
      var url = "/api/admin/wasl/export/" + kind + exportQuery(tab);
      if (ticked.length) url += (url.indexOf("?") === -1 ? "?" : "&") + "ids=" + ticked.map(function (t) { return t.id; }).join(",");
      b.disabled = true;
      download(url).then(function () { ui.toast(ticked.length ? "Exported " + ticked.length + " ticked truck" + (ticked.length === 1 ? "" : "s") + " to Excel" : "Exported to Excel"); }).catch(fail).then(function () { b.disabled = false; });
    });
    return b;
  }
  function countNote(n, what) { return el("span", { className: "muted toolbar__count", text: n + " " + what }); }
  function emptyText(tab, text) { return state.qs[tab] ? "Nothing matches “" + state.qs[tab] + "”." : text; }

  async function renderNew() {
    var mine = ++seq;
    var list = await global.ItsApi.get("/api/admin/wasl/new-installations" + qOf("new"));
    if (mine !== seq) return;
    panel().appendChild(card([
      toolbar([searchBox("new", "Search door number, model, plate or technician…", renderNew), countNote(list.length, list.length === 1 ? "truck" : "trucks")]),
      toolbar([note("Approved GPS installations and replacements on 007- trucks. A truck leaves this list once its WASL form is exported; it is then tracked in the WASL forms log. Tick several trucks to create their forms in one file.")]),
      selectionBar(),
      table([headCheck(list), "Door No.", "Model", "Operation", "Approved", "Operation card", ""], list.map(function (t) {
        return el("tr", { "data-truck": t.assetNo }, [
          selCell(t), doorCell(t), modelCell(t),
          el("td", {}, [badge("GPS", "neutral"), " " + t.approval.operation, el("span", { className: "cell-sub", text: "by " + t.approval.technician })]),
          el("td", { className: "nowrap", text: ui.formatDateTime(t.approval.at) }),
          el("td", {}, [ocBadge(t.operationCard)]),
          el("td", { className: "table__actions" }, [createBtn(t)]),
        ]);
      }), emptyText("new", "No new GPS installations waiting for a WASL form.")),
    ]));
  }

  // ---- Operation cards expiring: status filters in the column headers (15 Dec 2026)
  var DOC = { oc: "Operation card", reg: "Registration", mvpi: "MVPI" };
  var DOC_OPTS = {
    oc: [["expired", "Expired", "danger"], ["soon", "Expiring soon", "warning"]],
    reg: [["expired", "Expired", "danger"], ["soon", "Expiring soon", "warning"], ["valid", "Valid", "success"], ["none", "No date", "neutral"]],
  };
  DOC_OPTS.mvpi = DOC_OPTS.reg;
  var STATUS_OF_TONE = { danger: "expired", warning: "soon", success: "valid", neutral: "none" };
  var expFound = [];
  var openFilter = ""; // the column whose status menu is open
  function docOf(t, k) { return k === "oc" ? t.operationCard : k === "reg" ? t.registration : t.mvpi; }
  function passes(t, k) { var f = state.expF[k]; return !f.length || f.indexOf(STATUS_OF_TONE[docOf(t, k).tone] || "none") !== -1; }
  function expShown(except) {
    return expFound.filter(function (t) { return Object.keys(DOC).every(function (k) { return k === except || passes(t, k); }); });
  }
  function optLabel(k, v) { return DOC_OPTS[k].filter(function (o) { return o[0] === v; })[0][1]; }
  function setFilter(k, list) { state.expF[k] = list; drawExp(); }

  function filterHead(k) {
    var on = state.expF[k].length;
    var btn = el("button", {
      type: "button", className: "hf__btn" + (on ? " hf__btn--on" : "") + (openFilter === k ? " hf__btn--open" : ""), "data-hf": k,
      "aria-label": "Filter " + DOC[k] + " by status", "aria-expanded": String(openFilter === k), title: "Filter by " + DOC[k] + " status",
    }, [ui.icon("funnel"), on ? el("span", { className: "hf__n", text: String(on) }) : null]);
    btn.addEventListener("click", function (e) { e.stopPropagation(); openFilter = openFilter === k ? "" : k; drawExp(); });
    var th = el("th", { className: "hf-th" }, [el("span", { className: "hf" }, [DOC[k], btn])]);
    if (openFilter === k) {
      var base = expShown(k);
      var menu = el("div", { className: "hf-menu", role: "group", "aria-label": DOC[k] + " status", "data-hf-menu": k }, [
        el("div", { className: "hf-menu__title" }, [el("span", { text: DOC[k] + " status" }), el("button", { type: "button", className: "link hf-menu__clear", text: "Clear", disabled: !on, onclick: function () { setFilter(k, []); } })]),
      ].concat(DOC_OPTS[k].map(function (o) {
        var box = el("input", { type: "checkbox", className: "checkbox", checked: state.expF[k].indexOf(o[0]) !== -1, "data-hf-opt": o[0] });
        box.addEventListener("change", function () {
          var list = state.expF[k].filter(function (x) { return x !== o[0]; });
          if (box.checked) list.push(o[0]);
          setFilter(k, DOC_OPTS[k].map(function (x) { return x[0]; }).filter(function (x) { return list.indexOf(x) !== -1; }));
        });
        var n = base.filter(function (t) { return (STATUS_OF_TONE[docOf(t, k).tone] || "none") === o[0]; }).length;
        return el("label", { className: "hf-menu__opt" }, [box, badge(o[1], o[2]), el("span", { className: "hf-menu__n", text: String(n) })]);
      })).concat([el("div", { className: "hf-menu__foot" }, [el("span", { text: "Counts follow the other filters" }), el("strong", { text: expShown().length + " shown" })])]));
      menu.addEventListener("click", function (e) { e.stopPropagation(); });
      th.appendChild(menu);
    }
    return th;
  }
  function filterChips() {
    var chips = Object.keys(DOC).filter(function (k) { return state.expF[k].length; }).map(function (k) {
      return el("span", { className: "hf-chip", "data-hf-chip": k }, [
        DOC[k] + ": " + state.expF[k].map(function (v) { return optLabel(k, v); }).join(", "),
        el("button", { type: "button", "aria-label": "Remove the " + DOC[k] + " filter", text: "✕", onclick: function () { setFilter(k, []); } }),
      ]);
    });
    if (chips.length > 1) chips.push(el("button", { type: "button", className: "link hf-clear-all", text: "Clear all", onclick: function () { state.expF = { oc: [], reg: [], mvpi: [] }; openFilter = ""; drawExp(); } }));
    return el("div", { className: "hf-chips" }, chips);
  }

  async function renderExp() {
    var mine = ++seq;
    var found = await global.ItsApi.get("/api/admin/wasl/expiring" + qOf("exp"));
    if (mine !== seq) return;
    expFound = found;
    drawExp();
  }
  function drawExp() {
    var list = expShown();
    var filtered = Object.keys(DOC).some(function (k) { return state.expF[k].length; });
    var empty = filtered ? "No truck matches the filters." : "No operation cards expire within 30 days, and none have expired.";
    var focused = document.activeElement && document.activeElement.getAttribute("data-search") === "exp";
    var tableEl = table([headCheck(list), "Door No.", "Model · M.Year", filterHead("oc"), filterHead("reg"), filterHead("mvpi"), ""], list.map(function (t) {
      return el("tr", { "data-truck": t.assetNo }, [
        selCell(t), doorCell(t), el("td", { text: (t.model || "—") + " · " + (t.modelYear || "—") }),
        el("td", {}, [ocBadge(t.operationCard), el("span", { className: "cell-sub", text: t.operationCard.date ? ui.formatDate(t.operationCard.date) : "" })]),
        el("td", {}, [ocBadge(t.registration)]), el("td", {}, [ocBadge(t.mvpi)]),
        el("td", { className: "table__actions" }, [createBtn(t)]),
      ]);
    }), emptyText("exp", empty));
    if (openFilter) tableEl.classList.add("table-wrap--menus");
    panel().appendChild(card([
      toolbar([searchBox("exp", "Search door number, model or plate…", renderExp), filterChips(), el("span", { className: "muted toolbar__count", text: (filtered ? list.length + " of " + expFound.length : list.length) + (expFound.length === 1 ? " truck" : " trucks") }), el("div", { className: "toolbar__end" }, [exportBtn("exp", "expiring", list)])]),
      toolbar([note("Operation cards expiring within 30 days, and already expired ones. Trucks 20 years or older (by M.Year) do not need an operation card and are not listed. Use the funnel beside a column title to filter by its status; tick trucks to create their forms in one file, or to export only those.")]),
      selectionBar(),
      tableEl,
    ]));
    if (focused) { var sb = document.querySelector('[data-search="exp"]'); if (sb) { sb.focus(); sb.setSelectionRange(sb.value.length, sb.value.length); } }
  }

  async function renderAll() {
    var mine = ++seq;
    var d = await global.ItsApi.get("/api/admin/wasl/trucks" + qOf("all"));
    if (mine !== seq) return;
    panel().appendChild(card([
      toolbar([searchBox("all", "Search door number, model or plate…", renderAll), el("span", { className: "muted toolbar__count", text: d.items.length + " of " + d.total + " trucks with GPS" }), el("div", { className: "toolbar__end" }, [exportBtn("all", "trucks", d.items)])]),
      selectionBar(),
      table([headCheck(d.items), "Door No.", "Model", "Plate", "M.Year", "Operation card", "Last WASL form", ""], d.items.map(function (t) {
        return el("tr", { "data-truck": t.assetNo }, [
          selCell(t), doorCell(t), el("td", { text: t.model || "—" }), el("td", { className: "mono", text: t.plate || "—" }), el("td", { text: t.modelYear || "—" }),
          el("td", {}, [ocBadge(t.operationCard)]),
          el("td", {}, t.lastForm ? [statusBadge(t.lastForm.status), " ", el("span", { className: "mono muted", text: t.lastForm.reference })] : [el("span", { className: "muted", text: "—" })]),
          el("td", { className: "table__actions" }, [createBtn(t)]),
        ]);
      }), "No 007- truck with a GPS matches."),
    ]));
  }

  async function renderLog() {
    var mine = ++seq;
    var found = await global.ItsApi.get("/api/admin/wasl/forms" + qOf("log"));
    if (mine !== seq) return;
    // Filter buttons: All and each status (counts follow the search).
    var countOf = function (s) { return s ? found.filter(function (w) { return w.status === s; }).length : found.length; };
    var list = state.logStatus ? found.filter(function (w) { return w.status === state.logStatus; }) : found;
    var seg = el("div", { className: "segmented", role: "group", "aria-label": "Status" }, [""].concat(STATUSES).map(function (s) {
      return el("button", {
        type: "button", className: "segmented__btn", "aria-pressed": String(state.logStatus === s), "data-log-status": s,
        text: (s || "All") + " (" + countOf(s) + ")",
        onclick: function () { if (state.logStatus !== s) { state.logStatus = s; renderLog().catch(fail); } },
      });
    }));
    panel().appendChild(card([
      toolbar([searchBox("log", "Search form, door number, driver or remark…", renderLog), seg, countNote(list.length, list.length === 1 ? "form" : "forms"), el("div", { className: "toolbar__end" }, [exportBtn("log", "forms")])]),
      toolbar([note("Every exported WASL form stays here. Update the status as it moves on; OC Printed completes the process.")]),
      table(["Form", "Truck", "Driver", "Exported", "Status", "Latest remark", ""], list.map(function (w) {
        var dl = el("button", { type: "button", className: "btn btn--secondary btn--small", title: "Download " + w.fileName, "data-wdl": w.reference, text: "⤓" });
        dl.addEventListener("click", function () { download("/api/admin/wasl/forms/" + w.id + "/file", w.fileName).then(function () { ui.toast("Downloaded " + w.fileName); }).catch(fail); });
        var st = el("button", { type: "button", className: "btn btn--secondary btn--small", "data-wst": w.reference, text: "Update status", onclick: function () { openStatus(w.id); } });
        var actions = [dl, st];
        if (isSysAdmin()) actions.push(el("button", { type: "button", className: "btn btn--secondary btn--small", title: "Delete " + w.reference, "aria-label": "Delete " + w.reference, "data-wdel": w.reference, text: "Delete", onclick: function () { deleteForm(w); } }));
        return el("tr", { "data-form": w.reference }, [
          el("td", { className: "mono", text: w.reference }),
          el("td", { className: "mono" }, [el("strong", { text: w.assetNo })]),
          el("td", { text: w.driver }),
          el("td", {}, [el("span", { className: "nowrap", text: ui.formatDateTime(w.exportedAt) }), el("span", { className: "cell-sub", text: "by " + (w.exportedBy || "—") })]),
          el("td", {}, [statusBadge(w.status), w.status === "OC Printed" ? el("span", { className: "cell-sub", text: "completed" }) : null]),
          el("td", { className: "cell-wrap", text: w.lastRemark || "—" }),
          el("td", { className: "table__actions" }, [el("div", { className: "cb-actions" }, actions)]),
        ]);
      }), emptyText("log", state.logStatus ? "No WASL form is " + state.logStatus + "." : "No WASL form has been exported yet.")),
    ]));
  }

  async function renderDrivers() {
    var list = await global.ItsApi.get("/api/admin/wasl/drivers");
    var tpl = el("a", { className: "btn btn--secondary", href: "/admin/templates/wasl-drivers-import-template.xlsx", download: "WASL DRIVERS TEMPLATE.xlsx" }, [ui.icon("download"), "Template"]);
    var imp = el("button", { type: "button", className: "btn btn--secondary", text: "⤒ Import drivers", onclick: openImport });
    var add = el("button", { type: "button", className: "btn btn--primary", text: "+ Add driver", onclick: function () { openDriver(null); } });
    panel().appendChild(card([
      toolbar([note("Drivers used only for WASL forms (not linked to trucks or employees). Each needs a birth date and an Iqama picture."), el("div", { className: "toolbar__end" }, [tpl, imp, add])]),
      table(["Driver name", "ID number", "Date of birth", "Mobile", "Iqama picture", ""], list.map(function (d) {
        var edit = el("button", { type: "button", className: "btn btn--secondary btn--small", text: "Edit", onclick: function () { openDriver(d.id); } });
        var rm = el("button", { type: "button", className: "btn btn--secondary btn--small", text: "Remove", onclick: function () { removeDriver(d); } });
        return el("tr", { "data-driver": d.name }, [
          el("td", { text: d.name }), el("td", { className: "mono", text: d.idNumber }),
          el("td", {}, [d.dob ? el("span", { text: d.dob }) : badge("Missing", "warning")]),
          el("td", { className: "mono", text: d.mobile || "—" }),
          el("td", {}, [d.iqama ? badge("Attached", "success") : badge("Missing", "warning")]),
          el("td", { className: "table__actions" }, [el("div", { className: "cb-actions" }, [edit, rm])]),
        ]);
      }), "No WASL driver yet. Add one or import the WASL DRIVERS TEMPLATE."),
    ]));
  }

  async function renderTemplate() {
    var t = await global.ItsApi.get("/api/admin/wasl/template");
    var input = el("input", { type: "file", accept: ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", className: "visually-hidden" });
    input.addEventListener("change", async function () {
      var f = input.files[0];
      if (!f) return;
      try {
        await global.ItsApi.uploadFile("/api/admin/wasl/template", f);
        ui.toast("New WASL template in use — customer details read from it");
      } catch (err) {
        ui.toast(ui.errorText(err), "danger");
      }
      render();
    });
    var buttons = [];
    if (t) buttons.push(el("button", { type: "button", className: "btn btn--secondary", text: "⤓ Download current template", onclick: function () { download("/api/admin/wasl/template/file", t.fileName).catch(fail); } }));
    buttons.push(el("button", { type: "button", className: "btn btn--primary", text: t ? "⤒ Replace template" : "⤒ Upload template", onclick: function () { input.value = ""; input.click(); } }), input);
    var body = [];
    if (!t) {
      body.push(el("div", { className: "inline-alert inline-alert--warning" }, [ui.icon("triangle-alert"), el("p", { text: "No WASL template yet. Upload the vendor's WASL Form (.xlsx) to create WASL forms. The file is checked: it must be laid out like the vendor form (Customer Name in B6, Vehicle Sequence in B15, IMEI in B21, Driver Name in B25, Istimara in B30, Driver ID in C30) and keep its picture layer (the vendor logo)." })]));
    } else {
      body.push(el("p", { className: "field__hint", text: "File: " + t.fileName + " · uploaded " + ui.formatDateTime(t.uploadedAt) + (t.uploadedBy ? " by " + t.uploadedBy : "") + ". Each export copies this file and fills only the cells below — the vendor's layout, styles and logo are not changed. Customer details come from the template and change only when a new template is uploaded." }));
    }
    body.push(el("div", { className: "wasl-tables" }, [
      t ? el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact" }, [
        el("thead", {}, [el("tr", {}, [el("th", { colSpan: 2, text: "Customer details (locked, from template)" })])]),
        el("tbody", {}, t.customer.map(function (c) { return el("tr", {}, [el("td", { text: c[0] }), el("td", { text: c[1] })]); })),
      ])]) : el("div"),
      el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact" }, [
        el("thead", {}, [el("tr", {}, [el("th", { text: "Cell" }), el("th", { text: "Filled by the export" })])]),
        el("tbody", {}, WASL_MAP.map(function (r) { return el("tr", {}, [el("td", { className: "mono nowrap", text: r[0] }), el("td", { text: r[1] })]); })),
      ])]),
    ]));
    panel().appendChild(el("section", { className: "card" }, [
      el("div", { className: "card__head" }, [el("div", { className: "card__title" }, [ui.icon("file-spreadsheet"), "WASL form template"]), el("div", { className: "cb-actions" }, buttons)]),
      el("div", { className: "card__body" }, body),
    ]));
  }

  function fail(err) { ui.toast(ui.errorText(err), "danger"); }
  function render() {
    document.querySelectorAll("[data-tab]").forEach(function (b) { b.setAttribute("aria-selected", String(b.getAttribute("data-tab") === state.tab)); });
    seq++; // a list still loading for the previous tab is not drawn
    openFilter = "";
    expBtn = null; // the next tab draws its own Export button
    expList = [];
    var fn = { new: renderNew, exp: renderExp, all: renderAll, log: renderLog, drv: renderDrivers, tpl: renderTemplate }[state.tab];
    fn().catch(fail);
    loadCounts().catch(function () {});
    if (global.ItsRefreshNavCounts) global.ItsRefreshNavCounts();
  }

  // ---- Create WASL form (preview → export)
  async function openForm(assetId) {
    var p;
    try {
      p = await global.ItsApi.get("/api/admin/wasl/trucks/" + assetId + "/form");
    } catch (err) {
      return fail(err);
    }
    if (!p.template) return ui.toast("WASL template: upload the vendor's WASL Form on the WASL template tab first", "danger");
    var t = p.truck;
    var wf = { drv: null, ist: null };
    var row = function (label, value, auto) {
      return el("div", { className: "wr" }, [el("div", { text: label }), el("div", {}, [value, auto ? el("span", { className: "auto", text: auto }) : null])]);
    };
    var mono = function (v) { return v ? el("span", { className: "mono", text: v }) : el("span", { className: "muted", text: "—" }); };
    var select = el("select", { className: "input", "data-field": "driver" }, [el("option", { value: "", text: "Select from the WASL drivers list…" })].concat(p.drivers.map(function (d) { return el("option", { value: d.id, text: d.name }); })));
    var drvRows = el("div");
    var ist = el("div");
    var iq = el("div");
    var msg = el("div", { className: "wasl-msg" });
    var istInput = el("input", { type: "file", accept: "image/png,image/jpeg", className: "visually-hidden" });

    var d = ui.openDialog({
      title: "Create WASL form · " + t.assetNo,
      icon: "file-check",
      submitLabel: "⤓ Export WASL form",
      onSubmit: async function () {
        if (problems().length) throw new Error("Before exporting: " + problems().join(" · ") + ".");
        submit.textContent = "Building file…";
        try {
          var fd = new FormData();
          fd.append("assetId", t.id);
          fd.append("driverId", wf.drv.id);
          fd.append("istimara", wf.ist.blob, "istimara.jpg");
          var r = await global.ItsApi.upload("/api/admin/wasl/forms", fd);
          await download("/api/admin/wasl/forms/" + r.id + "/file", r.fileName);
          ui.toast("Exported “" + r.fileName + "” — added to the WASL forms log as " + r.reference);
          render();
        } finally {
          submit.textContent = "⤓ Export WASL form";
        }
      },
    });
    d.dialog.classList.add("dialog--wide");
    var submit = d.dialog.querySelector("button[type=submit]");
    var actions = d.dialog.querySelector(".dialog__actions");
    actions.insertBefore(el("span", { className: "wasl-file mono", "data-wasl-file": "", text: p.fileName }), actions.firstChild);
    d.body.appendChild(el("p", { className: "muted", text: "Check every value before exporting. The file is filled into the vendor's template without changing its layout." }));

    function problems() {
      var m = [];
      if (!wf.drv) m.push("choose the driver");
      else {
        if (!wf.drv.dob) m.push("add the driver's birth date in WASL drivers");
        if (!wf.drv.iqama) m.push("add the driver's Iqama picture in WASL drivers");
      }
      if (!wf.ist) m.push("upload the truck Istimara");
      return m;
    }
    function check() {
      var m = problems();
      ui.clear(msg).appendChild(m.length
        ? el("p", { className: "muted", text: "Before exporting: " + m.join(" · ") + "." })
        : el("div", { className: "inline-alert inline-alert--success" }, [ui.icon("circle-check"), el("p", { text: "Ready — every value above goes into the vendor template exactly where shown." })]));
      submit.disabled = m.length > 0;
    }
    new MutationObserver(function () { if (problems().length && !submit.disabled) submit.disabled = true; }).observe(submit, { attributes: true, attributeFilter: ["disabled"] });

    function showDriver() {
      var v = wf.drv;
      ui.clear(drvRows).append(
        row("Driver ID Number / رقم الهوية", v ? mono(v.idNumber) : "—"),
        row("Driver Date of Birth / تاريخ الميلاد", v ? (v.dob ? el("span", { text: v.dob }) : badge("Missing in WASL drivers list", "warning")) : "—"),
        row("Driver Mobile Number / رقم الجوال", v ? mono(v.mobile) : "—")
      );
      ui.clear(iq).append(el("b", { text: "Driver ID (Iqama)" }), el("span", { className: "muted small", text: "attached automatically from the WASL drivers list" }),
        !v ? badge("Select a driver", "neutral") : v.iqama ? el("img", { src: "/api/admin/wasl/drivers/" + v.id + "/iqama", alt: "Iqama picture" }) : badge("Iqama picture missing", "warning"));
    }
    function showIst() {
      var btn = el("button", { type: "button", className: "btn btn--small " + (wf.ist ? "btn--secondary" : "btn--primary"), text: wf.ist ? "Change picture" : "Upload Istimara", onclick: function () { istInput.value = ""; istInput.click(); } });
      ui.clear(ist).append(el("b", { text: "Truck Istimara" }), el("span", { className: "muted small", text: "picture (JPG / PNG) · used for this form only, not kept" }),
        wf.ist ? el("img", { src: wf.ist.url, alt: "Istimara picture" }) : null, wf.ist ? el("span", { className: "muted small", text: wf.ist.name }) : null, istInput, btn);
    }
    istInput.addEventListener("change", function () {
      var f = istInput.files[0];
      if (!f) return;
      toJpeg(f, 1600).then(function (pic) { wf.ist = pic; showIst(); check(); }).catch(fail);
    });
    select.addEventListener("change", async function () {
      if (!select.value) { wf.drv = null; showDriver(); check(); return; }
      try {
        wf.drv = await global.ItsApi.get("/api/admin/wasl/drivers/" + select.value);
      } catch (err) {
        wf.drv = null;
        fail(err);
      }
      showDriver();
      check();
    });

    var dash = function () { return el("span", { className: "muted", text: "—" }); };
    d.body.appendChild(el("div", { className: "wasl" }, [
      el("div", { className: "wt", text: "(Wasl Form)    " + p.date }),
      el("div", { className: "wh", text: "Customer's Details (This information is required for one-time use only)" }),
    ].concat(p.template.customer.map(function (c) { return row(c[0], el("span", { text: c[1] }), "locked · from template"); })).concat([
      el("div", { className: "wh", text: "Vehicle's Details" }),
      row("Vehicle Sequence Number / الرقم التسلسلي للمركبة", mono(t.serialReg), "BQ FLEET Serial Registration No."),
      row("Plate Number / رقم اللوحة", t.plate ? el("span", { text: t.plate }) : dash(), "BQ FLEET"),
      row("رقم الباب / Door Number", mono(t.assetNo), "Asset No. · also the sheet name"),
      row("Tracking Device Number (IMEI) / رقم جهاز الملاحة", mono(t.gpsImei), "active GPS"),
      row("Registration Type (Public / Private Transport)", t.use ? el("span", { text: t.use }) : dash(), "BQ FLEET “Use”, as it is"),
      row("Wasl Activity / نوع التسجيل في وصل", dash(), "always empty"),
      el("div", { className: "wh", text: "Driver's Details" }),
      row("Driver Name / اسم السائق", select),
      drvRows,
      el("div", { className: "wh", text: "Required Attachments / المرفقات المطلوبة" }),
      el("div", { className: "att" }, [ist, iq]),
      el("div", { className: "empty-area", text: "Picture of the truck and trailer — left empty" }),
      el("div", { className: "empty-area", text: "Copy of C.R — left empty" }),
    ])));
    d.body.appendChild(msg);
    showDriver();
    showIst();
    check();
  }

  // ---- several WASL forms at once → one Excel file, a tab per truck
  async function postForFile(url, fd) {
    var res = await fetch(url, { method: "POST", body: fd, credentials: "same-origin" });
    if (!res.ok) {
      var body = null;
      try { body = await res.json(); } catch (e) { /* not JSON */ }
      var list = body && body.errors ? body.errors.map(function (x) { return x.message; }) : [];
      throw new Error(list.length ? list.join(" · ") : (body && body.message) || "The export failed (" + res.status + ")");
    }
    var m = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get("Content-Disposition") || "");
    var name = m ? decodeURIComponent(m[1]) : "WASL Forms.xlsx";
    var a = el("a", { href: URL.createObjectURL(await res.blob()), download: name });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
    return { fileName: name, references: (res.headers.get("X-Wasl-References") || "").split(",").filter(Boolean) };
  }

  async function openBatch() {
    var picked = Object.keys(state.sel).map(function (k) { return state.sel[k]; });
    if (!picked.length) return;
    var tpl;
    var drivers;
    var trucks;
    try {
      tpl = await global.ItsApi.get("/api/admin/wasl/template");
      if (!tpl) return ui.toast("WASL template: upload the vendor's WASL Form on the WASL template tab first", "danger");
      drivers = await global.ItsApi.get("/api/admin/wasl/drivers");
      trucks = await Promise.all(picked.map(function (s) { return global.ItsApi.get("/api/admin/wasl/trucks/" + s.id + "/form").then(function (p) { return p.truck; }); }));
    } catch (err) {
      return fail(err);
    }
    var byId = {};
    drivers.forEach(function (x) { byId[x.id] = x; });
    var rows = trucks.map(function (t) { return { t: t, drv: "", ist: null }; });

    var d = ui.openDialog({
      title: "Create " + rows.length + " WASL forms · one file",
      icon: "file-check",
      submitLabel: "⤓ Export " + rows.length + " WASL forms",
      onSubmit: async function () {
        if (problems().length) throw new Error("Before exporting: " + problems().join(" · ") + ".");
        submit.textContent = "Building file…";
        try {
          var fd = new FormData();
          fd.append("items", JSON.stringify(rows.map(function (r) { return { assetId: r.t.id, driverId: r.drv }; })));
          rows.forEach(function (r, i) { fd.append("istimara_" + i, r.ist.blob, "istimara-" + r.t.assetNo + ".jpg"); });
          var out = await postForFile("/api/admin/wasl/forms/batch", fd);
          ui.toast("Exported “" + out.fileName + "” — " + out.references.length + " forms added to the WASL forms log (" + out.references.join(", ") + ")");
          state.sel = {};
          render();
        } finally {
          submit.textContent = "⤓ Export " + rows.length + " WASL forms";
        }
      },
    });
    d.dialog.classList.add("dialog--wide", "dialog--xwide");
    var submit = d.dialog.querySelector("button[type=submit]");
    var msg = el("div", { className: "wasl-msg" });

    function driverOptions(sel) {
      return [el("option", { value: "", text: "Select driver…" })].concat(drivers.map(function (x) { return el("option", { value: x.id, text: x.name, selected: x.id === sel }); }));
    }
    function problems() {
      var m = [];
      rows.forEach(function (r) {
        var p = [];
        var dv = byId[r.drv];
        if (!dv) p.push("choose the driver");
        else {
          if (!dv.dob) p.push("add " + dv.name + "'s birth date in WASL drivers");
          if (!dv.iqama) p.push("add " + dv.name + "'s Iqama picture in WASL drivers");
        }
        if (!r.ist) p.push("upload the Istimara");
        if (p.length) m.push(r.t.assetNo + ": " + p.join(", "));
      });
      return m;
    }
    function check() {
      var m = problems();
      ui.clear(msg).appendChild(m.length
        ? el("div", { className: "muted" }, [el("p", { text: "Before exporting:" }), el("ul", { className: "wasl-todo" }, m.map(function (x) { return el("li", { text: x }); }))])
        : el("div", { className: "inline-alert inline-alert--success" }, [ui.icon("circle-check"), el("p", { text: "Ready — one Excel file with a tab for each truck (named with its door number). Each form is also added to the WASL forms log with its own number." })]));
      submit.disabled = m.length > 0;
    }
    new MutationObserver(function () { if (problems().length && !submit.disabled) submit.disabled = true; }).observe(submit, { attributes: true, attributeFilter: ["disabled"] });

    // Same driver for every truck (the usual case), then change any row if needed.
    var allSel = el("select", { className: "input", "data-field": "driver-all", "aria-label": "Driver for every truck" }, [el("option", { value: "", text: "Same driver for every truck…" })].concat(drivers.map(function (x) { return el("option", { value: x.id, text: x.name }); })));
    allSel.addEventListener("change", function () {
      if (!allSel.value) return;
      rows.forEach(function (r) { r.drv = allSel.value; });
      draw();
    });

    var body = el("tbody");
    function draw() {
      ui.clear(body);
      rows.forEach(function (r, i) {
        var sel = el("select", { className: "input", "data-row-driver": r.t.assetNo, "aria-label": "Driver for " + r.t.assetNo }, driverOptions(r.drv));
        sel.addEventListener("change", function () { r.drv = sel.value; drawDriver(); check(); });
        var file = el("input", { type: "file", accept: "image/png,image/jpeg", className: "visually-hidden" });
        file.addEventListener("change", function () {
          var f = file.files[0];
          if (!f) return;
          toJpeg(f, 1600).then(function (pic) { r.ist = pic; draw(); }).catch(fail);
        });
        var istCell = el("td", {}, [
          r.ist ? el("img", { className: "wasl-thumb", src: r.ist.url, alt: "Istimara of " + r.t.assetNo }) : null,
          file,
          el("button", { type: "button", className: "btn btn--small " + (r.ist ? "btn--secondary" : "btn--primary"), "data-row-ist": r.t.assetNo, text: r.ist ? "Change" : "Upload Istimara", onclick: function () { file.value = ""; file.click(); } }),
        ]);
        var drvNote = el("span", { className: "cell-sub" });
        function drawDriver() {
          var dv = byId[r.drv];
          drvNote.textContent = !dv ? "" : !dv.dob ? "Birth date missing" : !dv.iqama ? "Iqama picture missing" : "ID " + dv.idNumber + " · Iqama attached";
          drvNote.className = "cell-sub" + (dv && (!dv.dob || !dv.iqama) ? " text-warning" : "");
        }
        drawDriver();
        var rm = rows.length > 1 ? el("button", { type: "button", className: "btn btn--secondary btn--small", title: "Leave " + r.t.assetNo + " out", "aria-label": "Leave " + r.t.assetNo + " out", text: "✕", onclick: function () {
          rows.splice(i, 1);
          delete state.sel[r.t.id];
          var box = document.querySelector('[data-tick="' + r.t.assetNo + '"]');
          if (box) box.checked = false;
          updateSelBar();
          syncHead();
          d.dialog.querySelector(".dialog__title").textContent = "Create " + rows.length + " WASL forms · one file";
          submit.textContent = "⤓ Export " + rows.length + " WASL forms";
          draw();
        } }) : null;
        var dash = function (v) { return v ? el("span", { className: "mono", text: v }) : el("span", { className: "muted", text: "—" }); };
        body.appendChild(el("tr", { "data-batch-row": r.t.assetNo }, [
          el("td", {}, [el("strong", { className: "mono", text: r.t.assetNo }), el("span", { className: "cell-sub", text: (r.t.model || "") + (r.t.modelYear ? " · " + r.t.modelYear : "") })]),
          el("td", {}, [dash(r.t.plate)]), el("td", {}, [dash(r.t.gpsImei)]), el("td", {}, [dash(r.t.serialReg)]),
          el("td", {}, [sel, drvNote]), istCell, el("td", { className: "table__actions" }, [rm]),
        ]));
      });
      check();
    }

    d.body.appendChild(el("p", { className: "muted", text: "Each truck becomes a tab of the file, filled into the vendor's template exactly as a single WASL form. Vehicle details come from BQ FLEET; the driver's details and Iqama picture from WASL drivers." }));
    d.body.appendChild(el("div", { className: "toolbar wasl-batch__all" }, [ui.field("Driver", allSel)]));
    d.body.appendChild(el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact wasl-batch" }, [
      el("thead", {}, [el("tr", {}, ["Door No.", "Plate", "GPS IMEI", "Serial Reg. No.", "Driver", "Istimara", ""].map(function (h) { return el("th", { text: h }); }))]),
      body,
    ])]));
    d.body.appendChild(msg);
    draw();
  }

  // ---- status of an exported form
  async function openStatus(id) {
    var w;
    try {
      w = await global.ItsApi.get("/api/admin/wasl/forms/" + id);
    } catch (err) {
      return fail(err);
    }
    var sel = el("select", { className: "input", "data-field": "status" }, STATUSES.map(function (s) { return el("option", { value: s, text: s, selected: s === w.status }); }));
    var rem = el("textarea", { className: "input", rows: "2", maxlength: "500", placeholder: "e.g. Sent to IOT support by email", "data-field": "remarks" });
    var d = ui.openDialog({
      title: "WASL form · " + w.reference,
      icon: "file-check",
      submitLabel: "Update status",
      cancelLabel: "Close",
      onSubmit: async function () {
        var v = sel.value;
        var remarksOnly = v === w.status;
        await global.ItsApi.post("/api/admin/wasl/forms/" + id + "/status", { status: v, remarks: rem.value.trim() });
        ui.toast(remarksOnly ? w.reference + " · remarks updated (still " + v + ")" : w.reference + " → " + v + (v === "OC Printed" ? " — process completed" : ""));
        render();
      },
    });
    var submit = d.dialog.querySelector("button[type=submit]");
    // Same status: the remarks alone can be updated; a new status may have remarks or not.
    var blocked = function () { return sel.value === w.status && !rem.value.trim(); };
    var remLabel = el("span", { className: "field__label" });
    var upd = function () {
      var same = sel.value === w.status;
      submit.textContent = same ? "Save remarks" : "Update status";
      remLabel.textContent = same ? "Remarks" : "Remarks (optional)";
      submit.disabled = blocked();
    };
    sel.addEventListener("change", upd);
    rem.addEventListener("input", upd);
    new MutationObserver(function () { if (blocked() && !submit.disabled) submit.disabled = true; }).observe(submit, { attributes: true, attributeFilter: ["disabled"] });
    d.body.appendChild(el("p", { className: "muted", text: "Truck " + w.assetNo + " · driver " + w.driver }));
    d.body.appendChild(ui.field("Status", sel, "Keep the current status to update only the remarks."));
    var remField = ui.field("Remarks", rem);
    remField.replaceChild(remLabel, remField.querySelector(".field__label"));
    d.body.appendChild(remField);
    d.body.appendChild(el("div", { className: "dialog__section", text: "Status history" }));
    d.body.appendChild(el("div", { className: "wasl-hist" }, w.history.slice().reverse().map(function (h) {
      return el("div", { "data-hist": h.remarksOnly ? "remarks" : "status" }, [statusBadge(h.status), h.remarksOnly ? el("span", { className: "muted", text: " remarks updated" }) : null, " · " + ui.formatDateTime(h.at) + " · ", el("strong", { text: h.by || "—" }), h.remarks ? el("div", { className: "muted", text: "“" + h.remarks + "”" }) : null]);
    })));
    upd();
  }

  // ---- WASL drivers: add / edit / remove / import
  async function openDriver(id) {
    var cur = null;
    if (id) {
      try {
        cur = await global.ItsApi.get("/api/admin/wasl/drivers/" + id);
      } catch (err) {
        return fail(err);
      }
    }
    var today = new Date();
    var max = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    var name = el("input", { className: "input", placeholder: "As written on the Iqama", autocomplete: "off", value: cur ? cur.name : "", "data-field": "name" });
    var idNo = el("input", { className: "input", maxlength: "10", inputmode: "numeric", placeholder: "10 digits", autocomplete: "off", value: cur ? cur.idNumber : "", "data-field": "idNumber" });
    var dob = el("input", { className: "input", type: "date", max: max, value: cur ? cur.dobIso || "" : "", "data-field": "dob" });
    var mob = el("input", { className: "input", inputmode: "numeric", placeholder: "05XXXXXXXX", autocomplete: "off", value: cur ? cur.mobile || "" : "", "data-field": "mobile" });
    var pic = null;
    var box = el("div", { className: "pic-box" }, [cur && cur.iqama ? el("img", { src: "/api/admin/wasl/drivers/" + cur.id + "/iqama", alt: "Iqama picture" }) : "No picture"]);
    var file = el("input", { type: "file", accept: "image/png,image/jpeg", className: "visually-hidden" });
    file.addEventListener("change", function () {
      var f = file.files[0];
      if (!f) return;
      toJpeg(f, 1400).then(function (p) { pic = p; ui.clear(box).appendChild(el("img", { src: p.url, alt: "Iqama picture" })); }).catch(function (e) { d.error.hidden = false; d.error.querySelector("span").textContent = e.message; });
    });
    var d = ui.openDialog({
      title: cur ? "Edit WASL driver" : "Add WASL driver",
      icon: "user",
      submitLabel: "Save driver",
      onSubmit: async function () {
        var n = name.value.trim().replace(/\s+/g, " ");
        var i = idNo.value.trim();
        var m = mob.value.trim().replace(/\s/g, "");
        if (n.length < 3) throw new Error("Enter the driver name.");
        if (!/^[12]\d{9}$/.test(i)) throw new Error("Driver ID number must be 10 digits starting with 1 or 2.");
        if (!dob.value) throw new Error("Enter the date of birth.");
        if (dob.value >= max) throw new Error("Date of birth must be in the past.");
        if (m && !/^0?5\d{8}$/.test(m)) throw new Error("Mobile must look like 05XXXXXXXX.");
        if (!cur && !pic) throw new Error("Add the Iqama picture.");
        var fd = new FormData();
        fd.append("name", n);
        fd.append("idNumber", i);
        fd.append("dob", dob.value);
        fd.append("mobile", m);
        if (pic) fd.append("iqama", pic.blob, "iqama.jpg");
        await global.ItsApi.upload("/api/admin/wasl/drivers" + (cur ? "/" + cur.id : ""), fd);
        ui.toast("WASL driver " + n + " saved");
        render();
      },
    });
    d.body.appendChild(ui.field("Driver name", name));
    d.body.appendChild(el("div", { className: "form-row" }, [ui.field("Driver ID number", idNo), ui.field("Date of birth", dob)]));
    d.body.appendChild(ui.field("Mobile number", mob));
    d.body.appendChild(el("div", { className: "field" }, [el("span", { className: "field__label", text: "Iqama picture" }), el("div", { className: "pic-row" }, [box, file, el("button", { type: "button", className: "btn btn--secondary btn--small", text: "Choose picture…", onclick: function () { file.value = ""; file.click(); } })])]));
    d.body.appendChild(el("p", { className: "field__hint", text: "The ID number, date of birth and Iqama picture are personal data: they are kept privately and used only to fill WASL forms." }));
    setTimeout(function () { name.focus(); }, 50);
  }

  // ---- delete a WASL form (System Administrator only; the server checks it too)
  function isSysAdmin() {
    var p = global.ItsSession && global.ItsSession.principal;
    return Boolean(p && (p.roles || []).indexOf("system_administrator") !== -1);
  }
  function deleteForm(w) {
    var d = ui.openDialog({
      title: "Delete WASL form " + w.reference + "?",
      icon: "trash-2",
      submitLabel: "Delete form",
      onSubmit: async function () {
        await global.ItsApi.del("/api/admin/wasl/forms/" + w.id);
        ui.toast("WASL form " + w.reference + " deleted");
        render();
      },
    });
    d.body.appendChild(el("p", { text: "Use this only for a form made by mistake or for testing. The form (" + w.assetNo + ", " + w.driver + "), its status history and the exported Excel file are deleted and cannot be brought back. The audit log keeps a record of the deletion." }));
    d.body.appendChild(el("p", { className: "field__hint", text: "If the truck still needs a WASL form, it shows again under New GPS installations. The number " + w.reference + " is not used again." }));
  }

  function removeDriver(dv) {
    var d = ui.openDialog({
      title: "Remove " + dv.name + "?",
      icon: "trash-2",
      submitLabel: "Remove",
      onSubmit: async function () {
        await global.ItsApi.del("/api/admin/wasl/drivers/" + dv.id);
        ui.toast("WASL driver removed");
        render();
      },
    });
    d.body.appendChild(el("p", { text: "The driver and the Iqama picture are removed from the WASL drivers list. Forms already exported are not changed." }));
  }

  function openImport() {
    var xl = el("input", { type: "file", accept: ".xlsx", className: "visually-hidden" });
    var pics = el("input", { type: "file", accept: "image/png,image/jpeg", multiple: true, className: "visually-hidden" });
    var xlName = el("span", { className: "muted small", text: "No file chosen" });
    var picName = el("span", { className: "muted small", text: "No pictures chosen" });
    var res = el("div");
    var d = ui.openDialog({
      title: "Import WASL drivers",
      icon: "upload",
      submitLabel: "Import",
      cancelLabel: "Close",
      onSubmit: async function () {
        var f = xl.files[0];
        if (!f) throw new Error("Choose the Excel file.");
        var byId = {};
        Array.prototype.forEach.call(pics.files, function (p) { var m = /(\d{10})/.exec(p.name); if (m) byId[m[1]] = p; });
        var out = await global.ItsApi.uploadFile("/api/admin/wasl/drivers/import", f);
        var rows = [];
        for (var k = 0; k < out.results.length; k++) {
          var r = out.results[k];
          if (r.tone === "bad") { rows.push([r.row, r.name, r.result, "danger"]); continue; }
          var attached = false;
          if (byId[r.idNumber]) {
            try {
              var jp = await toJpeg(byId[r.idNumber], 1400);
              var fd = new FormData();
              fd.append("iqama", jp.blob, "iqama.jpg");
              await global.ItsApi.upload("/api/admin/wasl/drivers/" + r.driverId + "/iqama", fd);
              attached = true;
            } catch (e) { /* reported below as no picture */ }
          }
          rows.push([r.row, r.name, (r.added ? "Added" : "Updated") + (attached ? " · Iqama picture attached" : r.hasIqama ? "" : " · no Iqama picture found (name it " + r.idNumber + ".jpg)"), attached || r.hasIqama ? "success" : "warning"]);
        }
        ui.clear(res).appendChild(el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact" }, [
          el("thead", {}, [el("tr", {}, ["Row", "Driver", "Result"].map(function (h) { return el("th", { text: h }); }))]),
          el("tbody", {}, rows.map(function (x) { return el("tr", {}, [el("td", { className: "mono", text: String(x[0]) }), el("td", { text: x[1] }), el("td", {}, [badge(x[2], x[3])])]); })),
        ])]));
        ui.toast(rows.filter(function (x) { return x[3] !== "danger"; }).length + " WASL driver(s) imported");
        render();
        return true;
      },
    });
    d.dialog.classList.add("dialog--wide");
    d.body.appendChild(el("div", { className: "inline-alert inline-alert--info stack-note" }, [ui.icon("info"), el("p", {}, [
      "1. Fill ", el("a", { href: "/admin/templates/wasl-drivers-import-template.xlsx", download: "WASL DRIVERS TEMPLATE.xlsx", text: "WASL DRIVERS TEMPLATE.xlsx" }),
      " (Driver Name · Driver ID Number · Date of Birth DD/MM/YYYY · Mobile Number).", el("br"),
      "2. Name each Iqama picture with the driver's ID number, e.g. 2XXXXXXXXX.jpg.",
    ])]));
    xl.addEventListener("change", function () { xlName.textContent = xl.files[0] ? xl.files[0].name : "No file chosen"; ui.clear(res); });
    pics.addEventListener("change", function () { var n = pics.files.length; picName.textContent = n ? n + " picture" + (n > 1 ? "s" : "") + " chosen" : "No pictures chosen"; });
    d.body.appendChild(el("div", { className: "pic-row stack-note" }, [xl, el("button", { type: "button", className: "btn btn--secondary", text: "Choose Excel…", onclick: function () { xl.value = ""; xl.click(); } }), xlName]));
    d.body.appendChild(el("div", { className: "pic-row" }, [pics, el("button", { type: "button", className: "btn btn--secondary", text: "Choose Iqama pictures…", onclick: function () { pics.value = ""; pics.click(); } }), picName]));
    d.body.appendChild(res);
  }

  // A click outside the open status menu, or Escape, closes it.
  document.addEventListener("click", function () { if (openFilter && state.tab === "exp") { openFilter = ""; drawExp(); } });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && openFilter && state.tab === "exp") {
      var k = openFilter;
      openFilter = "";
      drawExp();
      var b = document.querySelector('[data-hf="' + k + '"]');
      if (b) b.focus();
    }
  });
  global.addEventListener("its:ready", function () {
    var tab = new URLSearchParams(global.location.search).get("tab");
    if (["new", "exp", "all", "log", "drv", "tpl"].indexOf(tab) !== -1) state.tab = tab;
    document.querySelectorAll("[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () { state.tab = b.getAttribute("data-tab"); render(); });
    });
    render();
  });
})(window, document);
