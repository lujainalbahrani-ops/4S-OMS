/* Duplicate Drivers · No Driver (CR-11). Viewing needs assets.view; cancelling an assignment needs
   assets.manage. Cancelling asks for confirmation (no reason) and creates an FMS update.
   Cancel all assignments ends every one of the driver's assignments (one FMS update each). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var END = { replaced: "replaced", duplicate_cancelled: "removed (duplicate drivers)", unassigned: "removed", ai_lookup: "changed by lookup", import: "changed by the installation sheet" };
  var state = { q: "", departmentId: "", dupQ: "" };
  var seq = 0;
  var dupData = null;

  function assetLink(a) {
    return el("a", { className: "link mono", href: "/admin/asset.html?id=" + encodeURIComponent(a.assetId), text: a.assetNo });
  }

  // The Duplicate drivers search: badge, driver name or any of the driver's asset numbers, anywhere in them.
  function dupMatches(g) {
    var q = state.dupQ.toLowerCase();
    if (!q) return true;
    return [g.badge, g.fullName].concat(g.assets.map(function (a) { return a.assetNo; })).some(function (v) { return String(v || "").toLowerCase().indexOf(q) !== -1; });
  }

  function renderDuplicates(d) {
    dupData = d;
    document.querySelector("[data-count-duplicates]").textContent = d.total ? String(d.total) : "";
    var shown = d.items.filter(dupMatches);
    document.querySelector("[data-dup-count]").textContent = state.dupQ ? shown.length + " of " + d.items.length + " drivers" : d.items.length + " driver" + (d.items.length === 1 ? "" : "s");
    var body = ui.clear(document.querySelector("[data-dup-body]"));
    if (!shown.length) {
      body.appendChild(d.items.length ? ui.emptyState("search", "No duplicate driver matches your search.", 5) : ui.emptyState("circle-check", "No driver is assigned to more than one asset.", 5));
      return;
    }
    shown.forEach(function (g) {
      var btn = el("button", { type: "button", className: "btn btn--secondary btn--small", "data-inspect": g.badge, text: "Inspect" });
      btn.addEventListener("click", function () { inspect(g.employeeId); });
      body.appendChild(el("tr", { "data-dup-row": g.badge }, [
        el("td", { className: "mono", text: g.badge }),
        el("td", { text: g.fullName }),
        el("td", { className: "num" }, [ui.badge(String(g.assets.length), "warning")]),
        el("td", { className: "cell-wrap" }, g.assets.reduce(function (acc, a, k) { if (k) acc.push(", "); acc.push(assetLink(a)); return acc; }, [])),
        el("td", { className: "table__actions" }, [btn]),
      ]));
    });
  }

  function inspect(employeeId) {
    var g = dupData && dupData.items.filter(function (x) { return x.employeeId === employeeId; })[0];
    var d = ui.openDialog({ title: "", icon: "users", cancelLabel: "Close" });
    d.dialog.classList.add("dialog--wide", "dialog--xwide");
    var title = d.dialog.querySelector(".dialog__title");
    var canManage = global.ItsSession.can("assets.manage");
    var resolvedText = "This driver is now assigned to one asset only and has left the Duplicate Drivers list.";
    function refresh(fresh) { dupData = fresh; renderDuplicates(fresh); g = fresh.items.filter(function (x) { return x.employeeId === employeeId; })[0]; draw(); }
    // Cancel all, above the single Cancel buttons: ends every listed assignment; the driver is then on no asset.
    function cancelAllButton() {
      if (!canManage) return null;
      var b = el("button", { type: "button", className: "btn btn--danger-outline btn--small", "data-cancel-all-assignments": "", text: "Cancel all assignments" });
      b.addEventListener("click", function () {
        confirmCancelAll(g, function (fresh) { resolvedText = "This driver is no longer assigned to any asset and has left the Duplicate Drivers list."; refresh(fresh); });
      });
      return b;
    }
    function draw() {
      ui.clear(d.body);
      if (!g) {
        title.textContent = "Resolved";
        d.body.appendChild(el("div", { className: "inline-alert inline-alert--success" }, [ui.icon("circle-check"), el("p", { text: resolvedText })]));
        return;
      }
      title.textContent = g.fullName + " · " + g.badge;
      d.body.appendChild(el("p", { className: "muted", text: "Assigned to " + g.assets.length + " assets. Cancel the assignments that are wrong, or all of them; each one creates an FMS update and shows on that asset's Driver card." }));
      d.body.appendChild(el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact dup-inspect" }, [
        el("thead", {}, [el("tr", {}, ["Asset No.", "Model", "Department / Project", "Assigned since"].map(function (h) { return el("th", { text: h }); }).concat([el("th", { className: "table__actions" }, [cancelAllButton()])]))]),
        el("tbody", {}, g.assets.map(function (a) {
          var cancel = canManage ? el("button", { type: "button", className: "btn btn--danger-outline btn--small", "data-cancel-assignment": a.assetNo, text: "Cancel assignment" }) : null;
          if (cancel) cancel.addEventListener("click", function () { confirmCancel(g, a, refresh); });
          return el("tr", {}, [
            el("td", { className: "nowrap" }, [assetLink(a)]), el("td", { className: "dup-model", text: a.model || "—" }), el("td", { text: a.department || "—" }),
            el("td", {}, [el("span", { className: "nowrap", text: ui.formatDateTime(a.since) }), el("span", { className: "cell-sub", text: a.by ? "by " + a.by : "Imported" })]),
            el("td", { className: "table__actions nowrap" }, [cancel]),
          ]);
        })),
      ])]));
    }
    draw();
  }

  function confirmCancel(g, a, done) {
    ui.openDialog({
      title: "Remove " + g.fullName + " from " + a.assetNo + "?",
      icon: "unlink",
      submitLabel: "Remove",
      onSubmit: async function () {
        var fresh = await global.ItsApi.post("/api/admin/drivers/duplicates/" + a.assetId + "/cancel", {});
        ui.toast(g.fullName + " removed from " + a.assetNo + " — FMS update created");
        done(fresh);
        if (global.ItsRefreshNavCounts) global.ItsRefreshNavCounts();
        loadNoDriver().catch(function () {});
      },
    }).body.appendChild(el("p", { text: "The assignment is ended, an FMS update is created and the asset's Driver card shows who removed it and when." }));
  }

  function confirmCancelAll(g, done) {
    var n = g.assets.length;
    var dlg = ui.openDialog({
      title: "Remove " + g.fullName + " from all " + n + " assets?",
      icon: "unlink",
      submitLabel: "Remove from all",
      onSubmit: async function () {
        var fresh = await global.ItsApi.post("/api/admin/drivers/duplicates/employees/" + g.employeeId + "/cancel-all", { assetIds: g.assets.map(function (a) { return a.assetId; }) });
        ui.toast(g.fullName + " removed from " + n + " assets — " + n + " FMS updates created");
        done(fresh);
        if (global.ItsRefreshNavCounts) global.ItsRefreshNavCounts();
        loadNoDriver().catch(function () {});
      },
    });
    dlg.body.appendChild(el("div", { className: "stack" }, [
      el("p", { text: "Every assignment below is ended, so none of these assets will have a driver. An FMS update is created for each asset, and each Driver card shows who removed it and when." }),
      el("p", { className: "mono", text: g.assets.map(function (a) { return a.assetNo; }).join(", ") }),
    ]));
  }

  async function loadDuplicates() {
    renderDuplicates(await global.ItsApi.get("/api/admin/drivers/duplicates"));
  }

  async function loadNoDriver() {
    var mine = ++seq;
    var q = new URLSearchParams();
    if (state.q) q.set("q", state.q);
    if (state.departmentId) q.set("departmentId", state.departmentId);
    var d = await global.ItsApi.get("/api/admin/drivers/no-driver?" + q.toString());
    if (mine !== seq) return;
    if (!state.q && !state.departmentId) document.querySelector("[data-count-nodriver]").textContent = d.total ? d.total.toLocaleString() : "";
    document.querySelector("[data-count]").textContent = d.total.toLocaleString() + " asset" + (d.total === 1 ? "" : "s");
    var body = ui.clear(document.querySelector("[data-nod-body]"));
    if (!d.items.length) body.appendChild(ui.emptyState("circle-check", state.q || state.departmentId ? "No asset matches." : "Every GPS asset has a driver.", 5));
    var canManage = global.ItsSession.can("assets.manage");
    d.items.forEach(function (a) {
      var last = a.lastDriver
        ? [el("span", { text: a.lastDriver.fullName + " · " + a.lastDriver.badge }), el("span", { className: "cell-sub", text: (END[a.lastDriver.endReason] || "ended") + " " + ui.formatDateTime(a.lastDriver.endedAt) + (a.lastDriver.endedBy ? " by " + a.lastDriver.endedBy : "") })]
        : [el("span", { className: "muted", text: "Never had a driver" })];
      body.appendChild(el("tr", { "data-nod-row": a.assetNo }, [
        el("td", {}, [assetLink(a)]), el("td", { text: a.model || "—" }), el("td", { text: a.department || "—" }), el("td", {}, last),
        el("td", { className: "table__actions" }, [canManage ? el("a", { className: "btn btn--secondary btn--small", href: "/admin/asset.html?id=" + encodeURIComponent(a.assetId), text: "Assign driver" }) : null]),
      ]));
    });
  }

  function selectTab(name) {
    document.querySelectorAll("[data-tab]").forEach(function (t) { t.setAttribute("aria-selected", String(t.getAttribute("data-tab") === name)); });
    document.querySelectorAll("[data-panel]").forEach(function (p) { p.hidden = p.getAttribute("data-panel") !== name; });
  }

  global.addEventListener("its:ready", async function () {
    var params = new URLSearchParams(global.location.search);
    var sel = document.querySelector("[data-dept]");
    try {
      (await global.ItsApi.get("/api/admin/departments")).forEach(function (x) { sel.appendChild(el("option", { value: x.id, text: x.name })); });
    } catch (e) { /* filter stays on All */ }
    if (params.get("departmentId")) { sel.value = params.get("departmentId"); state.departmentId = sel.value; }
    sel.addEventListener("change", function () { state.departmentId = sel.value; loadNoDriver().catch(function (err) { ui.toast(ui.errorText(err), "danger"); }); });
    document.querySelectorAll("[data-tab]").forEach(function (t) { t.addEventListener("click", function () { selectTab(t.getAttribute("data-tab")); }); });
    document.querySelector("[data-dup-search]").addEventListener("input", function (e) { state.dupQ = e.target.value.trim(); if (dupData) renderDuplicates(dupData); });
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) { state.q = e.target.value.trim(); loadNoDriver().catch(function () {}); }, 300));
    if (params.get("tab") === "nodriver") selectTab("nodriver");
    loadDuplicates().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
    loadNoDriver().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
    // The No Driver tab count is for all assets, whatever the filter.
    if (state.departmentId) global.ItsApi.get("/api/admin/drivers/no-driver").then(function (d) { document.querySelector("[data-count-nodriver]").textContent = d.total ? d.total.toLocaleString() : ""; }).catch(function () {});
  });
})(window, document);
