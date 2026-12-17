/* Offline GPS devices (CR-14). Viewing and export need offline.view; importing the report and
   updating a status need offline.manage. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var FIX = { gps_replaced: "GPS replaced", sim_replaced: "SIM replaced", configuration_done: "Configuration done", maintenance: "Maintenance" };
  var state = { tab: "offline", q: "", departmentId: "", simType: "" };
  var seq = 0;
  var canManage = false;

  function simTypeText(t) { return t === "public" ? "Public" : t === "m2mlight" ? "M2MLight" : "—"; }
  function params() {
    var p = new URLSearchParams({ tab: state.tab });
    if (state.q) p.set("q", state.q);
    if (state.departmentId) p.set("departmentId", state.departmentId);
    if (state.simType) p.set("simType", state.simType);
    return p.toString();
  }

  function renderStats(s) {
    var box = ui.clear(document.querySelector("[data-stats]"));
    box.appendChild(ui.stat("satellite-dish", s.offline.toLocaleString(), "Offline devices", s.offline ? "amber" : "green"));
    box.appendChild(ui.stat("clock", s.over7.toLocaleString(), "Offline more than 7 days", s.over7 ? "amber" : null));
    box.appendChild(ui.stat("triangle-alert", s.over14.toLocaleString(), "Offline more than 14 days", s.over14 ? "red" : null));
    box.appendChild(ui.stat("card-sim", s.public.toLocaleString(), "Offline with Public SIMs · replace the SIM", s.public ? "red" : null));
    box.appendChild(ui.stat("card-sim", s.m2mlight.toLocaleString(), "Offline with M2MLight SIMs"));
    box.appendChild(ui.stat("circle-check", s.completed.toLocaleString(), "Completed · " + s.back_online + " back online · " + s.gps_removed + " GPS removed", "green"));
    document.querySelector("[data-count-offline]").textContent = s.offline ? s.offline.toLocaleString() : "";
    document.querySelector("[data-count-completed]").textContent = s.completed ? s.completed.toLocaleString() : "";
  }

  // Last communication in Riyadh time (date and time; older cases have the date only).
  function lastComm(o) {
    if (o.lastCommRiyadh) return ui.formatDate(o.lastCommRiyadh.slice(0, 10)) + " " + o.lastCommRiyadh.slice(11, 16);
    return o.offlineSince ? ui.formatDate(o.offlineSince) : "—";
  }
  function ageCell(o) {
    var d = o.ageDays;
    var tone = d > 14 ? "danger" : d > 7 ? "warning" : "neutral";
    return el("td", {}, [el("span", { className: "nowrap", text: lastComm(o) }), el("span", { className: "cell-sub" }, [ui.badge(d + " day" + (d === 1 ? "" : "s"), tone)])]);
  }
  var FLAG = { unknown_asset: "Unknown asset", no_gps: "No GPS in the system", differs: "Differs from system" };
  function assetCell(o) {
    var parts = [o.assetId ? el("a", { className: "link mono", href: "/admin/asset.html?id=" + encodeURIComponent(o.assetId), text: o.assetNo }) : el("span", { className: "mono", text: o.assetNo })];
    if (o.offlineAgain) parts.push(el("span", { className: "cell-sub" }, [ui.badge("Offline again", "info")]));
    if (o.systemFlag) parts.push(el("span", { className: "cell-sub", title: o.systemNote || "" }, [ui.badge(FLAG[o.systemFlag] || "Check", "warning")]));
    if (o.systemFlag === "differs" && o.systemNote) parts.push(el("span", { className: "cell-sub", text: o.systemNote }));
    return el("td", {}, parts);
  }
  function simCell(o) {
    return el("td", {}, [el("span", { className: "mono", text: o.simIccid || "—" }), o.simNo ? el("span", { className: "cell-sub mono", text: o.simNo }) : null]);
  }

  function render(d) {
    renderStats(d.stats);
    document.querySelector("[data-count]").textContent = d.total.toLocaleString() + " device" + (d.total === 1 ? "" : "s") + (d.items.length < d.total ? " · first " + d.items.length + " shown" : "");
    var li = d.lastImport;
    var liBox = ui.clear(document.querySelector("[data-last-import]"));
    liBox.appendChild(document.createTextNode(li ? "Last report: " + li.file_name + " · " + ui.formatDateTime(li.uploaded_at) + (li.by ? " by " + li.by : "") : "No offline report imported yet."));
    if (li && isSysAdmin()) liBox.appendChild(el("button", { type: "button", className: "btn btn--danger-outline btn--small", "data-delete-import": "", text: "Delete this import", onclick: function () { deleteImport(li.id); } }));
    var head = ui.clear(document.querySelector("[data-head]"));
    var body = ui.clear(document.querySelector("[data-body]"));
    var cols = state.tab === "offline"
      ? ["Asset No.", "Department / Project", "GPS IMEI", "SIM ICCID · SIM No", "SIM Type", "Configuration", "Last communication", ""]
      : ["Asset No.", "Department / Project", "GPS IMEI", "SIM ICCID · SIM No", "Last communication", "Closed", "Fixing operation", "Proof"];
    head.appendChild(el("tr", {}, cols.map(function (h) { return el("th", { text: h }); })));
    if (!d.items.length) body.appendChild(ui.emptyState("circle-check", state.q || state.departmentId || state.simType ? "No device matches." : state.tab === "offline" ? "No GPS device is offline." : "Nothing completed yet.", cols.length));
    d.items.forEach(function (o) {
      var cells;
      if (state.tab === "offline") {
        var btn = canManage ? el("button", { type: "button", className: "btn btn--secondary btn--small", "data-update": o.assetNo, text: "Update status" }) : null;
        if (btn) btn.addEventListener("click", function () { openUpdate(o); });
        cells = [
          assetCell(o), el("td", { text: o.department || "—" }), el("td", { className: "mono nowrap", text: o.gpsImei || "—" }), simCell(o),
          el("td", {}, [o.simType === "public" ? ui.badge("Public", "danger") : el("span", { text: simTypeText(o.simType) })]),
          el("td", { text: o.configuration === "configured" ? "Configured" : o.configuration === "pending" ? "Pending" : "—" }),
          ageCell(o), el("td", { className: "table__actions" }, [btn]),
        ];
      } else {
        var proof = o.hasProof ? el("a", { className: "photo-thumb", href: "/api/admin/offline/" + o.id + "/proof", target: "_blank", rel: "noopener", title: "Open the proof picture" }, [el("img", { src: "/api/admin/offline/" + o.id + "/proof", alt: "Proof for " + o.assetNo, loading: "lazy" })]) : el("span", { className: "muted", text: "—" });
        cells = [
          assetCell(o), el("td", { text: o.department || "—" }), el("td", { className: "mono nowrap", text: o.gpsImei || "—" }), simCell(o),
          el("td", { className: "nowrap", text: lastComm(o) }),
          el("td", {}, [ui.badge(o.status === "gps_removed" ? "GPS removed" : "Back online", o.status === "gps_removed" ? "neutral" : "success"), el("span", { className: "cell-sub", text: ui.formatDate(o.closedOn) + (o.closedBy ? " · " + o.closedBy : "") })]),
          el("td", {}, [el("span", { text: o.fixLabel || "—" }), o.closedNotes ? el("span", { className: "cell-sub", text: o.closedNotes }) : null]),
          el("td", {}, [proof]),
        ];
      }
      body.appendChild(el("tr", { "data-offline-row": o.assetNo }, cells));
    });
  }

  async function load() {
    var mine = ++seq;
    document.querySelector("[data-export]").setAttribute("href", "/api/admin/offline/export?" + params());
    var d = await global.ItsApi.get("/api/admin/offline?" + params());
    if (mine !== seq) return;
    render(d);
    if (global.ItsRefreshNavCounts) global.ItsRefreshNavCounts();
  }
  function reload() { load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); }); }

  // ---- Update status: Back Online (date, fixing operation, proof picture) or GPS removed.
  function openUpdate(o) {
    var status = "back_online";
    var today = new Date();
    var day = el("input", { className: "input", type: "date", "data-field": "closedOn", value: today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0") });
    var fix = el("select", { className: "input", "data-field": "fix" }, [el("option", { value: "", text: "Choose…" })].concat(Object.keys(FIX).map(function (k) { return el("option", { value: k, text: FIX[k] }); })));
    var isPublic = o.simType === "public";
    if (isPublic) { fix.value = "sim_replaced"; fix.disabled = true; }
    var proof = el("input", { className: "input", type: "file", accept: "image/jpeg,image/png,image/webp", "data-field": "proof" });
    var notes = el("textarea", { className: "input", rows: "2", maxlength: "500", "data-field": "notes" });
    var backBox = el("div", {}, [
      ui.field("Fixing operation", fix, isPublic ? "This device has a Public SIM: it can come back online only with the SIM replaced." : null),
      ui.field("Proof picture (e.g. FMS screenshot)", proof, "JPEG, PNG or WebP. Required for Back Online."),
    ]);
    var seg = el("div", { className: "segmented", role: "group", "aria-label": "New status" }, [["back_online", "Back Online"], ["gps_removed", "GPS removed"]].map(function (s) {
      var b = el("button", { type: "button", className: "segmented__btn", "aria-pressed": String(s[0] === status), "data-status": s[0], text: s[1] });
      b.addEventListener("click", function () {
        status = s[0];
        seg.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        backBox.hidden = status !== "back_online";
      });
      return b;
    }));
    var d = ui.openDialog({
      title: "Update status · " + o.assetNo,
      icon: "satellite-dish",
      submitLabel: "Save",
      onSubmit: async function () {
        if (status === "back_online" && !fix.value) throw new Error("Choose the fixing operation.");
        if (status === "back_online" && !proof.files[0]) throw new Error("Attach the proof picture.");
        var fd = new FormData();
        fd.append("status", status);
        fd.append("closedOn", day.value);
        if (status === "back_online") fd.append("fix", fix.value);
        fd.append("notes", notes.value.trim());
        if (status === "back_online") fd.append("proof", proof.files[0]);
        await global.ItsApi.upload("/api/admin/offline/" + o.id + "/status", fd);
        ui.toast(o.assetNo + (status === "back_online" ? " is back online" : " — GPS removed") + "; moved to Completed");
        reload();
      },
    });
    d.body.appendChild(el("p", { className: "muted", text: "Last communication " + lastComm(o) + " (" + o.ageDays + " days) · GPS " + (o.gpsImei || "—") + " · SIM " + simTypeText(o.simType) }));
    d.body.appendChild(ui.field("New status", seg));
    d.body.appendChild(ui.field("Date", day));
    d.body.appendChild(backBox);
    d.body.appendChild(ui.field("Notes (optional)", notes));
  }

  // ---- Import the offline report; afterwards offer the "probably back online" devices.
  function openImport() {
    global.ItsImport.open({
      title: "Import the offline list",
      inputId: "offline-file",
      dropTitle: "Drop the offline report (Excel) here",
      columnsText: "Asset No. · Last Communication Date (date and time, DD/MM/YYYY HH:MM)",
      intro: ["Use the ", el("a", { href: "/admin/templates/offline-gps-import-template.xlsx", download: "OFFLINE GPS IMPORT TEMPLATE.xlsx", text: "offline template" }), " or any report with these two columns. Department / project, GPS, SIM, SIM type and configuration status are filled from each asset\u2019s record in the system. Devices already offline are refreshed. Nothing is saved until you press Import."],
      previewUrl: "/api/admin/offline/import/preview",
      importUrl: "/api/admin/offline/import",
      toImport: function (p) { return p.newOffline + p.stillOffline + p.offlineAgain; },
      submitText: function (p) { return "Import " + (p.newOffline + p.stillOffline + p.offlineAgain).toLocaleString() + " devices"; },
      tiles: function (p) {
        return [[p.newOffline, "New offline", "warn"], [p.stillOffline, "Still offline (refreshed)"], [p.offlineAgain, "Offline again", p.offlineAgain ? "warn" : null], [p.rejected, "Rejected — not imported", p.rejected ? "bad" : null], [p.probablyBackOnline, "Not in this report", null]];
      },
      notes: function (p) {
        var n = [];
        if (p.noGps) n.push(p.noGps + " asset(s) have no GPS installed in the system, so their GPS and SIM details are empty; they are imported and flagged.");
        if (p.unknownAsset) n.push(p.unknownAsset + " asset(s) are not in the system, so nothing could be filled in; they are imported and flagged.");
        if (p.probablyBackOnline) n.push(p.probablyBackOnline + " device(s) are offline but not in this report: after the import you can close them as probably back online.");
        if (p.missingColumns.length) n.push("Columns not in the file: " + p.missingColumns.join(", ") + ".");
        return n;
      },
      sections: function (p) {
        return [{ title: "Flagged — details missing in the system", text: "Imported, with the flag shown in the Offline table.", rows: p.flaggedRows, extra: [{ header: "Check", value: function (r) { return r.reason; } }] }];
      },
      sampleExtra: [{ header: "Result", value: function (r) { return r.action; } }],
      onImported: function (r) {
        ui.toast(r.newOffline + " new · " + r.stillOffline + " still offline · " + r.offlineAgain + " offline again" + (r.rejected ? " · " + r.rejected + " rejected" : ""));
        reload();
        if (r.missing && r.missing.length) setTimeout(function () { openMissing(r); }, 50);
      },
    });
  }

  function openMissing(r) {
    var boxes = [];
    var d = ui.openDialog({
      title: "Probably back online",
      icon: "circle-check",
      submitLabel: "Close the ticked devices as Back online",
      cancelLabel: "Leave them offline",
      onSubmit: async function () {
        var ids = boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; });
        if (!ids.length) return;
        var res = await global.ItsApi.post("/api/admin/offline/imports/" + r.importId + "/close-missing", { caseIds: ids });
        ui.toast(res.closed + " device(s) closed as Back online · Not in latest report");
        reload();
      },
    });
    d.dialog.classList.add("dialog--wide");
    d.body.appendChild(el("p", { text: "These devices are offline but are not in " + r.fileName + ". Ticked ones close as Back online · Not in latest report. Devices with a Public SIM are left unticked: close them with Update status (SIM replaced)." }));
    d.body.appendChild(el("div", { className: "pick-list" }, r.missing.map(function (m) {
      var cb = el("input", { type: "checkbox", value: m.caseId, checked: m.tick });
      boxes.push(cb);
      return el("label", { className: "pick", "data-missing": m.assetNo }, [cb, el("div", {}, [el("strong", { className: "mono", text: m.assetNo }), " · " + simTypeText(m.simType) + " · offline since " + (m.offlineSince ? ui.formatDate(m.offlineSince) : "—")])]);
    })));
  }

  // ---- Delete the latest import, to start again from a clean list (System Administrator only; the server checks it too).
  function isSysAdmin() {
    var p = global.ItsSession && global.ItsSession.principal;
    return Boolean(p && (p.roles || []).indexOf("system_administrator") !== -1);
  }
  function plural(n, one, many) { return n.toLocaleString() + " " + (n === 1 ? one : many || one + "s"); }
  async function deleteImport(id) {
    var x;
    try {
      x = await global.ItsApi.get("/api/admin/offline/imports/" + id + "/delete-check");
    } catch (e) {
      ui.toast(ui.errorText(e), "danger");
      return;
    }
    var d = ui.openDialog({
      title: "Delete the import " + x.fileName + "?",
      icon: "trash-2",
      submitLabel: "Delete import",
      onSubmit: async function () {
        await global.ItsApi.del("/api/admin/offline/imports/" + id);
        ui.toast("Import " + x.fileName + " deleted");
        reload();
      },
    });
    d.dialog.querySelector("[type=submit]").className = "btn btn--danger";
    var parts = [];
    if (x.stillOffline) parts.push(plural(x.stillOffline, "still offline"));
    if (x.completed) parts.push(plural(x.completed, "completed"));
    if (x.pictures) parts.push(plural(x.pictures, "proof picture"));
    d.body.appendChild(el("p", { text: "Imported " + ui.formatDateTime(x.uploadedAt) + (x.by ? " by " + x.by : "") + ". Deleting it removes the " + plural(x.opened, "device") + " this report added to the list" + (parts.length ? " (" + parts.join(", ") + ")" : "") + ". This cannot be undone; the audit log keeps a record of the deletion." }));
    var more = [];
    if (x.reopened) more.push(plural(x.reopened, "device") + " closed as Back online · Not in latest report after this import go back to Offline.");
    if (x.refreshed) more.push(plural(x.refreshed, "device") + " already offline from an earlier report stay offline, with the details from this report.");
    more.push(x.previous ? "The report " + x.previous.fileName + " (" + ui.formatDateTime(x.previous.uploadedAt) + ") becomes the last one; you can delete it too." : "No report is left after this: the next import starts from a clean list.");
    more.forEach(function (t) { d.body.appendChild(el("p", { className: "field__hint", text: t })); });
  }

  global.addEventListener("its:ready", async function () {
    canManage = global.ItsSession.can("offline.manage");
    if (canManage) {
      document.querySelector("[data-template]").hidden = false;
      var imp = document.querySelector("[data-import]");
      imp.hidden = false;
      imp.addEventListener("click", openImport);
    }
    var params0 = new URLSearchParams(global.location.search);
    var sel = document.querySelector("[data-dept]");
    try {
      (await global.ItsApi.get("/api/admin/departments")).forEach(function (x) { sel.appendChild(el("option", { value: x.id, text: x.name })); });
    } catch (e) { /* filter stays on All */ }
    if (params0.get("departmentId")) { sel.value = params0.get("departmentId"); state.departmentId = sel.value; }
    sel.addEventListener("change", function () { state.departmentId = sel.value; reload(); });
    document.querySelector("[data-simtype]").addEventListener("change", function (e) { state.simType = e.target.value; reload(); });
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) { state.q = e.target.value.trim(); reload(); }, 300));
    document.querySelectorAll("[data-tab]").forEach(function (t) {
      t.addEventListener("click", function () {
        state.tab = t.getAttribute("data-tab");
        document.querySelectorAll("[data-tab]").forEach(function (x) { x.setAttribute("aria-selected", String(x === t)); });
        reload();
      });
    });
    reload();
  });
})(window, document);
