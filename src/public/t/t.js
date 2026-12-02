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
    pwas: ["new", "rem"],
  };
  var OP_LABEL = { new: "New installation", sim: "SIM replacement", dev: "Device replacement", rem: "Removal", cfg: "Configuration", mnt: "Maintenance", ai: "Replace AI camera" };
  var CAT_LABEL = { gps: "GPS", dashcam: "Dashcam", weight_sensor: "Weight sensor", pwas: "PWAS" };
  var DEVICE_GOES_TO = [["available", "Available stock"], ["maintenance", "Maintenance"], ["defective", "Defective"]];
  var SIM_BECOMES = [["available", "Available"], ["defective", "Defective"]];
  var MAX_PHOTOS = 10;

  var $ = function (sel) { return document.querySelector(sel); };
  var state = { session: null, ownership: "company", asset: null, newAsset: null, category: "gps", op: null, pick: {}, disp: {}, pwasModel: "", photos: [] };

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

  // ------------------------------------------------------------ link & API
  function readKey() {
    var m = /[#&]k=([A-Za-z0-9_-]{16,100})/.exec(global.location.hash || "");
    if (m) {
      try { global.localStorage.setItem(KEY_STORE, m[1]); } catch (e) { /* private mode: keep it for this visit */ state.memKey = m[1]; }
      global.history.replaceState(null, "", global.location.pathname); // keep the key out of the address bar
    }
    try { return global.localStorage.getItem(KEY_STORE) || state.memKey || null; } catch (e) { return state.memKey || null; }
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
      throw new Error("No connection. Check the network and try again.");
    }
    var data = null;
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (res.status === 401) {
      try { global.localStorage.removeItem(KEY_STORE); } catch (e) { /* ignore */ }
      blocked("This link no longer works", "Ask your administrator for the current technician link, then open it on this phone.");
      throw new Error("link");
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
        var items = await api("/assets?ownership=" + state.ownership + "&q=" + encodeURIComponent(q));
        clear(box);
        if (!items.length) box.appendChild(el("div", { className: "tresults__none", text: "No " + (state.ownership === "rental" ? "rental" : "company") + " asset matches" + (q ? " “" + q + "”." : ".") }));
        items.forEach(function (a) {
          box.appendChild(el("button", { type: "button", onmousedown: function (e) { e.preventDefault(); chooseAsset(a); } }, [
            el("b", { className: "mono", text: a.assetNo }), a.description ? el("span", { className: "tresults__sub", text: a.description }) : null,
          ]));
        });
        box.appendChild(el("button", { type: "button", className: "tresults__add", onmousedown: function (e) { e.preventDefault(); showAddAsset(); }, text: "＋ Add asset (not in the list)" }));
        box.hidden = false;
      } catch (e) { /* handled by api() */ }
    }, 200);
  }
  async function chooseAsset(a) {
    $("[data-asset-results]").hidden = true;
    $("[data-asset-q]").value = "";
    state.newAsset = null;
    clear($("[data-add-asset]"));
    try {
      state.asset = await api("/assets/" + a.id);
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
      el("span", {}, [el("b", { className: "mono", text: label }), desc ? " · " + desc : "", state.newAsset ? el("span", { className: "tbadge", text: "New asset · created when approved" }) : null, (state.asset ? state.asset.ownership : state.ownership) === "rental" ? el("span", { className: "tbadge", text: "Rental" }) : null]),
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
  function resetOperation() { state.op = null; state.pick = {}; state.disp = {}; state.pwasModel = ""; }

  function renderOps() {
    var box = clear($("[data-ops]"));
    var cat = state.category;
    OPS[cat].forEach(function (op) {
      var label = OP_LABEL[op];
      if (cat === "weight_sensor" && op === "new") label = "Installation";
      if (cat === "pwas") label = op === "new" ? "Install" : "Remove";
      var wide = (cat === "dashcam" && op === "ai") || (cat === "weight_sensor" && op === "mnt");
      box.appendChild(el("button", { type: "button", className: wide ? "tops__wide" : null, "aria-pressed": String(state.op === op), text: label, onclick: function () { state.op = op; state.pick = {}; state.disp = {}; box.classList.remove("tops--bad"); render(); } }));
    });
  }

  /** The asset as the rules see it (a new asset has nothing installed). */
  function assetState() {
    if (state.asset) return state.asset;
    if (state.newAsset) return { assetNo: state.newAsset.no, gps: null, dashcam: null, weightSensor: false, pwas: null, pending: [], isNew: true };
    return null;
  }

  /** Returns a reason the operation cannot be done, or null (same rules as the server). */
  function blocker(a, cat, op) {
    var name = a.assetNo;
    var waiting = (a.pending || []).filter(function (p) { return p.category === cat; })[0];
    if (waiting) return CAT_LABEL[cat] + " on " + name + " already has an operation waiting for approval (" + waiting.reference + "). Wait until it is approved or rejected.";
    if (a.isNew && !(op === "new" && (cat === "gps" || cat === "pwas"))) return "A new asset has nothing installed yet: start with a GPS New installation (or a PWAS Install).";
    if (cat === "weight_sensor") {
      if (op === "new" && a.weightSensor) return name + " already has a weight sensor. Use Removal if it has been taken off.";
      if (op === "new" && !a.gps) return name + " has no GPS installed. A weight sensor can only be recorded on an asset that already has an active GPS. Install the GPS first (category GPS → New installation).";
      if ((op === "rem" || op === "mnt") && !a.weightSensor) return name + " has no weight sensor recorded." + (op === "rem" ? " Use Installation instead." : " Maintenance needs an installed weight sensor.");
      return null;
    }
    if (cat === "pwas") {
      if (op === "new" && a.pwas) return name + " already has a PWAS installed. Use Remove if it has been taken off.";
      if (op === "rem" && !a.pwas) return name + " has no PWAS recorded. Use Install instead.";
      return null;
    }
    var cur = a[cat];
    if (op === "new" && cur) return name + " already has a " + CAT_LABEL[cat] + " installed (" + cur.imei + "). An asset can only have one active " + CAT_LABEL[cat] + ". Use Device replacement or Removal instead.";
    if (op !== "new" && !cur) return "No " + CAT_LABEL[cat] + " is installed on " + name + ". " + OP_LABEL[op] + " needs an installed " + CAT_LABEL[cat] + ". Use New installation instead.";
    if (cat === "dashcam" && op === "new" && !a.gps) {
      var gpsWaiting = (a.pending || []).filter(function (p) { return p.category === "gps"; })[0];
      return name + " has no GPS installed. A Dashcam can only be installed on an asset that already has an active GPS. " +
        (gpsWaiting ? "The GPS installation " + gpsWaiting.reference + " is waiting for approval; add the Dashcam after it is approved." : "Install the GPS first; the Dashcam can be added after that installation is approved.");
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
          var items = await api("/stock?category=" + state.category + "&kind=" + kind + "&q=" + encodeURIComponent(input.value.trim()));
          clear(results);
          if (!items.length) results.appendChild(el("div", { className: "tresults__none", text: "Nothing available matches. Only Available, unreserved items are listed." }));
          items.forEach(function (it) {
            results.appendChild(el("button", { type: "button", onmousedown: function (e) { e.preventDefault(); state.pick[key] = it; render(); } }, [
              el("b", { className: "mono", text: it.label }), it.detail ? el("span", { className: "tresults__sub", text: it.detail }) : null,
            ]));
          });
          results.hidden = false;
        } catch (e) { /* handled by api() */ }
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
  var short = function (x) { return "…" + String(x).slice(-4); };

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
      box.appendChild(el("div", { className: "thint", text: cat === "pwas" ? "Choose the asset and Install or Remove." : "Choose the asset and the operation. The form then shows only the fields that operation needs." }));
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
      var ws = op === "new" ? "After approval, " + name + " will be recorded as having a weight sensor." : op === "rem" ? "After approval, " + name + " will be recorded as having no weight sensor." : "Maintenance on the weight sensor of " + name + ". Nothing changes on the asset; the work is recorded after approval.";
      box.appendChild(field("Weight sensor", el("div", { className: "tcard tcard--solid" }, [ws, el("div", { className: "tnote", text: "No serial number, inventory item or SIM card is needed." })])));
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
      box.appendChild(field("PWAS", el("div", { className: "tcard tcard--solid", text: op === "new" ? "After approval, " + name + " will be recorded as having a PWAS installed." : "After approval, " + name + " will be recorded as having no PWAS." })));
      return;
    }
    var cur = a[cat];
    var C = CAT_LABEL[cat];
    if (op === "new") {
      box.appendChild(picker("device", "device", "New " + C + " device", "Type IMEI digits to search"));
      box.appendChild(picker("sim", "sim", "New " + C + " SIM", "Type ICCID or number digits"));
      if (cat === "dashcam") box.appendChild(picker("ai", "ai", "AI camera fitted with this Dashcam (if any)", "Type the AI camera number"));
      box.appendChild(el("div", { className: "tnote", text: "Only Available, unreserved " + C + " items are listed." }));
    }
    if (op === "sim") {
      box.appendChild(currentCard(cur));
      box.appendChild(picker("sim", "sim", "New " + C + " SIM", "Type ICCID or number digits"));
      box.appendChild(simDisposition(cur, "Old SIM" + (cur.sim ? " (" + short(cur.sim.iccid) + ")" : "") + " becomes"));
    }
    if (op === "dev") {
      box.appendChild(currentCard(cur));
      box.appendChild(picker("device", "device", "New " + C + " device", "Type IMEI digits to search"));
      box.appendChild(picker("sim", "sim", "New " + C + " SIM", "Type ICCID or number digits"));
      box.appendChild(disposition("dev", "Old device (" + short(cur.imei) + ") goes to", DEVICE_GOES_TO));
      box.appendChild(simDisposition(cur, "Old SIM" + (cur.sim ? " (" + short(cur.sim.iccid) + ")" : "") + " becomes"));
    }
    if (op === "rem") {
      box.appendChild(currentCard(cur));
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
      box.appendChild(el("div", { className: "tnote", text: "Maintenance only — the installed device and SIM stay as they are. The work, photos and notes are recorded in the asset's history after approval." }));
    }
    if (op === "ai") {
      box.appendChild(field("Current AI camera", el("div", { className: "tcard" }, [el("h5", { text: "AI camera" }), el("div", { className: "mono", text: cur.aiCamera }), el("div", { className: "tnote", text: "on Dashcam " + cur.imei })])));
      box.appendChild(picker("ai", "ai", "New AI camera", "Type the AI camera number"));
      box.appendChild(disposition("ai", "Old AI camera (" + cur.aiCamera + ") goes to", DEVICE_GOES_TO));
      box.appendChild(el("div", { className: "tnote", text: "The Dashcam and its SIM stay the same; only the AI camera changes after approval." }));
    }
  }

  function render() {
    renderOps();
    renderDyn();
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
    var d = $("[data-date]").value;
    if (!d) errs.push("Enter the date performed");
    else if (new Date(d).getTime() > Date.now() + 5 * 60 * 1000) errs.push("Date performed cannot be in the future");
    if (!state.photos.length) errs.push("Add at least one photo");
    return errs;
  }
  async function submit(e) {
    e.preventDefault();
    $("[data-error]").hidden = true;
    document.querySelectorAll(".tinput--bad").forEach(function (x) { x.classList.remove("tinput--bad"); });
    var errs = validate();
    if (errs.length) return showErrors(errs);
    var fd = new FormData();
    var add = function (k, v) { if (v !== undefined && v !== null && v !== "") fd.append(k, v); };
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
    add("performedAt", new Date($("[data-date]").value).toISOString());
    add("notes", $("[data-notes]").value.trim());
    state.photos.forEach(function (p) { fd.append("photos", p.file, p.file.name || "photo.jpg"); });
    var btn = $("[data-submit]");
    btn.disabled = true;
    btn.textContent = "Submitting…";
    try {
      var r = await api("/operations", { method: "POST", body: fd });
      $("[data-form]").hidden = true;
      $("[data-ref]").textContent = r.reference;
      $("[data-summary]").textContent = r.summary;
      $("[data-receipt]").hidden = false;
      global.scrollTo(0, 0);
    } catch (err) {
      if (err.message === "link" || err.message === "off") return;
      showErrors(err.errors && err.errors.length ? err.errors.map(function (x) { return x.message; }) : [err.message]);
      // The asset may have changed meanwhile (e.g. a device was taken): refresh what the form knows.
      if (state.asset) { try { state.asset = await api("/assets/" + state.asset.id); state.pick = {}; render(); } catch (x) { /* ignore */ } }
    } finally {
      btn.disabled = false;
      btn.textContent = "Submit for approval";
    }
  }
  function resetForm() {
    var tech = $("[data-tech]").value; // keep the technician's name for the next operation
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

  // ----------------------------------------------------------------- start
  async function start() {
    state.key = readKey();
    if (!state.key) return blocked("Open the technician link", "Open the technician link your administrator shared with you. Then add this page to your home screen.");
    try {
      state.session = await api("/session");
    } catch (e) {
      if (e.message !== "link" && e.message !== "off") blocked("Cannot load the form", e.message);
      return;
    }
    var sel = $("[data-tech]");
    state.session.technicians.forEach(function (t) { sel.appendChild(el("option", { value: t.id, text: t.name })); });
    sel.addEventListener("change", function () { sel.classList.remove("tinput--bad"); });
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
    $("[data-again]").addEventListener("click", resetForm);
    $("[data-form]").hidden = false;
    resetForm();
  }

  start();
})(window, document);
