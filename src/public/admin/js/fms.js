/* FMS Updates (mockup). Viewing needs fms.view; the Confirm form needs fms.confirm (View Only users
   see the details without it); Return to Approval needs operations.return.
   Each approved GPS / Dashcam installation, replacement or removal, and each driver or
   department change, waits here until someone confirms it was entered in the FMS. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var state = { status: "waiting", kind: "", q: "", page: 1 };
  var KIND_LABEL = { "": "All types", installation: "Installations (from Approvals)", driver: "Driver changes", department: "Department / project changes" };
  var seq = 0;
  var TONE = { gps: "neutral", dashcam: "brand", asset: "warning" };

  function days(since) {
    var n = Math.floor((Date.now() - new Date(since).getTime()) / 86400000);
    return n <= 0 ? "new today" : n + " day" + (n === 1 ? "" : "s") + " waiting";
  }

  // A stat card as a button: picks its tab (if any) and scrolls down to the list.
  function linkCard(card, status) {
    var b = el("button", { type: "button", className: card.className + " stat--link", title: "Show in the list below" });
    while (card.firstChild) b.appendChild(card.firstChild);
    b.addEventListener("click", function () {
      if (status && status !== state.status) setStatus(status);
      document.querySelector("[data-list-card]").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return b;
  }

  function renderStats(s) {
    var box = ui.clear(document.querySelector("[data-stats]"));
    box.appendChild(linkCard(ui.stat("clock", s.waiting.toLocaleString(), s.waiting ? "Waiting for FMS update · oldest " + days(s.oldest_waiting) : "Waiting for FMS update · the FMS is up to date", s.waiting ? "amber" : "green"), "waiting"));
    box.appendChild(linkCard(ui.stat("circle-check", s.confirmed_this_month.toLocaleString(), "Confirmed this month (all operators)", "green"), "confirmed"));
    box.appendChild(linkCard(el("div", { className: "stat fms-stats__what" }, [el("div", {}, [
      el("div", { className: "stat__label", text: "What creates a task" }),
      el("div", { className: "fms-stats__list", text: "GPS installation / replacement / removal · Dashcam installation / replacement / removal · Driver change · Department / project change" }),
    ])]), null));
  }

  function setStatus(status) {
    state.status = status;
    state.page = 1;
    document.querySelectorAll("[data-status]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.getAttribute("data-status") === status)); });
    reload();
  }

  // Waiting counts per type in the filter, so the operator sees where the work is.
  function renderKinds(s) {
    var n = { installation: s.waiting_installation, driver: s.waiting_driver, department: s.waiting_department };
    document.querySelectorAll("[data-kind] option").forEach(function (o) {
      o.textContent = KIND_LABEL[o.value] + (o.value && n[o.value] ? " · " + n[o.value] + " waiting" : "");
    });
  }

  function render(data) {
    renderStats(data.stats);
    renderKinds(data.stats);
    document.querySelector("[data-count]").textContent = data.total.toLocaleString() + " shown";
    var body = ui.clear(document.querySelector("[data-body]"));
    if (!data.items.length) {
      body.appendChild(ui.emptyState("circle-check", state.q ? "No entries match." : state.kind ? (state.status === "waiting" ? "No " + KIND_LABEL[state.kind].toLowerCase() + " waiting." : "No " + KIND_LABEL[state.kind].toLowerCase() + " yet.") : state.status === "waiting" ? "Nothing waiting — the FMS is up to date." : "No entries yet.", 6));
      return;
    }
    data.items.forEach(function (t) {
      var status;
      if (t.status === "confirmed") status = el("td", {}, [ui.badge("FMS updated", "success"), el("span", { className: "cell-sub", text: "by " + (t.confirmedBy || "—") + " · " + ui.formatDateTime(t.confirmedAt) }), t.confirmNote ? el("span", { className: "cell-sub", text: t.confirmNote }) : null]);
      else if (t.status === "cancelled") status = el("td", {}, [ui.badge("Cancelled", "neutral"), el("span", { className: "cell-sub", text: "operation reversed by " + (t.cancelledBy || "—") })]);
      else if (t.status === "superseded") status = el("td", {}, [ui.badge("Replaced", "neutral"), el("span", { className: "cell-sub", text: t.supersededBy ? "by " + t.supersededBy + " (newer driver change)" : "a later change undid it" })]);
      else if (t.status === "returned") status = el("td", {}, [ui.badge("Returned to approver", "info"), el("span", { className: "cell-sub", text: "by " + (t.returned ? t.returned.by + " · " + ui.formatDateTime(t.returned.at) : "—") })]);
      else status = el("td", {}, [ui.badge("Waiting", "warning"), el("span", { className: "cell-sub", text: days(t.createdAt) })]);
      var btn = el("button", { type: "button", className: "btn btn--secondary btn--small", "data-fms": t.reference, text: "Show details" });
      btn.addEventListener("click", function () { openTask(t.id); });
      body.appendChild(el("tr", { "data-fms-row": t.reference }, [
        el("td", {}, [ui.badge(t.typeLabel, TONE[t.category]), el("span", { className: "cell-sub mono", text: t.reference })]),
        el("td", { className: "mono nowrap" }, [el("a", { className: "link", href: "/admin/asset.html?id=" + encodeURIComponent(t.assetId), text: t.assetNo })]),
        el("td", { className: "cell-wrap fms-what", text: t.what }),
        el("td", {}, [el("span", { text: t.triggeredBy }), el("span", { className: "cell-sub", text: ui.formatDateTime(t.createdAt) + (t.transactionReference ? " · " + t.transactionReference : "") })]),
        status,
        el("td", { className: "table__actions" }, [btn]),
      ]));
    });
  }

  function kv(rows) {
    return el("dl", { className: "kv-list" }, rows.reduce(function (acc, r) {
      acc.push(el("dt", { text: r[0] }));
      acc.push(el("dd", { className: /IMEI|ICCID|Serial|AI camera|Badge|ID number|Phone/.test(r[0]) ? "mono" : null, text: r[1] }));
      return acc;
    }, []));
  }

  async function openTask(id) {
    var t;
    try {
      t = await global.ItsApi.get("/api/admin/fms/" + id);
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
      return;
    }
    var note = el("input", { className: "input", maxlength: "300", placeholder: "e.g. unit re-mapped in FMS, ticket 4471", "data-field": "note" });
    var check = el("input", { type: "checkbox", "data-field": "confirm" });
    var canConfirm = t.status === "waiting" && global.ItsSession.can("fms.confirm");
    var d = ui.openDialog({
      title: t.typeLabel + " · " + t.assetNo,
      icon: "refresh-cw",
      submitLabel: canConfirm ? "Confirm FMS updated" : null,
      cancelLabel: "Close",
      onSubmit: canConfirm ? async function () {
        if (!check.checked) throw new Error("Tick “I have entered this change in the FMS” first.");
        await global.ItsApi.post("/api/admin/fms/" + id + "/confirm", { note: note.value.trim() });
        ui.toast("FMS update confirmed — kept in the log");
        reload();
      } : null,
    });
    d.dialog.classList.add("dialog--wide");
    var info = [["Reference", t.reference]];
    if (t.technician) info.push(["Technician", t.technician]);
    if (t.performedAt) info.push(["Performed", ui.formatDateTime(t.performedAt)]);
    info.push([/^Approved/.test(t.triggeredBy) ? "Approved" : "Changed", t.triggeredBy.replace(/^(Approved|Changed) by /, "by ") + " · " + ui.formatDateTime(t.createdAt)]);
    if (t.transactionReference) info.push(["Operation", t.transactionReference + (t.photos ? " · " + t.photos + " photo" + (t.photos === 1 ? "" : "s") + " (see Approvals)" : "")]);
    d.body.appendChild(kv(info));
    d.body.appendChild(el("div", { className: "compare" }, [
      el("div", { className: "compare__slot" }, [el("h4", { text: "Before" }), t.before.length ? kv(t.before) : el("p", { className: "muted", text: "Nothing installed for this category" })]),
      el("div", { className: "compare__arrow", "aria-hidden": "true", text: "→" }),
      el("div", { className: "compare__slot compare__slot--new" }, [el("h4", { text: "After (enter this in FMS)" }), t.after.length ? kv(t.after) : el("p", { text: t.what })]),
    ]));
    if (t.dispositions.length) d.body.appendChild(el("div", { className: "chip-row review__disp" }, t.dispositions.map(function (x) { return ui.badge(x[0] + " → " + x[1], "warning"); })));
    if (t.notes) {
      d.body.appendChild(el("div", { className: "dialog__section", text: "Technician notes" }));
      d.body.appendChild(el("p", { text: t.notes }));
    }
    if (t.status === "confirmed") {
      d.body.appendChild(el("div", { className: "inline-alert inline-alert--success inline-alert--spaced" }, [ui.icon("circle-check"), el("p", {}, [el("strong", { text: "FMS updated by " + (t.confirmedBy || "—") }), " on " + ui.formatDateTime(t.confirmedAt) + (t.confirmNote ? " · " + t.confirmNote : "")])]));
      return;
    }
    if (t.status === "cancelled") {
      d.body.appendChild(el("div", { className: "inline-alert inline-alert--info inline-alert--spaced" }, [ui.icon("info"), el("p", {}, [el("strong", { text: "The approver (" + (t.cancelledBy || "—") + ") reversed this operation" }), " on " + ui.formatDateTime(t.cancelledAt) + ". Nothing to update in the FMS."])]));
      return;
    }
    if (t.status === "superseded") {
      d.body.appendChild(el("div", { className: "inline-alert inline-alert--info inline-alert--spaced" }, [ui.icon("info"), el("p", {}, t.supersededBy
        ? [el("strong", { text: "Replaced by " + t.supersededBy }), " on " + ui.formatDateTime(t.supersededAt) + ": the driver changed again before this was entered. Enter only the newest update in the FMS."]
        : [el("strong", { text: "No longer needed" }), " since " + ui.formatDateTime(t.supersededAt) + ": a later change put the driver back as it was. Nothing to update in the FMS."])]));
      return;
    }
    if (t.status === "returned") {
      d.body.appendChild(el("div", { className: "inline-alert inline-alert--warning inline-alert--spaced" }, [ui.icon("undo-2"), el("p", {}, [el("strong", { text: "Returned to the approver by " + (t.returned ? t.returned.by : "—") }), (t.returned ? " on " + ui.formatDateTime(t.returned.at) + ": “" + t.returned.reason + "”" : "") + ". Waiting for the approver’s decision."])]));
      return;
    }
    // Return to Approval (CR-5): approved GPS / Dashcam operations, while waiting; needs operations.return.
    if (t.returnable && global.ItsSession.can("operations.return")) {
      var back = el("button", { type: "button", className: "btn btn--danger-outline dialog__actions-start", "data-fms-return": "", text: "↩ Return to Approval" });
      back.addEventListener("click", function () { d.close(); openReturn(t); });
      var actions = d.dialog.querySelector(".dialog__actions");
      actions.insertBefore(back, actions.firstChild);
    }
    if (!canConfirm) return;
    var me = global.ItsSession.principal ? global.ItsSession.principal.displayName : "you";
    d.body.appendChild(el("div", { className: "fms-confirm" }, [
      el("div", { className: "fms-confirm__title", text: "Confirm the FMS has been updated" }),
      ui.field("FMS reference / note (optional)", note),
      el("label", { className: "fms-confirm__check" }, [check, el("span", { text: "I have entered this change in the FMS." })]),
      el("p", { className: "field__hint", text: "This will be logged as updated by " + me + " on " + ui.formatDateTime(new Date().toISOString()) + "." }),
    ]));
  }

  function openReturn(t) {
    var reason = el("textarea", { className: "input", rows: "3", maxlength: "300", placeholder: "e.g. Wrong SIM recorded — the label on the truck shows …9530", "data-field": "reason" });
    var d = ui.openDialog({
      title: "Return to Approval",
      icon: "undo-2",
      submitLabel: "↩ Return to approver",
      onSubmit: async function () {
        if (reason.value.trim().length < 3) throw new Error("Say what is wrong (at least 3 characters).");
        await global.ItsApi.post("/api/admin/fms/" + t.id + "/return", { reason: reason.value.trim() });
        ui.toast(t.transactionReference + " returned to the approver");
        reload();
      },
    });
    d.body.appendChild(el("p", { className: "muted", text: t.typeLabel + " · Asset " + t.assetNo + " · " + (t.transactionReference || "") }));
    d.body.appendChild(ui.field("What is wrong?", reason));
    d.body.appendChild(el("p", { className: "field__hint", text: "Nothing changes on the asset now. The approver decides whether to reverse the operation." }));
    setTimeout(function () { reason.focus(); }, 50);
  }

  async function load() {
    var mine = ++seq;
    var p = new URLSearchParams({ status: state.status, page: String(state.page) });
    if (state.q) p.set("q", state.q);
    if (state.kind) p.set("kind", state.kind);
    var data = await global.ItsApi.get("/api/admin/fms?" + p.toString());
    if (mine !== seq) return;
    render(data);
    ui.pager(document.querySelector("[data-pager]"), data.page, data.pageSize, data.total, function (n) { state.page = n; reload(); });
  }
  function reload() {
    load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
    if (global.ItsRefreshNavCounts) global.ItsRefreshNavCounts();
  }

  global.addEventListener("its:ready", function () {
    document.querySelectorAll("[data-status]").forEach(function (b) {
      b.addEventListener("click", function () { setStatus(b.getAttribute("data-status")); });
    });
    document.querySelector("[data-kind]").addEventListener("change", function (e) {
      state.kind = e.target.value;
      state.page = 1;
      reload();
    });
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) {
      state.q = e.target.value.trim();
      state.page = 1;
      reload();
    }, 300));
    reload();
  });
})(window, document);
