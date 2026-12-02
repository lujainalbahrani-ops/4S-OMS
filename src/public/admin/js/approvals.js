/* Approvals (mockup: queue + detail). Requires operations.approve to open (System Administrator
   by default); the data needs operations.view. Read-only in Sprint 3: Approve / Reject arrive in
   Sprint 4. Photos come from private storage through the authenticated API. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var state = { status: "pending", q: "", page: 1, selected: null };
  var seq = 0;
  var CAT_TONE = { gps: "neutral", dashcam: "brand", weight_sensor: "warning", pwas: "success" };
  var STATUS = { pending: ["Waiting for review", "warning"], approved: ["Approved", "success"], rejected: ["Rejected", "danger"] };

  function kv(rows, t) {
    return el("dl", { className: "kv-list" }, rows.reduce(function (acc, r) {
      acc.push(el("dt", { text: r[0] }));
      if (r[0] === "Asset" && t) {
        // The asset number, linked to the asset profile when the asset exists (not for a new asset).
        acc.push(el("dd", {}, [
          t.asset ? el("a", { className: "link mono", href: "/admin/asset.html?id=" + encodeURIComponent(t.asset.id), text: r[1] }) : el("span", { className: "mono", text: r[1] }),
          t.newAsset ? el("span", { className: "muted", text: " (new asset)" }) : null,
        ]));
      } else {
        acc.push(el("dd", { className: /IMEI|ICCID|Serial|AI camera/.test(r[0]) ? "mono" : null, text: r[1] }));
      }
      return acc;
    }, []));
  }

  function renderQueue(data) {
    ["pending", "approved", "rejected"].forEach(function (s) { document.querySelector("[data-count-" + s + "]").textContent = data.counts[s] ? data.counts[s].toLocaleString() : ""; });
    var box = ui.clear(document.querySelector("[data-queue]"));
    if (!data.items.length) {
      box.appendChild(el("p", { className: "muted queue__empty", text: state.q ? "No operation matches." : state.status === "pending" ? "Nothing is waiting for review." : "None yet." }));
      return;
    }
    data.items.forEach(function (t) {
      var b = el("button", { type: "button", className: "queue__item" + (state.selected === t.id ? " queue__item--on" : ""), "data-tx": t.reference }, [
        el("div", { className: "queue__row" }, [el("span", { className: "mono queue__ref", text: t.reference }), ui.badge(t.categoryLabel, CAT_TONE[t.category])]),
        el("div", { className: "queue__what" }, [t.operationLabel + " · ", el("span", { className: "mono", text: t.assetNo }), t.newAsset ? el("span", { className: "muted", text: " (new asset)" }) : null]),
        el("div", { className: "queue__meta", text: t.technician + " · " + ui.formatDateTime(t.submittedAt) }),
      ]);
      b.addEventListener("click", function () { select(t.id); });
      box.appendChild(b);
    });
  }

  async function select(id) {
    state.selected = id;
    document.querySelectorAll(".queue__item").forEach(function (x) { x.classList.toggle("queue__item--on", false); });
    var box = ui.clear(document.querySelector("[data-detail]"));
    box.appendChild(el("div", { className: "card__body" }, [el("p", { className: "muted", text: "Loading…" })]));
    try {
      var t = await global.ItsApi.get("/api/admin/transactions/" + id);
      if (state.selected !== id) return;
      renderDetail(t);
      document.querySelectorAll(".queue__item").forEach(function (x) { x.classList.toggle("queue__item--on", x.getAttribute("data-tx") === t.reference); });
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
    }
  }

  function renderDetail(t) {
    var box = ui.clear(document.querySelector("[data-detail]"));
    var st = STATUS[t.status];
    box.appendChild(el("div", { className: "card__head" }, [
      el("div", {}, [
        el("div", { className: "review__title" }, [t.operationLabel + " ", ui.badge(t.categoryLabel, CAT_TONE[t.category])]),
        el("div", { className: "review__sub" }, [el("span", { className: "mono", text: t.reference }), " · Asset ", t.asset ? el("a", { className: "link mono", href: "/admin/asset.html?id=" + encodeURIComponent(t.asset.id), text: t.asset.assetNo }) : el("span", { className: "mono", text: t.assetNo })]),
      ]),
      ui.badge(st[0], st[1]),
    ]));
    var body = el("div", { className: "card__body" });
    // Asset = the asset number (links to the profile); its model is shown on its own row.
    var facts = [["Technician", t.technician], ["Asset", t.assetNo], ["Performed", ui.formatDateTime(t.performedAt)], ["Submitted", ui.formatDateTime(t.submittedAt)], ["Ownership", t.ownership === "rental" ? "Rental asset" : "Company asset"]];
    if (t.asset && t.asset.description) facts.splice(2, 0, ["Asset model", t.asset.description]);
    body.appendChild(kv(facts, t));
    if (t.newAssetInfo) {
      var n = t.newAssetInfo;
      body.appendChild(el("div", { className: "inline-alert inline-alert--info inline-alert--spaced" }, [ui.icon("info"), el("p", {}, [
        el("strong", { text: n.reason + " " + n.assetNo }), " — created when this operation is approved. Type: " + (n.type || "not given") + " · Chassis (last 5): " + n.chassisLast5 + " · Plate: " + (n.plate || "not given") + ".",
      ])]));
    }
    body.appendChild(el("div", { className: "compare" }, [
      el("div", { className: "compare__slot" }, [el("h4", { text: "Current (when submitted)" }), t.before.length ? kv(t.before) : el("p", { className: "muted", text: "Nothing installed for this category" })]),
      el("div", { className: "compare__arrow", "aria-hidden": "true", text: "→" }),
      el("div", { className: "compare__slot compare__slot--new" }, [el("h4", { text: "After approval" }), kv(t.after)]),
    ]));
    if (t.dispositions.length) {
      body.appendChild(el("div", { className: "chip-row review__disp" }, t.dispositions.map(function (d) { return ui.badge(d[0] + " → " + d[1], "warning"); })));
    }
    body.appendChild(el("div", { className: "dialog__section", text: "Photos (" + t.photos.length + ")" }));
    body.appendChild(el("div", { className: "photo-grid" }, t.photos.map(function (p, i) {
      var src = "/api/admin/transactions/" + encodeURIComponent(t.id) + "/photos/" + encodeURIComponent(p.id);
      return el("a", { className: "photo-grid__item", href: src, target: "_blank", rel: "noopener", title: "Open photo " + (i + 1) }, [el("img", { src: src, alt: "Photo " + (i + 1) + " of " + t.reference, loading: "lazy" })]);
    })));
    body.appendChild(el("div", { className: "dialog__section", text: "Technician notes" }));
    body.appendChild(el("p", { className: t.notes ? "" : "muted", text: t.notes || "No notes." }));
    if (t.status === "pending") {
      body.appendChild(el("div", { className: "inline-alert inline-alert--info inline-alert--spaced" }, [ui.icon("lock"), el("p", { text: "The selected inventory is reserved. Validity is re-checked at the moment of approval." })]));
    } else {
      var decided = (t.status === "approved" ? "Approved" : "Rejected") + " by " + (t.decidedBy || "—") + " on " + ui.formatDateTime(t.decidedAt);
      var parts = [el("strong", { text: decided })];
      if (t.decisionReason) parts.push(" — “" + t.decisionReason + "”");
      if (t.fmsReference) parts.push(" · FMS Updates task " + t.fmsReference);
      body.appendChild(el("div", { className: "inline-alert inline-alert--spaced " + (t.status === "approved" ? "inline-alert--success" : "inline-alert--danger") }, [ui.icon(t.status === "approved" ? "circle-check" : "circle-x"), el("p", {}, parts)]));
    }
    box.appendChild(body);
    if (t.status === "pending") {
      var actions = el("div", { className: "dialog__actions review__actions" });
      if (global.ItsSession.can("operations.approve")) {
        actions.appendChild(el("button", { type: "button", className: "btn btn--danger-outline", "data-reject": "", text: "Reject…", onclick: function () { openReject(t); } }));
        actions.appendChild(el("button", { type: "button", className: "btn btn--primary", "data-approve": "", text: "Approve & apply changes", onclick: function () { openApprove(t); } }));
      } else {
        actions.appendChild(el("span", { className: "muted", text: "Viewing only — approving needs the approval permission." }));
      }
      box.appendChild(actions);
    }
  }

  function afterDecision(t, message) {
    ui.toast(message);
    state.selected = null;
    reload();
  }

  function openApprove(t) {
    var d = ui.openDialog({
      title: "Approve " + t.reference + "?",
      icon: "circle-check",
      submitLabel: "Approve & apply changes",
      onSubmit: async function () {
        var r = await global.ItsApi.post("/api/admin/transactions/" + t.id + "/approve", {});
        afterDecision(r, t.reference + " approved — changes applied" + (r.fmsReference ? "; FMS Updates task " + r.fmsReference + " created" : ""));
      },
    });
    d.body.appendChild(el("p", { text: t.operationLabel + " · " + t.categoryLabel + " · Asset " + t.assetNo + (t.newAssetInfo ? " (the asset is created now)" : "") }));
    d.body.appendChild(el("p", { className: "field__hint", text: "In one step the asset, devices and SIMs are updated as shown under After approval, the reserved items are released and the change is recorded in the audit log. If the asset changed since the technician submitted, approval is refused." }));
  }

  function openReject(t) {
    var reason = el("textarea", { className: "input", rows: "3", maxlength: "300", placeholder: "e.g. Photo of the SIM label is missing", "data-field": "reason" });
    var d = ui.openDialog({
      title: "Reject " + t.reference,
      icon: "circle-x",
      submitLabel: "Reject",
      onSubmit: async function () {
        if (reason.value.trim().length < 3) throw new Error("Give the reason for rejecting (at least 3 characters).");
        await global.ItsApi.post("/api/admin/transactions/" + t.id + "/reject", { reason: reason.value.trim() });
        afterDecision(t, t.reference + " rejected — reserved items released");
      },
    });
    d.body.appendChild(el("p", { className: "field__hint", text: "A reason is required. The reserved inventory is released and the technician's submission is kept in history." }));
    d.body.appendChild(ui.field("Reason", reason));
    setTimeout(function () { reason.focus(); }, 50);
  }

  async function load() {
    var mine = ++seq;
    var p = new URLSearchParams({ status: state.status, page: String(state.page) });
    if (state.q) p.set("q", state.q);
    var data = await global.ItsApi.get("/api/admin/transactions?" + p.toString());
    if (mine !== seq) return;
    renderQueue(data);
    ui.pager(document.querySelector("[data-pager]"), data.page, data.pageSize, data.total, function (n) { state.page = n; reload(); });
    if (!state.selected && data.items.length) select(data.items[0].id);
    if (!data.items.length) ui.clear(document.querySelector("[data-detail]")).appendChild(el("div", { className: "card__body" }, [el("p", { className: "muted", text: "Nothing to show." })]));
  }
  function reload() { load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); }); }

  global.addEventListener("its:ready", function () {
    document.querySelectorAll("[data-status]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.status = b.getAttribute("data-status");
        state.page = 1;
        state.selected = null;
        document.querySelectorAll("[data-status]").forEach(function (x) { x.setAttribute("aria-selected", String(x === b)); });
        reload();
      });
    });
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) {
      state.q = e.target.value.trim();
      state.page = 1;
      state.selected = null;
      reload();
    }, 300));
    reload();
  });
})(window, document);
