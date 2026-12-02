/* FMS Updates (mockup). Requires fms.confirm (Operators and the System Administrator).
   Each approved GPS / Dashcam installation, replacement or removal, and each driver or
   department change, waits here until someone confirms it was entered in the FMS. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var state = { status: "waiting", q: "", page: 1 };
  var seq = 0;
  var TONE = { gps: "neutral", dashcam: "brand", asset: "warning" };

  function days(since) {
    var n = Math.floor((Date.now() - new Date(since).getTime()) / 86400000);
    return n <= 0 ? "new today" : n + " day" + (n === 1 ? "" : "s") + " waiting";
  }

  function renderStats(s) {
    var box = ui.clear(document.querySelector("[data-stats]"));
    box.appendChild(ui.stat("clock", s.waiting.toLocaleString(), s.waiting ? "Waiting for FMS update · oldest " + days(s.oldest_waiting) : "Waiting for FMS update · the FMS is up to date", s.waiting ? "amber" : "green"));
    box.appendChild(ui.stat("circle-check", s.confirmed_this_month.toLocaleString(), "Confirmed this month (all operators)", "green"));
    box.appendChild(el("div", { className: "stat fms-stats__what" }, [el("div", {}, [
      el("div", { className: "stat__label", text: "What creates a task" }),
      el("div", { className: "fms-stats__list", text: "GPS installation / replacement / removal · Dashcam installation / replacement / removal · Driver change · Department / project change" }),
    ])]));
  }

  function render(data) {
    renderStats(data.stats);
    document.querySelector("[data-count]").textContent = data.total.toLocaleString() + " shown";
    var body = ui.clear(document.querySelector("[data-body]"));
    if (!data.items.length) {
      body.appendChild(ui.emptyState("circle-check", state.q ? "No entries match." : state.status === "waiting" ? "Nothing waiting — the FMS is up to date." : "No entries yet.", 6));
      return;
    }
    data.items.forEach(function (t) {
      var status = t.status === "confirmed"
        ? el("td", {}, [ui.badge("FMS updated", "success"), el("span", { className: "cell-sub", text: "by " + (t.confirmedBy || "—") + " · " + ui.formatDateTime(t.confirmedAt) }), t.confirmNote ? el("span", { className: "cell-sub", text: t.confirmNote }) : null])
        : el("td", {}, [ui.badge("Waiting", "warning"), el("span", { className: "cell-sub", text: days(t.createdAt) })]);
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
      acc.push(el("dd", { className: /IMEI|ICCID|Serial|AI camera/.test(r[0]) ? "mono" : null, text: r[1] }));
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
    var d = ui.openDialog({
      title: t.typeLabel + " · " + t.assetNo,
      icon: "refresh-cw",
      submitLabel: t.status === "waiting" ? "Confirm FMS updated" : null,
      cancelLabel: "Close",
      onSubmit: t.status === "waiting" ? async function () {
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
    var me = global.ItsSession.principal ? global.ItsSession.principal.displayName : "you";
    d.body.appendChild(el("div", { className: "fms-confirm" }, [
      el("div", { className: "fms-confirm__title", text: "Confirm the FMS has been updated" }),
      ui.field("FMS reference / note (optional)", note),
      el("label", { className: "fms-confirm__check" }, [check, el("span", { text: "I have entered this change in the FMS." })]),
      el("p", { className: "field__hint", text: "This will be logged as updated by " + me + " on " + ui.formatDateTime(new Date().toISOString()) + "." }),
    ]));
  }

  async function load() {
    var mine = ++seq;
    var p = new URLSearchParams({ status: state.status, page: String(state.page) });
    if (state.q) p.set("q", state.q);
    var data = await global.ItsApi.get("/api/admin/fms?" + p.toString());
    if (mine !== seq) return;
    render(data);
    ui.pager(document.querySelector("[data-pager]"), data.page, data.pageSize, data.total, function (n) { state.page = n; reload(); });
  }
  function reload() { load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); }); }

  global.addEventListener("its:ready", function () {
    document.querySelectorAll("[data-status]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.status = b.getAttribute("data-status");
        state.page = 1;
        document.querySelectorAll("[data-status]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        reload();
      });
    });
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) {
      state.q = e.target.value.trim();
      state.page = 1;
      reload();
    }, 300));
    reload();
  });
})(window, document);
