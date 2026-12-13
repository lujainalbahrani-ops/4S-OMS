/* Devices: GPS, Dashcam, AI camera and PWAS (mockup "Devices"; decisions 2 Dec 2026).
   Requires devices.view (list, export); importing, Add device, Update status, location and
   Mark as removed require devices.manage.
   - Devices: imported devices start as Available stock; the installation sheet links
     installed devices to their assets later. A Dashcam whose serial clashed with another
     IMEI is flagged "Serial to review" until the right serial is entered.
   - PWAS: one per asset (asset number + model); "Currently installed" and "Removed" tabs;
     removals are made here or, later, from the technician app, and are kept as history. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var TYPES = ["gps", "dashcam", "ai_camera", "pwas"];
  var initial = (global.location.hash || "").slice(1);
  var state = { type: TYPES.indexOf(initial) !== -1 ? initial : "gps", filter: "", status: "installed", q: "", model: "", page: 1, pageSize: 50 };
  var seq = 0;
  var lastCounts = null;

  var LABEL = { gps: "GPS", dashcam: "Dashcam", ai_camera: "AI camera", pwas: "PWAS" };
  var INV = {
    available: ["Available stock", "success"],
    reserved: ["Reserved", "warning"],
    installed: ["Installed", "brand"],
    maintenance: ["Maintenance", "warning"],
    defective: ["Defective", "danger"],
    retired: ["Retired", "neutral"],
  };
  var CFG = { configured: "Configured", requires_configuration: "Requires configuration" };
  var TEMPLATE = {
    gps: ["/admin/templates/gps-import-template.xlsx", "GPS IMPORT TEMPLATE.xlsx", "GPS template"],
    dashcam: ["/admin/templates/dashcam-import-template.xlsx", "DASHCAM IMPORT TEMPLATE.xlsx", "Dashcam template"],
    ai_camera: ["/admin/templates/ai-camera-import-template.xlsx", "AI CAM IMPORT TEMPLATE.xlsx", "AI camera template"],
    pwas: ["/admin/templates/pwas-import-template.xlsx", "PWAS IMPORT TEMPLATE.xlsx", "PWAS template"],
  };
  var FILTERS = [
    { value: "", label: "All", count: "total" },
    { value: "installed", label: "Installed", count: "installed" },
    { value: "stock", label: "In stock", count: "stock" },
    { value: "reserved", label: "Reserved", count: "reserved" },
    { value: "other", label: "Maintenance / Defective / Retired", count: "other" },
    { value: "cfg", label: "Requires configuration", count: "cfg", not: ["ai_camera"] },
    { value: "review", label: "Serial to review", count: "review", only: ["dashcam"] },
  ];
  var FILTER_LABEL = {};
  FILTERS.forEach(function (f) { FILTER_LABEL[f.value] = f.label; });
  var isPwas = function () { return state.type === "pwas"; };
  var canManage = function () { return global.ItsSession.can("devices.manage"); };
  var today = function () {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  };

  /** IMEI check digit (Luhn), the same rule the server applies. */
  function imeiCheckOk(imei) {
    var sum = 0;
    imei.split("").reverse().forEach(function (c, i) {
      var d = Number(c);
      if (i % 2) { d *= 2; if (d > 9) d -= 9; }
      sum += d;
    });
    return sum % 10 === 0;
  }
  function imeiProblem(v) {
    var d = String(v || "").replace(/[\s-]/g, "");
    if (!d) return "";
    if (!/^\d+$/.test(d)) return "IMEI may only contain digits.";
    if (d.length !== 15) return "IMEI must be 15 digits (" + d.length + " entered).";
    if (!imeiCheckOk(d)) return "The IMEI check digit is wrong — check the number on the device.";
    return "";
  }

  // ------------------------------------------------------------- page frame
  function applyFrame() {
    document.querySelectorAll("[data-type]").forEach(function (b) { b.setAttribute("aria-selected", String(b.getAttribute("data-type") === state.type)); });
    document.querySelector("[data-pwas-tools]").hidden = !isPwas();
    document.querySelector("[data-model]").hidden = !isPwas();
    document.querySelector("[data-device-filters]").hidden = isPwas();
    document.querySelector("[data-export-menu]").hidden = isPwas();
    document.querySelector("[data-search]").placeholder = isPwas() ? "Asset No., model or department" : state.type === "ai_camera" ? "AI camera number or location" : state.type === "dashcam" ? "IMEI, serial or location" : "IMEI or location";
    var manage = canManage();
    var t = TEMPLATE[state.type];
    var tpl = document.querySelector("[data-template]");
    tpl.hidden = !manage;
    tpl.setAttribute("href", t[0]);
    tpl.setAttribute("download", t[1]);
    document.querySelector("[data-template-label]").textContent = t[2];
    document.querySelector("[data-import]").hidden = !manage;
    document.querySelector("[data-import] span").textContent = "Import " + LABEL[state.type] + " Excel";
    document.querySelector("[data-add]").hidden = !manage || isPwas();
  }

  function renderFilters(counts) {
    var box = ui.clear(document.querySelector("[data-device-filters]"));
    FILTERS.forEach(function (f) {
      if (f.only && f.only.indexOf(state.type) === -1) return;
      if (f.not && f.not.indexOf(state.type) !== -1) return;
      var n = counts ? counts[f.count] : null;
      var b = el("button", { type: "button", className: "segmented__btn", "aria-pressed": String(state.filter === f.value), "data-filter": f.value }, [
        f.label, el("span", { className: "segmented__count", text: n === null || n === undefined ? "" : n.toLocaleString() }),
      ]);
      b.addEventListener("click", function () {
        state.filter = f.value;
        state.page = 1;
        reload();
      });
      box.appendChild(b);
    });
  }

  function renderHead(cols) {
    var head = ui.clear(document.querySelector("[data-head]"));
    head.appendChild(el("tr", {}, cols.map(function (h) { return el("th", {}, [h ? h : el("span", { className: "visually-hidden", text: "Actions" })]); })));
  }

  function setTypeCounts(counts) {
    lastCounts = counts;
    TYPES.forEach(function (t) {
      var n = counts[t] && counts[t].total;
      document.querySelector("[data-count-type='" + t + "']").textContent = n ? n.toLocaleString() : "";
    });
  }

  // ---------------------------------------------------------------- devices
  function deviceCols() {
    if (state.type === "ai_camera") return ["A.I Camera No.", "Asset No.", "Inventory status", "Location", "Since", ""];
    if (state.type === "dashcam") return ["IMEI", "Serial number", "Asset No.", "Configuration", "Inventory status", "Location", "Since", ""];
    return ["IMEI", "Asset No.", "Configuration", "Inventory status", "Location", "Since", ""];
  }

  // ---- Change location (transport to Yanbu, MGS or another project): devices that are not installed.
  var selected = {};
  function updateMoveButton() {
    var n = Object.keys(selected).length;
    var btn = document.querySelector("[data-move]");
    btn.hidden = !n || isPwas();
    document.querySelector("[data-move-label]").textContent = "Change location (" + n + ")";
  }
  function openMove(devices) {
    var list = el("datalist", { id: "device-locations" });
    var input = el("input", { className: "input", maxlength: "120", list: "device-locations", placeholder: "e.g. Yanbu Project warehouse", autocomplete: "off", "data-field": "moveLocation" });
    var note = el("input", { className: "input", maxlength: "300", placeholder: "Optional, e.g. Sent with the Yanbu shipment of 3 Dec", "data-field": "moveNote" });
    global.ItsApi.get("/api/admin/devices/locations").then(function (locs) {
      locs.forEach(function (l) { list.appendChild(el("option", { value: l })); });
    }).catch(function () { /* suggestions only */ });
    var names = devices.map(function (d) { return d.imei || d.serialNumber; });
    var d = ui.openDialog({
      title: devices.length === 1 ? "Change location" : "Change location of " + devices.length + " devices",
      icon: "map-pin",
      submitLabel: "Move",
      onSubmit: async function () {
        if (input.value.trim().length < 2) throw new Error("Give the new location.");
        var res = await global.ItsApi.post("/api/admin/devices/location", { ids: devices.map(function (x) { return x.id; }), location: input.value.trim(), note: note.value.trim() });
        ui.toast(res.moved + " device" + (res.moved === 1 ? "" : "s") + " moved to " + res.location + (res.skipped.length ? " · " + res.skipped.length + " skipped (" + res.skipped.map(function (x) { return x.label + ": " + x.reason; }).join("; ") + ")" : "") + " — recorded in the audit log");
        selected = {};
        updateMoveButton();
        reload();
      },
    });
    d.body.appendChild(el("p", { className: "dialog__sub", text: names.slice(0, 6).join(", ") + (names.length > 6 ? " and " + (names.length - 6) + " more" : "") }));
    d.body.appendChild(labelled("New location", true, el("div", {}, [input, list]), el("span", { className: "field__hint", text: "Only the location changes; the inventory status stays as it is. Installed devices cannot be moved (their location is the asset)." })));
    d.body.appendChild(el("div", { className: "field-spaced" }, [labelled("Note", false, note)]));
    setTimeout(function () { input.focus(); }, 50);
  }

  function renderDevices(data) {
    setTypeCounts(data.counts);
    var counts = data.counts[state.type];
    renderFilters(counts);
    renderHead(deviceCols());
    var movable = canManage() ? data.items.filter(function (x) { return x.inventoryStatus !== "installed"; }) : [];
    if (canManage()) {
      var all = el("input", { type: "checkbox", "aria-label": "Select all devices on this page that are not installed", "data-select-all": "", disabled: !movable.length });
      all.checked = movable.length > 0 && movable.every(function (x) { return selected[x.id]; });
      all.addEventListener("change", function () {
        movable.forEach(function (x) { if (all.checked) selected[x.id] = x; else delete selected[x.id]; });
        document.querySelectorAll("[data-select]").forEach(function (cb) { if (!cb.disabled) cb.checked = all.checked; });
        updateMoveButton();
      });
      var tr = document.querySelector("[data-head] tr");
      tr.insertBefore(el("th", { className: "table__check" }, [all]), tr.firstChild);
    }
    updateMoveButton();
    updateExportLinks(data.total, counts.total);
    document.querySelector("[data-count]").textContent = data.total.toLocaleString() + " device" + (data.total === 1 ? "" : "s");
    var body = ui.clear(document.querySelector("[data-body]"));
    if (!data.items.length) {
      body.appendChild(ui.emptyState("cpu", counts.total ? "No " + LABEL[state.type] + " device matches." : "No " + LABEL[state.type] + " devices yet." + (canManage() ? " Import the " + LABEL[state.type] + " Excel file or add a device." : ""), deviceCols().length + (canManage() ? 1 : 0)));
      return;
    }
    data.items.forEach(function (d) {
      var inv = INV[d.inventoryStatus] || [d.inventoryStatus, "neutral"];
      var action = null;
      var moveBtn = null;
      if (canManage()) {
        action = el("button", { type: "button", className: "btn btn--secondary btn--small", "data-update-device": d.imei || d.serialNumber }, [ui.icon("pencil", "icon--sm"), "Update status"]);
        action.addEventListener("click", function () { openDeviceStatus(d); });
        if (d.inventoryStatus !== "installed") {
          moveBtn = el("button", { type: "button", className: "btn btn--ghost btn--small", "data-move-device": d.imei || d.serialNumber, title: "Change location only" }, [ui.icon("map-pin", "icon--sm"), "Location"]);
          moveBtn.addEventListener("click", function () { openMove([d]); });
        }
      }
      var cfg = el("td", {}, [d.configurationStatus === "configured"
        ? el("span", { className: "dot-badge dot-badge--ok", text: "Configured" })
        : el("span", { className: "dot-badge dot-badge--soon", text: "Requires configuration" })]);
      var serial = el("td", { className: "mono nowrap" }, [d.serialNumber ? d.serialNumber : d.serialNeedsReview ? ui.badge("Serial to review", "warning") : el("span", { className: "muted", text: "–" })]);
      var cells = [];
      if (state.type === "ai_camera") cells.push(el("td", { className: "mono nowrap", text: d.serialNumber }));
      else cells.push(el("td", { className: "mono nowrap", text: d.imei }));
      if (state.type === "dashcam") cells.push(serial);
      cells.push(el("td", { className: "mono", text: d.assetNo || "–" }));
      if (state.type !== "ai_camera") cells.push(cfg);
      cells.push(el("td", {}, [ui.badge(inv[0], inv[1])]));
      // Installed: the asset's Department / Project (changed on the asset only).
      cells.push(el("td", { className: "muted", text: d.location || "–", title: d.locationFromAsset ? "Department / Project of " + (d.assetNo || "the asset") + ". Change it on the asset." : null }));
      cells.push(el("td", { className: "nowrap", text: ui.formatDate(String(d.since).slice(0, 10)) }));
      cells.push(el("td", { className: "table__actions" }, [moveBtn, action]));
      if (canManage()) {
        var cb = el("input", { type: "checkbox", "data-select": d.imei || d.serialNumber, "aria-label": "Select " + (d.imei || d.serialNumber), disabled: d.inventoryStatus === "installed", title: d.inventoryStatus === "installed" ? "Installed: its location is the asset" : null });
        cb.checked = !!selected[d.id];
        cb.addEventListener("change", function () { if (cb.checked) selected[d.id] = d; else delete selected[d.id]; updateMoveButton(); });
        cells.unshift(el("td", { className: "table__check" }, [cb]));
      }
      body.appendChild(el("tr", { "data-device-row": d.imei || d.serialNumber }, cells));
    });
  }

  function updateExportLinks(viewTotal, allTotal) {
    var p = new URLSearchParams({ type: state.type });
    if (state.filter) p.set("filter", state.filter);
    if (state.q) p.set("q", state.q);
    document.querySelector("[data-export-view]").setAttribute("href", "/api/admin/devices/export?" + p.toString());
    document.querySelector("[data-export-all]").setAttribute("href", "/api/admin/devices/export?type=" + state.type);
    var desc = [LABEL[state.type]];
    if (state.filter) desc.push(FILTER_LABEL[state.filter]);
    if (state.q) desc.push("matching “" + state.q + "”");
    document.querySelector("[data-export-view-hint]").textContent = desc.join(" · ") + " — " + viewTotal.toLocaleString() + " device" + (viewTotal === 1 ? "" : "s");
    document.querySelector("[data-export-all-title]").textContent = "All " + LABEL[state.type] + " devices";
    document.querySelector("[data-export-all-hint]").textContent = "Every status — " + allTotal.toLocaleString() + " device" + (allTotal === 1 ? "" : "s");
  }

  // ------------------------------------------------------------------- PWAS
  var PWAS_SOURCE = { import: "PWAS import", technician: "Technician", manual: "Marked on this page" };
  var PWAS_HEAD = {
    installed: ["Asset Door No.", "PWAS model", "Asset model", "Department / Project", "Installed", ""],
    removed: ["Asset Door No.", "PWAS model", "Department / Project", "Installed", "Removed", "Reason", "Removed by"],
  };

  function assetCell(p) {
    var children = [];
    if (p.assetId) children.push(el("a", { className: "link mono", href: "/admin/asset.html?id=" + encodeURIComponent(p.assetId), text: p.assetNo }));
    else children.push(el("span", { className: "mono", text: p.assetNo }));
    if (!p.inFleet) children.push(el("span", { className: "cell-sub" }, [ui.badge("Not in BQ FLEET", "warning")]));
    return el("td", { className: "nowrap" }, children);
  }

  function renderPwas(data) {
    if (lastCounts) {
      lastCounts.pwas = { total: data.counts.installed };
      setTypeCounts(lastCounts);
    } else {
      document.querySelector("[data-count-type='pwas']").textContent = data.counts.installed ? data.counts.installed.toLocaleString() : "";
    }
    document.querySelector("[data-count-installed]").textContent = data.counts.installed.toLocaleString();
    document.querySelector("[data-count-removed]").textContent = data.counts.removed.toLocaleString();
    document.querySelector("[data-count]").textContent = data.total.toLocaleString() + " PWAS";
    document.querySelectorAll("[data-status]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.getAttribute("data-status") === state.status)); });
    var sel = document.querySelector("[data-model]");
    var keep = state.model;
    while (sel.options.length > 1) sel.remove(1);
    data.models.forEach(function (m) { sel.appendChild(el("option", { value: m.model, text: m.model + " (" + m.installed + " installed)" })); });
    if (keep && !data.models.some(function (m) { return m.model === keep; })) sel.appendChild(el("option", { value: keep, text: keep }));
    sel.value = keep;

    var cols = PWAS_HEAD[state.status];
    renderHead(cols);
    var body = ui.clear(document.querySelector("[data-body]"));
    if (!data.items.length) {
      var empty = state.status === "removed" ? "No removed PWAS." : data.counts.installed + data.counts.removed ? "No PWAS matches." : "No PWAS yet." + (canManage() ? " Import the PWAS Excel file to start." : "");
      body.appendChild(ui.emptyState("gauge", state.q || state.model ? "No PWAS matches." : empty, cols.length));
      return;
    }
    data.items.forEach(function (p) {
      var installed = el("td", {}, [el("span", { text: ui.formatDate(String(p.installedAt).slice(0, 10)) }), el("span", { className: "cell-sub", text: PWAS_SOURCE[p.installedSource] || "" })]);
      var cells;
      if (state.status === "installed") {
        var action = null;
        if (canManage()) {
          action = el("button", { type: "button", className: "btn btn--secondary btn--small", "data-remove": p.assetNo }, [ui.icon("circle-x", "icon--sm"), "Mark as removed"]);
          action.addEventListener("click", function () { openRemove(p); });
        }
        cells = [assetCell(p), el("td", { className: "mono", text: p.model }), el("td", { className: "muted", text: p.vehicle || "–" }), el("td", { text: p.department || "–" }), installed, el("td", { className: "table__actions" }, [action])];
      } else {
        cells = [
          assetCell(p), el("td", { className: "mono", text: p.model }), el("td", { text: p.department || "–" }), installed,
          el("td", {}, [el("span", { text: ui.formatDate(p.removalDate) }), el("span", { className: "cell-sub", text: PWAS_SOURCE[p.removalSource] || "" })]),
          el("td", { className: "cell-wrap", text: p.removalReason || "–" }),
          el("td", { className: "muted", text: p.removedBy || "–" }),
        ];
      }
      body.appendChild(el("tr", { "data-pwas-row": p.assetNo }, cells));
    });
  }

  // ------------------------------------------------------------------ load
  async function load() {
    var mine = ++seq;
    var p = new URLSearchParams({ page: String(state.page), pageSize: String(state.pageSize) });
    if (state.q) p.set("q", state.q);
    var data;
    if (isPwas()) {
      p.set("status", state.status);
      if (state.model) p.set("model", state.model);
      data = await global.ItsApi.get("/api/admin/pwas?" + p.toString());
    } else {
      p.set("type", state.type);
      if (state.filter) p.set("filter", state.filter);
      data = await global.ItsApi.get("/api/admin/devices?" + p.toString());
    }
    if (mine !== seq) return;
    if (isPwas()) renderPwas(data);
    else renderDevices(data);
    ui.pager(document.querySelector("[data-pager]"), data.page, data.pageSize, data.total, function (n) {
      state.page = n;
      reload();
    });
  }

  function reload() {
    load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
  }

  async function loadNote() {
    var box = ui.clear(document.querySelector("[data-note]"));
    if (!canManage()) return;
    var type = state.type;
    var imports = await global.ItsApi.get(type === "pwas" ? "/api/admin/pwas/imports" : "/api/admin/devices/imports?type=" + type);
    if (type !== state.type || !imports.length) return;
    var last = imports[0];
    var what = type === "pwas"
      ? last.added + " added, " + last.replaced + " replaced, " + last.rowsRejected + " rejected"
      : last.added + " added, " + last.updated + " updated, " + last.rowsRejected + " rejected" + (last.serialToReview ? ", " + last.serialToReview + " serial(s) to review" : "");
    box.appendChild(el("div", { className: "inline-alert inline-alert--info" }, [ui.icon("file-check"), el("p", {}, [
      "Last " + LABEL[type] + " import: ", el("strong", { text: last.fileName }),
      " · " + ui.formatDateTime(last.uploadedAt) + (last.uploadedBy ? " by " + last.uploadedBy : "") + " · " + what,
    ])]));
  }

  function selectType(type) {
    state.type = type;
    selected = {};
    state.filter = "";
    state.page = 1;
    if (global.history && global.history.replaceState) global.history.replaceState(null, "", "#" + type);
    applyFrame();
    reload();
    loadNote().catch(function () {});
  }

  // --------------------------------------------------------------- dialogs
  function segmented(options, value, onChange) {
    var group = el("div", { className: "segmented segmented--block", role: "group" });
    options.forEach(function (o) {
      var b = el("button", { type: "button", className: "segmented__btn", "aria-pressed": String(o.value === value), "data-value": o.value, text: o.label });
      b.addEventListener("click", function () {
        group.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        onChange(o.value);
      });
      group.appendChild(b);
    });
    return group;
  }
  function labelled(text, required, control, hint) {
    return el("div", { className: "field" }, [
      el("span", { className: "field__label" }, [text, required ? el("em", { className: "req", text: " *" }) : null]),
      control,
      hint || null,
    ]);
  }

  function openAddDevice() {
    var v = { type: isPwas() ? "gps" : state.type, config: "requires_configuration" };
    var imei = el("input", { className: "input mono", inputmode: "numeric", maxlength: "20", placeholder: "15 digits", autocomplete: "off", "data-field": "imei" });
    var imeiErr = el("span", { className: "field__error" });
    var serial = el("input", { className: "input mono", maxlength: "40", autocomplete: "off", "data-field": "serialNumber" });
    var location = el("input", { className: "input", maxlength: "120", placeholder: "e.g. Dammam warehouse", "data-field": "location" });
    var imeiField = labelled("IMEI", true, imei, imeiErr);
    var serialField = labelled("Serial number", false, serial);
    var cfgField = labelled("Configuration", true, segmented([{ value: "configured", label: "Configured" }, { value: "requires_configuration", label: "Requires configuration" }], v.config, function (x) { v.config = x; }));

    function refresh() {
      imeiField.hidden = v.type === "ai_camera";
      cfgField.hidden = v.type === "ai_camera";
      serialField.hidden = v.type === "gps";
      serialField.querySelector(".field__label").firstChild.textContent = v.type === "ai_camera" ? "A.I Camera No." : "Serial number";
      var req = serialField.querySelector(".req");
      if (v.type === "ai_camera" && !req) serialField.querySelector(".field__label").appendChild(el("em", { className: "req", text: " *" }));
      if (v.type !== "ai_camera" && req) req.remove();
      serial.placeholder = v.type === "ai_camera" ? "Number on the camera" : "Optional";
      var e = v.type === "ai_camera" ? "" : imeiProblem(imei.value);
      imeiErr.textContent = e;
      imei.classList.toggle("input--bad", !!e);
    }
    imei.addEventListener("input", refresh);

    var d = ui.openDialog({
      title: "Add device to inventory",
      icon: "cpu",
      submitLabel: "Add device",
      onSubmit: async function () {
        var created = await global.ItsApi.post("/api/admin/devices", {
          deviceType: v.type,
          imei: v.type === "ai_camera" ? null : imei.value,
          serialNumber: v.type === "gps" ? null : serial.value,
          configurationStatus: v.type === "ai_camera" ? undefined : v.config,
          location: location.value,
        });
        ui.toast(LABEL[created.deviceType] + " " + (created.imei || created.serialNumber) + " added as Available stock — recorded in the audit log");
        if (state.type !== created.deviceType) selectType(created.deviceType);
        else reload();
      },
    });
    d.body.appendChild(labelled("Device", true, segmented([{ value: "gps", label: "GPS" }, { value: "dashcam", label: "Dashcam" }, { value: "ai_camera", label: "AI camera" }], v.type, function (x) { v.type = x; refresh(); })));
    d.body.appendChild(el("div", { className: "form-row" }, [imeiField, serialField]));
    d.body.appendChild(el("div", { className: "form-row" }, [cfgField, labelled("Location", false, location)]));
    d.body.appendChild(el("div", { className: "inline-alert inline-alert--info inline-alert--spaced" }, [ui.icon("info"), el("p", { text: "New devices start as Available stock. Technicians can select them only after they are saved here." })]));
    refresh();
    setTimeout(function () { (v.type === "ai_camera" ? serial : imei).focus(); }, 50);
  }

  function openDeviceStatus(dev) {
    var locked = dev.inventoryStatus === "installed" || dev.inventoryStatus === "reserved";
    var v = { config: dev.configurationStatus, inv: dev.inventoryStatus };
    var inv = INV[dev.inventoryStatus] || [dev.inventoryStatus, "neutral"];
    var serial = el("input", { className: "input mono", maxlength: "40", autocomplete: "off", value: dev.serialNumber || "", "data-field": "serialNumber" });
    var location = el("input", { className: "input", maxlength: "120", placeholder: dev.inventoryStatus === "installed" ? "–" : "e.g. Dammam warehouse", value: dev.location || "", "data-field": "location", disabled: dev.inventoryStatus === "installed" });
    var reason = el("input", { className: "input", maxlength: "300", placeholder: "e.g. Sent back from repair, tested OK", "data-field": "reason" });
    var summary = el("p", { className: "change-summary", "aria-live": "polite" });
    var submit;

    function changes() {
      var out = {};
      var list = [];
      if (dev.deviceType !== "ai_camera" && v.config !== dev.configurationStatus) {
        out.configurationStatus = v.config;
        list.push("Configuration: " + CFG[dev.configurationStatus] + " → " + CFG[v.config]);
      }
      if (v.inv !== dev.inventoryStatus) {
        out.inventoryStatus = v.inv;
        list.push("Inventory status: " + INV[dev.inventoryStatus][0] + " → " + INV[v.inv][0]);
      }
      var s = serial.value.replace(/\s+/g, "").toUpperCase();
      if (dev.deviceType !== "gps" && s !== (dev.serialNumber || "")) {
        out.serialNumber = s;
        list.push((dev.deviceType === "ai_camera" ? "A.I Camera No.: " : "Serial: ") + (dev.serialNumber || (dev.serialNeedsReview ? "to review" : "none")) + " → " + (s || "none"));
      }
      if (dev.inventoryStatus !== "installed" && location.value.trim() !== (dev.location || "")) {
        out.location = location.value.trim();
        list.push("Location: " + (dev.location || "none") + " → " + (location.value.trim() || "none"));
      }
      return { body: out, list: list };
    }
    function refresh() {
      var c = changes();
      summary.textContent = c.list.length ? c.list.join("  ·  ") : "No changes yet.";
      if (submit) submit.disabled = !c.list.length || reason.value.trim().length < 3;
    }
    [serial, location, reason].forEach(function (x) { x.addEventListener("input", refresh); });

    var d = ui.openDialog({
      title: "Update device status",
      icon: "cpu",
      submitLabel: "Save changes",
      onSubmit: async function () {
        var c = changes();
        if (!c.list.length) throw new Error("Nothing has changed.");
        if (reason.value.trim().length < 3) throw new Error("Give a reason for the change (at least 3 characters).");
        c.body.reason = reason.value.trim();
        await global.ItsApi.patch("/api/admin/devices/" + dev.id + "/status", c.body);
        ui.toast(LABEL[dev.deviceType] + " " + (dev.imei || dev.serialNumber) + " updated — recorded in the audit log");
        reload();
      },
    });
    submit = d.dialog.querySelector("button[type=submit]");
    new MutationObserver(function () {
      if ((!changes().list.length || reason.value.trim().length < 3) && !submit.disabled) submit.disabled = true;
    }).observe(submit, { attributes: true, attributeFilter: ["disabled"] });

    d.body.appendChild(el("p", { className: "dialog__sub" }, [(dev.imei ? "IMEI " + dev.imei : "A.I Camera No. " + dev.serialNumber) + " · " + LABEL[dev.deviceType] + " · ", ui.badge(inv[0], inv[1])]));
    if (dev.deviceType !== "ai_camera") {
      d.body.appendChild(labelled("Configuration status", false, segmented([{ value: "configured", label: "Configured" }, { value: "requires_configuration", label: "Requires configuration" }], v.config, function (x) { v.config = x; refresh(); }),
        el("span", { className: "field__hint", text: "Approving a Configuration operation also sets this automatically." })));
    }
    var invControl = locked
      ? el("div", { className: "fixed-value", text: dev.inventoryStatus === "installed"
        ? "Installed on " + (dev.assetNo || "an asset") + " — changes only through an approved Removal or Device replacement."
        : "Reserved by a pending operation — released when it is approved or rejected." })
      : segmented([{ value: "available", label: "Available stock" }, { value: "maintenance", label: "Maintenance" }, { value: "defective", label: "Defective" }, { value: "retired", label: "Retired" }], v.inv, function (x) { v.inv = x; refresh(); });
    d.body.appendChild(el("div", { className: "field-spaced" }, [labelled("Inventory status", false, invControl)]));
    // Installed: the location is the asset's Department / Project, changed on the asset.
    var locHint = dev.inventoryStatus === "installed" ? el("span", { className: "field__hint", "data-location-hint": "" }, [
      "The Department / Project of ", dev.assetNo ? el("strong", { text: dev.assetNo }) : "the asset", ". Change it on the asset; the device follows.",
    ]) : null;
    if (dev.deviceType !== "gps") {
      var hint = dev.serialNeedsReview ? el("span", { className: "field__hint", text: "This serial was left empty by the import because it was on more than one IMEI. Enter the serial printed on this Dashcam." }) : null;
      d.body.appendChild(el("div", { className: "form-row" }, [labelled(dev.deviceType === "ai_camera" ? "A.I Camera No." : "Serial number", dev.deviceType === "ai_camera", serial, hint), labelled("Location", false, location, locHint)]));
    } else {
      d.body.appendChild(el("div", { className: "field-spaced" }, [labelled("Location", false, location, locHint)]));
    }
    d.body.appendChild(el("div", { className: "field-spaced" }, [labelled("Reason for change", true, reason)]));
    d.body.appendChild(summary);
    refresh();
  }

  function openRemove(p) {
    var date = el("input", { className: "input", type: "date", max: today(), value: today(), required: true, "data-field": "removalDate" });
    var reason = el("textarea", { className: "input", rows: "3", maxlength: "300", placeholder: "e.g. PWAS faulty, taken off during maintenance", "data-field": "reason" });
    var d = ui.openDialog({
      title: "Mark PWAS as removed",
      icon: "circle-x",
      submitLabel: "Mark as removed",
      onSubmit: async function () {
        if (reason.value.trim().length < 3) throw new Error("Give a reason for the removal (at least 3 characters).");
        if (!date.value) throw new Error("Choose the date the PWAS was removed.");
        await global.ItsApi.post("/api/admin/pwas/" + p.id + "/remove", { removalDate: date.value, reason: reason.value.trim() });
        ui.toast("PWAS on " + p.assetNo + " moved to Removed — recorded in the audit log");
        reload();
      },
    });
    d.body.appendChild(el("p", { className: "dialog__sub" }, ["Asset " + p.assetNo + " · PWAS " + p.model + (p.department ? " · " + p.department : "")]));
    d.body.appendChild(ui.field("Removal date", date));
    d.body.appendChild(ui.field("Reason", reason, "Required. It is shown on the Removed tab and kept in the audit log."));
    d.body.appendChild(el("p", { className: "field__hint inline-alert--spaced", text: "The PWAS moves to the Removed tab and stays there as history. The asset can get a PWAS again from a later import or the technician app." }));
    setTimeout(function () { reason.focus(); }, 50);
  }

  // ------------------------------------------------------------------ import
  function afterImport(type, toast) {
    state.page = 1;
    if (state.type !== type) selectType(type);
    else {
      reload();
      loadNote().catch(function () {});
    }
    ui.toast(toast);
  }

  function openImport() {
    var type = state.type;
    var t = TEMPLATE[type];
    if (type === "pwas") return openPwasImport();
    var cols = { gps: "IMEI · Reconfiguration Status", dashcam: "D_IMEI · D_Serial · Configuration Status", ai_camera: "A.I Camera No." }[type];
    global.ItsImport.open({
      title: "Import " + LABEL[type] + " devices from Excel",
      inputId: "device-file",
      dropTitle: "Drop the " + LABEL[type] + " Excel file here",
      columnsText: "Columns: " + cols,
      intro: [
        "Use your " + LABEL[type] + " inventory file as it is, or the ",
        el("a", { href: t[0], download: t[1], text: t[2] }),
        ". New devices start as Available stock; the installation sheet links installed devices to their assets later. " +
          (type === "ai_camera" ? "A number listed twice is imported once. " : "Done = Configured, Pending = Requires configuration. IMEIs with a wrong check digit are rejected. ") +
          (type === "dashcam" ? "A serial on more than one D_IMEI is left empty and flagged Serial to review. " : "") +
          "Nothing is saved until you press Import.",
      ],
      previewUrl: "/api/admin/devices/import/" + type + "/preview",
      importUrl: "/api/admin/devices/import/" + type,
      toImport: function (p) { return p.added + p.updated; },
      tiles: function (p) {
        return [
          [p.added, "New devices — will be added", "ok"],
          [p.updated, "Existing devices — will be updated"],
          [p.unchanged, "Already up to date"],
          [p.rejected, "Rejected — not imported", p.rejected ? "bad" : ""],
        ];
      },
      notes: function (p) {
        var n = [];
        if (type !== "ai_camera" && p.added + p.updated) n.push(p.configured.toLocaleString() + " Configured · " + p.requiresConfiguration.toLocaleString() + " Requires configuration" + (p.configEmpty ? " (" + p.configEmpty + " with an empty status, read as Pending)" : "") + ".");
        if (p.repeats) n.push(p.repeats + " repeated row(s) are counted once.");
        if (p.serialToReview) n.push(p.serialToReview + " Dashcam(s) share a serial with another IMEI: imported without a serial and flagged Serial to review (listed below).");
        return n;
      },
      sections: function (p) {
        return [{
          title: "Serial to review", text: "Imported with the IMEI and no serial. Enter the right serial with Update status.", rows: p.serialReviewRows || [],
          extra: [{ header: "Why", value: function (r) { return r.reason; } }],
          download: "Serial to review", lastHeader: "Why", lastValue: function (r) { return r.reason; },
        }];
      },
      sampleExtra: [{ header: "Action", value: function (r) { return r.action === "update" ? "Update" : "Add"; } }],
      onImported: function (r) {
        afterImport(type, r.added.toLocaleString() + " added · " + r.updated.toLocaleString() + " updated" + (r.rejected ? " · " + r.rejected + " rejected" : "") + (r.serialToReview ? " · " + r.serialToReview + " serial(s) to review" : ""));
      },
    });
  }

  function openPwasImport() {
    var t = TEMPLATE.pwas;
    global.ItsImport.open({
      title: "Import PWAS from Excel",
      inputId: "pwas-file",
      dropTitle: "Drop the PWAS Excel file here",
      columnsText: "Columns: Asset Number · Model",
      intro: [
        "Use your PWAS inventory file as it is, or the ",
        el("a", { href: t[0], download: t[1], text: t[2] }),
        ". One PWAS per asset: if an asset appears more than once, its last row is used. A new model on an asset replaces the installed one (the old one moves to Removed). The import never removes a PWAS. Nothing is saved until you press Import.",
      ],
      previewUrl: "/api/admin/pwas/import/preview",
      importUrl: "/api/admin/pwas/import",
      toImport: function (p) { return p.added + p.replaced; },
      tiles: function (p) {
        return [
          [p.added, "New PWAS — will be added", "ok"],
          [p.replaced, "New model — replaces the installed one"],
          [p.unchanged, "Already installed, same model"],
          [p.rejected, "Rejected — not imported", p.rejected ? "bad" : ""],
        ];
      },
      notes: function (p) {
        var n = [p.assets.toLocaleString() + " assets in the file."];
        if (p.superseded) n.push(p.superseded + " earlier row(s) for a repeated asset are replaced by that asset's last row (listed below).");
        if (p.notInFleet) n.push(p.notInFleet + " asset number(s) are not in BQ FLEET; they are imported as written and shown as Not in BQ FLEET.");
        if (p.reinstalled) n.push(p.reinstalled + " asset(s) had a PWAS marked as removed before; they get a PWAS again.");
        return n;
      },
      sections: function (p) {
        return [
          { title: "Not in BQ FLEET", text: "Imported as written. They link to the asset as soon as BQ FLEET has it.", rows: p.notInFleetRows },
          {
            title: "Repeated assets — earlier rows not used", text: "The asset's last row is used instead.", rows: p.supersededRows,
            extra: [{ header: "Replaced by", value: function (r) { return "Row " + r.byRow; } }],
            download: "Repeated rows", lastHeader: "Replaced by row", lastValue: function (r) { return r.byRow; },
          },
        ];
      },
      sampleExtra: [{ header: "Action", value: function (r) { return r.action === "replace" ? "Replaces " + r.replaces : "Add"; } }],
      onImported: function (r) {
        afterImport("pwas", r.added.toLocaleString() + " added · " + r.replaced.toLocaleString() + " replaced · " + r.unchanged.toLocaleString() + " unchanged" + (r.rejected ? " · " + r.rejected + " rejected" : ""));
      },
    });
  }

  global.addEventListener("its:ready", function () {
    document.querySelector("[data-move]").addEventListener("click", function () { openMove(Object.keys(selected).map(function (k) { return selected[k]; })); });
    applyFrame();
    document.querySelector("[data-import]").addEventListener("click", openImport);
    document.querySelector("[data-add]").addEventListener("click", openAddDevice);
    document.querySelectorAll("[data-type]").forEach(function (b) {
      b.addEventListener("click", function () { if (b.getAttribute("data-type") !== state.type) selectType(b.getAttribute("data-type")); });
    });
    document.querySelectorAll("[data-status]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.status = b.getAttribute("data-status");
        state.page = 1;
        reload();
      });
    });
    var menu = document.querySelector("[data-export-menu]");
    menu.querySelectorAll("a").forEach(function (a) { a.addEventListener("click", function () { menu.open = false; }); });
    document.addEventListener("click", function (e) { if (menu.open && !menu.contains(e.target)) menu.open = false; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") menu.open = false; });
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) {
      state.q = e.target.value.trim();
      state.page = 1;
      reload();
    }, 300));
    document.querySelector("[data-model]").addEventListener("change", function (e) {
      state.model = e.target.value;
      state.page = 1;
      reload();
    });
    reload();
    loadNote().catch(function () {});
  });
})(window, document);
