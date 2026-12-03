/* SIM Cards. Requires sims.view (list, export); adding, updating status and importing require sims.manage.
   Import flow (mockup CR-6): choose the file -> preview (nothing saved) -> import the valid rows.
   Rejected rows can be downloaded with the reason. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var state = { category: "gps", status: "", q: "", page: 1, pageSize: 50 };
  var seq = 0;

  var PROFILE = { m2mlight: "M2MLight", public: "Public", private_individual: "Private individual" };
  var STATUS = {
    available: ["Available", "success"],
    public: ["Public", "neutral"],
    private: ["Private", "warning"],
    defective: ["Defective", "danger"],
  };

  function activation(s) {
    if (s.providerStatus !== "active") return el("span", { className: "dot-badge dot-badge--none", text: "Inactive" });
    return el("span", {}, [
      el("span", { className: "dot-badge dot-badge--ok", text: "Active" }),
      el("span", { className: "cell-sub", text: s.activationDate ? ui.formatDate(s.activationDate) : "Date not received yet" }),
    ]);
  }

  function render(data) {
    var c = data.counts;
    document.querySelector("[data-count-gps]").textContent = c.gps.total ? c.gps.total.toLocaleString() : "";
    document.querySelector("[data-count-dashcam]").textContent = c.dashcam.total ? c.dashcam.total.toLocaleString() : "";
    document.querySelector("[data-count]").textContent = data.total.toLocaleString() + " SIM" + (data.total === 1 ? "" : "s");
    updateExportLinks(data.total, c.gps.total + c.dashcam.total);
    var body = ui.clear(document.querySelector("[data-body]"));
    if (!data.items.length) {
      var any = c.gps.total + c.dashcam.total;
      body.appendChild(ui.emptyState("card-sim", any ? "No SIM card matches." : "No SIM cards yet." + (global.ItsSession.can("sims.manage") ? " Import the SIM Excel file or add a SIM to start." : ""), 10));
      return;
    }
    var canManage = global.ItsSession.can("sims.manage");
    data.items.forEach(function (s) {
      var st = STATUS[s.status] || [s.status, "neutral"];
      var action = null;
      if (canManage) {
        action = el("button", { type: "button", className: "btn btn--secondary btn--small", "data-update-status": s.iccid }, [ui.icon("pencil", "icon--sm"), "Update status"]);
        action.addEventListener("click", function () { openStatus(s); });
      }
      body.appendChild(el("tr", { "data-sim-row": s.iccid }, [
        el("td", { className: "mono nowrap", text: s.iccid }),
        el("td", { className: "mono nowrap", text: s.msisdn || "–" }),
        el("td", { className: "mono nowrap" }, [s.imsi ? s.imsi : el("span", { className: "muted", text: "Not received yet" })]),
        el("td", { text: PROFILE[s.profile] || s.profile }),
        el("td", {}, [ui.badge(st[0], st[1]), s.cancellation ? el("span", { className: "cell-sub", text: s.cancellation.batchNo + " · " + s.cancellation.statusLabel }) : null]),
        el("td", {}, [activation(s)]),
        el("td", {}, [ui.usage(s.usage)]),
        el("td", { className: "muted", text: s.assetNo || "–" }),
        el("td", { className: "muted", text: s.location || "–" }),
        el("td", { className: "table__actions" }, [action]),
      ]));
    });
  }

  // ------------------------------------------------------------------ export
  /** "This view" follows the tab, status filter and search; "All SIM cards" exports everything. */
  function updateExportLinks(viewTotal, allTotal) {
    var p = new URLSearchParams({ category: state.category });
    if (state.status) p.set("status", state.status);
    if (state.q) p.set("q", state.q);
    document.querySelector("[data-export-view]").setAttribute("href", "/api/admin/sims/export?" + p.toString());
    var desc = [state.category === "gps" ? "GPS SIMs" : "Dashcam SIMs"];
    if (state.status) desc.push(STATUS[state.status][0]);
    if (state.q) desc.push("matching “" + state.q + "”");
    document.querySelector("[data-export-view-hint]").textContent = desc.join(" · ") + " — " + viewTotal.toLocaleString() + " SIM" + (viewTotal === 1 ? "" : "s");
    document.querySelector("[data-export-all-hint]").textContent = "GPS and Dashcam SIMs, every status — " + allTotal.toLocaleString() + " SIM" + (allTotal === 1 ? "" : "s");
  }

  // --------------------------------------------------------------- dialogs
  function segmented(options, value, onChange) {
    var group = el("div", { className: "segmented segmented--block", role: "group" });
    options.forEach(function (o) {
      var b = el("button", { type: "button", className: "segmented__btn", "aria-pressed": String(o.value === value), "data-value": o.value, text: o.label });
      b.addEventListener("click", function () {
        group.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        onChange(o.value);
      });
      group.appendChild(b);
    });
    return group;
  }

  function labelled(text, required, control, hint) {
    return el("div", { className: "field" }, [
      el("span", { className: "field__label" }, [text, required ? el("em", { className: "req", text: " *" }) : null]),
      control,
      hint || null,
    ]);
  }

  function select(options, value) {
    var s = el("select", { className: "input" });
    options.forEach(function (o) { s.appendChild(el("option", { value: o.value, text: o.label, selected: o.value === value })); });
    return s;
  }

  var TYPE_OPTIONS = [
    { value: "m2mlight", label: "M2MLight" },
    { value: "public", label: "Public" },
    { value: "private_individual", label: "Private individual" },
  ];
  var TYPE_NOTE = {
    m2mlight: "Status will be Available. An M2MLight SIM is Available or Defective; a GPS SIM fits only a GPS device, a Dashcam SIM only a Dashcam.",
    public: "Status will be Public (fixed by the profile). Public SIMs are not installed.",
    private_individual: "Status will be Private. It must be converted to M2MLight before technicians can install it.",
  };
  var today = function () {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  };
  var digits = function (v) { return String(v || "").replace(/[\s-]/g, ""); };

  function openAdd() {
    var v = { category: state.category, profile: "m2mlight", providerStatus: "inactive" };
    var iccid = el("input", { className: "input mono", inputmode: "numeric", maxlength: "24", placeholder: "18–20 digits", autocomplete: "off", "data-field": "iccid" });
    var iccidErr = el("span", { className: "field__error" });
    var msisdn = el("input", { className: "input mono", inputmode: "numeric", maxlength: "20", placeholder: "9668XXXXXXXXXXX", autocomplete: "off", "data-field": "msisdn" });
    var imsi = el("input", { className: "input mono", inputmode: "numeric", maxlength: "20", placeholder: "If available", autocomplete: "off", "data-field": "imsi" });
    var type = select(TYPE_OPTIONS, v.profile);
    type.setAttribute("data-field", "profile");
    // SIM type (GPS / Dashcam) and SIM profile are dropdown lists (as in the mockup's Add SIM form).
    var category = select([{ value: "gps", label: "GPS SIM" }, { value: "dashcam", label: "Dashcam SIM" }], v.category);
    category.setAttribute("data-field", "category");
    category.addEventListener("change", function () { v.category = category.value; });
    var date = el("input", { className: "input", type: "date", max: today(), "data-field": "activationDate" });
    var location = el("input", { className: "input", maxlength: "120", placeholder: "e.g. Dammam warehouse", "data-field": "location" });
    var note = el("p", { className: "field__hint" });
    var dateHint = el("span", { className: "field__hint" });

    function refresh() {
      note.textContent = TYPE_NOTE[type.value];
      date.disabled = v.providerStatus !== "active";
      if (date.disabled) date.value = "";
      dateHint.textContent = date.disabled ? "Not needed while the SIM is Inactive." : "Optional — leave empty if you do not have it yet.";
      var d = digits(iccid.value);
      var err = d && !/^\d+$/.test(d) ? "ICCID may only contain digits." : d && (d.length < 18 || d.length > 20) ? "ICCID must be 18–20 digits (" + d.length + " entered)." : "";
      iccidErr.textContent = err;
      iccid.classList.toggle("input--bad", !!err);
    }
    [iccid, type].forEach(function (x) { x.addEventListener("input", refresh); });
    type.addEventListener("change", refresh);

    var d = ui.openDialog({
      title: "Add SIM card to inventory",
      icon: "card-sim",
      submitLabel: "Add SIM",
      onSubmit: async function () {
        var sim = await global.ItsApi.post("/api/admin/sims", {
          category: v.category,
          iccid: iccid.value,
          msisdn: msisdn.value,
          imsi: imsi.value,
          profile: type.value,
          providerStatus: v.providerStatus,
          activationDate: date.disabled ? null : date.value || null,
          location: location.value,
        });
        ui.toast("SIM " + sim.iccid + " added — recorded in the audit log");
        if (state.category !== sim.category) selectCategory(sim.category);
        else reload();
      },
    });
    d.body.appendChild(el("div", { className: "form-row" }, [labelled("SIM type", true, category), labelled("SIM profile", true, type)]));
    d.body.appendChild(labelled("ICCID", true, iccid, iccidErr));
    d.body.appendChild(el("div", { className: "form-row" }, [labelled("MSISDN", false, msisdn), labelled("IMSI", false, imsi)]));
    d.body.appendChild(el("div", { className: "form-row" }, [
      labelled("SIM Status", true, segmented([{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }], v.providerStatus, function (x) { v.providerStatus = x; refresh(); })),
      labelled("Activation date", false, date, dateHint),
    ]));
    d.body.appendChild(labelled("Location", false, location));
    d.body.appendChild(el("div", { className: "inline-alert inline-alert--info inline-alert--spaced" }, [ui.icon("info"), note]));
    refresh();
    setTimeout(function () { iccid.focus(); }, 50);
  }

  function openStatus(s) {
    var v = { providerStatus: s.providerStatus, profile: s.profile, status: s.status };
    var st = STATUS[s.status] || [s.status, "neutral"];
    var date = el("input", { className: "input", type: "date", max: today(), value: s.activationDate || "", "data-field": "activationDate" });
    var dateHint = el("span", { className: "field__hint" });
    var type = select(TYPE_OPTIONS, s.profile);
    var statusBox = el("div");
    var location = el("input", { className: "input", maxlength: "120", placeholder: "e.g. Dammam warehouse", value: s.location || "", "data-field": "location" });
    var summary = el("p", { className: "change-summary", "aria-live": "polite" });
    var submit;

    function nextStatus() {
      if (v.profile !== s.profile) return { m2mlight: "available", public: "public", private_individual: "private" }[v.profile];
      return v.status;
    }
    function changes() {
      var out = {};
      var list = [];
      if (v.providerStatus !== s.providerStatus) {
        out.providerStatus = v.providerStatus;
        list.push("SIM Status: " + (s.providerStatus === "active" ? "Active" : "Inactive") + " → " + (v.providerStatus === "active" ? "Active" : "Inactive"));
      }
      if (!date.disabled && (date.value || "") !== (s.activationDate || "")) {
        out.activationDate = date.value || null;
        list.push("Activation date: " + (s.activationDate ? ui.formatDate(s.activationDate) : "none") + " → " + (date.value ? ui.formatDate(date.value) : "none"));
      }
      if (v.profile !== s.profile) {
        out.profile = v.profile;
        list.push("SIM profile: " + PROFILE[s.profile] + " → " + PROFILE[v.profile]);
      }
      var ns = nextStatus();
      if (ns !== s.status) {
        if (v.profile === s.profile) out.status = ns;
        list.push("Status: " + STATUS[s.status][0] + " → " + STATUS[ns][0]);
      }
      if (location.value.trim() !== (s.location || "")) {
        out.location = location.value.trim();
        list.push("Location: " + (s.location || "none") + " → " + (location.value.trim() || "none"));
      }
      return { body: out, list: list };
    }
    function refresh() {
      date.disabled = v.providerStatus !== "active";
      dateHint.textContent = date.disabled ? "An Inactive SIM keeps the date it was activated on." : "Optional — leave empty if you do not have it yet.";
      ui.clear(statusBox);
      if (v.profile !== s.profile) {
        statusBox.appendChild(el("div", { className: "fixed-value", text: STATUS[nextStatus()][0] + " — set by the new SIM profile." }));
      } else if (s.profile === "m2mlight") {
        statusBox.appendChild(segmented([{ value: "available", label: "Available" }, { value: "defective", label: "Defective" }], v.status, function (x) { v.status = x; refresh(); }));
      } else {
        statusBox.appendChild(el("div", { className: "fixed-value", text: s.profile === "public" ? "Public — fixed by the Public type." : "Private — convert it to M2MLight (SIM profile) before use." }));
      }
      var c = changes();
      summary.textContent = c.list.length ? c.list.join("  ·  ") : "No changes yet.";
      if (submit) submit.disabled = !c.list.length;
    }
    type.addEventListener("change", function () { v.profile = type.value; v.status = s.status; refresh(); });
    [date, location].forEach(function (x) { x.addEventListener("input", refresh); });

    var d = ui.openDialog({
      title: "Update SIM status",
      icon: "card-sim",
      submitLabel: "Save changes",
      onSubmit: async function () {
        var c = changes();
        if (!c.list.length) throw new Error("Nothing has changed.");
        await global.ItsApi.patch("/api/admin/sims/" + s.id + "/status", c.body);
        ui.toast("SIM " + s.iccid + " updated — recorded in the audit log");
        reload();
      },
    });
    submit = d.dialog.querySelector("button[type=submit]");
    var keep = new MutationObserver(function () { if (!changes().list.length && !submit.disabled) submit.disabled = true; });
    keep.observe(submit, { attributes: true, attributeFilter: ["disabled"] });
    d.body.appendChild(el("p", { className: "dialog__sub" }, ["ICCID " + s.iccid + " · " + (s.category === "gps" ? "GPS SIM" : "Dashcam SIM") + " · ", ui.badge(st[0], st[1])]));
    d.body.appendChild(el("div", { className: "form-row form-row--first" }, [
      labelled("SIM Status", false, segmented([{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }], v.providerStatus, function (x) { v.providerStatus = x; refresh(); })),
      labelled("Activation date", false, date, dateHint),
    ]));
    d.body.appendChild(el("div", { className: "form-row" }, [labelled("SIM profile", false, type), labelled("Status", false, statusBox)]));
    d.body.appendChild(labelled("Location", false, location));
    d.body.appendChild(summary);
    refresh();
  }

  async function load() {
    var mine = ++seq;
    var p = new URLSearchParams({ category: state.category, page: String(state.page), pageSize: String(state.pageSize) });
    if (state.q) p.set("q", state.q);
    if (state.status) p.set("status", state.status);
    var data = await global.ItsApi.get("/api/admin/sims?" + p.toString());
    if (mine !== seq) return;
    render(data);
    ui.pager(document.querySelector("[data-pager]"), data.page, data.pageSize, data.total, function (n) {
      state.page = n;
      reload();
    });
  }

  function reload() {
    load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
  }

  async function loadNote() {
    var box = ui.clear(document.querySelector("[data-note]"));
    if (!global.ItsSession.can("sims.manage")) return;
    var imports = await global.ItsApi.get("/api/admin/sims/imports");
    if (!imports.length) return;
    var last = imports[0];
    box.appendChild(el("div", { className: "inline-alert inline-alert--info" }, [ui.icon("file-check"), el("p", {}, [
      "Last SIM import: ", el("strong", { text: last.fileName }),
      " · " + ui.formatDateTime(last.uploadedAt) + (last.uploadedBy ? " by " + last.uploadedBy : "") +
        " · " + last.added + " added, " + last.updated + " updated, " + last.rowsRejected + " rejected",
    ])]));
  }

  // ------------------------------------------------------------------ import
  function openImport() {
    global.ItsImport.open({
      title: "Import SIM cards from Excel",
      inputId: "sim-file",
      dropTitle: "Drop the SIM Excel file here",
      columnsText: "Columns: IMSI · MSISDN · ICCID · SIM TYPE · Package · SIM Status · Activation Date",
      intro: [
        "Use your SIM inventory file as it is, or the ",
        el("a", { href: "/admin/templates/sim-import-template.xlsx", download: "SIM IMPORT TEMPLATE.xlsx", text: "SIM template" }),
        ". SIMs are matched by ICCID: new ones are added, existing ones updated, and SIMs missing from the file are left as they are. Empty IMSI or activation date cells never erase saved values. Nothing is saved until you press Import.",
      ],
      previewUrl: "/api/admin/sims/import/preview",
      importUrl: "/api/admin/sims/import",
      toImport: function (p) { return p.added + p.updated; },
      tiles: function (p) {
        return [
          [p.added, "New SIMs — will be added", "ok"],
          [p.updated, "Existing SIMs — will be updated"],
          [p.unchanged, "Already up to date"],
          [p.rejected, "Rejected — not imported", p.rejected ? "bad" : ""],
        ];
      },
      notes: function (p) {
        var notes = [];
        if (p.added) {
          notes.push("New: " + (p.addedByCategory.gps || 0).toLocaleString() + " GPS, " + (p.addedByCategory.dashcam || 0).toLocaleString() + " Dashcam · " +
            (p.addedByProfile.m2mlight || 0).toLocaleString() + " M2MLight (Available), " + (p.addedByProfile.public || 0).toLocaleString() + " Public, " +
            (p.addedByProfile.private_individual || 0).toLocaleString() + " Private individual.");
        }
        if (p.convertedToM2MLight) notes.push(p.convertedToM2MLight + " Private individual SIM(s) are now M2MLight and become Available.");
        if (p.withoutImsi) notes.push(p.withoutImsi.toLocaleString() + " SIM(s) have no IMSI yet and " + p.withoutActivationDate.toLocaleString() + " no activation date yet; a later file fills them in.");
        if (p.msisdnCountryCodeAdded) notes.push(p.msisdnCountryCodeAdded + " MSISDN(s) had no 966 country code; it is added.");
        return notes;
      },
      onImported: function (r) {
        state.page = 1;
        reload();
        loadNote().catch(function () {});
        ui.toast(r.added.toLocaleString() + " added · " + r.updated.toLocaleString() + " updated" + (r.rejected ? " · " + r.rejected + " rejected rows not imported" : ""));
      },
    });
  }
  function selectCategory(category) {
    state.category = category;
    state.page = 1;
    document.querySelectorAll("[data-category]").forEach(function (x) { x.setAttribute("aria-selected", x.getAttribute("data-category") === category ? "true" : "false"); });
    reload();
  }

  global.addEventListener("its:ready", function () {
    if (global.ItsSession.can("sims.manage")) {
      document.querySelector("[data-template]").hidden = false;
      var importBtn = document.querySelector("[data-import]");
      importBtn.hidden = false;
      importBtn.addEventListener("click", openImport);
      var addBtn = document.querySelector("[data-add]");
      addBtn.hidden = false;
      addBtn.addEventListener("click", openAdd);
    }
    // Close the export menu after a choice or a click elsewhere.
    var menu = document.querySelector("[data-export-menu]");
    menu.querySelectorAll("a").forEach(function (a) { a.addEventListener("click", function () { menu.open = false; }); });
    document.addEventListener("click", function (e) { if (menu.open && !menu.contains(e.target)) menu.open = false; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") menu.open = false; });
    document.querySelectorAll("[data-category]").forEach(function (b) {
      b.addEventListener("click", function () { selectCategory(b.getAttribute("data-category")); });
    });
    document.querySelectorAll("[data-status]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.status = b.getAttribute("data-status");
        state.page = 1;
        document.querySelectorAll("[data-status]").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        reload();
      });
    });
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) {
      state.q = e.target.value.trim();
      state.page = 1;
      reload();
    }, 300));
    // Links from SIM Consumption: ?category=gps|dashcam&q=<ICCID>.
    var params = new URLSearchParams(global.location.search);
    if (params.get("category") === "dashcam") {
      state.category = "dashcam";
      document.querySelectorAll("[data-category]").forEach(function (x) { x.setAttribute("aria-selected", x.getAttribute("data-category") === "dashcam" ? "true" : "false"); });
    }
    if (params.get("q")) {
      state.q = params.get("q").trim().slice(0, 40);
      document.querySelector("[data-search]").value = state.q;
    }
    reload();
    loadNote().catch(function () {});
  });
})(window, document);
