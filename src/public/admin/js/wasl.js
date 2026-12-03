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
  var state = { tab: "new", q: "" };
  var seq = 0;

  function badge(text, tone) { return el("span", { className: "badge badge--" + (tone || "neutral"), text: text }); }
  function ocBadge(o) { return badge(o.text, o.tone); }
  function statusBadge(s) { return badge(s, STATUS_TONE[s]); }
  function panel() { return ui.clear(document.querySelector("[data-panel-body]")); }
  function card(children) { return el("section", { className: "card" }, children); }
  function toolbar(children) { return el("div", { className: "toolbar" }, children); }
  function note(text) { return el("span", { className: "toolbar__note", text: text }); }
  function table(head, rows, emptyText) {
    return el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact" }, [
      el("thead", {}, [el("tr", {}, head.map(function (h) { return el("th", { text: h }); }))]),
      el("tbody", {}, rows.length ? rows : [ui.emptyState("circle-check", emptyText, head.length)]),
    ])]);
  }
  function createBtn(t) {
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
    document.querySelector("[data-count-log]").textContent = o.counts.openForms ? String(o.counts.openForms) : "";
  }

  async function renderNew() {
    var list = await global.ItsApi.get("/api/admin/wasl/new-installations");
    panel().appendChild(card([
      toolbar([note("Approved GPS installations and replacements on 007- trucks. A truck leaves this list once its WASL form is exported; it is then tracked in the WASL forms log.")]),
      table(["Door No.", "Model", "Operation", "Approved", "Operation card", ""], list.map(function (t) {
        return el("tr", { "data-truck": t.assetNo }, [
          doorCell(t), modelCell(t),
          el("td", {}, [badge("GPS", "neutral"), " " + t.approval.operation, el("span", { className: "cell-sub", text: "by " + t.approval.technician })]),
          el("td", { className: "nowrap", text: ui.formatDateTime(t.approval.at) }),
          el("td", {}, [ocBadge(t.operationCard)]),
          el("td", { className: "table__actions" }, [createBtn(t)]),
        ]);
      }), "No new GPS installations waiting for a WASL form."),
    ]));
  }

  async function renderExp() {
    var list = await global.ItsApi.get("/api/admin/wasl/expiring");
    panel().appendChild(card([
      toolbar([note("Operation cards expiring within 30 days, and already expired ones. Trucks 20 years or older (by M.Year) do not need an operation card and are not listed.")]),
      table(["Door No.", "Model · M.Year", "Operation card", "Registration", "MVPI", ""], list.map(function (t) {
        return el("tr", { "data-truck": t.assetNo }, [
          doorCell(t), el("td", { text: (t.model || "—") + " · " + (t.modelYear || "—") }),
          el("td", {}, [ocBadge(t.operationCard), el("span", { className: "cell-sub", text: t.operationCard.date ? ui.formatDate(t.operationCard.date) : "" })]),
          el("td", {}, [ocBadge(t.registration)]), el("td", {}, [ocBadge(t.mvpi)]),
          el("td", { className: "table__actions" }, [createBtn(t)]),
        ]);
      }), "No operation cards expire within 30 days."),
    ]));
  }

  async function renderAll() {
    var mine = ++seq;
    var d = await global.ItsApi.get("/api/admin/wasl/trucks" + (state.q ? "?q=" + encodeURIComponent(state.q) : ""));
    if (mine !== seq) return;
    var box = panel();
    var search = el("input", { className: "input", type: "search", placeholder: "Search door number, model or plate…", value: state.q, "data-search": "" });
    search.addEventListener("input", ui.debounce(function () { state.q = search.value.trim(); renderAll().then(function () { var s = document.querySelector("[data-search]"); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }).catch(fail); }, 300));
    box.appendChild(card([
      toolbar([el("div", { className: "input-wrap toolbar__search toolbar__search--wide" }, [ui.icon("search"), search]), el("span", { className: "muted toolbar__count", text: d.items.length + " of " + d.total + " trucks with GPS" })]),
      table(["Door No.", "Model", "Plate", "M.Year", "Operation card", "Last WASL form", ""], d.items.map(function (t) {
        return el("tr", { "data-truck": t.assetNo }, [
          doorCell(t), el("td", { text: t.model || "—" }), el("td", { className: "mono", text: t.plate || "—" }), el("td", { text: t.modelYear || "—" }),
          el("td", {}, [ocBadge(t.operationCard)]),
          el("td", {}, t.lastForm ? [statusBadge(t.lastForm.status), " ", el("span", { className: "mono muted", text: t.lastForm.reference })] : [el("span", { className: "muted", text: "—" })]),
          el("td", { className: "table__actions" }, [createBtn(t)]),
        ]);
      }), "No 007- truck with a GPS matches."),
    ]));
  }

  async function renderLog() {
    var list = await global.ItsApi.get("/api/admin/wasl/forms");
    panel().appendChild(card([
      toolbar([note("Every exported WASL form stays here. Update the status as it moves on; OC Printed completes the process.")]),
      table(["Form", "Truck", "Driver", "Exported", "Status", "Latest remark", ""], list.map(function (w) {
        var dl = el("button", { type: "button", className: "btn btn--secondary btn--small", title: "Download " + w.fileName, "data-wdl": w.reference, text: "⤓" });
        dl.addEventListener("click", function () { download("/api/admin/wasl/forms/" + w.id + "/file", w.fileName).then(function () { ui.toast("Downloaded " + w.fileName); }).catch(fail); });
        var st = el("button", { type: "button", className: "btn btn--secondary btn--small", "data-wst": w.reference, text: "Update status", onclick: function () { openStatus(w.id); } });
        return el("tr", { "data-form": w.reference }, [
          el("td", { className: "mono", text: w.reference }),
          el("td", { className: "mono" }, [el("strong", { text: w.assetNo })]),
          el("td", { text: w.driver }),
          el("td", {}, [el("span", { className: "nowrap", text: ui.formatDateTime(w.exportedAt) }), el("span", { className: "cell-sub", text: "by " + (w.exportedBy || "—") })]),
          el("td", {}, [statusBadge(w.status), w.status === "OC Printed" ? el("span", { className: "cell-sub", text: "completed" }) : null]),
          el("td", { className: "cell-wrap", text: w.lastRemark || "—" }),
          el("td", { className: "table__actions" }, [el("div", { className: "cb-actions" }, [dl, st])]),
        ]);
      }), "No WASL form has been exported yet."),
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
        await global.ItsApi.post("/api/admin/wasl/forms/" + id + "/status", { status: v, remarks: rem.value.trim() });
        ui.toast(w.reference + " → " + v + (v === "OC Printed" ? " — process completed" : ""));
        render();
      },
    });
    var submit = d.dialog.querySelector("button[type=submit]");
    var upd = function () { submit.disabled = sel.value === w.status; };
    sel.addEventListener("change", upd);
    new MutationObserver(function () { if (sel.value === w.status && !submit.disabled) submit.disabled = true; }).observe(submit, { attributes: true, attributeFilter: ["disabled"] });
    d.body.appendChild(el("p", { className: "muted", text: "Truck " + w.assetNo + " · driver " + w.driver }));
    d.body.appendChild(ui.field("New status", sel));
    d.body.appendChild(ui.field("Remarks (optional)", rem));
    d.body.appendChild(el("div", { className: "dialog__section", text: "Status history" }));
    d.body.appendChild(el("div", { className: "wasl-hist" }, w.history.slice().reverse().map(function (h) {
      return el("div", {}, [statusBadge(h.status), " · " + ui.formatDateTime(h.at) + " · ", el("strong", { text: h.by || "—" }), h.remarks ? el("div", { className: "muted", text: "“" + h.remarks + "”" }) : null]);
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

  global.addEventListener("its:ready", function () {
    var tab = new URLSearchParams(global.location.search).get("tab");
    if (["new", "exp", "all", "log", "drv", "tpl"].indexOf(tab) !== -1) state.tab = tab;
    document.querySelectorAll("[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () { state.tab = b.getAttribute("data-tab"); render(); });
    });
    render();
  });
})(window, document);
