/* Assets list (as in the approved mockup). Requires assets.view (checked by the server).
   Lists the assets with a GPS installed (decision 2 Dec 2026): an asset comes into the
   Assets module with its GPS installation (installation sheet now, approved operations later).
   "Import installation sheet" requires devices.manage. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var state = { q: "", department: "", dashcam: "", page: 1, pageSize: 50 };
  var seq = 0;

  function filters() {
    var p = new URLSearchParams();
    if (state.q) p.set("q", state.q);
    if (state.department) p.set("departmentId", state.department);
    if (state.dashcam) p.set("dashcam", state.dashcam);
    return p;
  }

  function yesNo(value) {
    return value ? el("span", { className: "yes", text: "Yes" }) : el("span", { className: "muted", text: "No" });
  }

  function open(a) {
    global.location.href = "/admin/asset.html?id=" + encodeURIComponent(a.id);
  }

  function render(data) {
    var body = ui.clear(document.querySelector("[data-body]"));
    document.querySelector("[data-count]").textContent = data.items.length
      ? ((data.page - 1) * data.pageSize + 1).toLocaleString() + "–" + ((data.page - 1) * data.pageSize + data.items.length).toLocaleString() + " of " + data.total.toLocaleString() + " assets"
      : "0 assets";
    if (!data.items.length) {
      var none = data.stats && data.stats.with_gps === 0;
      body.appendChild(ui.emptyState("truck", none ? "No asset has a GPS installed yet." + (global.ItsSession.can("devices.manage") ? " Import the installation sheet to bring assets in." : "") : "No assets match your search.", 7));
      return;
    }
    data.items.forEach(function (a) {
      var assetCell = [el("span", { className: "cell-title mono", text: a.assetNo })];
      if (!a.inBqFleet) assetCell.push(el("span", { className: "cell-sub" }, [ui.badge("Not in BQ FLEET", "warning")]));
      var tr = el("tr", { className: "table__row--link", tabindex: "0", "data-asset-row": a.assetNo }, [
        el("td", {}, assetCell),
        el("td", {}, [el("span", { text: a.description || "–" }), a.maker ? el("span", { className: "muted", text: " " + a.maker }) : null]),
        el("td", { text: a.department ? a.department.name : "–" }),
        el("td", {}, [yesNo(a.gpsInstalled)]),
        el("td", {}, [yesNo(a.dashcamInstalled)]),
        el("td", {}, [yesNo(a.weightSensor)]),
        el("td", { className: "row-chevron" }, [ui.icon("chevron-right", "icon--sm")]),
      ]);
      tr.addEventListener("click", function () { open(a); });
      tr.addEventListener("keydown", function (e) { if (e.key === "Enter") open(a); });
      body.appendChild(tr);
    });
  }

  async function load() {
    var mine = ++seq;
    var p = filters();
    p.set("page", String(state.page));
    p.set("pageSize", String(state.pageSize));
    var data = await global.ItsApi.get("/api/admin/assets?" + p.toString());
    if (mine !== seq) return; // a newer search is on its way
    render(data);
    ui.pager(document.querySelector("[data-pager]"), data.page, data.pageSize, data.total, function (n) {
      state.page = n;
      reload();
    });
    var f = filters().toString();
    document.querySelector("[data-export]").setAttribute("href", "/api/admin/assets/export" + (f ? "?" + f : ""));
  }

  function reload() {
    load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
  }

  async function loadNote() {
    var box = ui.clear(document.querySelector("[data-note]"));
    box.appendChild(el("div", { className: "inline-alert inline-alert--info" }, [ui.icon("info"), el("p", {
      text: "Assets appear here once they have a GPS installed (from the installation sheet now, from approved installations later). Asset details come from BQ FLEET; assets BQ FLEET does not have are marked Not in BQ FLEET.",
    })]));
    if (!global.ItsSession.can("devices.manage")) return;
    var imports = await global.ItsApi.get("/api/admin/installations/imports");
    if (!imports.length) return;
    var last = imports[0];
    box.appendChild(el("div", { className: "inline-alert inline-alert--info" }, [ui.icon("file-check"), el("p", {}, [
      "Last installation sheet: ", el("strong", { text: last.fileName }),
      " · " + ui.formatDateTime(last.uploadedAt) + (last.uploadedBy ? " by " + last.uploadedBy : "") + " · " + last.assets.toLocaleString() + " assets, " + last.notes.toLocaleString() + " notes, " + last.rowsRejected + " rejected",
    ])]));
  }

  // ---------------------------------------------------------- installation sheet
  function openImport() {
    global.ItsImport.open({
      title: "Import the installation sheet",
      inputId: "installation-file",
      dropTitle: "Drop the installation sheet here",
      columnsText: "Asset No. · Location/Dept · Badge No · Technician Name · GPS … · Weight Sensor · Dashcam …",
      intro: [
        "One row per asset with a GPS installed. Devices must already be in Devices and SIMs in SIM Cards; anything that cannot be linked is listed and the rest of the row is imported. ",
        "Assets BQ FLEET does not have are added as Not in BQ FLEET. Departments come from Location/Dept (new names are created), the driver from Badge No. ",
        "Personal columns (Iqama, name, mobile) are not read. The import never removes an installation. Nothing is saved until you press Import.",
      ],
      previewUrl: "/api/admin/installations/import/preview",
      importUrl: "/api/admin/installations/import",
      toImport: function (p) { return p.toImport; },
      submitText: function (p) { return "Import " + p.assets.toLocaleString() + " asset" + (p.assets === 1 ? "" : "s"); },
      tiles: function (p) {
        return [
          [p.assets, "Assets with a GPS", "ok"],
          [p.dashcam.add + p.dashcam.update + p.dashcam.replace + p.dashcam.unchanged, "With a Dashcam"],
          [p.notes, "Notes — imported, check these"],
          [p.rejected, "Rejected — not imported", p.rejected ? "bad" : ""],
        ];
      },
      notes: function (p) {
        var n = [];
        n.push("GPS: " + p.gps.add + " new, " + p.gps.update + " updated, " + p.gps.replace + " replaced, " + p.gps.unchanged + " unchanged · GPS SIMs linked: " + p.gpsSimsLinked + ".");
        n.push("Dashcam: " + p.dashcam.add + " new, " + p.dashcam.update + " updated, " + p.dashcam.replace + " replaced, " + p.dashcam.unchanged + " unchanged · AI cameras linked: " + p.aiLinked + " · Dashcam SIMs linked: " + p.dashcamSimsLinked + ".");
        n.push("Weight sensors added: " + p.weightSensorsAdded + " · Departments set: " + p.departmentChanges + " · Drivers set: " + p.driversSet + ".");
        if (p.newAssets) n.push(p.newAssets + " asset(s) are not in BQ FLEET and are added as written (listed below).");
        if (p.suffixMatches) n.push(p.suffixMatches + " asset number(s) written with a suffix are matched to BQ FLEET by the number before the space.");
        if (p.newDepartments.length) n.push(p.newDepartments.length + " new department(s): " + p.newDepartments.join(", ") + ".");
        if (p.dashcamSerialsFilled) n.push(p.dashcamSerialsFilled + " Dashcam serial(s) left for review are filled from the sheet.");
        return n;
      },
      sections: function (p) {
        return [
          {
            title: "Notes", text: "These rows are imported; the part described was not linked or was kept as in the inventory.", rows: p.noteRows,
            extra: [{ header: "Note", value: function (r) { return r.reason; } }],
            download: "Installation notes", lastHeader: "Note", lastValue: function (r) { return r.reason; },
          },
          { title: "Not in BQ FLEET", text: "Added to the Assets module as written. They link to BQ FLEET when the sync finds them.", rows: p.newAssetRows },
        ];
      },
      sampleExtra: [{ header: "GPS", value: function (r) { return { add: "New", update: "Update", replace: "Replace", unchanged: "Unchanged" }[r.action] || ""; } }],
      onImported: function (r) {
        state.page = 1;
        reload();
        loadNote().catch(function () {});
        ui.toast(r.assets.toLocaleString() + " assets imported · " + r.notes.toLocaleString() + " notes" + (r.rejected ? " · " + r.rejected + " rejected" : ""));
      },
    });
  }

  global.addEventListener("its:ready", async function () {
    var select = document.querySelector("[data-department]");
    try {
      var depts = await global.ItsApi.get("/api/admin/departments");
      depts.filter(function (d) { return d.isActive; }).forEach(function (d) { select.appendChild(el("option", { value: d.id, text: d.name })); });
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
    }
    select.addEventListener("change", function () { state.department = select.value; state.page = 1; reload(); });
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) {
      state.q = e.target.value.trim();
      state.page = 1;
      reload();
    }, 300));
    document.querySelectorAll("[data-dc]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.dashcam = b.getAttribute("data-dc");
        state.page = 1;
        document.querySelectorAll("[data-dc]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        reload();
      });
    });
    if (global.ItsSession.can("devices.manage")) {
      var btn = document.querySelector("[data-import]");
      btn.hidden = false;
      btn.addEventListener("click", openImport);
    }
    loadNote().catch(function () {});
    reload();
  });
})(window, document);
