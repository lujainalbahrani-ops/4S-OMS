/* Technician form (mockup "Technician App"; decisions R-02 and CR-1 / CR-2).
   No sign-in: the page is opened with the shared link (#k=<key>); the key is kept on the
   phone and sent with every request. The form shows only what the chosen operation needs;
   the server checks every rule again. After submitting, only the reference is shown. */
(function (global, document) {
  "use strict";

  var KEY_STORE = "its.technicianKey";
  var OPS = {
    gps: ["new", "sim", "dev", "rem", "cfg", "mnt"],
    dashcam: ["new", "sim", "dev", "rem", "cfg", "mnt", "ai"],
    weight_sensor: ["new", "rem", "mnt"],
    pwas: ["new", "rem", "mnt"],
  };
  var OP_LABEL = { new: "New installation", sim: "SIM replacement", dev: "Device replacement", rem: "Removal", cfg: "Configuration", mnt: "Maintenance", ai: "Replace AI camera" };
  var CAT_LABEL = { gps: "GPS", dashcam: "Dashcam", weight_sensor: "Weight sensor", pwas: "PWAS" };
  // Why a device is removed: required on every Removal (same list as the server).
  var REMOVAL_REASONS = [["inside_plant", "Going inside the plant"], ["removal_request", "Removal request received"], ["sold_asset", "Sold asset"], ["not_operational", "Asset not operational"], ["other", "Other"]];
  var DEVICE_GOES_TO = [["available", "Available stock"], ["maintenance", "Maintenance"], ["defective", "Defective"]];
  var SIM_BECOMES = [["available", "Available"], ["defective", "Defective"]];
  var MAX_PHOTOS = 10;
  // Maintenance changes nothing on the asset, so it does not wait for approval (decision 5 Dec 2026).
  var MNT_NOTE = "Nothing changes on the asset, so no approval is needed: the work, photos and notes are recorded in the asset's history as soon as it is sent.";
  // A PWAS Install on an asset already in the system is recorded at once too, so its Maintenance can follow (decision 17 Dec 2026).
  var PWAS_NEW_NOTE = "No approval is needed: as soon as it is sent, {asset} is recorded as having this PWAS installed, and you can then record its Maintenance.";
  /** Recorded at once, without approval (same rule as the server). */
  function recordsAtOnce() { return state.op === "mnt" || (state.category === "pwas" && state.op === "new" && !state.newAsset); }

  var $ = function (sel) { return document.querySelector(sel); };
  var Outbox = global.ItsOutbox;
  var PACK_MAX_AGE_MS = 10 * 60 * 1000; // refresh the lists kept on the phone when older than this and online
  // pack: lists kept on the phone for offline use; outbox: operations recorded on this phone;
  // editing: the clientId of a saved operation loaded back into the form to fix it.
  var state = { session: null, ownership: "company", asset: null, newAsset: null, category: "gps", op: null, pick: {}, disp: {}, pwasModel: "", removal: { reason: "", other: "" }, photos: [], pack: null, outbox: [], online: global.navigator.onLine !== false, editing: null };

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === "text") n.textContent = v;
      else if (k === "className") n.className = v;
      else if (k.indexOf("on") === 0 && typeof v === "function") n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    });
    (children || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  /** The label with the typed part highlighted (any digits in any position, e.g. the last 5 of an IMEI). */
  function marked(label, q) {
    var text = String(label || "");
    var needle = String(q || "").replace(/[\s-]/g, "");
    var b = el("b", { className: "mono" });
    var at = needle ? text.toLowerCase().indexOf(needle.toLowerCase()) : -1;
    if (at === -1) { b.textContent = text; return b; }
    b.appendChild(document.createTextNode(text.slice(0, at)));
    b.appendChild(el("mark", { className: "tmark", text: text.slice(at, at + needle.length) }));
    b.appendChild(document.createTextNode(text.slice(at + needle.length)));
    return b;
  }

  // ------------------------------------------------------------ link & API
  function readKey() {
    var m = /[#&]k=([A-Za-z0-9_-]{16,100})/.exec(global.location.hash || "");
    if (m) {
      try { global.localStorage.setItem(KEY_STORE, m[1]); } catch (e) { /* private mode: keep it for this visit */ state.memKey = m[1]; }
      global.history.replaceState(null, "", global.location.pathname); // keep the key out of the address bar
    }
    try { return global.localStorage.getItem(KEY_STORE) || state.memKey || null; } catch (e) { return state.memKey || null; }
  }
  /** The link was revoked: forget the key and the company lists on this phone; queued operations stay. */
  async function linkRevoked() {
    try { global.localStorage.removeItem(KEY_STORE); } catch (e) { /* ignore */ }
    state.pack = null;
    try { await Outbox.linkRevoked(); } catch (e) { /* ignore */ }
    var waiting = (state.outbox || []).filter(function (x) { return x.status !== "sent"; }).length;
    blocked("This link no longer works", "Ask your administrator for the current technician link, then open it on this phone." +
      (waiting ? " " + waiting + " operation" + (waiting === 1 ? " is" : "s are") + " saved on this phone and will be sent once you open the new link." : ""));
    throw new Error("link");
  }
  function blocked(title, text) {
    $("[data-form]").hidden = true;
    $("[data-receipt]").hidden = true;
    $("[data-blocked]").hidden = false;
    $("[data-blocked-title]").textContent = title;
    $("[data-blocked-text]").textContent = text;
  }
  async function api(path, opts) {
    var o = opts || {};
    var headers = { Accept: "application/json", "X-Technician-Key": state.key || "" };
    var res;
    try {
      res = await fetch("/api/technician" + path, { method: o.method || "GET", headers: headers, body: o.body, credentials: "omit", cache: "no-store" });
    } catch (e) {
      var ne = new Error("No connection. Check the network and try again.");
      ne.network = true;
      setOnline(false);
      throw ne;
    }
    setOnline(true);
    var data = null;
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (res.status === 401) return linkRevoked();
    if (res.status === 429 || res.status >= 502) {
      var busy = new Error("The server is busy or not reachable. Try again in a moment.");
      busy.network = true;
      throw busy;
    }
    if (res.status === 503) {
      blocked("The form is switched off", "Technician submissions are not open at the moment. Ask your administrator.");
      throw new Error("off");
    }
    if (!res.ok || !data || !data.success) {
      var err = new Error((data && data.message) || "Something went wrong. Try again.");
      err.errors = data && data.errors;
      throw err;
    }
    return data.data;
  }

  // ----------------------------------------------------------- segmented
  function bindSeg(root, onChange) {
    root.querySelectorAll("button").forEach(function (b) {
      b.addEventListener("click", function () {
        root.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        root.classList.remove("tseg--bad");
        onChange(b.getAttribute("data-value"));
      });
    });
  }
  function seg(options, value, onChange, cls) {
    var g = el("div", { className: "tseg" + (cls ? " " + cls : ""), role: "group" });
    options.forEach(function (o) { g.appendChild(el("button", { type: "button", "aria-pressed": String(o[0] === value), "data-value": o[0], text: o[1] })); });
    bindSeg(g, onChange);
    return g;
  }

  // --------------------------------------------------------------- asset
  var assetTimer = null;
  function assetResults() {
    var q = $("[data-asset-q]").value.trim();
    clearTimeout(assetTimer);
    assetTimer = setTimeout(async function () {
      var box = $("[data-asset-results]");
      try {
        // The list on the phone answers at once, with or without signal; the server only when there is no list yet.
        var items = state.pack ? packAssets(q) : await api("/assets?ownership=" + state.ownership + "&q=" + encodeURIComponent(q));
        clear(box);
        if (!items.length) box.appendChild(el("div", { className: "tresults__none", text: "No " + (state.ownership === "rental" ? "rental" : "company") + " asset matches" + (q ? " “" + q + "”." : ".") }));
        items.forEach(function (a) {
          box.appendChild(el("button", { type: "button", onmousedown: function (e) { e.preventDefault(); chooseAsset(a); } }, [
            marked(a.assetNo, q), a.description ? el("span", { className: "tresults__sub", text: a.description }) : null,
          ]));
        });
        box.appendChild(el("button", { type: "button", className: "tresults__add", onmousedown: function (e) { e.preventDefault(); showAddAsset(); }, text: "＋ Add asset (not in the list)" }));
        box.hidden = false;
      } catch (e) {
        if (e.network) { clear(box); box.appendChild(el("div", { className: "tresults__none", text: "No signal, and the lists are not on this phone yet. Open the form once with signal." })); box.hidden = false; }
      }
    }, 200);
  }
  /** Search the assets kept on the phone (same matching as the server). */
  function packAssets(q) {
    var k = String(q || "").replace(/\s+/g, "").toUpperCase();
    var t = String(q || "").trim().toLowerCase();
    var list = state.pack.assets.filter(function (a) {
      if (a.ownership !== state.ownership) return false;
      if (!k) return true;
      return a.assetNo.replace(/\s+/g, "").toUpperCase().indexOf(k) !== -1 || (a.description || "").toLowerCase().indexOf(t) !== -1;
    });
    list.sort(function (x, y) {
      var sx = x.assetNo.replace(/\s+/g, "").toUpperCase().indexOf(k) === 0 ? 0 : 1;
      var sy = y.assetNo.replace(/\s+/g, "").toUpperCase().indexOf(k) === 0 ? 0 : 1;
      return sx - sy || (x.assetNo < y.assetNo ? -1 : 1);
    });
    return list.slice(0, 15);
  }
  function packAsset(id) {
    var a = state.pack && state.pack.assets.filter(function (x) { return x.id === id; })[0];
    return a ? JSON.parse(JSON.stringify(a)) : null;
  }
  /**
   * Operations saved on this phone but not sent yet count as "waiting" for the rules (one per asset and category).
   * A PWAS Install is recorded at once when sent, so the asset counts as having that PWAS (its Maintenance can follow).
   */
  function withQueued(a) {
    if (!a) return a;
    state.outbox.forEach(function (e) {
      if (e.status === "sent" || e.clientId === state.editing || !e.form || e.form.assetId !== a.id) return;
      if (e.form.category === "pwas" && e.form.op === "new") { a.pwas = { model: e.form.pwasModel }; return; }
      a.pending = (a.pending || []).concat([{ reference: "saved on this phone, not sent yet", category: e.form.category, operation: e.form.op }]);
    });
    return a;
  }
  async function loadAssetState(id) {
    if (state.online || !state.pack) {
      try { return withQueued(await api("/assets/" + id)); } catch (e) { if (!e.network || !state.pack) throw e; }
    }
    var a = packAsset(id);
    if (!a) throw new Error("This asset is not in the list saved on this phone.");
    a.fromPack = true;
    return withQueued(a);
  }
  async function chooseAsset(a) {
    $("[data-asset-results]").hidden = true;
    $("[data-asset-q]").value = "";
    state.newAsset = null;
    clear($("[data-add-asset]"));
    try {
      state.asset = await loadAssetState(a.id);
    } catch (e) {
      if (e.message !== "link" && e.message !== "off") showErrors([e.message]);
      return;
    }
    resetOperation();
    renderAsset();
  }
  function renderAsset() {
    var box = clear($("[data-asset-chosen]"));
    var picked = state.asset || state.newAsset;
    $("[data-asset-picker]").hidden = !!picked;
    if (!picked) return;
    var label = state.asset ? state.asset.assetNo : state.newAsset.no;
    var desc = state.asset ? state.asset.description : state.newAsset.type || "Type not given";
    box.appendChild(el("div", { className: "tchip" }, [
      el("span", {}, [el("b", { className: "mono", text: label }), desc ? " · " + desc : "", state.newAsset ? el("span", { className: "tbadge", text: "New asset · created when approved" }) : null, (state.asset ? state.asset.ownership : state.ownership) === "rental" ? el("span", { className: "tbadge", text: "Rental" }) : null,
        state.asset && state.asset.fromPack ? el("span", { className: "tbadge tbadge--offline", text: "From the list on this phone (" + ago(state.pack.generatedAt) + ")" }) : null]),
      el("button", { type: "button", className: "tchip__x", "aria-label": "Change asset", text: "×", onclick: function () { state.asset = null; state.newAsset = null; resetOperation(); renderAsset(); render(); $("[data-asset-q]").focus(); } }),
    ]));
    render();
  }
  function showAddAsset() {
    $("[data-asset-results]").hidden = true;
    var box = clear($("[data-add-asset]"));
    var v = { reason: state.ownership === "rental" ? "rental_asset" : "new_asset" };
    var no = el("input", { className: "tinput", maxlength: "10", placeholder: "e.g. 007-09-140 (max 10)", autocomplete: "off", "aria-label": "Asset Number" });
    var type = el("input", { className: "tinput", maxlength: "80", placeholder: "e.g. Tractor Head", "aria-label": "Asset Type" });
    var ch = el("input", { className: "tinput", maxlength: "5", placeholder: "letters or digits", autocomplete: "off", "aria-label": "Chassis last 5" });
    var plate = el("input", { className: "tinput", maxlength: "30", placeholder: "optional", "aria-label": "Plate" });
    var noErr = el("div", { className: "terr" });
    var chErr = el("div", { className: "terr" });
    var use = el("button", { type: "button", className: "tbtn tbtn--primary", text: "Use this asset", disabled: true });
    function check() {
      var n = no.value.trim(), c = ch.value.trim();
      noErr.textContent = n && !/^[A-Za-z0-9-]{1,10}$/.test(n) ? "Only letters, digits and “-” (max 10 characters)." : "";
      chErr.textContent = c && !/^[A-Za-z0-9]{5}$/.test(c) ? "Exactly 5 letters or digits." : "";
      use.disabled = !(n && c && !noErr.textContent && !chErr.textContent);
    }
    [no, ch].forEach(function (i) { i.addEventListener("input", check); });
    use.addEventListener("click", function () {
      state.newAsset = { reason: v.reason, no: no.value.trim().toUpperCase(), type: type.value.trim(), chassis5: ch.value.trim().toUpperCase(), plate: plate.value.trim() };
      state.asset = null;
      clear(box);
      state.category = "gps";
      document.querySelectorAll("[data-category] button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-value") === "gps")); });
      resetOperation();
      renderAsset();
    });
    box.appendChild(el("div", { className: "taddform" }, [
      el("b", { text: "Add asset" }), el("span", { className: "tnote", text: "Created only when the operation is approved." }),
      el("span", { className: "tlabel", text: "Reason" }),
      seg([["new_asset", "New Asset"], ["rental_asset", "Rental Asset"]], v.reason, function (x) { v.reason = x; }),
      el("label", { className: "tlabel", text: "Asset Number *" }), no, noErr,
      el("label", { className: "tlabel", text: "Asset Type" }), type,
      el("label", { className: "tlabel", text: "Chassis — last 5 *" }), ch, chErr,
      el("label", { className: "tlabel", text: "Plate" }), plate,
      el("div", { className: "taddform__row" }, [el("button", { type: "button", className: "tbtn", text: "Cancel", onclick: function () { clear(box); } }), use]),
    ]));
    no.focus();
  }

  // ------------------------------------------------------------ operation
  function resetOperation() { state.op = null; state.pick = {}; state.disp = {}; state.pwasModel = ""; state.removal = { reason: "", other: "" }; }

  function renderOps() {
    var box = clear($("[data-ops]"));
    var cat = state.category;
    OPS[cat].forEach(function (op) {
      var label = OP_LABEL[op];
      if (cat === "weight_sensor" && op === "new") label = "Installation";
      if (cat === "pwas" && op !== "mnt") label = op === "new" ? "Install" : "Remove";
      var wide = (cat === "dashcam" && op === "ai") || ((cat === "weight_sensor" || cat === "pwas") && op === "mnt");
      box.appendChild(el("button", { type: "button", className: wide ? "tops__wide" : null, "aria-pressed": String(state.op === op), text: label, onclick: function () { state.op = op; state.pick = {}; state.disp = {}; state.removal = { reason: "", other: "" }; box.classList.remove("tops--bad"); render(); } }));
    });
  }

  /** The asset as the rules see it (a new asset has nothing installed). */
  function assetState() {
    if (state.asset) return state.asset;
    if (state.newAsset) {
      // A new asset exists only after approval: what is waiting comes from this visit and from this phone.
      var pending = (state.newAsset.pending || []).slice();
      state.outbox.forEach(function (e) {
        if (e.status === "sent" || e.clientId === state.editing || !e.form || !e.form.newAsset || e.form.newAsset.no !== state.newAsset.no) return;
        if (!pending.some(function (p) { return p.category === e.form.category; })) pending.push({ reference: "saved on this phone, not sent yet", category: e.form.category, operation: e.form.op });
      });
      return { assetNo: state.newAsset.no, gps: null, dashcam: null, weightSensor: false, pwas: null, pending: pending, isNew: true };
    }
    return null;
  }
  /** The GPS New installation waiting on this asset (approved first; a Dashcam or weight sensor may follow it). */
  function gpsNewWaiting(a) {
    return (a.pending || []).filter(function (p) { return p.category === "gps" && p.operation === "new"; })[0] || null;
  }

  /** Returns a reason the operation cannot be done, or null (same rules as the server). */
  function blocker(a, cat, op) {
    var name = a.assetNo;
    var waiting = (a.pending || []).filter(function (p) { return p.category === cat; })[0];
    if (waiting) return CAT_LABEL[cat] + " on " + name + " already has an operation waiting for approval (" + waiting.reference + "). Wait until it is approved or rejected.";
    var follows = op === "new" && (cat === "dashcam" || cat === "weight_sensor") && gpsNewWaiting(a);
    if (a.isNew && !follows && !(op === "new" && (cat === "gps" || cat === "pwas"))) return "A new asset has nothing installed yet: start with a GPS New installation (or a PWAS Install).";
    if (cat === "weight_sensor") {
      if (op === "new" && a.weightSensor) return name + " already has a weight sensor. Use Removal if it has been taken off.";
      if (op === "new" && !a.gps && !follows) return name + " has no GPS installed. A weight sensor can only be recorded on an asset that has a GPS. Submit the GPS New installation first; the weight sensor can then be submitted straight after it.";
      if ((op === "rem" || op === "mnt") && !a.weightSensor) return name + " has no weight sensor recorded." + (op === "rem" ? " Use Installation instead." : " Maintenance needs an installed weight sensor.");
      return null;
    }
    if (cat === "pwas") {
      if (op === "new" && a.pwas) return name + " already has a PWAS installed. Use Remove if it has been taken off.";
      if (op === "rem" && !a.pwas) return name + " has no PWAS recorded. Use Install instead.";
      if (op === "mnt" && !a.pwas) return name + " has no PWAS recorded. Maintenance needs an installed PWAS: if there is one on the asset, record its Install first (no approval needed), then its Maintenance.";
      return null;
    }
    var cur = a[cat];
    if (op === "new" && cur) return name + " already has a " + CAT_LABEL[cat] + " installed (" + cur.imei + "). An asset can only have one active " + CAT_LABEL[cat] + ". Use Device replacement or Removal instead.";
    if (op !== "new" && !cur) return "No " + CAT_LABEL[cat] + " is installed on " + name + ". " + OP_LABEL[op] + " needs an installed " + CAT_LABEL[cat] + ". Use New installation instead.";
    if (cat === "dashcam" && op === "new" && !a.gps && !follows) {
      return name + " has no GPS installed. A Dashcam can only be installed on an asset that has a GPS. Submit the GPS New installation first; the Dashcam can then be submitted straight after it (the GPS is approved first).";
    }
    if (cat === "gps" && op === "rem" && a.dashcam) return name + " also has a Dashcam installed. A Dashcam cannot stay on an asset without a GPS. Remove the Dashcam first, or use Device replacement to swap the GPS.";
    if (cat === "gps" && op === "rem" && a.weightSensor) return name + " also has a weight sensor recorded. A weight sensor cannot stay on an asset without a GPS. Remove the weight sensor first, or use Device replacement to swap the GPS.";
    if (op === "ai" && !cur.aiCamera) return "No AI camera is recorded on the Dashcam of " + name + ". Replace AI camera needs an existing AI camera.";
    return null;
  }

  function currentCard(cur, withSim) {
    var parts = [el("h5", { text: CAT_LABEL[state.category] + " device" }), el("div", {}, [el("div", { className: "mono", text: cur.imei }), el("div", { className: "tnote", text: cur.configured ? "Configured" : "Requires configuration" })])];
    if (cur.aiCamera) parts.push(el("h5", { text: "AI camera" }), el("div", { className: "mono", text: cur.aiCamera }));
    if (withSim !== false) {
      parts.push(el("h5", { text: "SIM" }));
      parts.push(cur.sim ? el("div", {}, [el("div", { className: "mono", text: cur.sim.iccid }), el("div", { className: "tnote", text: [cur.sim.msisdn, cur.sim.profile === "public" ? "Public profile" : cur.sim.profile === "m2mlight" ? "M2MLight profile" : "Private individual"].filter(Boolean).join(" · ") })]) : el("div", { className: "tnote", text: "No SIM recorded" }));
    }
    return field("Currently installed", el("div", { className: "tcard" }, parts));
  }
  function field(label, control, required) {
    return el("div", { className: "tfield" }, [el("span", { className: "tlabel" }, [label, required ? el("em", { text: " *" }) : null]), control]);
  }

  /** Type-to-search picker for Available stock (devices, SIMs, AI cameras). */
  function picker(key, kind, label, placeholder) {
    var chosen = state.pick[key];
    var wrap = el("div", { className: "tpicker", "data-pick": key });
    if (chosen) {
      wrap.appendChild(el("div", { className: "tchip" }, [
        el("span", {}, [el("b", { className: "mono", text: chosen.label }), chosen.detail ? el("span", { className: "tresults__sub", text: chosen.detail }) : null]),
        el("button", { type: "button", className: "tchip__x", "aria-label": "Change", text: "×", onclick: function () { delete state.pick[key]; render(); } }),
      ]));
      return field(label, wrap, true);
    }
    var input = el("input", { className: "tinput", type: "search", inputmode: kind === "ai" ? "text" : "numeric", autocomplete: "off", placeholder: placeholder });
    var results = el("div", { className: "tresults", hidden: true });
    var timer = null;
    function search() {
      clearTimeout(timer);
      timer = setTimeout(async function () {
        try {
          var fromPack = false;
          var items;
          if (state.online || !state.pack) {
            try {
              items = await api("/stock?category=" + state.category + "&kind=" + kind + "&q=" + encodeURIComponent(input.value.trim()));
            } catch (e) {
              if (!e.network || !state.pack) throw e;
            }
          }
          if (!items) { items = packStock(kind, input.value); fromPack = true; }
          clear(results);
          if (fromPack) results.appendChild(el("div", { className: "tresults__none tresults__offline", text: "No signal: from the list saved on this phone (" + ago(state.pack.generatedAt) + "). Checked again when the operation is sent." }));
          if (!items.length) results.appendChild(el("div", { className: "tresults__none", text: "Nothing available matches. Only Available, unreserved items are listed." }));
          items.forEach(function (it) {
            results.appendChild(el("button", { type: "button", onmousedown: function (e) { e.preventDefault(); state.pick[key] = it; render(); } }, [
              marked(it.label, input.value), it.detail ? el("span", { className: "tresults__sub", text: it.detail }) : null,
            ]));
          });
          results.hidden = false;
        } catch (e) {
          if (e.network) { clear(results); results.appendChild(el("div", { className: "tresults__none", text: e.message })); results.hidden = false; }
        }
      }, 200);
    }
    input.addEventListener("input", search);
    input.addEventListener("focus", search);
    input.addEventListener("blur", function () { setTimeout(function () { results.hidden = true; }, 150); });
    wrap.appendChild(input);
    wrap.appendChild(results);
    return field(label, wrap, true);
  }
  function disposition(key, label, options) {
    var g = seg(options, state.disp[key], function (x) { state.disp[key] = x; }, options.length === 3 ? "tseg--3" : null);
    g.setAttribute("data-disp", key);
    return field(label, g, true);
  }
  function simDisposition(cur, label) {
    if (!cur.sim) return document.createTextNode(""); // no SIM recorded: nothing to decide
    if (cur.sim.profile === "public") return field(label, el("div", { className: "tcard tcard--solid", text: "Public — set automatically: this SIM has a Public profile and goes to a cancellation batch." }));
    return disposition("sim", label, SIM_BECOMES);
  }
  /** Reason for the removal (required): a dropdown, and a text box when Other is chosen. */
  function removalReason() {
    var r = state.removal || (state.removal = { reason: "", other: "" });
    var sel = el("select", { className: "tinput", "data-removal-reason": "" }, [el("option", { value: "", text: "Select the reason" })].concat(
      REMOVAL_REASONS.map(function (o) { return el("option", { value: o[0], text: o[1], selected: r.reason === o[0] }); })
    ));
    var other = el("input", { className: "tinput", maxlength: "200", placeholder: "Type the reason", value: r.other || "", hidden: r.reason !== "other", "data-removal-other": "" });
    sel.addEventListener("change", function () {
      r.reason = sel.value; sel.classList.remove("tinput--bad");
      other.hidden = r.reason !== "other";
      if (!other.hidden) other.focus();
    });
    other.addEventListener("input", function () { r.other = other.value; other.classList.remove("tinput--bad"); });
    return field("Reason for removal", el("div", { className: "tfield" }, [sel, other]), true);
  }
  var short = function (x) { return "…" + String(x).slice(-4); };

  /** Stock kept on the phone, without the items already chosen in operations saved on this phone. */
  function packStock(kind, q) {
    var list = ((state.pack.stock[state.category] || {})[kind]) || [];
    var used = {};
    state.outbox.forEach(function (e) {
      if (e.status === "sent" || e.clientId === state.editing || !e.fields) return;
      [e.fields.newDeviceId, e.fields.newSimId, e.fields.newAiId].forEach(function (id) { if (id) used[id] = true; });
    });
    var d = String(q || "").replace(/[\s%_]/g, "").toLowerCase();
    return list.filter(function (it) { return !used[it.id] && (!d || String(it.search || it.label).toLowerCase().indexOf(d) !== -1); }).slice(0, 20);
  }
  function ago(iso) {
    if (!iso) return "never";
    var m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    var h = Math.round(m / 60);
    if (h < 24) return h + " h ago";
    var dd = Math.round(h / 24);
    return dd + " day" + (dd === 1 ? "" : "s") + " ago";
  }

  function renderDyn() {
    var box = clear($("[data-dyn]"));
    var common = $("[data-common]");
    var submit = $("[data-submit]");
    common.hidden = false;
    submit.disabled = false;
    var a = assetState();
    var cat = state.category;
    var op = state.op;
    if (!a || !op) {
      box.appendChild(el("div", { className: "thint", text: cat === "pwas" ? "Choose the asset and Install, Remove or Maintenance." : "Choose the asset and the operation. The form then shows only the fields that operation needs." }));
      return;
    }
    var stop = blocker(a, cat, op);
    if (stop) {
      box.appendChild(el("div", { className: "twarn", text: stop }));
      common.hidden = true;
      submit.disabled = true;
      return;
    }
    var name = a.assetNo;
    if (cat === "weight_sensor") {
      var ws = op === "new" ? "After approval, " + name + " will be recorded as having a weight sensor." + (!a.gps && gpsNewWaiting(a) ? " Installed together with the GPS (" + gpsNewWaiting(a).reference + "), which is approved first." : "") : op === "rem" ? "After approval, " + name + " will be recorded as having no weight sensor." : "Maintenance on the weight sensor of " + name + ". " + MNT_NOTE;
      box.appendChild(field("Weight sensor", el("div", { className: "tcard tcard--solid" }, [ws, el("div", { className: "tnote", text: "No serial number, inventory item or SIM card is needed." })])));
      if (op === "rem") box.appendChild(removalReason());
      return;
    }
    if (cat === "pwas") {
      if (op === "new") {
        var models = (state.session.pwasModels || []).slice();
        var sel = el("select", { className: "tinput", "data-pwas-model": "" }, [el("option", { value: "", text: "Select the PWAS model" })].concat(models.map(function (m) { return el("option", { value: m, text: m, selected: state.pwasModel === m }); })).concat([el("option", { value: "__other", text: "Other model…", selected: state.pwasModel && models.indexOf(state.pwasModel) === -1 })]));
        var other = el("input", { className: "tinput", maxlength: "40", placeholder: "Type the model", value: state.pwasModel && models.indexOf(state.pwasModel) === -1 ? state.pwasModel : "", hidden: !(state.pwasModel && models.indexOf(state.pwasModel) === -1) });
        sel.addEventListener("change", function () { other.hidden = sel.value !== "__other"; state.pwasModel = sel.value === "__other" ? other.value.trim() : sel.value; });
        other.addEventListener("input", function () { state.pwasModel = other.value.trim(); });
        box.appendChild(field("PWAS model", el("div", { className: "tfield" }, [sel, other]), true));
      }
      var pw = op === "new" ? (a.isNew ? "After approval, " + name + " will be recorded as having a PWAS installed." : PWAS_NEW_NOTE.replace("{asset}", name))
        : op === "rem" ? "After approval, " + name + " will be recorded as having no PWAS."
          : "Maintenance on the PWAS of " + name + (a.pwas && a.pwas.model ? " (" + a.pwas.model + ")" : "") + ". " + MNT_NOTE;
      box.appendChild(field("PWAS", el("div", { className: "tcard tcard--solid", text: pw })));
      if (op === "rem") box.appendChild(removalReason());
      return;
    }
    var cur = a[cat];
    var C = CAT_LABEL[cat];
    if (op === "new" && cat === "dashcam" && !a.gps && gpsNewWaiting(a)) box.appendChild(el("div", { className: "tnote tnote--info", text: "Installed together with the GPS (" + gpsNewWaiting(a).reference + "). The GPS installation is approved first, then this Dashcam." }));
    if (op === "new") {
      box.appendChild(picker("device", "device", "New " + C + " device", "Type any digits of the IMEI, e.g. the last 5"));
      box.appendChild(picker("sim", "sim", "New " + C + " SIM", "Type any digits of the ICCID or SIM number"));
      if (cat === "dashcam") box.appendChild(picker("ai", "ai", "AI camera fitted with this Dashcam (if any)", "Type the AI camera number"));
      box.appendChild(el("div", { className: "tnote", text: "Only Available, unreserved " + C + " items are listed." }));
    }
    if (op === "sim") {
      box.appendChild(currentCard(cur));
      box.appendChild(picker("sim", "sim", "New " + C + " SIM", "Type any digits of the ICCID or SIM number"));
      box.appendChild(simDisposition(cur, "Old SIM" + (cur.sim ? " (" + short(cur.sim.iccid) + ")" : "") + " becomes"));
    }
    if (op === "dev") {
      box.appendChild(currentCard(cur));
      box.appendChild(picker("device", "device", "New " + C + " device", "Type any digits of the IMEI, e.g. the last 5"));
      box.appendChild(picker("sim", "sim", "New " + C + " SIM", "Type any digits of the ICCID or SIM number"));
      box.appendChild(disposition("dev", "Old device (" + short(cur.imei) + ") goes to", DEVICE_GOES_TO));
      box.appendChild(simDisposition(cur, "Old SIM" + (cur.sim ? " (" + short(cur.sim.iccid) + ")" : "") + " becomes"));
    }
    if (op === "rem") {
      box.appendChild(currentCard(cur));
      box.appendChild(removalReason());
      box.appendChild(disposition("dev", "Removed device goes to", DEVICE_GOES_TO));
      box.appendChild(simDisposition(cur, "Removed SIM becomes"));
      if (cat === "dashcam" && cur.aiCamera) box.appendChild(disposition("ai", "Removed AI camera (" + cur.aiCamera + ") goes to", DEVICE_GOES_TO));
      box.appendChild(el("div", { className: "tnote", text: "After approval the asset will have no " + C + (cat === "dashcam" && cur.aiCamera ? " and no AI camera" : "") + "." }));
    }
    if (op === "cfg") {
      box.appendChild(currentCard(cur, false));
      box.appendChild(el("div", { className: "tnote", text: "Submitting records the device as configured once approved. Configuration does not change the installed device or SIM." }));
    }
    if (op === "mnt") {
      box.appendChild(currentCard(cur));
      box.appendChild(el("div", { className: "tnote", text: "Maintenance only — the installed device and SIM stay as they are. " + MNT_NOTE }));
    }
    if (op === "ai") {
      box.appendChild(field("Current AI camera", el("div", { className: "tcard" }, [el("h5", { text: "AI camera" }), el("div", { className: "mono", text: cur.aiCamera }), el("div", { className: "tnote", text: "on Dashcam " + cur.imei })])));
      box.appendChild(picker("ai", "ai", "New AI camera", "Type the AI camera number"));
      box.appendChild(disposition("ai", "Old AI camera (" + cur.aiCamera + ") goes to", DEVICE_GOES_TO));
      box.appendChild(el("div", { className: "tnote", text: "The Dashcam and its SIM stay the same; only the AI camera changes after approval." }));
    }
  }

  function submitLabel() { return state.op === "mnt" ? "Record maintenance" : recordsAtOnce() ? "Record installation" : "Submit for approval"; }
  function render() {
    renderOps();
    renderDyn();
    var btn = $("[data-submit]");
    if (btn.textContent !== "Submitting…") btn.textContent = submitLabel();
  }

  // --------------------------------------------------------------- photos
  /** Shrink large phone photos before upload (JPEG, longest side 1600 px); keep the original if that fails. */
  function shrink(file) {
    return new Promise(function (resolve) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 600 * 1024) return resolve(file);
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 1600 / Math.max(img.width, img.height));
        var canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob(function (blob) { resolve(blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file); }, "image/jpeg", 0.82);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  function renderPhotos() {
    var box = clear($("[data-photos]"));
    state.photos.forEach(function (p, i) {
      box.appendChild(el("div", { className: "tphoto" }, [el("img", { src: p.url, alt: "Photo " + (i + 1) }), el("button", { type: "button", "aria-label": "Remove photo " + (i + 1), text: "×", onclick: function () { URL.revokeObjectURL(p.url); state.photos.splice(i, 1); renderPhotos(); } })]));
    });
    if (state.photos.length < MAX_PHOTOS) box.appendChild(el("button", { type: "button", className: "tphoto tphoto--add", text: "＋ Camera or gallery", onclick: function () { $("[data-photo-input]").click(); } }));
    $("[data-photo-count]").textContent = state.photos.length ? "(" + state.photos.length + ")" : "";
  }

  // --------------------------------------------------------------- submit
  function showErrors(list) {
    var box = clear($("[data-error]"));
    box.appendChild(el("b", { text: "Please complete the form:" }));
    box.appendChild(el("ul", {}, list.map(function (m) { return el("li", { text: m }); })));
    box.hidden = false;
    box.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  function localDateValue(d) {
    var p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function validate() {
    var errs = [];
    if (!$("[data-tech]").value) { errs.push("Select your name"); $("[data-tech]").classList.add("tinput--bad"); }
    if (!state.asset && !state.newAsset) errs.push("Select the asset (or add it)");
    if (!state.op) { errs.push("Choose the operation"); $("[data-ops]").classList.add("tops--bad"); }
    document.querySelectorAll("[data-pick]").forEach(function (p) { if (!state.pick[p.getAttribute("data-pick")] && p.getAttribute("data-pick") !== "ai") errs.push(p.parentNode.querySelector(".tlabel").textContent.replace(" *", "") + ": choose one"); });
    if (state.op === "ai" && !state.pick.ai) errs.push("New AI camera: choose one");
    document.querySelectorAll("[data-disp]").forEach(function (g) { if (!state.disp[g.getAttribute("data-disp")]) { errs.push(g.parentNode.querySelector(".tlabel").textContent.replace(" *", "") + ": choose an option"); g.classList.add("tseg--bad"); } });
    if (state.category === "pwas" && state.op === "new" && !state.pwasModel) errs.push("Choose the PWAS model");
    if (state.op === "rem") {
      var rr = state.removal || {};
      if (!rr.reason) { errs.push("Choose the reason for the removal"); var rs = $("[data-removal-reason]"); if (rs) rs.classList.add("tinput--bad"); }
      else if (rr.reason === "other" && !String(rr.other || "").trim()) { errs.push("Type the reason for the removal"); var ro = $("[data-removal-other]"); if (ro) ro.classList.add("tinput--bad"); }
    }
    var d = $("[data-date]").value;
    if (!d) errs.push("Enter the date performed");
    else if (new Date(d).getTime() > Date.now() + 5 * 60 * 1000) errs.push("Date performed cannot be in the future");
    if (!state.photos.length) errs.push("Add at least one photo");
    return errs;
  }
  function newClientId() {
    if (global.crypto && global.crypto.randomUUID) return global.crypto.randomUUID();
    var b = global.crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }

  /** The operation as it is kept on the phone and sent (same fields as before offline mode). */
  function buildEntry() {
    var f = {};
    var add = function (k, v) { if (v !== undefined && v !== null && v !== "") f[k] = String(v); };
    add("technicianId", $("[data-tech]").value);
    add("ownership", state.ownership);
    if (state.asset) add("assetId", state.asset.id);
    if (state.newAsset) {
      add("newAssetReason", state.newAsset.reason); add("newAssetNo", state.newAsset.no); add("newAssetType", state.newAsset.type);
      add("newAssetChassis5", state.newAsset.chassis5); add("newAssetPlate", state.newAsset.plate);
    }
    add("category", state.category);
    add("operation", state.op);
    if (state.pick.device) add("newDeviceId", state.pick.device.id);
    if (state.pick.sim) add("newSimId", state.pick.sim.id);
    if (state.pick.ai) add("newAiId", state.pick.ai.id);
    add("oldDeviceGoesTo", state.disp.dev);
    add("oldSimBecomes", state.disp.sim);
    add("oldAiGoesTo", state.disp.ai);
    if (state.category === "pwas") add("pwasModel", state.pwasModel);
    if (state.op === "rem" && state.removal) {
      add("removalReason", state.removal.reason);
      if (state.removal.reason === "other") add("removalReasonOther", String(state.removal.other || "").trim());
    }
    add("performedAt", new Date($("[data-date]").value).toISOString());
    add("notes", $("[data-notes]").value.trim());
    var techSel = $("[data-tech]");
    var opLabel = state.category === "pwas" && state.op !== "mnt" ? (state.op === "new" ? "Install" : "Remove") : state.category === "weight_sensor" && state.op === "new" ? "Installation" : OP_LABEL[state.op];
    return {
      clientId: state.editing || newClientId(),
      createdAt: new Date().toISOString(),
      status: "waiting",
      capturedOffline: false,
      fields: f,
      photos: state.photos.map(function (p) { return { blob: p.file, name: p.file.name || "photo.jpg" }; }),
      view: {
        assetNo: state.asset ? state.asset.assetNo : state.newAsset.no + " (new)",
        what: opLabel + " · " + CAT_LABEL[state.category],
        technician: techSel.options[techSel.selectedIndex] ? techSel.options[techSel.selectedIndex].text : "",
        performedAt: f.performedAt,
      },
      // To load it back into the form if the server refuses it.
      form: {
        technicianId: techSel.value, ownership: state.ownership, assetId: state.asset ? state.asset.id : null, newAsset: state.newAsset,
        category: state.category, op: state.op, pick: state.pick, disp: state.disp, pwasModel: state.pwasModel, removal: state.removal,
        date: $("[data-date]").value, notes: $("[data-notes]").value,
      },
    };
  }

  /** Remember the asset just used, for "Add another operation on …" (e.g. the Dashcam after the GPS). */
  function rememberLast(reference) {
    state.last = {
      assetId: state.asset ? state.asset.id : null,
      assetNo: state.asset ? state.asset.assetNo : state.newAsset.no,
      newAsset: state.newAsset ? JSON.parse(JSON.stringify(state.newAsset)) : null,
      ownership: state.ownership, category: state.category, op: state.op, reference: reference,
    };
  }
  function setSegValue(sel, value) {
    document.querySelectorAll(sel + " button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-value") === value)); });
  }
  /** Same asset, next operation: after a GPS New installation the Dashcam is offered (installed together). */
  async function sameAsset() {
    var last = state.last;
    if (!last) return resetForm();
    resetForm();
    state.ownership = last.ownership;
    setSegValue("[data-ownership]", state.ownership);
    if (last.newAsset) {
      state.newAsset = last.newAsset;
      state.newAsset.pending = (state.newAsset.pending || []).filter(function (p) { return p.category !== last.category; });
      if (last.reference) state.newAsset.pending.push({ reference: last.reference, category: last.category, operation: last.op });
    } else {
      try { state.asset = await loadAssetState(last.assetId); } catch (e) { if (e.message !== "link" && e.message !== "off") showErrors([e.message]); return; }
    }
    state.category = last.category === "gps" && last.op === "new" ? "dashcam" : last.category;
    setSegValue("[data-category]", state.category);
    renderAsset();
    render();
  }

  function showReceipt(kind, r) {
    $("[data-form]").hidden = true;
    var again = $("[data-same-asset]");
    again.hidden = !state.last;
    if (state.last) again.textContent = "Add another operation on " + state.last.assetNo + (state.last.category === "gps" && state.last.op === "new" ? " (Dashcam, weight sensor…)" : "");
    var sent = kind === "sent";
    $("[data-receipt-tick]").textContent = sent ? "✓" : "⏳";
    $("[data-receipt-tick]").className = "treceipt__tick" + (sent ? "" : " treceipt__tick--saved");
    var install = r.recorded && state.last && state.last.op === "new";
    $("[data-receipt-title]").textContent = sent ? (r.recorded ? (install ? "PWAS installation recorded" : "Maintenance recorded") : "Submitted for approval") : "Saved on this phone";
    $("[data-receipt-text]").textContent = sent
      ? (r.recorded ? (install ? "No approval is needed: the PWAS is now recorded on the asset, so its Maintenance can be recorded. " : "No approval is needed for maintenance. ") : "") + "Keep this reference for your records."
      : "There is no signal. It will be sent by itself when the phone has signal again: keep the form open, or open it again when you have signal. Do not clear the browser data.";
    $("[data-ref]").textContent = sent ? r.reference : "";
    $("[data-ref]").hidden = !sent;
    $("[data-summary]").textContent = sent ? r.summary : r.view.what + " · Asset " + r.view.assetNo;
    $("[data-receipt]").hidden = false;
    global.scrollTo(0, 0);
  }

  /**
   * Every operation is first kept on the phone, then sent. With signal it goes straight through
   * (a refusal is shown in the form as before); without signal it waits and is sent later.
   */
  async function submit(e) {
    e.preventDefault();
    $("[data-error]").hidden = true;
    document.querySelectorAll(".tinput--bad").forEach(function (x) { x.classList.remove("tinput--bad"); });
    var errs = validate();
    if (errs.length) return showErrors(errs);
    var entry = buildEntry();
    var btn = $("[data-submit]");
    btn.disabled = true;
    btn.textContent = "Submitting…";
    var kept = false;
    try {
      try {
        await Outbox.put(entry);
        kept = true;
      } catch (x) {
        if (!state.online) return showErrors(["This operation could not be saved on the phone (" + (x && x.message ? x.message : "storage full or blocked") + "). Free some space or send it when you have signal."]);
      }
      var r = state.online ? await Outbox.sendOne(entry, state.key) : { status: "network" };
      if (r.status === "sent") {
        if (kept) await Outbox.put(Object.assign(entry, { status: "sent", reference: r.reference, summary: r.summary, sentAt: new Date().toISOString(), photos: [], form: null }));
        state.editing = null;
        rememberLast(r.reference);
        await refreshOutbox();
        return showReceipt("sent", r);
      }
      if (r.status === "network" || r.status === "off") {
        setOnline(r.status === "off");
        if (!kept) return showErrors(["No connection, and this phone could not keep the operation. Try again when you have signal."]);
        await Outbox.put(Object.assign(entry, { capturedOffline: true }));
        state.editing = null;
        rememberLast(null); // the saved operation itself counts as waiting (from the phone)
        await refreshOutbox();
        askBackgroundSend();
        return showReceipt("saved", entry);
      }
      if (kept) await Outbox.remove(entry.clientId);
      state.editing = r.status === "rejected" ? entry.clientId : null;
      if (r.status === "link") return void (await linkRevoked().catch(function () { /* shown */ }));
      showErrors(r.errors && r.errors.length ? r.errors.map(function (x) { return x.message; }) : [r.message]);
      // The asset may have changed meanwhile (e.g. a device was taken): refresh what the form knows.
      if (state.asset) { try { state.asset = await loadAssetState(state.asset.id); state.pick = {}; render(); } catch (x) { /* ignore */ } }
    } finally {
      btn.disabled = false;
      btn.textContent = submitLabel();
    }
  }
  function resetForm() {
    var tech = $("[data-tech]").value; // keep the technician's name for the next operation
    state.editing = null;
    state.asset = null; state.newAsset = null; resetOperation();
    state.photos.forEach(function (p) { URL.revokeObjectURL(p.url); });
    state.photos = [];
    $("[data-notes]").value = "";
    $("[data-date]").value = localDateValue(new Date());
    $("[data-date]").max = localDateValue(new Date());
    clear($("[data-add-asset]"));
    renderAsset(); renderPhotos(); render();
    $("[data-tech]").value = tech;
    $("[data-receipt]").hidden = true;
    $("[data-form]").hidden = false;
    global.scrollTo(0, 0);
  }

  // ------------------------------------------------------- offline mode
  function setOnline(v) {
    if (state.online === v) return;
    state.online = v;
    renderStatus();
  }
  function renderStatus() {
    var bar = $("[data-status]");
    if (!bar || !state.key) return;
    bar.hidden = false;
    bar.classList.toggle("tstatus--offline", !state.online);
    var lists = state.pack ? "Lists on this phone: " + ago(state.pack.generatedAt) : "Lists not saved on this phone yet";
    $("[data-status-text]").textContent = (state.online ? "Online" : "No signal: operations are saved on this phone and sent later") + " · " + lists;
    $("[data-refresh]").hidden = !state.online;
  }
  /** Lists for offline use: refreshed when online and older than 10 minutes (or when asked). */
  async function refreshPack(force) {
    if (!state.online) return;
    if (!force && state.pack && Date.now() - new Date(state.pack.generatedAt).getTime() < PACK_MAX_AGE_MS) return;
    var btn = $("[data-refresh]");
    btn.disabled = true;
    btn.textContent = "Updating…";
    try {
      var pack = await api("/offline-pack");
      state.pack = pack;
      try { await Outbox.setMeta("pack", pack); } catch (e) { /* not enough space: lists only for this visit */ }
    } catch (e) {
      /* keep the lists already on the phone */
    } finally {
      btn.disabled = false;
      btn.textContent = "Update lists";
      renderStatus();
    }
  }

  async function refreshOutbox() {
    try { state.outbox = await Outbox.all(); } catch (e) { state.outbox = []; }
    renderOutbox();
  }
  function renderOutbox() {
    var box = $("[data-outbox]");
    var list = clear($("[data-outbox-list]"));
    var items = state.outbox.slice().reverse();
    box.hidden = !items.length;
    var waiting = items.filter(function (x) { return x.status === "waiting"; }).length;
    $("[data-send-now]").hidden = !waiting;
    items.forEach(function (x) {
      var v = x.view || {};
      var status = x.status === "sent"
        ? el("span", { className: "tstate tstate--sent", text: "✓ Sent · " + x.reference })
        : x.status === "attention"
          ? el("span", { className: "tstate tstate--bad", text: "⚠ Not accepted" })
          : el("span", { className: "tstate tstate--wait", text: "⏳ Waiting to send" });
      var row = el("div", { className: "toutbox__item", "data-outbox-item": x.status }, [
        el("div", { className: "toutbox__main" }, [
          el("b", { className: "mono", text: v.assetNo || "" }), " · " + (v.what || ""),
          el("div", { className: "tnote", text: (v.technician ? v.technician + " · " : "") + "performed " + (v.performedAt ? new Date(v.performedAt).toLocaleString() : "") }),
          x.status === "attention" ? el("div", { className: "toutbox__msg", text: x.message || "" }) : null,
        ]),
        status,
      ]);
      if (x.status === "attention") {
        row.appendChild(el("div", { className: "taddform__row" }, [
          el("button", { type: "button", className: "tbtn tbtn--small", text: "Delete", onclick: function () { deleteEntry(x); } }),
          el("button", { type: "button", className: "tbtn tbtn--small tbtn--primary", text: "Fix and send again", onclick: function () { fixEntry(x); } }),
        ]));
      }
      list.appendChild(row);
    });
  }
  async function deleteEntry(x) {
    if (!global.confirm("Delete this operation from the phone? It was not accepted, so it is not in the system.")) return;
    await Outbox.remove(x.clientId);
    await refreshOutbox();
  }
  /** Load a refused operation back into the form, with its photos, to fix it. */
  async function fixEntry(x) {
    var f = x.form || {};
    resetForm();
    state.editing = x.clientId;
    $("[data-tech]").value = f.technicianId || "";
    state.ownership = f.ownership || "company";
    document.querySelectorAll("[data-ownership] button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-value") === state.ownership)); });
    state.category = f.category || "gps";
    document.querySelectorAll("[data-category] button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-value") === state.category)); });
    if (f.newAsset) state.newAsset = f.newAsset;
    else if (f.assetId) {
      try { state.asset = await loadAssetState(f.assetId); } catch (e) { state.asset = null; }
    }
    state.op = f.op || null;
    state.pick = f.pick || {};
    state.disp = f.disp || {};
    state.pwasModel = f.pwasModel || "";
    state.removal = f.removal || { reason: "", other: "" };
    $("[data-date]").value = f.date || localDateValue(new Date());
    $("[data-notes]").value = f.notes || "";
    state.photos = (x.photos || []).map(function (p) {
      var file = p.blob instanceof File ? p.blob : new File([p.blob], p.name || "photo.jpg", { type: p.blob.type || "image/jpeg" });
      return { file: file, url: URL.createObjectURL(file) };
    });
    renderAsset(); renderPhotos(); render();
    showErrors(["Not accepted when it was sent: " + (x.message || "") + " Fix it and press " + submitLabel() + "."]);
  }

  /** Send what is waiting (page open). Also asked of the service worker for when the page is closed. */
  async function sendQueued() {
    if (!state.key || !state.outbox.some(function (x) { return x.status === "waiting"; })) return;
    var r = await Outbox.sendAll();
    // The phone may say it has a network while nothing gets through (weak signal): go by the result.
    setOnline(r.stopped !== "network");
    if (r.stopped === "link") return void (await linkRevoked().catch(function () { /* shown */ }));
    await refreshOutbox();
    if (r.sent) refreshPack(true);
  }
  function askBackgroundSend() {
    if (!("serviceWorker" in global.navigator)) return;
    global.navigator.serviceWorker.ready.then(function (reg) {
      if (reg.sync && reg.sync.register) return reg.sync.register("its-outbox");
    }).catch(function () { /* the page sends it when it is open */ });
  }

  // ----------------------------------------------------------------- start
  async function start() {
    if ("serviceWorker" in global.navigator) {
      global.navigator.serviceWorker.register("/t/sw.js", { scope: "/t/" }).catch(function () { /* the form still works online */ });
      global.navigator.serviceWorker.addEventListener("message", function (ev) { if (ev.data && ev.data.type === "outbox-changed") refreshOutbox(); });
    }
    if (global.navigator.storage && global.navigator.storage.persist) global.navigator.storage.persist().catch(function () { /* best effort */ });
    state.key = readKey();
    try {
      if (state.key) await Outbox.setMeta("key", state.key);
      else state.key = (await Outbox.getMeta("key")) || null;
      state.pack = (await Outbox.getMeta("pack")) || null;
    } catch (e) { /* storage blocked: online only */ }
    await refreshOutbox();
    if (!state.key) return blocked("Open the technician link", "Open the technician link your administrator shared with you. Then add this page to your home screen.");
    try {
      state.session = await api("/session");
    } catch (e) {
      if (e.message === "link" || e.message === "off") return;
      if (!e.network || !state.pack) return blocked("Cannot load the form", e.network ? "No signal. The first time, open the form with signal so it can save the lists on this phone; after that it also works without signal." : e.message);
      state.session = { technicians: state.pack.technicians, pwasModels: state.pack.pwasModels };
    }
    var sel = $("[data-tech]");
    state.session.technicians.forEach(function (t) { sel.appendChild(el("option", { value: t.id, text: t.name })); });
    sel.addEventListener("change", function () {
      sel.classList.remove("tinput--bad");
      try { global.localStorage.setItem("its.technicianId", sel.value); } catch (e) { /* ignore */ }
    });
    bindSeg($("[data-ownership]"), function (v) {
      state.ownership = v; state.asset = null; state.newAsset = null; resetOperation(); clear($("[data-add-asset]"));
      $("[data-asset-q]").placeholder = v === "rental" ? "Type to search rental assets…" : "Type to search asset number or type…";
      renderAsset(); render();
    });
    bindSeg($("[data-category]"), function (v) { state.category = v; resetOperation(); render(); });
    var q = $("[data-asset-q]");
    q.addEventListener("input", assetResults);
    q.addEventListener("focus", assetResults);
    q.addEventListener("blur", function () { setTimeout(function () { $("[data-asset-results]").hidden = true; }, 150); });
    $("[data-photo-input]").addEventListener("change", async function () {
      var files = Array.prototype.slice.call(this.files, 0, MAX_PHOTOS - state.photos.length);
      this.value = "";
      for (var i = 0; i < files.length; i++) {
        var f = await shrink(files[i]);
        state.photos.push({ file: f, url: URL.createObjectURL(f) });
      }
      renderPhotos();
    });
    $("[data-form]").addEventListener("submit", submit);
    $("[data-again]").addEventListener("click", function () { state.last = null; resetForm(); });
    $("[data-same-asset]").addEventListener("click", sameAsset);
    $("[data-refresh]").addEventListener("click", function () { refreshPack(true); });
    $("[data-send-now]").addEventListener("click", function () { sendQueued(); });
    global.addEventListener("online", function () { setOnline(true); sendQueued(); refreshPack(false); });
    global.addEventListener("offline", function () { setOnline(false); });
    // While the form is open: try the waiting operations every minute.
    setInterval(function () { if (global.navigator.onLine !== false) sendQueued(); }, 60000);
    $("[data-form]").hidden = false;
    resetForm();
    try { var last = global.localStorage.getItem("its.technicianId"); if (last && !sel.value) sel.value = last; } catch (e) { /* ignore */ }
    renderStatus();
    await sendQueued();
    await refreshPack(!state.pack);
  }

  start();
})(window, document);