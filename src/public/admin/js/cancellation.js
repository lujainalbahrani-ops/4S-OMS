/* Cancellation Batches (mockup "Cancellation Batches"). Viewing needs cancellation.view; creating
   and moving batches needs cancellation.manage (System Administrator by default). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var TONE = { draft: "neutral", exported: "warning", sent_to_iot: "info", confirmed: "success", cancelled: "danger" };
  var STEP = { draft: 1, exported: 2, sent_to_iot: 3, confirmed: 4, cancelled: 0 };
  var canManage = false;
  var waitingCount = 0;

  function pipe(status) {
    var n = STEP[status];
    return el("span", { className: "pipe", title: "Draft → Exported → Sent to IOT → Confirmed" }, [1, 2, 3, 4].map(function (k) {
      return el("i", { className: status === "confirmed" ? "pipe--ok" : k <= n ? "pipe--on" : "" });
    }));
  }

  /** Download the Excel file (the first export freezes the batch). */
  async function download(b) {
    var res = await fetch("/api/admin/cancellation-batches/" + b.id + "/export", { method: "POST", credentials: "same-origin", headers: { Accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } });
    if (!res.ok) {
      var body = null;
      try { body = await res.json(); } catch (e) { /* not JSON */ }
      throw new Error((body && body.message) || "The export failed (" + res.status + ")");
    }
    var blob = await res.blob();
    var a = el("a", { href: URL.createObjectURL(blob), download: b.batchNo + " - Public SIMs for cancellation.xlsx" });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  function renderStats(s) {
    waitingCount = s.waiting;
    var box = ui.clear(document.querySelector("[data-stats]"));
    box.appendChild(ui.stat("card-sim", s.still_installed.toLocaleString(), "Public SIMs still installed · replace them first", s.still_installed ? "amber" : null));
    box.appendChild(ui.stat("clock", s.waiting.toLocaleString(), "Removed, waiting for a batch", s.waiting ? "amber" : "green"));
    box.appendChild(ui.stat("file-spreadsheet", s.in_preparation.toLocaleString(), "In a draft or exported batch"));
    box.appendChild(ui.stat("circle-check", (s.sent + s.confirmed).toLocaleString(), "Sent to IOT · " + s.confirmed.toLocaleString() + " cancellation confirmed", "green"));
    document.querySelector("[data-new-label]").textContent = "New batch from Public SIMs (" + s.waiting.toLocaleString() + " waiting)";
    document.querySelector("[data-new]").disabled = !s.waiting;
  }

  function render(d) {
    renderStats(d.stats);
    var body = ui.clear(document.querySelector("[data-body]"));
    if (!d.items.length) body.appendChild(ui.emptyState("ban", "No batch yet.", 8));
    d.items.forEach(function (b) {
      var open = el("button", { type: "button", className: "btn btn--secondary btn--small", "data-open-batch": b.batchNo, text: "Open" });
      open.addEventListener("click", function () { openBatch(b.id); });
      body.appendChild(el("tr", { "data-batch-row": b.batchNo }, [
        el("td", { className: "mono", text: b.batchNo }),
        el("td", { className: "num" }, [el("span", { text: b.sims.toLocaleString() }), el("span", { className: "cell-sub", text: b.gps + " GPS · " + b.dashcam + " Dashcam" })]),
        el("td", {}, [el("span", { className: "nowrap", text: ui.formatDateTime(b.createdAt) }), el("span", { className: "cell-sub", text: b.createdBy || "" })]),
        el("td", {}, [pipe(b.status)]),
        el("td", { className: "nowrap", text: b.sentAt ? ui.formatDate(b.sentAt) : "—" }),
        el("td", { text: b.confirmedAt ? ui.formatDate(b.confirmedAt) + (b.iotReference ? " · ref " + b.iotReference : "") : "—" }),
        el("td", {}, [ui.badge(b.statusLabel, TONE[b.status]), b.status === "cancelled" && b.notes ? el("span", { className: "cell-sub", text: b.notes }) : null]),
        el("td", { className: "table__actions" }, [open]),
      ]));
    });
  }

  async function load() {
    render(await global.ItsApi.get("/api/admin/cancellation-batches"));
  }
  function reload() { load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); }); }

  async function createBatch() {
    var d = ui.openDialog({
      title: "New cancellation batch",
      icon: "ban",
      submitLabel: "Create draft batch",
      onSubmit: async function () {
        var b = await global.ItsApi.post("/api/admin/cancellation-batches", {});
        ui.toast(b.batchNo + " created with " + b.sims + " SIMs");
        reload();
        setTimeout(function () { openBatch(b.id); }, 50);
      },
    });
    d.body.appendChild(el("p", { text: "All " + waitingCount.toLocaleString() + " Public SIMs that have been removed and are in no other batch go into a new draft. You can take SIMs out before exporting." }));
  }

  function action(label, cls, fn) {
    return el("button", { type: "button", className: "btn " + cls, text: label, onclick: fn });
  }

  async function openBatch(id) {
    var b;
    try {
      b = await global.ItsApi.get("/api/admin/cancellation-batches/" + id);
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
      return;
    }
    var d = ui.openDialog({ title: "Batch " + b.batchNo, icon: "ban", cancelLabel: "Close" });
    d.dialog.classList.add("dialog--wide");
    var refresh = function () { d.close(); reload(); openBatch(id); };
    var run = async function (fn, message) {
      try {
        await fn();
        if (message) ui.toast(message);
        refresh();
      } catch (err) {
        ui.toast(ui.errorText(err), "danger");
      }
    };
    d.body.appendChild(el("div", { className: "cons-toolbar" }, [
      ui.badge(b.statusLabel, TONE[b.status]), pipe(b.status),
      el("span", { className: "muted", text: b.sims + " SIMs · " + b.gps + " GPS · " + b.dashcam + " Dashcam · created " + ui.formatDateTime(b.createdAt) + (b.createdBy ? " by " + b.createdBy : "") }),
    ]));
    if (b.sentAt || b.confirmedAt) {
      d.body.appendChild(el("p", { className: "field__hint", text: (b.sentAt ? "Sent to IOT on " + ui.formatDate(b.sentAt) + ". " : "") + (b.confirmedAt ? "Cancellation confirmed on " + ui.formatDate(b.confirmedAt) + (b.iotReference ? " (IOT reference " + b.iotReference + ")" : "") + "." : "") }));
    }

    // Actions by status (cancellation.manage only).
    if (canManage) {
      var acts = [];
      if (b.status === "draft") {
        if (waitingCount) acts.push(action("Add waiting SIMs (" + waitingCount + ")", "btn--secondary btn--small", function () { run(function () { return global.ItsApi.post("/api/admin/cancellation-batches/" + id + "/sims", {}); }, "Waiting SIMs added"); }));
        acts.push(action("Export Excel (freezes the batch)", "btn--primary btn--small", function () { run(function () { return download(b); }, b.batchNo + " exported — its contents are now frozen"); }));
      }
      if (b.status === "exported" || b.status === "sent_to_iot" || b.status === "confirmed") {
        acts.push(action("Download Excel again", "btn--secondary btn--small", function () { download(b).catch(function (err) { ui.toast(ui.errorText(err), "danger"); }); }));
      }
      if (b.status === "exported") acts.push(action("Mark as sent to IOT…", "btn--primary btn--small", function () { d.close(); openSent(b); }));
      if (b.status === "sent_to_iot") acts.push(action("Confirm cancellation…", "btn--primary btn--small", function () { d.close(); openConfirm(b); }));
      if (b.status === "draft" || b.status === "exported") acts.push(action("Cancel batch…", "btn--danger-outline btn--small", function () { d.close(); openCancel(b); }));
      if (acts.length) d.body.appendChild(el("div", { className: "cb-actions" }, acts));
    }

    var rows = b.items.map(function (s) {
      var remove = canManage && b.status === "draft"
        ? action("Take out", "btn--ghost btn--small", function () { run(function () { return global.ItsApi.del("/api/admin/cancellation-batches/" + id + "/sims/" + s.simId); }, s.iccid + " taken out"); })
        : null;
      return el("tr", { "data-batch-sim": s.iccid }, [
        el("td", { className: "mono nowrap", text: s.iccid }),
        el("td", { className: "mono nowrap", text: s.msisdn || "–" }),
        el("td", { text: s.category === "gps" ? "GPS" : "Dashcam" }),
        el("td", { text: s.providerStatus === "active" ? "Active" : "Inactive" }),
        el("td", {}, s.lastAsset ? [el("span", { className: "mono", text: s.lastAsset }), el("span", { className: "cell-sub", text: s.removedOn ? "removed " + ui.formatDate(s.removedOn) : "" })] : [el("span", { className: "muted", text: "Never installed" })]),
        el("td", { className: "table__actions" }, [remove]),
      ]);
    });
    d.body.appendChild(el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact" }, [
      el("thead", {}, [el("tr", {}, ["SIM Card (ICCID)", "SIM No", "SIM", "Provider status", "Last installed on", ""].map(function (h) { return el("th", { text: h }); }))]),
      el("tbody", {}, rows.length ? rows : [ui.emptyState("card-sim", "No SIMs in this batch.", 6)]),
    ])]));
  }

  function dateInput() {
    var i = el("input", { className: "input", type: "date" });
    var t = new Date();
    i.value = t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0");
    return i;
  }

  function openSent(b) {
    var day = dateInput();
    var d = ui.openDialog({
      title: "Mark " + b.batchNo + " as sent to IOT",
      icon: "upload",
      submitLabel: "Mark as sent",
      onSubmit: async function () {
        await global.ItsApi.post("/api/admin/cancellation-batches/" + b.id + "/sent", { sentAt: day.value });
        ui.toast(b.batchNo + " sent to IOT");
        reload();
      },
    });
    d.body.appendChild(ui.field("Sent on", day));
  }

  function openConfirm(b) {
    var day = dateInput();
    var ref = el("input", { className: "input", maxlength: "80", placeholder: "e.g. IOT-55102" });
    var d = ui.openDialog({
      title: "Confirm cancellation of " + b.batchNo,
      icon: "circle-check",
      submitLabel: "Confirm cancellation",
      onSubmit: async function () {
        await global.ItsApi.post("/api/admin/cancellation-batches/" + b.id + "/confirm", { confirmedAt: day.value, iotReference: ref.value.trim() });
        ui.toast(b.batchNo + " — cancellation confirmed");
        reload();
      },
    });
    d.body.appendChild(el("p", { className: "field__hint", text: "IOT has cancelled the " + b.sims + " SIMs. The SIM status stays Public; the SIM list shows the confirmed batch." }));
    d.body.appendChild(ui.field("Confirmed on", day));
    d.body.appendChild(ui.field("IOT reference (optional)", ref));
  }

  function openCancel(b) {
    var reason = el("textarea", { className: "input", rows: "3", maxlength: "300", placeholder: "e.g. Prepared by mistake" });
    var d = ui.openDialog({
      title: "Cancel " + b.batchNo + "?",
      icon: "circle-x",
      submitLabel: "Cancel batch",
      onSubmit: async function () {
        if (reason.value.trim().length < 3) throw new Error("Give the reason (at least 3 characters).");
        await global.ItsApi.post("/api/admin/cancellation-batches/" + b.id + "/cancel", { reason: reason.value.trim() });
        ui.toast(b.batchNo + " cancelled — its SIMs are waiting for a batch again");
        reload();
      },
    });
    d.body.appendChild(el("p", { className: "field__hint", text: "The batch stays in the list as Cancelled and its SIMs can go into a new batch." }));
    d.body.appendChild(ui.field("Reason", reason));
  }

  // ---- SIMs cancelled before 4S-OMS (old workbook, Sprint 8 legacy import). Shown once there are some.
  var legacy = { page: 1, q: "", category: "", loaded: false };
  function legacyQuery() {
    var p = new URLSearchParams();
    if (legacy.q) p.set("q", legacy.q);
    if (legacy.category) p.set("category", legacy.category);
    return p;
  }
  async function loadLegacy() {
    var p = legacyQuery();
    p.set("page", String(legacy.page));
    var res = await global.ItsApi.get("/api/admin/legacy/cancelled-sims?" + p.toString());
    var card = document.querySelector("[data-legacy-card]");
    if (!legacy.loaded && !res.total && !legacy.q && !legacy.category) return;
    legacy.loaded = true;
    card.hidden = false;
    document.querySelector("[data-legacy-total]").textContent = res.total.toLocaleString() + " SIM" + (res.total === 1 ? "" : "s");
    document.querySelector("[data-legacy-export]").href = "/api/admin/legacy/cancelled-sims/export?" + legacyQuery().toString();
    var body = ui.clear(document.querySelector("[data-legacy-body]"));
    if (!res.items.length) body.appendChild(ui.emptyState("search", "No cancelled SIM matches.", 7));
    res.items.forEach(function (x) {
      body.appendChild(el("tr", {}, [
        el("td", { text: x.category === "gps" ? "GPS" : "Dashcam" }),
        el("td", { className: "mono", text: x.iccid }),
        el("td", { className: "mono", text: x.msisdn || "—" }),
        el("td", { text: x.simType || "—" }),
        el("td", { text: x.providerStatus || "—" }),
        el("td", { className: "nowrap", text: x.activatedOn ? ui.formatDate(x.activatedOn) : "—" }),
        el("td", {}, [el("span", { text: x.note || "—" }), x.comment ? el("span", { className: "cell-sub", text: x.comment }) : null]),
      ]));
    });
    ui.pager(document.querySelector("[data-legacy-pager]"), res.page, res.pageSize, res.total, function (n) { legacy.page = n; loadLegacy().catch(showLegacyError); });
  }
  function showLegacyError(err) { ui.toast(ui.errorText(err), "danger"); }
  function setupLegacy() {
    var q = document.querySelector("[data-legacy-q]");
    q.addEventListener("input", ui.debounce(function () { legacy.q = q.value.trim(); legacy.page = 1; loadLegacy().catch(showLegacyError); }, 300));
    var cat = document.querySelector("[data-legacy-cat]");
    cat.addEventListener("change", function () { legacy.category = cat.value; legacy.page = 1; loadLegacy().catch(showLegacyError); });
    loadLegacy().catch(showLegacyError);
  }

  global.addEventListener("its:ready", function () {
    setupLegacy();
    canManage = global.ItsSession.can("cancellation.manage");
    if (canManage) {
      var btn = document.querySelector("[data-new]");
      btn.hidden = false;
      btn.addEventListener("click", createBatch);
    }
    reload();
  });
})(window, document);
