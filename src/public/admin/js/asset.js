/* Asset profile. Requires assets.view; changing department / driver requires assets.manage. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var DOC_LABEL = { registration: "Registration", mvpi: "MVPI", operation_card: "Operation card" };
  var END_REASON = { replaced: "Replaced", duplicate_cancelled: "Moved to another asset", unassigned: "Removed", ai_lookup: "Changed by lookup", import: "Changed by the installation sheet" };
  var id = new URLSearchParams(global.location.search).get("id");
  var canManage = false;
  var asset = null;
  var departments = [];

  function card(iconName, title, bodyChildren, headExtra) {
    return el("section", { className: "card" }, [
      el("div", { className: "card__head" }, [el("div", { className: "card__title" }, [ui.icon(iconName), title]), headExtra || null]),
      el("div", { className: "card__body" }, bodyChildren),
    ]);
  }

  function timeline(items, emptyText) {
    if (!items.length) return el("p", { className: "timeline__empty", text: emptyText });
    return el("ol", { className: "timeline" }, items.map(function (t) {
      return el("li", { className: "timeline__item" + (t.current ? " timeline__item--current" : "") }, [
        el("div", { className: "timeline__title", text: t.title }),
        el("div", { className: "timeline__meta", text: t.meta }),
      ]);
    }));
  }

  function period(from, to) {
    return ui.formatDateTime(from) + " → " + (to ? ui.formatDateTime(to) : "now");
  }

  // ---- Fleet details card (approved mockup): details in two columns, documents in one table.
  function kv(label, value, opts) {
    var o = opts || {};
    var empty = value === null || value === undefined || value === "";
    var content = empty ? "—" : o.rtl ? el("span", { className: "plate", dir: "rtl", lang: "ar", text: String(value) }) : String(value);
    return el("div", { className: "kv" }, [el("dt", { text: label }), el("dd", { className: (empty ? "is-empty " : "") + (o.mono ? "mono" : "") }, [content])]);
  }

  function statusBadge(date) {
    var days = ui.daysUntil(date);
    if (days === null) return el("span", { className: "dot-badge dot-badge--none", text: "No date" });
    if (days < 0) return el("span", { className: "dot-badge dot-badge--expired", text: "Expired" });
    if (days <= 30) return el("span", { className: "dot-badge dot-badge--soon", text: days === 0 ? "Expires today" : "Expires in " + days + (days === 1 ? " day" : " days") });
    return el("span", { className: "dot-badge dot-badge--ok", text: "Valid" });
  }

  function documentRow(type, d, exempt) {
    // Month and year as BQ FLEET writes them: from the Hijri date when there is one, otherwise from the Gregorian date.
    var month = "—";
    var year = "—";
    var h = d && d.expiryHijri ? d.expiryHijri.split("/") : null;
    if (h && h.length === 3) {
      month = String(Number(h[1]));
      year = h[2];
    } else if (d && d.expiryDate) {
      month = String(Number(d.expiryDate.slice(5, 7)));
      year = d.expiryDate.slice(0, 4);
    }
    var greg = d && d.expiryDate ? ui.formatDate(d.expiryDate) : "—";
    return el("tr", { "data-document": type }, [
      el("td", { text: DOC_LABEL[type] }),
      el("td", { text: month }),
      el("td", { text: year }),
      el("td", { className: "mono", text: d && d.expiryHijri ? d.expiryHijri : "—" }),
      el("td", { title: d && d.dateSource === "hijri_converted" ? "Converted from the Hijri date (Umm al-Qura)" : null, text: greg }),
      el("td", {}, [exempt ? el("span", { className: "dot-badge dot-badge--none", text: "Not required (20+ years)" }) : d && d.expiryDate ? statusBadge(d.expiryDate) : el("span", { className: "muted", text: "—" })]),
    ]);
  }

  function fleetCard(a) {
    var meta = el("div", { className: "fleet-meta" }, [
      a.inBqFleet ? el("span", { className: "dot-badge dot-badge--ok", text: "Imported from BQ FLEET" }) : el("span", { className: "dot-badge dot-badge--soon", text: "Not in BQ FLEET" }),
      el("span", { className: "fleet-meta__text", text: (a.syncedAt ? "synced " + ui.relativeTime(a.syncedAt).toLowerCase() + " · " : "") + "read-only" }),
    ]);
    var byType = {};
    a.documents.forEach(function (d) { byType[d.type] = d; });
    // 007- trucks 20 years or older (by M.Year) do not need an operation card (CR-9).
    var ocExempt = /^007-/.test(a.assetNo) && a.modelYear && new Date().getFullYear() - a.modelYear >= 20;
    return el("section", { className: "card" }, [
      el("div", { className: "card__head" }, [el("div", { className: "card__title" }, [ui.icon("file-spreadsheet"), "Fleet details"]), meta]),
      el("div", { className: "card__body" }, [
        el("dl", { className: "kv-grid" }, [
          kv("Asset No.", a.assetNo, { mono: true }), kv("Brand", a.maker),
          kv("Model", a.description), kv("Use", a.use),
          kv("Chassis (Full)", a.chassisFull, { mono: true }), kv("Model year", a.modelYear),
          kv("Plate No. (AR)", a.plateNoAr, { rtl: true }), kv("Plate No. (EN)", a.plateNoEn, { mono: true }),
          kv("Color", a.color), kv("Serial Registration No.", a.serialRegistrationNo, { mono: true }),
        ]),
        el("div", { className: "doc-table-wrap table-wrap" }, [
          el("table", { className: "table doc-table" }, [
            el("thead", {}, [el("tr", {}, ["Document", "Month", "Year", "Hijri expiry", "Gregorian expiry", "Status"].map(function (t) { return el("th", { text: t }); }))]),
            el("tbody", {}, ["registration", "mvpi", "operation_card"].map(function (t) { return documentRow(t, byType[t], t === "operation_card" && ocExempt); })),
          ]),
        ]),
        el("p", { className: "card__foot", text: "These fields are managed in BQ FLEET and cannot be edited here." }),
      ]),
    ]);
  }

  // ---- Installed equipment: GPS (+ SIM), Dashcam (+ AI camera, SIM), weight sensor, PWAS.
  var PROFILE = { m2mlight: "M2MLight", public: "Public", private_individual: "Private individual" };
  function simText(s) {
    if (!s) return el("span", { className: "muted", text: "No SIM linked" });
    return el("span", {}, [
      el("span", { className: "mono", text: s.iccid }),
      s.msisdn ? el("span", { className: "cell-sub mono", text: s.msisdn }) : null,
      el("span", { className: "cell-sub", text: [PROFILE[s.profile], s.providerStatus === "active" ? "Active" : "Inactive"].filter(Boolean).join(" · ") }),
      s.usage ? el("span", { className: "cell-sub" + (s.usage.pct >= 100 ? " usage--over" : s.usage.pct >= 80 ? " usage--high" : ""), text: "Used this month: " + s.usage.pct + " % (" + ui.mb(s.usage.mb) + ")" }) : null,
    ]);
  }
  function equipmentCard(a) {
    var e = a.equipment || {};
    // Device column: the device when installed, "Installed" for equipment without a number, "Not installed" otherwise.
    var row = function (label, installed, ident, sim, when) {
      var device = !installed ? el("span", { className: "dot-badge dot-badge--none", text: "Not installed" }) : ident || el("span", { className: "dot-badge dot-badge--ok", text: "Installed" });
      return el("tr", { "data-equipment": label }, [
        el("td", { text: label }),
        el("td", {}, [device]),
        el("td", {}, sim === undefined ? [el("span", { className: "muted", text: "—" })] : [sim]),
        el("td", {}, when ? [when] : [el("span", { className: "muted", text: "—" })]),
      ]);
    };
    var gps = e.gps;
    var dc = e.dashcam;
    var installedText = function (x) {
      if (!x) return null;
      return el("span", {}, [
        el("span", { className: "nowrap", text: x.installedOn ? ui.formatDate(x.installedOn) : "Date not recorded" }),
        x.technician ? el("span", { className: "cell-sub", text: x.technician }) : null,
      ]);
    };
    var rows = [
      row("GPS", !!gps, gps ? el("span", { className: "mono", text: gps.imei }) : null, gps ? simText(gps.sim) : undefined, installedText(gps)),
      row("Dashcam", !!dc, dc ? el("span", {}, [el("span", { className: "mono", text: dc.imei }), el("span", { className: "cell-sub mono", text: dc.serialNumber ? "Serial " + dc.serialNumber : "Serial to review" })]) : null, dc ? simText(dc.sim) : undefined, installedText(dc)),
      row("AI camera", !!(dc && dc.aiCamera), dc && dc.aiCamera ? el("span", { className: "mono", text: dc.aiCamera }) : null, undefined, dc && dc.aiCamera ? installedText(dc) : null),
      row("Weight sensor", !!e.weightSensor, null, undefined, null),
      row("PWAS", !!e.pwas, e.pwas ? el("span", { className: "mono", text: e.pwas.model }) : null, undefined, e.pwas ? el("span", { className: "nowrap", text: ui.formatDate(String(e.pwas.installedAt).slice(0, 10)) }) : null),
    ];
    var body = [
      el("div", { className: "table-wrap equip-table-wrap" }, [el("table", { className: "table equip-table" }, [
        el("thead", {}, [el("tr", {}, ["Equipment", "Device", "SIM", "Installed"].map(function (t) { return el("th", { text: t }); }))]),
        el("tbody", {}, rows),
      ])]),
    ];
    if (e.history && e.history.length) {
      body.push(el("div", { className: "dialog__section", text: "Earlier installations" }));
      body.push(timeline(e.history.map(function (h) {
        return { title: (h.type === "gps" ? "GPS " : "Dashcam ") + (h.imei || ""), meta: (h.installedOn ? ui.formatDate(h.installedOn) : "?") + " → " + (h.removedOn ? ui.formatDate(h.removedOn) : "?") + (h.removalReason ? " · " + h.removalReason : "") };
      }), ""));
    }
    if (e.legacyDates && e.legacyDates.length) {
      var ORD = ["", "1st", "2nd", "3rd"];
      body.push(el("div", { className: "dialog__section", text: "Earlier GPS installation dates (old workbook)" }));
      body.push(el("ul", { className: "legacy-dates", "data-legacy-dates": "" }, e.legacyDates.map(function (x) {
        return el("li", {}, [el("span", { className: "muted", text: (ORD[x.seq] || x.seq + "th") + " " + (x.type === "gps" ? "GPS" : "Dashcam") + " installation" }), el("span", { className: "nowrap", text: ui.formatDate(x.installedOn) })]);
      })));
    }
    body.push(el("p", { className: "card__foot", text: "From the installation sheet and, later, approved installation operations." }));
    return card("cpu", "Installed equipment", body);
  }

  // ---- Operations history: technician operations on this asset, newest first (technician's name shown).
  var OP_STATUS = { pending: ["Waiting for review", "warning"], approved: ["Approved", "success"], rejected: ["Rejected", "danger"] };
  function operationsCard(a) {
    var ops = a.operations || [];
    var canOpen = global.ItsSession.can("operations.approve");
    var body = !ops.length
      ? [el("p", { className: "timeline__empty", text: "No technician operations yet." })]
      : [el("ol", { className: "timeline" }, ops.map(function (o) {
        var st = OP_STATUS[o.status];
        var meta = "Performed " + ui.formatDateTime(o.performedAt) + " · " + o.technician;
        if (o.status !== "pending" && o.decidedBy) meta += " · " + (o.status === "approved" ? "approved" : "rejected") + " by " + o.decidedBy;
        if (o.status === "rejected" && o.decisionReason) meta += " — “" + o.decisionReason + "”";
        return el("li", { className: "timeline__item" + (o.status === "pending" ? " timeline__item--current" : ""), "data-asset-op": o.reference }, [
          el("div", { className: "timeline__title" }, [
            o.categoryLabel + " · " + o.operationLabel + " ",
            ui.badge(st[0], st[1]),
            o.returned ? ui.badge("Returned", "info") : null,
            o.reversed && o.status === "pending" ? ui.badge("Reversed", "info") : null,
          ]),
          el("div", { className: "timeline__meta" }, [meta, canOpen ? " · " : null, canOpen ? el("a", { className: "link", href: "/admin/approvals.html?tx=" + encodeURIComponent(o.id), text: "Open" }) : null]),
        ]);
      }))];
    return card("clipboard-check", "Operations history", body);
  }

  function render() {
    var a = asset;
    document.title = a.assetNo + " · 4S-OMS";
    var titleNode = document.querySelector("[data-topbar-title]");
    if (titleNode) titleNode.textContent = "Asset " + a.assetNo;
    var box = ui.clear(document.querySelector("[data-profile]"));

    // ---- header
    var badges = [
      a.inBqFleet ? ui.badge("In BQ FLEET", "success") : ui.badge("Not in BQ FLEET", "warning"),
      a.origin === "technician" ? ui.badge("Added by technician", "info") : null,
      a.origin === "installation_sheet" ? ui.badge("From the installation sheet", "neutral") : null,
      a.ownership === "rental" ? ui.badge("Rental", "neutral") : null,
      a.syncedAt ? el("span", { className: "badge badge--neutral", text: "Synced " + ui.relativeTime(a.syncedAt) }) : null,
    ];
    box.appendChild(el("section", { className: "card profile-head" }, [
      el("span", { className: "profile-head__icon" }, [ui.icon("truck")]),
      el("div", { className: "profile-head__main" }, [
        el("h1", { className: "profile-head__no", text: a.assetNo }),
        el("div", { className: "profile-head__desc", text: [a.maker, a.description, a.modelYear].filter(Boolean).join(" · ") || "No BQ FLEET details" }),
        el("div", { className: "profile-head__badges" }, badges),
      ]),
      el("div", { className: "profile-head__plate" }, [
        el("div", { className: "profile-head__plate-label", text: "Plate No." }),
        el("div", { className: "profile-head__plate-value mono", text: a.plateNoEn || "–" }),
        el("div", { className: "plate muted", dir: "rtl", lang: "ar", text: a.plateNoAr || "" }),
      ]),
    ]));

    // ---- left column: BQ FLEET details, documents, history
    var left = el("div", { className: "profile-col" }, [fleetCard(a), equipmentCard(a)]);

    // ---- right column: department, driver, histories
    var deptBody = [
      el("div", { className: "assignee" }, a.department
        ? [el("span", { className: "stat__icon stat__icon--slate" }, [ui.icon("building-2")]), el("div", {}, [el("div", { className: "person__name", text: a.department.name }), el("div", { className: "person__meta", text: a.departmentAssignedAt ? "Since " + ui.formatDateTime(a.departmentAssignedAt) : "" })])]
        : [el("div", { className: "assignee__empty" }, [ui.icon("building-2"), "No department / project set yet"])]),
      canManage ? el("div", { className: "assignee__actions" }, [ui.iconButton("pencil", a.department ? "Change" : "Set department", "btn btn--secondary btn--small", changeDepartment, { "data-change-department": "" })]) : null,
    ];
    var driverBody = [
      el("div", { className: "assignee" }, a.driver
        ? [ui.avatar(a.driver.fullName), el("div", {}, [el("div", { className: "person__name", text: a.driver.fullName }), el("div", { className: "person__meta mono", text: "Badge " + a.driver.badge })])]
        : [el("div", { className: "assignee__empty" }, [ui.icon("steering-wheel"), "No driver assigned"])]),
      canManage ? el("div", { className: "assignee__actions" }, [
        ui.iconButton("user-plus", a.driver ? "Change driver" : "Assign driver", "btn btn--secondary btn--small", assignDriver, { "data-assign-driver": "" }),
        a.driver ? ui.iconButton("unlink", "Remove driver", "btn btn--ghost btn--small", removeDriver) : null,
      ]) : null,
    ];

    var right = el("div", { className: "profile-col" }, [
      card("building-2", "Department / project", deptBody),
      card("steering-wheel", "Driver", driverBody),
      card("history", "Driver history", [timeline(a.driverHistory.map(function (d) {
        return { current: !d.to, title: d.fullName + " · " + d.badge, meta: period(d.from, d.to) + (d.to && d.endReason ? " · " + END_REASON[d.endReason] : "") + (d.by ? " · by " + d.by : "") };
      }), "No driver has been assigned yet.")]),
      card("history", "Department history", [timeline(a.departmentHistory.map(function (h) {
        return { current: !h.to, title: h.name, meta: period(h.from, h.to) + (h.by ? " · by " + h.by : "") };
      }), "No department has been set yet.")]),
      operationsCard(a),
    ]);

    box.appendChild(el("div", { className: "profile-grid" }, [left, right]));
  }

  function changeDepartment() {
    var select = el("select", { className: "input" }, [el("option", { value: "", text: "— No department —" })].concat(
      departments.filter(function (d) { return d.isActive || (asset.department && asset.department.id === d.id); }).map(function (d) {
        return el("option", { value: d.id, text: d.name, selected: asset.department && asset.department.id === d.id });
      })
    ));
    var d = ui.openDialog({
      title: "Department / project for " + asset.assetNo,
      icon: "building-2",
      submitLabel: "Save",
      onSubmit: async function () {
        asset = await global.ItsApi.put("/api/admin/assets/" + id + "/department", { departmentId: select.value || null });
        render();
        ui.toast("Department saved");
      },
    });
    d.body.appendChild(ui.field("Department / project", select, "The previous one is kept in the department history."));
    select.focus();
  }

  function assignDriver() {
    var chosen = null;
    var search = el("input", { className: "input", type: "search", placeholder: "Badge or name", "aria-label": "Search employees" });
    var list = el("div", { className: "picker", role: "list" }, [el("p", { className: "picker__empty", text: "Type at least 2 characters." })]);
    var d = ui.openDialog({
      title: "Driver for " + asset.assetNo,
      icon: "steering-wheel",
      submitLabel: "Assign",
      onSubmit: async function () {
        if (!chosen) throw new Error("Choose an employee from the list.");
        return submitDriver(chosen, undefined, d);
      },
    });
    d.body.appendChild(ui.field("Employee (BQ EMP)", search, "Only active employees from the latest BQ EMP file are listed."));
    d.body.appendChild(list);
    var run = ui.debounce(async function () {
      var q = search.value.trim();
      if (q.length < 2) return;
      try {
        var people = await global.ItsApi.get("/api/admin/employees/search?q=" + encodeURIComponent(q));
        ui.clear(list);
        if (!people.length) return void list.appendChild(el("p", { className: "picker__empty", text: "No active employee matches." }));
        people.forEach(function (p) {
          var b = el("button", { type: "button", className: "picker__item", "aria-pressed": "false" }, [
            ui.avatar(p.fullName, true),
            el("span", {}, [el("span", { className: "person__name", text: p.fullName }), el("span", { className: "cell-sub mono", text: p.badge + (p.position ? " · " + p.position : "") })]),
          ]);
          b.addEventListener("click", function () {
            chosen = p;
            list.querySelectorAll(".picker__item").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
          });
          list.appendChild(b);
        });
      } catch (err) {
        ui.toast(ui.errorText(err), "danger");
      }
    }, 250);
    search.addEventListener("input", run);
    search.focus();
  }

  /** Assign; when the employee already drives other assets, ask what to do with those (CR-11). */
  async function submitDriver(person, cancelOthers, dialog) {
    var body = { employeeId: person.id };
    if (cancelOthers !== undefined) body.cancelOthers = cancelOthers;
    try {
      asset = await global.ItsApi.put("/api/admin/assets/" + id + "/driver", body);
      render();
      ui.toast(person.fullName + " is now the driver");
      return false;
    } catch (err) {
      if (err.code !== "DRIVER_ON_OTHER_ASSETS") throw err;
      dialog.close();
      askDuplicate(person, (err.errors && err.errors.assets) || []);
      return true;
    }
  }

  function askDuplicate(person, others) {
    var cancel = el("input", { type: "radio", name: "dup", value: "cancel", checked: true });
    var keep = el("input", { type: "radio", name: "dup", value: "keep" });
    var d = ui.openDialog({
      title: "Already a driver elsewhere",
      icon: "triangle-alert",
      submitLabel: "Continue",
      onSubmit: async function () {
        asset = await global.ItsApi.put("/api/admin/assets/" + id + "/driver", { employeeId: person.id, cancelOthers: cancel.checked });
        render();
        ui.toast(person.fullName + " is now the driver");
      },
    });
    d.body.appendChild(el("p", {}, [person.fullName + " is currently the driver of ", el("strong", { className: "mono", text: others.join(", ") }), "."]));
    d.body.appendChild(el("div", { className: "choice" }, [
      el("label", { className: "choice__option" }, [cancel, el("span", {}, [el("span", { className: "choice__label", text: "Move the driver to " + asset.assetNo }), el("span", { className: "choice__hint", text: "End the assignment on " + others.join(", ") + "." })])]),
      el("label", { className: "choice__option" }, [keep, el("span", {}, [el("span", { className: "choice__label", text: "Keep both" }), el("span", { className: "choice__hint", text: "The employee drives several assets (shown as a duplicate driver)." })])]),
    ]));
  }

  async function removeDriver() {
    var name = asset.driver.fullName;
    var d = ui.openDialog({
      title: "Remove driver?",
      icon: "unlink",
      submitLabel: "Remove driver",
      onSubmit: async function () {
        asset = await global.ItsApi.del("/api/admin/assets/" + id + "/driver");
        render();
        ui.toast("Driver removed");
      },
    });
    d.body.appendChild(el("p", { text: name + " will no longer be the driver of " + asset.assetNo + ". The assignment stays in the driver history." }));
  }

  global.addEventListener("its:ready", async function () {
    canManage = global.ItsSession.can("assets.manage");
    if (!id) return void (global.location.href = "/admin/assets.html");
    try {
      var results = await Promise.all([global.ItsApi.get("/api/admin/assets/" + encodeURIComponent(id)), global.ItsApi.get("/api/admin/departments")]);
      asset = results[0];
      departments = results[1];
      render();
    } catch (err) {
      var box = ui.clear(document.querySelector("[data-profile]"));
      box.appendChild(el("div", { className: "card card__body" }, [el("div", { className: "empty" }, [ui.icon("circle-alert"), el("span", { text: err.status === 404 ? "This asset was not found." : ui.errorText(err) })])]));
    }
  });
})(window, document);
