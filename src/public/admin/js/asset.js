/* Asset profile. Requires assets.view; changing department / driver requires assets.manage. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var DOC_LABEL = { registration: "Registration", mvpi: "MVPI", operation_card: "Operation card" };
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

  // ---- Installed equipment (mockup): GPS on the left, Dashcam on the right, each with all its details.
  var PROFILE = { m2mlight: "M2MLight", public: "Public", private_individual: "Private individual" };
  var CAT = { gps: "GPS", dashcam: "Dashcam" };
  function tag(kind) {
    return el("span", { className: "eq-tag eq-tag--" + kind, text: kind === "gps" ? "GPS" : kind === "dashcam" ? "Dashcam" : kind === "ws" ? "Weight sensor" : "PWAS" });
  }
  function kvRows(rows) {
    var dl = el("dl", { className: "kv-list" });
    rows.forEach(function (r) {
      if (!r) return;
      dl.appendChild(el("dt", { text: r[0] }));
      dl.appendChild(el("dd", { className: r[2] || null }, [r[1] === null || r[1] === undefined || r[1] === "" ? el("span", { className: "muted", text: "—" }) : r[1]]));
    });
    return dl;
  }
  function installedWhen(x) {
    var parts = [x.installedOn ? ui.formatDate(x.installedOn) : "Date not recorded"];
    if (x.technician) parts.push(x.technician);
    parts.push(x.installedBy ? x.installedBy : x.source === "import" ? "installation sheet" : null);
    return parts.filter(Boolean).join(" · ");
  }
  function deviceCard(kind, x, a) {
    var headExtra = x ? (x.configurationStatus === "configured" ? el("span", { className: "dot-badge dot-badge--ok", text: "Configured" }) : el("span", { className: "dot-badge dot-badge--soon", text: "Requires configuration" })) : null;
    var title = el("span", { className: "eq-title" }, [tag(kind), " Active installation"]);
    var body;
    if (!x) {
      body = [el("div", { className: "eq-empty" }, [
        el("strong", { text: "No " + CAT[kind] + " installed" }),
        el("p", { className: "muted", text: kind === "gps"
          ? "A GPS is added through the technician app (GPS → New installation)."
          : a.equipment.gps ? "A Dashcam can be added through the technician app (Dashcam → New installation). This asset already has the GPS it needs." : "A Dashcam needs a GPS on the asset first (it can be submitted together with the GPS installation)." }),
      ])];
    } else {
      var s = x.sim;
      var simStatus = !s ? null : s.profile === "public"
        ? el("span", {}, [ui.badge("Public", "warning"), el("span", { className: "cell-sub", text: "replace with an M2MLight SIM" })])
        : el("span", {}, [ui.badge(s.providerStatus === "active" ? "Active" : "Inactive", s.providerStatus === "active" ? "success" : "neutral")]);
      var usage = s && s.usage ? el("span", { className: s.usage.pct >= 100 ? "usage--over" : s.usage.pct >= 80 ? "usage--high" : null, text: s.usage.pct + " % of the monthly allowance (" + ui.mb(s.usage.mb) + ")" }) : null;
      body = [kvRows([
        ["IMEI", x.imei, "mono"],
        kind === "dashcam" ? ["Serial", x.serialNumber || (x.serialNeedsReview ? "to review" : null), "mono"] : null,
        kind === "dashcam" ? ["AI camera no.", x.aiCamera, "mono"] : null,
        ["SIM ICCID", s ? s.iccid : el("span", { className: "muted", text: "No SIM linked" }), "mono"],
        ["MSISDN", s ? s.msisdn : null, "mono"],
        ["SIM profile", s ? PROFILE[s.profile] || s.profile : null],
        ["SIM status", simStatus],
        ["Installed", installedWhen(x)],
        ["Usage this month", usage],
      ])];
    }
    var c = card(kind === "gps" ? "satellite-dish" : "camera", title, body, headExtra);
    c.setAttribute("data-device-card", kind);
    return c;
  }
  function wsPwasCard(a) {
    var e = a.equipment || {};
    var line = function (kind, on, detail) {
      return el("div", { className: "eq-line", "data-equipment": kind }, [
        el("span", {}, [tag(kind), detail ? el("span", { className: "muted", text: " " + detail }) : null]),
        on ? el("span", { className: "dot-badge dot-badge--ok", text: "Installed" }) : el("span", { className: "dot-badge dot-badge--none", text: "Not installed" }),
      ]);
    };
    var c = el("section", { className: "card eq-wide" }, [
      el("div", { className: "card__head" }, [el("div", { className: "card__title", text: "Weight sensor & PWAS" }), el("span", { className: "muted eq-note", text: "installed / not installed only" })]),
      line("ws", !!e.weightSensor),
      line("pwas", !!e.pwas, e.pwas ? e.pwas.model + " · since " + ui.formatDate(String(e.pwas.installedAt).slice(0, 10)) : null),
    ]);
    return c;
  }

  // ---- Operations history (mockup): a timeline, newest first, with the technician's name.
  var OP_STATUS = { pending: "waiting for approval", approved: "approved", rejected: "rejected" };
  function operationsCard(a) {
    var canOpen = global.ItsSession.can("operations.approve");
    var items = (a.operations || []).map(function (o) {
      var meta = [o.technician, ui.formatDate(String(o.performedAt).slice(0, 10))];
      if (o.status !== "pending" && o.decidedBy) meta.push((o.status === "approved" ? "approved by " : "rejected by ") + o.decidedBy);
      return {
        at: String(o.performedAt), kind: o.status, ref: o.reference, id: o.id,
        title: o.categoryLabel + " " + o.operationLabel + " — " + (o.recordedWithoutApproval ? "recorded (no approval needed)" : OP_STATUS[o.status]) + (o.returned ? " (returned)" : ""),
        meta: meta.join(" · ") + (o.removalReason ? " · Reason: " + o.removalReason : "") + (o.status === "rejected" && o.decisionReason ? " — “" + o.decisionReason + "”" : ""),
      };
    });
    // Installations brought in from the installation sheet and earlier dates from the old workbook.
    var e = a.equipment || {};
    [e.gps, e.dashcam].concat(e.history || []).forEach(function (x) {
      if (!x || x.source !== "import") return;
      items.push({ at: x.installedOn || "", kind: "migrated", title: CAT[x.type] + " installation — migrated record", meta: "Installation sheet · installed " + (x.installedOn ? ui.formatDate(x.installedOn) : "date not recorded") });
    });
    (e.legacyDates || []).forEach(function (x) {
      items.push({ at: x.installedOn, kind: "migrated", title: CAT[x.type] + " installation — migrated record", meta: "Old workbook · installed " + ui.formatDate(x.installedOn) });
    });
    items.sort(function (x, y) { return x.at < y.at ? 1 : x.at > y.at ? -1 : 0; });
    var body = !items.length
      ? [el("p", { className: "timeline__empty", text: "No operations yet." })]
      : [el("ol", { className: "op-timeline" }, items.map(function (i) {
        return el("li", { className: "op-timeline__ev op-timeline__ev--" + i.kind, "data-asset-op": i.ref || "migrated" }, [
          el("div", { className: "op-timeline__h", text: i.title }),
          el("div", { className: "op-timeline__d" }, [i.meta, i.ref ? " · " + i.ref : null, i.ref && canOpen ? " · " : null, i.ref && canOpen ? el("a", { className: "link", href: "/admin/approvals.html?tx=" + encodeURIComponent(i.id), text: "Open" }) : null]),
        ]);
      }))];
    return card("clipboard-check", "Operations history", body);
  }

  // ---- Devices history (mockup "Installations history"): every device on this asset, from – to.
  function devicesHistoryCard(a) {
    var e = a.equipment || {};
    var rows = [];
    [e.gps, e.dashcam].forEach(function (x) { if (x) rows.push({ x: x, current: true }); });
    (e.history || []).forEach(function (x) { rows.push({ x: x, current: false }); });
    rows.sort(function (p, q) { return (p.current === q.current ? 0 : p.current ? -1 : 1) || String(q.x.installedOn || "").localeCompare(String(p.x.installedOn || "")); });
    var trs = rows.map(function (r) {
      var x = r.x;
      return el("tr", { "data-device-history": x.imei }, [
        el("td", {}, [tag(x.type)]),
        el("td", { className: "mono" }, [x.imei, x.aiCamera ? el("span", { className: "cell-sub", text: "AI " + x.aiCamera }) : null]),
        el("td", { className: "mono", title: x.sim ? x.sim.iccid : null, text: x.sim ? "…" + x.sim.iccid.slice(-4) : "—" }),
        el("td", { className: "nowrap", text: x.installedOn ? ui.formatDate(x.installedOn) : "—" }),
        el("td", {}, r.current ? [ui.badge("Active", "success")] : [el("span", { className: "nowrap", text: x.removedOn ? ui.formatDate(x.removedOn) : "—" }), x.removalReason ? el("span", { className: "cell-sub", text: x.removalReason }) : null]),
      ]);
    });
    (e.legacyDates || []).forEach(function (d) {
      trs.push(el("tr", { "data-device-history": "legacy" }, [
        el("td", {}, [tag(d.type)]), el("td", { className: "muted", text: "Old workbook (" + d.seq + (d.seq === 1 ? "st" : d.seq === 2 ? "nd" : d.seq === 3 ? "rd" : "th") + " installation)" }),
        el("td", { className: "muted", text: "—" }), el("td", { className: "nowrap", text: ui.formatDate(d.installedOn) }), el("td", { className: "muted", text: "—" }),
      ]));
    });
    var table = el("div", { className: "table-wrap" }, [el("table", { className: "table table--compact" }, [
      el("thead", {}, [el("tr", {}, ["Type", "Device", "SIM ICCID", "From", "To"].map(function (h) { return el("th", { text: h }); }))]),
      el("tbody", {}, trs.length ? trs : [ui.emptyState("cpu", "No device has been installed on this asset yet.", 5)]),
    ])]);
    var c = el("section", { className: "card" }, [
      el("div", { className: "card__head" }, [el("div", { className: "card__title" }, [ui.icon("history"), "Devices history"]), el("span", { className: "muted eq-note", text: "closed rows are kept, never overwritten" })]),
      table,
    ]);
    return c;
  }

  // ---- Department / project and driver (mockup): the current one, who set it, and the previous one.
  function assignedBy(h) {
    if (!h) return null;
    return el("div", { className: "assigned-by" }, ["assigned " + ui.formatDate(String(h.from).slice(0, 10)) + (h.by ? " by " : " (imported)"), h.by ? el("strong", { text: h.by }) : null]);
  }
  function previously(text, until) {
    return el("div", { className: "previously", text: "Previously: " + text + (until ? " (until " + ui.formatDate(String(until).slice(0, 10)) + ")" : "") });
  }
  function departmentCard(a) {
    var hist = a.departmentHistory || [];
    var cur = hist[0] && !hist[0].to ? hist[0] : null;
    var prev = cur ? hist[1] : hist[0];
    var body = a.department
      ? [el("div", { className: "dept-big" }, [el("span", { className: "dept-big__ic", text: a.department.name.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() }), el("strong", { text: a.department.name })]), assignedBy(cur)]
      : [el("div", { className: "assignee__empty" }, [ui.icon("building-2"), "No department / project set yet"])];
    if (prev) body.push(previously(prev.name, prev.to));
    var edit = canManage ? ui.iconButton("pencil", "Edit", "btn btn--secondary btn--small", changeDepartment, { "data-change-department": "" }) : null;
    return card("building-2", "Department / project", body, edit);
  }
  var showId = false;
  /** The driver's current assets (mockup): this asset is marked, the others open their profile. */
  function assignedAssets(list) {
    if (!list.length) return null;
    var rows = list.map(function (x) {
      return el("div", { className: "drv-assets__row" }, x.current
        ? [el("span", { className: "mono", text: x.assetNo }), el("span", { className: "drv-assets__this", text: "this asset" })]
        : [el("a", { className: "mono link", href: "/admin/asset.html?id=" + encodeURIComponent(x.id), text: x.assetNo })]);
    });
    if (list.length > 1) rows.push(el("div", { className: "drv-assets__dup" }, [ui.badge("Duplicate driver", "warning")]));
    return el("div", { className: "drv-assets" }, rows);
  }
  function driverCard(a) {
    var hist = a.driverHistory || [];
    var cur = hist[0] && !hist[0].to ? hist[0] : null;
    var prev = cur ? hist[1] : hist[0];
    var body;
    if (a.driver) {
      var dd = a.driverDetails || {};
      var idText = dd.idNumber ? (dd.personal && !showId ? "••••••" + String(dd.idNumber).slice(-4) : dd.idNumber) : null;
      var toggle = dd.personal && dd.idNumber ? el("button", { type: "button", className: "link-btn", text: showId ? "Hide" : "Show", onclick: function () { showId = !showId; render(); } }) : null;
      body = [
        el("div", { className: "drv" }, [ui.avatar(a.driver.fullName), el("div", {}, [el("strong", { text: a.driver.fullName }), el("span", { className: "muted drv__pos", text: dd.position || "Driver" })])]),
        kvRows([
          ["Badge No.", a.driver.badge, "mono"],
          ["ID / Iqama", idText ? el("span", {}, [el("span", { className: "mono", text: idText }), toggle]) : null],
          ["Mobile No.", dd.mobile, "mono"],
          ["Assigned assets", assignedAssets(dd.assignedAssets || [])],
        ]),
        el("div", {}, [dd.addedInApp ? ui.badge("Added in the app (not in BQ EMP)", "warning") : ui.badge(dd.fromBqEmp === false ? "No longer in BQ EMP" : "From employee list (BQ EMP)", dd.fromBqEmp === false ? "warning" : "info")]),
        assignedBy(cur),
      ];
    } else {
      body = [el("div", { className: "assignee__empty" }, [ui.icon("steering-wheel"), "No driver assigned"])];
    }
    if (prev) body.push(previously(prev.fullName + " (" + prev.badge + ")", prev.to));
    var actions = canManage ? el("span", { className: "card__actions" }, [
      ui.iconButton("pencil", a.driver ? "Edit" : "Assign driver", "btn btn--secondary btn--small", assignDriver, { "data-assign-driver": "" }),
      a.driver ? ui.iconButton("unlink", "Remove", "btn btn--ghost btn--small", removeDriver) : null,
    ]) : null;
    return card("steering-wheel", "Driver", body, actions);
  }

  function render() {
    var a = asset;
    document.title = a.assetNo + " · 4S-OMS";
    var titleNode = document.querySelector("[data-topbar-title]");
    if (titleNode) titleNode.textContent = "Asset " + a.assetNo;
    var box = ui.clear(document.querySelector("[data-profile]"));

    // ---- header
    var e = a.equipment || {};
    var pendingOps = (a.operations || []).filter(function (o) { return o.status === "pending"; }).length;
    var badges = [
      a.inBqFleet ? ui.badge("In BQ FLEET", "success") : ui.badge("Not in BQ FLEET", "warning"),
      e.gps ? tag("gps") : null,
      e.dashcam ? tag("dashcam") : ui.badge("No Dashcam", "neutral"),
      e.weightSensor ? tag("ws") : null,
      e.pwas ? tag("pwas") : null,
      pendingOps ? ui.badge(pendingOps + " operation" + (pendingOps === 1 ? "" : "s") + " waiting for approval", "warning") : null,
      a.origin === "technician" ? ui.badge("Added by technician", "info") : null,
      a.origin === "installation_sheet" ? ui.badge("From the installation sheet", "neutral") : null,
      a.ownership === "rental" ? ui.badge("Rental", "neutral") : null,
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

    // ---- fleet details | department and driver
    box.appendChild(el("div", { className: "profile-grid" }, [
      el("div", { className: "profile-col" }, [fleetCard(a)]),
      el("div", { className: "profile-col" }, [departmentCard(a), driverCard(a)]),
    ]));
    // ---- GPS | Dashcam, then weight sensor & PWAS
    box.appendChild(el("div", { className: "profile-devices" }, [deviceCard("gps", e.gps, a), deviceCard("dashcam", e.dashcam, a), wsPwasCard(a)]));
    // ---- operations history | devices history
    box.appendChild(el("div", { className: "profile-history" }, [operationsCard(a), devicesHistoryCard(a)]));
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
    d.body.appendChild(ui.field("Department / project", select, "The previous one is shown under Previously, and every change is in the audit log."));
    select.focus();
  }

  function assignDriver() {
    var chosen = null;
    var created = null; // the new driver, once saved (a retry then only assigns)
    var search = el("input", { className: "input", type: "search", placeholder: "Badge or name", "aria-label": "Search employees" });
    var list = el("div", { className: "picker", role: "list" }, [el("p", { className: "picker__empty", text: "Type at least 2 characters." })]);
    // New driver (not in BQ EMP), as in the mockup: shown from "+ Add new driver".
    var nBadge = el("input", { className: "input mono", maxlength: "20", autocomplete: "off", "data-new-driver": "badge" });
    var nIqama = el("input", { className: "input mono", inputmode: "numeric", maxlength: "10", placeholder: "10 digits", autocomplete: "off", "data-new-driver": "iqama" });
    var nName = el("input", { className: "input", maxlength: "200", placeholder: "Full name", autocomplete: "off", "data-new-driver": "name" });
    var nMobile = el("input", { className: "input mono", inputmode: "tel", maxlength: "20", placeholder: "5XXXXXXXX", autocomplete: "off", "data-new-driver": "mobile" });
    var nPosition = el("input", { className: "input", maxlength: "120", placeholder: "Optional", autocomplete: "off", "data-new-driver": "position" });
    var newForm = el("div", { className: "new-driver", hidden: true, "data-new-driver-form": "" }, [
      el("p", { className: "new-driver__title", text: "New driver (not in BQ EMP)" }),
      el("div", { className: "form-row" }, [ui.field("Badge No.", nBadge), ui.field("Iqama *", nIqama)]),
      el("div", { className: "field-spaced" }, [ui.field("Employee name *", nName)]),
      el("div", { className: "form-row" }, [ui.field("Mobile No. *", nMobile), ui.field("Position", nPosition)]),
      el("p", { className: "field__hint", text: "Added to Employees as “Added in the app”. If a later BQ EMP file has this badge, the file's details replace these." }),
    ]);
    var d = ui.openDialog({
      title: "Driver for " + asset.assetNo,
      icon: "steering-wheel",
      submitLabel: "Assign",
      onSubmit: async function () {
        if (!newForm.hidden) {
          if (!created) {
            created = await global.ItsApi.post("/api/admin/employees/drivers", {
              badge: nBadge.value.trim(), fullName: nName.value.trim(), idNumber: nIqama.value.trim(), mobile: nMobile.value.trim(), position: nPosition.value.trim(),
            });
          }
          return submitDriver(created, undefined, d);
        }
        if (!chosen) throw new Error("Choose an employee from the list, or add a new driver.");
        return submitDriver(chosen, undefined, d);
      },
    });
    var submitBtn = d.dialog.querySelector("button[type=submit]");
    function showNewForm(badge) {
      chosen = null;
      nBadge.value = badge;
      newForm.hidden = false;
      submitBtn.textContent = "Add driver & assign";
      (badge ? nIqama : nBadge).focus();
    }
    function hideNewForm() {
      if (created) return; // already saved: keep the form so a retry only assigns
      newForm.hidden = true;
      submitBtn.textContent = "Assign";
    }
    d.body.appendChild(ui.field("Employee (BQ EMP)", search, "Only active employees from the latest BQ EMP file are listed."));
    d.body.appendChild(list);
    d.body.appendChild(newForm);
    function addNewButton(q) {
      var isBadge = /^[0-9A-Za-z-]{1,20}$/.test(q) && /\d/.test(q);
      return el("button", { type: "button", className: "btn btn--secondary btn--small", "data-add-new-driver": "", text: "+ Add new driver", onclick: function () { showNewForm(isBadge ? q : ""); } });
    }
    var run = ui.debounce(async function () {
      var q = search.value.trim();
      hideNewForm();
      if (q.length < 2) return;
      try {
        var people = await global.ItsApi.get("/api/admin/employees/search?q=" + encodeURIComponent(q));
        if (search.value.trim() !== q) return;
        ui.clear(list);
        if (!people.length) {
          return void list.appendChild(el("div", { className: "picker__empty" }, [
            el("p", {}, [el("strong", { className: "mono", text: q }), " is not in the employee list."]),
            addNewButton(q),
          ]));
        }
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
        list.appendChild(el("div", { className: "picker__more" }, [el("span", { className: "muted", text: "Not in the list?" }), addNewButton(q)]));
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
