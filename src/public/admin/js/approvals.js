/* Approvals (mockup: queue + detail). Opens with approvals.view (View Only for the TGA Agent);
   the data needs operations.view; Approve / Reject and the other decisions need operations.approve,
   so view-only users see no buttons. Photos come from private storage through the authenticated API. */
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

  function renderCounts(counts) {
    ["pending", "approved", "rejected", "returned"].forEach(function (s) { document.querySelector("[data-count-" + s + "]").textContent = counts[s] ? counts[s].toLocaleString() : ""; });
    document.querySelector("[data-count-bq]").textContent = counts.awaitingBq ? counts.awaitingBq.toLocaleString() : "";
  }

  function renderQueue(data) {
    renderCounts(data.counts);
    var box = ui.clear(document.querySelector("[data-queue]"));
    if (!data.items.length) {
      box.appendChild(el("p", { className: "muted queue__empty", text: state.q ? "No operation matches." : state.status === "pending" ? "Nothing is waiting for review." : "None yet." }));
      return;
    }
    data.items.forEach(function (t) {
      var b = el("button", { type: "button", className: "queue__item" + (state.selected === t.id ? " queue__item--on" : ""), "data-tx": t.reference }, [
        el("div", { className: "queue__row" }, [el("span", { className: "mono queue__ref", text: t.reference }), ui.badge(t.categoryLabel, CAT_TONE[t.category])]),
        el("div", { className: "queue__what" }, [t.operationLabel + " · ", el("span", { className: "mono", text: t.assetNo }), t.newAsset ? el("span", { className: "muted", text: " (new asset)" }) : null]),
        el("div", { className: "queue__meta" }, [
          t.technician + " · " + ui.formatDateTime(t.submittedAt) + " ",
          t.returned ? ui.badge("Returned", "info") : null,
          t.reversed && t.status === "pending" ? ui.badge("Reversed", "info") : null,
        ]),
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
    // Return to Approval (CR-5): a reversed operation waits again; an open return waits for the decision.
    var lastRev = (t.returns || []).filter(function (r) { return r.decision === "reversed"; })[0];
    var open = (t.returns || []).filter(function (r) { return !r.decision; })[0];
    if (t.status === "pending" && lastRev) {
      body.appendChild(el("div", { className: "inline-alert inline-alert--warning stack-note" }, [ui.icon("undo-2"), el("p", {}, [
        el("strong", { text: "Reversed by " + (lastRev.decidedBy || "—") }), " on " + ui.formatDateTime(lastRev.decidedAt) + " after " + (lastRev.returnedBy || "—") + " returned it: “" + lastRev.reason + "”. Approve it again (corrected) or reject it.",
      ])]));
    }
    if (open) {
      body.appendChild(el("div", { className: "inline-alert inline-alert--warning stack-note" }, [ui.icon("undo-2"), el("p", {}, [
        el("strong", { text: "Returned by " + (open.returnedBy || "—") }), " on " + ui.formatDateTime(open.returnedAt) + ": “" + open.reason + "”. Decide in the Returned by Operator tab.",
      ])]));
    }
    // Asset = the asset number (links to the profile); its model is shown on its own row.
    var facts = [["Technician", t.technician], ["Asset", t.assetNo], ["Performed", ui.formatDateTime(t.performedAt)], ["Submitted", ui.formatDateTime(t.submittedAt) + (t.capturedOffline ? " (recorded offline on the phone, sent later)" : "")], ["Ownership", t.ownership === "rental" ? "Rental asset" : "Company asset"]];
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
    if (t.operation === "rem") {
      body.appendChild(el("div", { className: "dialog__section", text: "Reason for removal" }));
      body.appendChild(el("p", { className: t.removalReason ? "" : "muted", "data-removal-reason": "", text: t.removalReason || "Not given (sent before the reason was required)." }));
    }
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
      var decided = t.recordedWithoutApproval
        ? "Recorded without approval (" + (t.operation === "mnt" ? "maintenance changes nothing on the asset" : "PWAS installations are recorded at once") + ") on " + ui.formatDateTime(t.decidedAt)
        : (t.status === "approved" ? "Approved" : "Rejected") + " by " + (t.decidedBy || "—") + " on " + ui.formatDateTime(t.decidedAt);
      var parts = [el("strong", { text: decided })];
      if (t.decisionReason) parts.push(" — “" + t.decisionReason + "”");
      if (t.fmsReference) parts.push(" · FMS Updates task " + t.fmsReference);
      body.appendChild(el("div", { className: "inline-alert inline-alert--spaced " + (t.status === "approved" ? "inline-alert--success" : "inline-alert--danger") }, [ui.icon(t.status === "approved" ? "circle-check" : "circle-x"), el("p", {}, parts)]));
    }
    var past = (t.returns || []).filter(function (r) { return r.decision; });
    if (past.length) {
      body.appendChild(el("div", { className: "dialog__section", text: "Returns by Operators" }));
      body.appendChild(el("ul", { className: "plain-list" }, past.map(function (r) {
        return el("li", { text: ui.formatDateTime(r.returnedAt) + " · " + (r.returnedBy || "—") + ": “" + r.reason + "” → " + (r.decision === "reversed" ? "reversed" : "kept as approved") + " by " + (r.decidedBy || "—") + (r.note ? " (" + r.note + ")" : "") });
      })));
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

  // ---- Returned by Operator (CR-5)
  function compareBox(beforeTitle, before, afterTitle, after, fallback) {
    return el("div", { className: "compare" }, [
      el("div", { className: "compare__slot" }, [el("h4", { text: beforeTitle }), before.length ? kv(before) : el("p", { className: "muted", text: "Nothing installed" })]),
      el("div", { className: "compare__arrow", "aria-hidden": "true", text: "→" }),
      el("div", { className: "compare__slot compare__slot--new" }, [el("h4", { text: afterTitle }), after.length ? kv(after) : el("p", { text: fallback || "" })]),
    ]);
  }

  async function renderReturned() {
    var box = ui.clear(document.querySelector('[data-panel="returned"]'));
    box.appendChild(el("p", { className: "muted", text: "Loading…" }));
    var data;
    try {
      data = await global.ItsApi.get("/api/admin/returns");
    } catch (err) {
      ui.clear(box).appendChild(el("p", { className: "form-error", text: ui.errorText(err) }));
      return;
    }
    ui.clear(box);
    document.querySelector("[data-count-returned]").textContent = data.total ? String(data.total) : "";
    box.appendChild(el("div", { className: "inline-alert inline-alert--info stack-note" }, [ui.icon("info"), el("p", {}, [
      "Operators send an approved operation back from FMS Updates when something looks wrong. Nothing has changed yet: you decide whether to ",
      el("strong", { text: "reverse" }), " it (it goes back to Waiting for review) or ", el("strong", { text: "keep" }), " it as approved.",
    ])]));
    if (!data.items.length) {
      box.appendChild(el("section", { className: "card" }, [el("div", { className: "card__body" }, [el("p", { className: "muted", text: "No operations returned by Operators." })])]));
      return;
    }
    var canDecide = global.ItsSession.can("operations.approve");
    data.items.forEach(function (r) {
      var msg = el("div", { "data-return-msg": "" });
      var card = el("section", { className: "card return-card", "data-return": r.transactionReference }, [
        el("div", { className: "card__head" }, [
          el("div", {}, [
            el("div", { className: "review__title" }, [r.typeLabel + " ", ui.badge(r.category === "gps" ? "GPS" : "Dashcam", CAT_TONE[r.category])]),
            el("div", { className: "review__sub" }, [
              "Asset ", r.assetId ? el("a", { className: "link mono", href: "/admin/asset.html?id=" + encodeURIComponent(r.assetId), text: r.assetNo }) : el("span", { className: "mono", text: r.assetNo }),
              " · ", el("span", { className: "mono", text: r.transactionReference }), " · approved " + ui.formatDateTime(r.approvedAt) + " by " + (r.approvedBy || "—"),
            ]),
          ]),
          ui.badge("Returned by Operator", "info"),
        ]),
        el("div", { className: "card__body" }, [
          el("div", { className: "inline-alert inline-alert--warning" }, [ui.icon("undo-2"), el("p", {}, [el("strong", { text: r.returnedBy || "—" }), " returned it on " + ui.formatDateTime(r.returnedAt) + ": “" + r.reason + "”"])]),
          compareBox("Before the approval", r.before, "Applied by the approval", r.after, r.what),
          r.dispositions.length ? el("div", { className: "chip-row review__disp" }, r.dispositions.map(function (x) { return ui.badge(x[0] + " → " + x[1], "warning"); })) : null,
          el("p", { className: "field__hint", text: "Technician " + (r.technician || "—") + " · performed " + ui.formatDateTime(r.performedAt) + " · FMS task " + r.fmsReference }),
          msg,
        ]),
        el("div", { className: "dialog__actions review__actions" }, canDecide ? [
          el("button", { type: "button", className: "btn btn--secondary", "data-keep": "", text: "Keep as approved", onclick: function () { openKeep(r); } }),
          el("button", { type: "button", className: "btn btn--danger-outline", "data-reverse": "", text: "Reverse & send back to review", onclick: function () { openReverse(r, msg); } }),
        ] : [el("span", { className: "muted", text: "Waiting for the approver." })]),
      ]);
      box.appendChild(card);
    });
  }

  function openKeep(r) {
    var note = el("input", { className: "input", maxlength: "300", placeholder: "e.g. Checked the SIM label on the photo", "data-field": "note" });
    var d = ui.openDialog({
      title: "Keep " + r.transactionReference + " as approved?",
      icon: "circle-check",
      submitLabel: "Keep as approved",
      onSubmit: async function () {
        await global.ItsApi.post("/api/admin/returns/" + r.id + "/keep", { note: note.value.trim() });
        ui.toast("Kept as approved — the FMS task is waiting again");
        renderReturned();
        refreshCounts();
      },
    });
    d.body.appendChild(el("p", { className: "field__hint", text: "The return request is closed with your name, and the FMS task goes back to Waiting." }));
    d.body.appendChild(ui.field("Note (optional)", note));
  }

  function openReverse(r, msgBox) {
    var note = el("input", { className: "input", maxlength: "300", placeholder: "Optional note", "data-field": "note" });
    var d = ui.openDialog({
      title: "Reverse " + r.transactionReference + "?",
      icon: "undo-2",
      submitLabel: "Reverse",
      onSubmit: async function () {
        try {
          await global.ItsApi.post("/api/admin/returns/" + r.id + "/reverse", { note: note.value.trim() });
        } catch (err) {
          if (err.code !== "REVERSAL_BLOCKED") throw err;
          d.close();
          ui.clear(msgBox).appendChild(el("div", { className: "inline-alert inline-alert--danger inline-alert--spaced" }, [ui.icon("circle-x"), el("div", {}, [
            el("p", {}, [el("strong", { text: "Cannot reverse." }), " " + err.message.replace(/^Cannot reverse: /, "")]),
            el("ul", { className: "return-card__blocks" }, (err.errors || []).map(function (e) { return el("li", { text: e.message }); })),
          ])]));
          return true;
        }
        ui.toast(r.transactionReference + " reversed — back in Waiting for review");
        renderReturned();
        refreshCounts();
      },
    });
    d.body.appendChild(el("p", { text: "In one step the previous installation and statuses are restored, the selected items are reserved again, the FMS task is cancelled, and the operation goes back to Waiting for review so you can approve it again or reject it." }));
    d.body.appendChild(el("p", { className: "field__hint", text: "Nothing is deleted; the history keeps every step. If something newer has used the asset or its items, the reversal is refused and you see why." }));
    d.body.appendChild(ui.field("Note (optional)", note));
  }

  // ---- Awaiting BQ FLEET (CR-3, CR-4)
  var BQ_STATUS = { awaiting: ["Waiting for BQ FLEET", "neutral"], needs_decision: ["Needs your decision", "warning"] };
  async function renderBq() {
    var box = ui.clear(document.querySelector('[data-panel="bq"]'));
    box.appendChild(el("p", { className: "muted", text: "Loading…" }));
    var data;
    try {
      data = await global.ItsApi.get("/api/admin/bq-fleet-links");
    } catch (err) {
      ui.clear(box).appendChild(el("p", { className: "form-error", text: ui.errorText(err) }));
      return;
    }
    ui.clear(box);
    document.querySelector("[data-count-bq]").textContent = data.items.length ? String(data.items.length) : "";
    var canDecide = global.ItsSession.can("operations.approve");
    var rows = data.items.length ? data.items.map(function (w) {
      var st = BQ_STATUS[w.status];
      var action = w.status === "needs_decision" && canDecide
        ? el("button", { type: "button", className: "btn btn--primary btn--small", "data-bq-choose": w.assetNo, text: "Choose record", onclick: function () { openChoose(w); } })
        : null;
      return el("tr", { "data-bq-row": w.assetNo }, [
        el("td", { className: "mono" }, [el("a", { className: "link", href: "/admin/asset.html?id=" + encodeURIComponent(w.assetId), text: w.assetNo })]),
        el("td", { text: w.type || "—" }),
        el("td", { className: "mono", text: w.chassisLast5 }),
        el("td", { text: w.plate || "—" }),
        el("td", {}, [el("span", { text: w.technician || "—" }), el("span", { className: "cell-sub", text: ui.formatDateTime(w.approvedAt) + (w.transactionReference ? " · " + w.transactionReference : "") })]),
        el("td", {}, [ui.badge(st[0], st[1]), w.status === "needs_decision" ? el("span", { className: "cell-sub", text: w.candidates.length + " BQ FLEET matches" }) : null]),
        el("td", { className: "table__actions" }, [action]),
      ]);
    }) : [ui.emptyState("circle-check", "Nothing waiting — every technician-added asset is linked to BQ FLEET.", 7)];
    box.appendChild(el("section", { className: "card" }, [
      el("div", { className: "bq-head" }, [el("div", { className: "bq-head__text" }, [
        el("div", { className: "bq-head__title", text: "New assets added by technicians, waiting to appear in BQ FLEET" }),
        el("p", { className: "field__hint", text: "Matched on every BQ FLEET sync: the same Asset No., or otherwise the chassis last 5. A single match is linked automatically (even if the Asset No. differs); several matches need your decision. Each link creates an FMS update. Last sync: " + (data.lastSync ? ui.formatDateTime(data.lastSync) : "not run yet") + "." }),
      ])]),
      el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact" }, [
        el("thead", {}, [el("tr", {}, ["Asset No. (typed)", "Type", "Chassis last 5", "Plate", "Added by · approved", "Status", ""].map(function (h) { return el("th", { text: h }); }))]),
        el("tbody", {}, rows),
      ])]),
    ]));
    box.appendChild(el("section", { className: "card ops-stats" }, [
      el("div", { className: "card__head" }, [el("div", { className: "card__title" }, [ui.icon("link"), "Recently linked"]), el("span", { className: "muted", text: "each link created an FMS update" })]),
      el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact" }, [
        el("thead", {}, [el("tr", {}, ["Typed number", "BQ FLEET record", "Linked", "By"].map(function (h) { return el("th", { text: h }); }))]),
        el("tbody", {}, data.linked.length ? data.linked.map(function (l) {
          return el("tr", {}, [
            el("td", { className: "mono", text: l.typedNo }),
            el("td", {}, [el("a", { className: "link mono", href: "/admin/asset.html?id=" + encodeURIComponent(l.assetId), text: l.assetNo }), l.typedNo !== l.assetNo ? " " : null, l.typedNo !== l.assetNo ? ui.badge("number changed", "warning") : null, l.model ? el("span", { className: "cell-sub", text: l.model }) : null]),
            el("td", { text: ui.formatDateTime(l.linkedAt) }),
            el("td", { text: l.linkedBy || "—" }),
          ]);
        }) : [ui.emptyState("link", "No links yet.", 4)]),
      ])]),
    ]));
  }

  function openChoose(w) {
    var picked = null;
    var d = ui.openDialog({
      title: "Choose the BQ FLEET record",
      icon: "link",
      submitLabel: "Link to selected record",
      onSubmit: async function () {
        if (!picked) throw new Error("Choose one of the BQ FLEET records.");
        var r = await global.ItsApi.post("/api/admin/bq-fleet-links/" + w.assetId + "/link", { candidateId: picked.id });
        ui.toast(w.assetNo + " linked to BQ FLEET record " + r.assetNo + " — FMS update " + r.fmsReference + " created");
        renderBq();
        refreshCounts();
      },
    });
    d.dialog.classList.add("dialog--wide");
    d.body.appendChild(el("p", { className: "muted", text: "Typed by " + (w.technician || "—") + ": " + w.assetNo + " · " + (w.type || "—") + " · chassis last 5 " + w.chassisLast5 + " · plate " + (w.plate || "—") }));
    d.body.appendChild(el("div", { className: "pick-list" }, w.candidates.map(function (c) {
      var radio = el("input", { type: "radio", name: "bq-pick", value: c.id });
      radio.addEventListener("change", function () { picked = c; });
      return el("label", { className: "pick", "data-pick": c.assetNo }, [radio, el("div", {}, [
        el("div", {}, [el("strong", { className: "mono", text: c.assetNo }), " · " + (c.model || "—") + (c.modelYear ? " · " + c.modelYear : "")]),
        el("div", { className: "cell-sub mono", text: (c.chassisFull || "—") + " · plate " + (c.plate || "—") }),
      ])]);
    })));
    d.body.appendChild(el("p", { className: "field__hint", text: "The asset takes the BQ FLEET number and details; the typed number stays in its number history. Operators get an FMS update with the official number." }));
  }

  async function refreshCounts() {
    try {
      var data = await global.ItsApi.get("/api/admin/transactions?status=pending&page=1");
      renderCounts(data.counts);
    } catch (err) { /* counts are a convenience */ }
  }

  function showPanel(name) {
    document.querySelectorAll("[data-panel]").forEach(function (p) { p.hidden = p.getAttribute("data-panel") !== name; });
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
  function reload() {
    load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
    if (global.ItsRefreshNavCounts) global.ItsRefreshNavCounts();
  }

  function selectTab(status) {
    document.querySelectorAll("[data-status]").forEach(function (x) { x.setAttribute("aria-selected", String(x.getAttribute("data-status") === status)); });
    if (status === "returned" || status === "bq") {
      showPanel(status);
      if (status === "returned") renderReturned(); else renderBq();
      return;
    }
    showPanel("review");
    state.status = status;
    state.page = 1;
    reload();
  }

  global.addEventListener("its:ready", async function () {
    document.querySelectorAll("[data-status]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.selected = null;
        selectTab(b.getAttribute("data-status"));
      });
    });
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) {
      state.q = e.target.value.trim();
      state.page = 1;
      state.selected = null;
      reload();
    }, 300));
    // Links: ?tab=returned|bq opens that tab; ?tx=<id> opens one operation in its status tab.
    var params = new URLSearchParams(global.location.search);
    var tab = params.get("tab");
    var txId = params.get("tx");
    if (tab === "returned" || tab === "bq") {
      selectTab(tab);
      refreshCounts();
      return;
    }
    if (txId && /^[0-9a-f-]{36}$/i.test(txId)) {
      try {
        var t = await global.ItsApi.get("/api/admin/transactions/" + txId);
        state.selected = t.id;
        selectTab(t.status);
        renderDetail(t);
        return;
      } catch (err) { /* fall back to the queue */ }
    }
    reload();
  });
})(window, document);
