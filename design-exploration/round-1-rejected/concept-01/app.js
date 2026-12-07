/* 4S-OMS redesign — Concept A "Industrial Digital Twin". Design exploration prototype.
   Sample data only (window.BQ_SAMPLE). No network. Vanilla JS. */
(function () {
  "use strict";

  var S = window.BQ_SAMPLE, DR = window.BQ_DRAW;
  var TODAY = S.today, T0 = Date.parse(TODAY + "T00:00:00Z"), DAY = 864e5;
  var RM = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ------------------------------------------------------------------ helpers
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function dnum(d) { return Math.round((Date.parse(d + "T00:00:00Z") - T0) / DAY); }
  function addDays(n) { return new Date(T0 + n * DAY).toISOString().slice(0, 10); }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function plural(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }
  function ago(min) { return min < 60 ? min + " min ago" : Math.floor(min / 60) + " h " + (min % 60) + " min ago"; }
  function later(fn, ms) { return window.setTimeout(fn, RM ? 0 : ms); }

  var IC = {
    arrow: '<path d="M3 8h10M9.5 4.5 13 8l-3.5 3.5"/>',
    locate: '<circle cx="8" cy="8" r="4.2"/><path d="M8 1v3M8 12v3M1 8h3M12 8h3"/>',
    search: '<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.5 3.5"/>',
    check: '<path d="m3 8.5 3 3 7-7"/>',
    x: '<path d="m4 4 8 8M12 4l-8 8"/>',
    camera: '<path d="M2 5h3l1.2-1.8h3.6L11 5h3v8H2z"/><circle cx="8" cy="9" r="2.4"/>',
    offline: '<path d="M2 6.5a9 9 0 0 1 12 0M4.3 9a5.6 5.6 0 0 1 7.4 0"/><circle cx="8" cy="12" r="1"/><path d="m2 2 12 12"/>',
    lock: '<rect x="3.5" y="7" width="9" height="7" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
    reset: '<path d="M3 8a5 5 0 1 0 1.5-3.6"/><path d="M3 2.5V5h2.5"/>',
    link: '<path d="M7 9l2-2M6 11 4.5 12.5a2 2 0 0 1-3-3L3 8M10 5l1.5-1.5a2 2 0 0 1 3 3L13 8"/>',
    gps: '<rect x="3" y="6" width="10" height="7" rx="1"/><path d="M10 6V2.5"/><circle cx="10" cy="2" r=".8"/>',
    dashcam: '<rect x="2.5" y="5.5" width="11" height="7" rx="1.5"/><circle cx="9.5" cy="9" r="2"/><path d="M5 5.5 4 3h4"/>',
    weight: '<rect x="2" y="6" width="12" height="5" rx=".5"/><path d="M5 6v5M11 6v5"/>',
    pwas: '<path d="M4 12h8V10a4 4 0 0 0-8 0z"/><path d="M2 6a8 8 0 0 1 12 0"/>',
  };
  function icon(n, cls) { return '<svg class="ic ' + (cls || "") + '" viewBox="0 0 16 16" aria-hidden="true">' + IC[n] + "</svg>"; }
  /* Status marks: shape + colour, always with a text label next to them. */
  function mark(kind) {
    var d = { ok: '<circle cx="5" cy="5" r="4"/>', warn: '<path d="M5 .8 9.4 9H.6z"/>', bad: '<rect x="1" y="1" width="8" height="8"/>', task: '<circle cx="5" cy="5" r="3.6"/>', off: '<circle cx="5" cy="5" r="3.4"/>' }[kind];
    return '<svg class="mk mk-' + kind + '" viewBox="0 0 10 10" aria-hidden="true">' + d + "</svg>";
  }
  function chip(kind, text) { return '<span class="chip chip-' + kind + '">' + mark(kind) + esc(text) + "</span>"; }

  var toastTimer;
  function toast(msg) {
    var t = $("#toast");
    t.innerHTML = icon("check") + "<span>" + msg + "</span>";
    t.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("on"); }, 3200);
  }
  function notHere(name) { toast(esc(name) + " — opens that module; not part of this prototype."); }

  // ------------------------------------------------------------------ derived sample facts
  var ASSETS = S.assets, BYNO = {};
  ASSETS.forEach(function (a, i) { BYNO[a.no] = a; a._i = i; });
  var badgeN = {};
  ASSETS.forEach(function (a) { if (a.driver) badgeN[a.driver.badge] = (badgeN[a.driver.badge] || 0) + 1; });
  function isDup(a) { return !!(a.driver && badgeN[a.driver.badge] > 1); }
  var FMS_SET = {}; S.fms.forEach(function (f) { FMS_SET[f.assetNo] = f; });
  var APPROVAL = {}; S.approvals.forEach(function (ap) { APPROVAL[ap.ref] = ap; });
  var DEPT = {}; S.departments.forEach(function (d) { DEPT[d.code] = d; });

  function flags(a) {
    return {
      offline: a.offlineDays > 0, offline14: a.offlineDays > 14,
      publicSim: !!(a.gps && a.gps.sim.profile === "Public"),
      reqConfig: !!((a.gps && !a.gps.configured) || (a.dashcam && !a.dashcam.configured)),
      noDriver: !!(a.gps && !a.driver), dup: isDup(a),
    };
  }
  function pendingFor(no) { return state.queue.filter(function (r) { return APPROVAL[r].assetNo === no; }); }

  var KIND_ORDER = ["truck", "tanker", "bus", "crane", "heavy", "trailer", "pickup", "suv"];
  var KIND_LABEL = { truck: "Tractor head", pickup: "Pickup", suv: "SUV", bus: "Bus", tanker: "Tanker", heavy: "Sideboom", crane: "Mobile crane", trailer: "Trailer" };

  /* Sample-derived "who set it / previous" (deterministic, labelled as sample on screen). */
  function custody(a) {
    var h = hash(a.no);
    var depts = S.departments.filter(function (d) { return d.name !== a.dept; });
    var prevA = ASSETS[(h >>> 3) % ASSETS.length];
    return {
      deptBy: S.operators[h % S.operators.length], deptOn: addDays(-(40 + (h % 300))),
      prevDept: depts[(h >>> 5) % depts.length].name,
      driverBy: S.operators[(h >>> 7) % S.operators.length], driverOn: addDays(-(8 + ((h >>> 9) % 120))),
      prevDriver: prevA.driver && (!a.driver || prevA.driver.badge !== a.driver.badge) ? prevA.driver : null,
    };
  }
  function approver(a, salt) { return S.operators[hash(a.no + salt) % S.operators.length]; }

  // ------------------------------------------------------------------ state
  function pickDefaultAsset() {
    var tests = [
      function (a) { return a.no.indexOf("007") === 0 && a.history.length && a.dashcam && a.dashcam.ai && a.weightSensor && a.driver; },
      function (a) { return a.history.length && a.dashcam && a.dashcam.ai; },
      function (a) { return a.gps && a.dashcam; },
    ];
    for (var i = 0; i < tests.length; i++) { var f = ASSETS.filter(tests[i]); if (f.length) return f[0].no; }
    return ASSETS[0].no;
  }
  var state = {
    screen: "dashboard",
    dashDept: "all", hl: null, pinned: null,
    assetNo: pickDefaultAsset(), q: "", fdept: "all", fdc: "all", scrub: 0, focus: null,
    queue: S.approvals.map(function (a) { return a.ref; }), decided: [], wfSel: S.approvals[0].ref, wfView: "after", wfFocus: null,
  };

  // ------------------------------------------------------------------ shared drawing parts
  function zones(cols, rows) {
    var s = '<div class="frame" aria-hidden="true">', L = "ABCDEFGH";
    for (var i = 0; i < cols; i++) { var x = ((i + 0.5) / cols * 100).toFixed(2); s += '<span class="zn zn-t" style="left:' + x + '%">' + (i + 1) + '</span><span class="zn zn-b" style="left:' + x + '%">' + (i + 1) + "</span>"; }
    for (var j = 0; j < rows; j++) { var y = ((j + 0.5) / rows * 100).toFixed(2); s += '<span class="zn zn-l" style="top:' + y + '%">' + L[j] + '</span><span class="zn zn-r" style="top:' + y + '%">' + L[j] + "</span>"; }
    for (i = 1; i < cols; i++) s += '<i class="zt zt-t" style="left:' + (i / cols * 100).toFixed(2) + '%"></i><i class="zt zt-b" style="left:' + (i / cols * 100).toFixed(2) + '%"></i>';
    for (j = 1; j < rows; j++) s += '<i class="zt zt-l" style="top:' + (j / rows * 100).toFixed(2) + '%"></i><i class="zt zt-r" style="top:' + (j / rows * 100).toFixed(2) + '%"></i>';
    return s + "</div>";
  }
  function titleBlock(sheet, drawing, scopeLabel, scope) {
    return '<div class="title-block" role="group" aria-label="Drawing title block">' +
      '<div class="tb-row tb-main"><div class="tb-cell tb-org"><span class="tb-k">4S-OMS · Bin Quraya</span><span class="tb-v tb-draw">' + esc(drawing) + '</span></div>' +
      '<div class="tb-cell tb-sheet"><span class="tb-k">Sheet</span><span class="tb-v tb-big">' + sheet + '<small>/03</small></span></div></div>' +
      '<div class="tb-row tb-grid"><div class="tb-cell"><span class="tb-k">' + esc(scopeLabel) + '</span><span class="tb-v mono" data-tb-scope>' + esc(scope) + '</span></div>' +
      '<div class="tb-cell"><span class="tb-k">Drawn by</span><span class="tb-v">4S-OMS</span></div>' +
      '<div class="tb-cell"><span class="tb-k">Date</span><span class="tb-v mono">' + TODAY + '</span></div>' +
      '<div class="tb-cell"><span class="tb-k">Scale</span><span class="tb-v">NTS</span></div></div>' +
      '<div class="tb-row tb-foot">Sample data — design exploration · not the live system</div></div>';
  }

  /* Technical side elevation of one asset. layers: [{cls, eqs:{gps:'on'|...}}] */
  var AXLES = { truck: [196, 288, 580], pickup: [170, 540], suv: [170, 530], bus: [160, 545], tanker: [170, 256, 590], heavy: [122, 518], crane: [110, 184, 468, 542], trailer: [90, 150, 210] };
  var TOPS = { truck: -14, pickup: 50, suv: 42, bus: 24, tanker: 34, heavy: -4, crane: 60, trailer: 128 };
  function vehicleSVG(a, layers) {
    var K = DR.kinds[a.kind] || DR.kinds.truck, ex = K.extent, s = "";
    var top = TOPS[a.kind] == null ? -16 : TOPS[a.kind], vx = Math.max(0, ex[0] - 34), vw = Math.min(720, ex[1] + 34) - vx;
    s += '<svg class="vehicle" viewBox="' + vx + " " + (top - 8) + " " + vw + " " + (306 - top + 8) + '" role="img" aria-label="Side elevation of ' + esc(a.no) + ", " + esc(a.maker + " " + a.model) + '">';
    var hatch = "";
    for (var x = 6; x < 720; x += 12) hatch += "M" + x + " 262 l-7 8 ";
    s += '<path class="ground" d="M0 262 H720"/><path class="hatch" d="' + hatch + '"/>';
    (AXLES[a.kind] || []).forEach(function (ax) { s += '<path class="cl" d="M' + ax + " 150 V286 M" + (ax - 8) + " " + (a.kind === "heavy" ? 229 : 222) + " h16" + '"/>'; });
    s += '<g class="body">' + K.svg() + "</g>";
    var y = 292;
    s += '<g class="dim"><path d="M' + ex[0] + " 272 V298 M" + ex[1] + " 272 V298 M" + ex[0] + " " + y + " H" + ex[1] + '"/>' +
      '<path class="arr" d="M' + ex[0] + " " + y + " l8 -3 v6 z M" + ex[1] + " " + y + ' l-8 -3 v6 z"/>' +
      '<rect class="dim-bg" x="' + ((ex[0] + ex[1]) / 2 - 92) + '" y="' + (y - 7) + '" width="184" height="14"/>' +
      '<text x="' + (ex[0] + ex[1]) / 2 + '" y="' + (y + 4) + '">OVERALL · ' + esc(K.label.toUpperCase()) + " · NTS</text></g>";
    layers.forEach(function (L) {
      s += '<g class="eqlayer ' + L.cls + '">';
      ["weight", "pwas", "gps", "ai", "dashcam"].forEach(function (t) {
        var st = L.eqs[t]; if (!st) return;
        var p = K.anchors[t];
        s += '<g class="m" data-eqw="' + t + '">' + DR.eq(t, p[0], p[1], st) + "</g>";
      });
      s += "</g>";
    });
    return s + "</svg>";
  }

  /* Leader lines from callouts (data-for) to the anchors on the drawing, and hotspot rings. */
  function layoutTwin(area, animate) {
    if (!area || area.offsetParent === null) return;
    var svg = $("svg.vehicle", area); if (!svg) return;
    var a = BYNO[area.getAttribute("data-asset")]; if (!a) return;
    var K = DR.kinds[a.kind] || DR.kinds.truck;
    var ctm = svg.getScreenCTM(), ar = area.getBoundingClientRect(), pt = svg.createSVGPoint();
    var out = "";
    var lead = $("svg.leaders", area);
    lead.setAttribute("viewBox", "0 0 " + ar.width + " " + ar.height);
    $$(".callout[data-for]", area).forEach(function (c, i) {
      var keys = c.getAttribute("data-for").split(" ");
      var r = c.getBoundingClientRect();
      var top = r.top - ar.top, bottom = r.bottom - ar.top, left = r.left - ar.left, right = r.right - ar.left;
      keys.forEach(function (k, j) {
        var an = K.anchors[k]; if (!an) return;
        pt.x = an[0]; pt.y = an[1];
        var q = pt.matrixTransform(ctm), ax = q.x - ar.left, ay = q.y - ar.top;
        var above = bottom < ay;
        var ex = Math.max(left + 18, Math.min(right - 18, ax + (j ? 26 : 0)));
        var ey = above ? bottom : top;
        var sy = above ? ey + 14 : ey - 14;
        var cls = "leader" + (c.classList.contains("co-before") ? " leader-before" : "") + (c.classList.contains("co-after") ? " leader-after" : "");
        out += '<g class="ld" data-for="' + k + '"><path class="' + cls + '" pathLength="1" style="animation-delay:' + (i * 70 + j * 50) + 'ms" d="M' + ex.toFixed(1) + " " + ey.toFixed(1) + " V" + sy.toFixed(1) + " L" + ax.toFixed(1) + " " + ay.toFixed(1) + '"/>' +
          '<path class="leader-tick" d="M' + (ex - 5).toFixed(1) + " " + ey.toFixed(1) + " H" + (ex + 5).toFixed(1) + '"/>' +
          '<circle class="leader-end" cx="' + ax.toFixed(1) + '" cy="' + ay.toFixed(1) + '" r="2.4"/></g>';
        var hs = $('.hotspot[data-for="' + k + '"]', area);
        if (hs) { hs.style.left = ax + "px"; hs.style.top = ay + "px"; }
      });
    });
    lead.innerHTML = out;
    lead.classList.toggle("draw", !!animate && !RM);
  }
  function hotspots(keys, labels) {
    return keys.map(function (k, i) {
      return '<button type="button" class="hotspot" data-for="' + k + '" aria-label="' + esc(labels[k]) + '"><span class="hs-n">' + (i + 1) + "</span></button>";
    }).join("");
  }

  // ------------------------------------------------------------------ top bar
  var MODULES = [
    ["Overview", [["Home"], ["Dashboard", "dashboard"]]],
    ["Operations", [["Approvals", "workflow"], ["FMS Updates"], ["Duplicate Drivers"], ["Operations"]]],
    ["Fleet & Inventory", [["Assets", "assets"], ["Devices"], ["SIM Cards"], ["Offline GPS"]]],
    ["SIM Management", [["SIM Consumption"], ["Cancellation Batches"]]],
    ["Trucks", [["WASL & TGA"]]],
    ["Tools", [["AI Lookup"]]],
    ["Administration", [["Users & Roles"], ["Technician List"], ["Audit Log"], ["Employees"], ["Departments"], ["Google Sheets Sync"], ["Legacy Data"]]],
  ];
  function buildTopbar() {
    $("[data-user]").innerHTML = "<b>" + esc(S.user.name) + "</b><small>" + esc(S.user.role) + "</small>";
    var pop = $("#modules-pop"), s = '<p class="mp-note">The real 4S-OMS modules. Three are drawn as sheets in this prototype.</p><div class="mp-grid">';
    MODULES.forEach(function (sec) {
      s += '<div class="mp-sec"><h3>' + esc(sec[0]) + "</h3><ul>";
      sec[1].forEach(function (m) {
        if (m[1]) s += '<li><a href="#' + m[1] + '" class="mp-live"><span>' + esc(m[0]) + '</span><span class="mp-sheet">Sheet ' + { dashboard: "01", assets: "02", workflow: "03" }[m[1]] + "</span></a></li>";
        else s += '<li><button type="button" class="mp-off" data-mod="' + esc(m[0]) + '">' + esc(m[0]) + "</button></li>";
      });
      s += "</ul></div>";
    });
    pop.innerHTML = s + "</div>";
    var btn = $(".modules-btn");
    function close() { pop.hidden = true; btn.setAttribute("aria-expanded", "false"); }
    btn.addEventListener("click", function (e) { e.stopPropagation(); var open = pop.hidden; pop.hidden = !open; btn.setAttribute("aria-expanded", String(open)); });
    pop.addEventListener("click", function (e) {
      var off = e.target.closest(".mp-off"); if (off) { notHere(off.getAttribute("data-mod")); close(); }
      if (e.target.closest(".mp-live")) close();
    });
    document.addEventListener("click", function (e) { if (!e.target.closest(".modules")) close(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { close(); unpin(); } });
  }
  function updateCount() { $$("[data-approval-count]").forEach(function (n) { n.textContent = state.queue.length; n.hidden = !state.queue.length; }); }

  // ================================================================== SHEET 01 — DASHBOARD
  var Y = { CW: 33, CH: 30, COLS: 24, LW: 160, GAP: 12, MINH: 76 };
  Y.W = Y.LW + Y.COLS * Y.CW + 10;
  var yard = null;

  function deptStats(code) {
    var list = code === "all" ? ASSETS : ASSETS.filter(function (a) { return a.deptCode === code; });
    function c(f) { return list.filter(f).length; }
    var dupBadges = {};
    list.forEach(function (a) { if (isDup(a)) dupBadges[a.driver.badge] = 1; });
    return {
      list: list, assets: list.length,
      gps: c(function (a) { return a.gps; }), dc: c(function (a) { return a.dashcam; }), ai: c(function (a) { return a.dashcam && a.dashcam.ai; }),
      ws: c(function (a) { return a.weightSensor; }), pwas: c(function (a) { return a.pwas; }),
      reqConfig: c(function (a) { return a.gps && !a.gps.configured; }) + c(function (a) { return a.dashcam && !a.dashcam.configured; }),
      publicSim: c(function (a) { return flags(a).publicSim; }), offline: c(function (a) { return a.offlineDays > 0; }), offline14: c(function (a) { return a.offlineDays > 14; }),
      noDriver: c(function (a) { return flags(a).noDriver; }), dup: code === "all" ? S.summary.duplicateDrivers : Object.keys(dupBadges).length,
      approvals: state.queue.filter(function (r) { return code === "all" || APPROVAL[r].asset.deptCode === code; }).length,
      fms: S.fms.filter(function (f) { return code === "all" || BYNO[f.assetNo].deptCode === code; }),
    };
  }

  var HL = {
    approvals: { label: "Waiting approvals", test: function (a) { return pendingFor(a.no).length > 0; } },
    fms: { label: "Open FMS updates", test: function (a) { return !!FMS_SET[a.no]; } },
    offline14: { label: "Offline GPS > 14 days", test: function (a) { return a.offlineDays > 14; } },
    publicSim: { label: "Public SIMs still installed", test: function (a) { return flags(a).publicSim; } },
    reqConfig: { label: "Requires configuration", test: function (a) { return flags(a).reqConfig; } },
    noDriver: { label: "GPS assets with no driver", test: function (a) { return flags(a).noDriver; } },
    dup: { label: "Duplicate drivers", test: isDup },
  };

  function glyph(a) {
    var f = flags(a), fl = "", fx = 25.5, nf = 0;
    function addFlag(svg) { if (nf++ >= 2) return; fl += '<g transform="translate(' + fx + ' 19)">' + svg + "</g>"; fx -= 7.5; }
    if (f.offline) addFlag('<path class="f-off" d="M3 0 6 5.6H0z"/>');
    if (f.publicSim) addFlag('<path class="f-pub" d="M3 0 6 3 3 6 0 3z"/>');
    if (f.noDriver) addFlag('<circle class="f-nod" cx="3" cy="3" r="2.3"/>');
    var gpsMark = a.gps ? '<rect class="m-gps' + (a.gps.configured ? "" : " warn") + '" x="1.5" y="19.2" width="5.2" height="5.2"/>' : '<rect class="m-none" x="2.1" y="19.8" width="4" height="4"/>';
    var dcMark = a.dashcam ? '<circle class="m-dc' + (a.dashcam.configured ? "" : " warn") + '" cx="11.6" cy="21.8" r="2.6"/>' : "";
    var desc = a.no + ", " + KIND_LABEL[a.kind] + ", " + (a.gps ? "GPS" : "no GPS") + (a.dashcam ? ", Dashcam" : "") + (f.offline ? ", offline" : "") + (f.publicSim ? ", Public SIM" : "") + (f.noDriver ? ", no driver" : "");
    return '<g class="v" data-no="' + a.no + '" data-dept="' + a.deptCode + '" tabindex="0" role="button" aria-label="' + esc(desc) + '">' +
      '<rect class="hit" x="-1.5" y="-3" width="33" height="30"/><rect class="ring" x="-2.5" y="-3.5" width="35" height="31" rx="2"/>' +
      '<g class="sil">' + DR.mini(a.kind) + "</g>" + gpsMark + dcMark + fl + "</g>";
  }

  function yardLayout(mode) {
    var pos = {}, bays = [], y = 0;
    S.departments.forEach(function (d) {
      var list = ASSETS.filter(function (a) { return a.deptCode === d.code; }).sort(function (p, q) {
        return KIND_ORDER.indexOf(p.kind) - KIND_ORDER.indexOf(q.kind) || (p.no < q.no ? -1 : 1);
      });
      var sel = mode === d.code, sc = sel ? 1.75 : 1;
      var cols = sel ? Math.floor((Y.W - Y.LW - 10) / (Y.CW * sc)) : Y.COLS;
      var rows = Math.ceil(list.length / cols);
      var by = mode === "all" ? y : sel ? 0 : null;
      var h = Math.max(Y.MINH * (sel ? 1.2 : 1), rows * Y.CH * sc + 14);
      list.forEach(function (a, i) {
        var c = i % cols, r = Math.floor(i / cols);
        pos[a.no] = by === null ? null : { x: Y.LW + c * Y.CW * sc, y: by + 10 + r * Y.CH * sc, s: sc };
      });
      bays.push({ d: d, y: by, h: h, rows: rows, cols: cols, sc: sc, n: list.length });
      if (mode === "all") y += h + Y.GAP;
    });
    return { pos: pos, bays: bays, H: mode === "all" ? y - Y.GAP : null };
  }

  function baysSVG(L, mode) {
    var s = "";
    L.bays.forEach(function (b) {
      if (b.y === null) return;
      var st = BYDEPT[b.d.code], sc = b.sc;
      s += '<g class="bay" data-dept="' + b.d.code + '" transform="translate(0 ' + b.y + ')">';
      s += '<path class="bay-rule" d="M0 0 H' + Y.W + '"/><path class="bay-rule2" d="M0 ' + b.h + " H" + Y.W + '"/>';
      s += '<text class="bay-code" x="10" y="34">' + b.d.code + "</text>";
      s += '<text class="bay-n" x="58" y="19">' + st.assets + " ASSETS</text>";
      s += '<text class="bay-name" x="10" y="53">' + esc(b.d.name) + "</text>";
      s += '<text class="bay-stat" x="10" y="68">GPS ' + st.gps + "  �  DASHCAM " + st.dashcam + "</text>";
      var fx = 58, fy = 34;
      [["f-off", '<path d="M3 0 6 5.6H0z"/>', st.offline, "offline"], ["f-pub", '<path d="M3 0 6 3 3 6 0 3z"/>', st.publicSim, "Public SIM"], ["f-nod", '<circle cx="3" cy="3" r="2.3"/>', st.noDriver, "no driver"]].forEach(function (f) {
        s += '<g class="' + f[0] + '" transform="translate(' + fx + " " + (fy - 6) + ')">' + f[1] + '</g><text class="bay-flag" x="' + (fx + 9) + '" y="' + fy + '">' + f[2] + "</text>";
        fx += 30;
      });
      for (var r = 0; r < b.rows; r++) {
        var gy = 10 + r * Y.CH * sc + 16.8 * sc;
        var x1 = Y.LW - 6, x2 = Y.LW + b.cols * Y.CW * sc - 2;
        var t = "M" + x1 + " " + gy + " H" + x2;
        for (var c = 0; c <= b.cols; c++) { var cx = Y.LW - 2 + c * Y.CW * sc; t += " M" + cx + " " + gy + " v" + (-5 * sc); }
        s += '<path class="stall" d="' + t + '"/>';
      }
      s += "</g>";
    });
    return s;
  }
  var BYDEPT = {}; S.byDept.forEach(function (b) { BYDEPT[b.code] = b; });

  function applyYard(animate) {
    var mode = state.dashDept, L = yardLayout(mode);
    var svg = $("#yard-svg");
    if (!yard) {
      var all = yardLayout("all");
      Y.H = all.H;
      svg.setAttribute("viewBox", "-4 -6 " + (Y.W + 8) + " " + (Y.H + 12));
      $("#glyphs").innerHTML = ASSETS.map(glyph).join("");
      yard = true;
    }
    var bl = $("#bays");
    bl.innerHTML = baysSVG(L, mode);
    bl.classList.remove("fade"); void bl.getBBox; if (animate && !RM) { bl.getBoundingClientRect(); bl.classList.add("fade"); }
    $$("#glyphs .v").forEach(function (g) {
      var p = L.pos[g.getAttribute("data-no")];
      g.classList.toggle("away", !p);
      if (p) g.style.transform = "translate(" + p.x + "px," + p.y + "px) scale(" + p.s + ")";
      g.setAttribute("tabindex", p ? "0" : "-1");
    });
    applyHighlight();
  }
  function applyHighlight() {
    var h = state.hl ? HL[state.hl] : null, n = 0;
    $("#yard-svg").classList.toggle("hl", !!h);
    $$("#glyphs .v").forEach(function (g) {
      var a = BYNO[g.getAttribute("data-no")], m = !!(h && h.test(a));
      g.classList.toggle("match", m);
      if (m && !g.classList.contains("away")) n++;
    });
    var bar = $("#hl-bar");
    if (h) { bar.hidden = false; $("#hl-text").innerHTML = "<b>" + esc(h.label) + "</b> · " + plural(n, "asset") + " marked on the yard"; }
    else bar.hidden = true;
    $$(".att-row").forEach(function (r) { r.classList.toggle("on", r.getAttribute("data-key") === state.hl); var b = $(".att-loc", r); if (b) b.setAttribute("aria-pressed", String(r.getAttribute("data-key") === state.hl)); });
  }

  function gauges(st) {
    var rows = [["GPS", st.gps], ["Dashcam", st.dc], ["AI camera", st.ai], ["Weight sensor", st.ws], ["PWAS", st.pwas]];
    var s = '<div class="gauges"><div class="g-scale" aria-hidden="true"><span></span><span class="g-ruler">';
    for (var i = 0; i <= 4; i++) s += '<em style="left:' + i * 25 + '%">' + Math.round(st.assets * i / 4) + "</em>";
    s += "</span><span></span></div>";
    rows.forEach(function (r) {
      var p = st.assets ? r[1] / st.assets * 100 : 0;
      s += '<div class="g-row"><span class="g-label">' + r[0] + '</span><span class="g-track" role="img" aria-label="' + r[0] + " installed on " + r[1] + " of " + st.assets + ' assets"><span class="g-fill" style="width:' + p.toFixed(1) + '%"></span><span class="g-needle" style="left:' + p.toFixed(1) + '%"></span></span><span class="g-val"><b>' + r[1] + "</b><small>" + Math.round(p) + " %</small></span></div>";
    });
    return s + "</div>";
  }

  function attentionRows(st) {
    var all = state.dashDept === "all";
    var oldestFms = st.fms.length ? st.fms.reduce(function (m, f) { return f.ageDays > m.ageDays ? f : m; }) : null;
    var waiting = state.queue.map(function (r) { return APPROVAL[r]; }).filter(function (ap) { return all || ap.asset.deptCode === state.dashDept; });
    var oldest = waiting.reduce(function (m, ap) { return Math.max(m, ap.submittedMinutesAgo); }, 0);
    var offl = waiting.filter(function (ap) { return ap.offline; }).length;
    var rows = [
      { key: "approvals", sev: "task", sevText: "Task", val: st.approvals, label: "Waiting approvals", sub: st.approvals ? "Oldest submitted " + ago(oldest) + (offl ? " · " + offl + " recorded offline" : "") : "Nothing waiting", act: "Review on the twin", go: "#workflow" },
      { key: "fms", sev: "task", sevText: "Task", val: st.fms.length, label: "Open FMS updates", sub: oldestFms ? "Re-enter in the FMS · oldest " + oldestFms.ref + ", " + plural(oldestFms.ageDays, "day") : "None open", act: "Confirm in FMS", mod: "FMS Updates" },
      { key: "offline14", sev: "bad", sevText: "Problem", val: st.offline14, label: "Offline GPS > 14 days", sub: st.offline + " offline in total · close as Back online or GPS removed", act: "Offline GPS", mod: "Offline GPS" },
      { key: "publicSim", sev: "warn", sevText: "Warning", val: st.publicSim, label: "Public SIMs still installed", sub: "Replace, then add to cancellation batch " + S.batches[0].no + " (" + S.batches[0].status + ")", act: "SIM Cards", mod: "SIM Cards" },
      { key: "sim", sev: "bad", sevText: "Problem", val: S.summary.simOver100 + '<small> / ' + S.summary.simOver80 + "</small>", label: "SIM usage ≥100 % / ≥80 %", sub: S.simWeeks[0].label + " · billing month 28 → 27" + (all ? "" : " · fleet-wide"), act: "SIM Consumption", mod: "SIM Consumption", noLoc: true },
      { key: "reqConfig", sev: "warn", sevText: "Warning", val: st.reqConfig, label: "Requires configuration", sub: "GPS and Dashcam devices on assets", act: "Devices", mod: "Devices" },
      { key: "noDriver", sev: "off", sevText: "Check", val: st.noDriver, label: "GPS assets with no driver", sub: "Set the driver on the asset (Operator)", act: "Assets", go: "#assets" },
      { key: "dup", sev: "warn", sevText: "Warning", val: st.dup, label: "Duplicate drivers", sub: "One badge set as driver on two assets", act: "Duplicate Drivers", mod: "Duplicate Drivers" },
    ];
    return rows.map(function (r) {
      return '<li class="att-row" data-key="' + r.key + '">' +
        '<span class="att-sev" title="' + r.sevText + '">' + mark(r.sev) + '<span class="sr">' + r.sevText + "</span></span>" +
        '<span class="att-val">' + r.val + "</span>" +
        '<b class="att-label">' + esc(r.label) + "</b>" +
        (r.noLoc ? '<span class="att-loc-spacer"></span>' : '<button type="button" class="att-loc" aria-pressed="false" aria-label="Mark ' + esc(r.label) + ' on the yard" title="Mark on the yard">' + icon("locate") + "</button>") +
        '<button type="button" class="att-act" ' + (r.go ? 'data-go="' + r.go + '"' : 'data-mod="' + esc(r.mod) + '"') + ">" + esc(r.act) + icon("arrow") + "</button>" +
        '<small class="att-sub">' + esc(r.sub) + "</small></li>";
    }).join("");
  }

  function renderSheet() {
    var st = deptStats(state.dashDept), all = state.dashDept === "all";
    var name = all ? "All departments / projects" : DEPT[state.dashDept].name;
    $("#dash-sheet").innerHTML =
      '<header class="sh-head"><span class="sh-kicker">Readouts</span><h2>' + esc(name) + '</h2><span class="sh-note">as of ' + TODAY + " · sample</span></header>" +
      '<div class="readout"><div class="ro-big"><span class="ro-num">' + st.assets + '</span><span class="ro-lab">Assets<small>' + (all ? S.departments.length + " departments / projects" : "in this department / project") + "</small></span></div>" +
      '<div class="ro-side"><div><span class="ro-k">With GPS</span><span class="ro-v">' + st.gps + '</span></div><div><span class="ro-k">Without GPS</span><span class="ro-v">' + (st.assets - st.gps) + "</span></div></div></div>" +
      '<h3 class="sh-sub"><span>Fitted equipment</span><small>installed / assets</small></h3>' + gauges(st) +
      '<h3 class="sh-sub"><span>Attention</span><small>next action</small></h3><ul class="att">' + attentionRows(st) + "</ul>";
    applyHighlight();
  }

  function renderDashboard() {
    var root = $("#screen-dashboard");
    if (!root.dataset.built) {
      var chips = '<button type="button" class="dchip" data-dept="all" aria-pressed="true">All</button>' + S.departments.map(function (d) {
        return '<button type="button" class="dchip" data-dept="' + d.code + '" aria-pressed="false" title="' + esc(d.name) + '">' + d.code + "</button>";
      }).join("");
      root.innerHTML =
        '<div class="dash">' +
        '<div class="stage" id="dash-stage">' + zones(8, 6) +
        '<div class="stage-head"><div class="st-title"><span class="st-kicker">Sheet 01</span><h1>Fleet twin <span>· yard elevation</span></h1></div>' +
        '<div class="dfilter" role="group" aria-label="Department filter"><span class="df-label">Department</span>' + chips + "</div></div>" +
        '<div class="hl-bar" id="hl-bar" hidden><span class="hl-dot"></span><span id="hl-text"></span><button type="button" class="hl-clear">' + icon("x") + "Clear</button></div>" +
        '<div class="yard-wrap"><svg id="yard-svg" class="yard" preserveAspectRatio="xMidYMin meet" aria-label="Fleet yard: one glyph per asset, grouped by department"><g id="bays"></g><g id="glyphs"></g></svg></div>' +
        '<div class="stage-foot"><div class="key" aria-label="Key">' +
        '<span class="key-t">Key</span>' +
        '<span><svg viewBox="0 0 32 16" class="kg">' + DR.mini("truck") + '</svg>Asset (by type)</span>' +
        '<span><svg viewBox="0 0 8 8" class="kk"><rect class="m-gps" x="1" y="1" width="6" height="6"/></svg>GPS</span>' +
        '<span><svg viewBox="0 0 8 8" class="kk"><rect class="m-gps warn" x="1" y="1" width="6" height="6"/></svg>Requires configuration</span>' +
        '<span><svg viewBox="0 0 8 8" class="kk"><circle class="m-dc" cx="4" cy="4" r="3"/></svg>Dashcam</span>' +
        '<span><svg viewBox="0 0 8 8" class="kk"><path class="f-off" d="M4 .8 7.4 7H.6z"/></svg>Offline</span>' +
        '<span><svg viewBox="0 0 8 8" class="kk"><path class="f-pub" d="M4 .5 7.5 4 4 7.5.5 4z"/></svg>Public SIM</span>' +
        '<span><svg viewBox="0 0 8 8" class="kk"><circle class="f-nod" cx="4" cy="4" r="2.8"/></svg>No driver</span>' +
        "</div>" + titleBlock("01", "Fleet twin — yard elevation", "Scope", "ALL · 240") + "</div>" +
        '<div class="ycard" id="ycard" hidden></div>' +
        "</div>" +
        '<aside class="sheet dash-sheet" id="dash-sheet" aria-label="Dashboard readouts"></aside>' +
        "</div>";
      root.dataset.built = "1";
      wireDashboard(root);
      applyYard(false);
    }
    renderSheet();
  }

  var hoverTimer = null;
  function showCard(g, pin) {
    var a = BYNO[g.getAttribute("data-no")], f = flags(a), card = $("#ycard"), stage = $("#dash-stage");
    var probs = [];
    if (f.offline) probs.push(chip("bad", "Offline " + plural(a.offlineDays, "day")));
    if (f.publicSim) probs.push(chip("warn", "Public SIM"));
    if (f.reqConfig) probs.push(chip("warn", "Requires configuration"));
    if (f.noDriver) probs.push(chip("off", "No driver"));
    if (f.dup) probs.push(chip("warn", "Duplicate driver"));
    if (pendingFor(a.no).length) probs.push(chip("task", "Waiting approval"));
    card.innerHTML =
      '<div class="yc-head"><span class="mono yc-no">' + a.no + '</span><span class="yc-kind">' + KIND_LABEL[a.kind] + "</span></div>" +
      '<div class="yc-model">' + esc(a.maker + " " + a.model) + " · " + esc(a.dept) + "</div>" +
      '<dl class="yc-kv"><dt>GPS</dt><dd class="mono">' + (a.gps ? a.gps.imei : "Not installed") + "</dd><dt>Dashcam</dt><dd>" + (a.dashcam ? "Installed" + (a.dashcam.ai ? " + AI camera" : "") : "No") + "</dd><dt>Driver</dt><dd>" + (a.driver ? esc(a.driver.name) + ' <span class="mono dim">#' + a.driver.badge + "</span>" : "—") + "</dd></dl>" +
      (probs.length ? '<div class="yc-flags">' + probs.join("") + "</div>" : '<div class="yc-flags">' + chip("ok", "No open issue") + "</div>") +
      '<button type="button" class="yc-open" data-open="' + a.no + '">Open in Asset Explorer' + icon("arrow") + "</button>";
    var sr = stage.getBoundingClientRect(), gr = g.getBoundingClientRect();
    card.hidden = false;
    var cw = card.offsetWidth, ch = card.offsetHeight;
    var x = gr.right - sr.left + 10, y = gr.top - sr.top - 8;
    if (x + cw > sr.width - 16) x = gr.left - sr.left - cw - 10;
    y = Math.max(60, Math.min(y, sr.height - ch - 110));
    card.style.left = x + "px"; card.style.top = y + "px";
    card.classList.toggle("pinned", !!pin);
  }
  function unpin() {
    if (!state.pinned) return;
    state.pinned = null;
    $$("#glyphs .v.pin").forEach(function (n) { n.classList.remove("pin"); });
    var c = $("#ycard"); if (c) c.hidden = true;
  }
  function openAsset(no) {
    state.assetNo = no; state.scrub = 0; state.focus = null; state.q = ""; state.fdept = "all"; state.fdc = "all";
    var r = $("#screen-assets"); if (r && r.dataset.built) syncFilters();
    location.hash = "assets";
  }

  function wireDashboard(root) {
    root.addEventListener("click", function (e) {
      var t;
      if ((t = e.target.closest(".dchip"))) {
        state.dashDept = t.getAttribute("data-dept");
        $$(".dchip", root).forEach(function (b) { b.setAttribute("aria-pressed", String(b === t)); });
        unpin();
        $("[data-tb-scope]", root).textContent = state.dashDept === "all" ? "ALL · 240" : state.dashDept + " · " + BYDEPT[state.dashDept].assets;
        applyYard(true); renderSheet(); return;
      }
      if ((t = e.target.closest(".att-loc"))) { var k = t.closest(".att-row").getAttribute("data-key"); state.hl = state.hl === k ? null : k; applyHighlight(); return; }
      if ((t = e.target.closest(".att-act"))) { if (t.dataset.go) location.hash = t.dataset.go.slice(1); else notHere(t.dataset.mod); return; }
      if (e.target.closest(".hl-clear")) { state.hl = null; applyHighlight(); return; }
      if ((t = e.target.closest(".yc-open"))) { openAsset(t.getAttribute("data-open")); return; }
      if ((t = e.target.closest("#glyphs .v"))) { pinGlyph(t); return; }
      if (!e.target.closest("#ycard")) unpin();
    });
    root.addEventListener("dblclick", function (e) { var t = e.target.closest("#glyphs .v"); if (t) openAsset(t.getAttribute("data-no")); });
    root.addEventListener("keydown", function (e) {
      var t = e.target.closest && e.target.closest("#glyphs .v");
      if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pinGlyph(t); }
    });
    var glyphs = $("#glyphs", root), card = $("#ycard", root);
    glyphs.addEventListener("mouseover", function (e) {
      var t = e.target.closest(".v"); if (!t || state.pinned) return;
      clearTimeout(hoverTimer); showCard(t, false);
    });
    glyphs.addEventListener("focusin", function (e) { var t = e.target.closest(".v"); if (t && !state.pinned) showCard(t, false); });
    glyphs.addEventListener("mouseout", function () { if (state.pinned) return; hoverTimer = setTimeout(function () { if (!card.matches(":hover")) card.hidden = true; }, 220); });
    card.addEventListener("mouseleave", function () { if (!state.pinned) card.hidden = true; });
    window.addEventListener("resize", function () { if (state.pinned) { var g = $('#glyphs .v[data-no="' + state.pinned + '"]'); if (g) showCard(g, true); } });
  }
  function pinGlyph(t) {
    var no = t.getAttribute("data-no");
    $$("#glyphs .v.pin").forEach(function (n) { n.classList.remove("pin"); });
    state.pinned = no; t.classList.add("pin"); showCard(t, true);
  }

  // ================================================================== SHEET 02 — ASSET EXPLORER
  var EQ_LABEL = { gps: "GPS unit", dashcam: "Dashcam", ai: "AI camera", weight: "Weight sensor", pwas: "PWAS" };

  function eqAt(a, date) {
    var r = { gps: null, dashcam: null, weight: false, pwas: !!a.pwas, date: date };
    if (a.gps && date >= a.gps.installedOn) r.gps = a.gps;
    else a.history.forEach(function (h) { if (date >= h.from && date <= h.to) r.gps = { imei: h.imei, sim: { iccid: h.iccid }, installedOn: h.from, removedOn: h.to, reason: h.reason, previous: true }; });
    if (a.dashcam && r.gps && date >= a.dashcam.installedOn) r.dashcam = a.dashcam;
    r.weight = !!(a.weightSensor && r.gps);
    return r;
  }
  function eqSig(e) { return [e.gps ? e.gps.imei : "-", e.dashcam ? 1 : 0, e.weight ? 1 : 0, e.pwas ? 1 : 0].join("|"); }
  function eqStates(a, e) {
    return {
      gps: e.gps ? (e.gps.previous ? "on hist" : a.offlineDays > 14 ? "bad" : (!e.gps.configured || e.gps.sim.profile === "Public" || a.offlineDays > 0) ? "warn" : "on") : "ghost",
      dashcam: e.dashcam ? (e.dashcam.configured ? "on" : "warn") : "ghost",
      ai: e.dashcam && e.dashcam.ai ? "on" : null,
      weight: e.weight ? "on" : "ghost",
      pwas: e.pwas ? "on" : "ghost",
    };
  }
  function usage(pct, allowance, unit) {
    var lvl = pct >= 100 ? "bad" : pct >= 80 ? "warn" : "ok";
    var used = (pct / 100 * allowance);
    return '<span class="use use-' + lvl + '" role="img" aria-label="Usage ' + pct + ' percent of allowance"><span class="use-bar"><i style="width:' + Math.min(100, pct / 130 * 100).toFixed(1) + '%"></i><b class="t80"></b><b class="t100"></b></span><span class="use-v">' + mark(lvl) + pct + " %</span></span>" +
      '<span class="use-sub">' + (unit === "MB" ? used.toFixed(1) : used.toFixed(1)) + " of " + allowance + " " + unit + " · month 28→27</span>";
  }
  function stateChip(kind, text) { return '<span class="co-state st-' + kind + '">' + mark(kind) + esc(text) + "</span>"; }

  function calloutGps(a, e) {
    var g = e.gps;
    if (!g) return '<div class="callout co-ghost" data-for="gps"><div class="co-head"><span class="balloon">1</span><span class="co-title">GPS unit</span>' + stateChip("off", "Not installed") + '</div><p class="co-empty">No GPS on this asset at ' + e.date + ". A Dashcam or weight sensor needs a GPS first.</p></div>";
    if (g.previous) {
      return '<div class="callout co-hist" data-for="gps"><div class="co-head"><span class="balloon">1</span><span class="co-title">GPS unit</span>' + stateChip("off", "Previous unit") + "</div>" +
        '<dl class="co-kv"><dt>IMEI</dt><dd class="mono">' + g.imei + '</dd><dt>SIM ICCID</dt><dd class="mono">' + g.sim.iccid + "</dd><dt>Fitted</dt><dd class=\"mono\">" + g.installedOn + " → " + g.removedOn + "</dd><dt>Removed</dt><dd>" + esc(g.reason) + "</dd></dl>" +
        '<div class="co-foot">Replaced on ' + a.gps.installedOn + " by " + esc(a.gps.technician) + " · " + a.gps.tx + "</div></div>";
    }
    var st = a.offlineDays > 14 ? stateChip("bad", "Offline " + a.offlineDays + " d") : !g.configured ? stateChip("warn", "Requires configuration") : a.offlineDays > 0 ? stateChip("warn", "Offline " + a.offlineDays + " d") : stateChip("ok", "Configured");
    return '<div class="callout" data-for="gps"><div class="co-head"><span class="balloon">1</span><span class="co-title">GPS unit</span>' + st + "</div>" +
      '<dl class="co-kv"><dt>IMEI</dt><dd class="mono">' + g.imei + '</dd><dt>SIM ICCID</dt><dd class="mono">' + g.sim.iccid + '</dd><dt>MSISDN</dt><dd class="mono">' + g.sim.msisdn + "</dd>" +
      "<dt>Profile</dt><dd>" + (g.sim.profile === "Public" ? '<span class="tag tag-warn">' + mark("warn") + "Public — replace</span>" : esc(g.sim.profile)) + ' <span class="dim">· ' + g.sim.providerStatus + "</span></dd>" +
      "<dt>Usage</dt><dd>" + usage(g.sim.usagePct, 10, "MB") + "</dd></dl>" +
      '<div class="co-foot"><span class="mono">' + g.installedOn + "</span> · " + esc(g.technician) + ' · <span class="mono">' + g.tx + "</span></div></div>";
  }
  function calloutDash(a, e) {
    var d = e.dashcam;
    if (!d) return '<div class="callout co-ghost" data-for="dashcam"><div class="co-head"><span class="balloon">2</span><span class="co-title">Dashcam</span>' + stateChip("off", "Not installed") + '</div><p class="co-empty">' + (a.gps ? "Can be added through the technician form (Dashcam → New installation). This asset has the GPS it needs." : "Needs a GPS on the asset first (it can be submitted together with the GPS installation).") + "</p></div>";
    return '<div class="callout" data-for="dashcam' + (d.ai ? " ai" : "") + '"><div class="co-head"><span class="balloon">2</span><span class="co-title">Dashcam' + (d.ai ? ' <span class="plus">+ AI camera</span>' : "") + "</span>" + (d.configured ? stateChip("ok", "Configured") : stateChip("warn", "Requires configuration")) + "</div>" +
      '<dl class="co-kv"><dt>IMEI</dt><dd class="mono">' + d.imei + '</dd><dt>Serial</dt><dd class="mono">' + d.serial + "</dd>" + (d.ai ? '<dt>AI cam. <span class="balloon b-xs">3</span></dt><dd class="mono">' + d.ai + "</dd>" : "") +
      '<dt>SIM ICCID</dt><dd class="mono">' + d.sim.iccid + '</dd><dt>MSISDN</dt><dd class="mono">' + d.sim.msisdn + "</dd>" +
      "<dt>Usage</dt><dd>" + usage(d.sim.usagePct, 10, "GB") + "</dd></dl>" +
      '<div class="co-foot"><span class="mono">' + d.installedOn + "</span> · " + esc(d.technician) + " · " + esc(d.sim.profile) + "</div></div>";
  }
  function calloutSmall(k, n, fitted, text) {
    return '<div class="callout co-small' + (fitted ? "" : " co-ghost") + '" data-for="' + k + '"><div class="co-head"><span class="balloon">' + n + '</span><span class="co-title">' + EQ_LABEL[k] + "</span>" + (fitted ? stateChip("ok", "Fitted") : stateChip("off", "Not fitted")) + '</div><p class="co-empty">' + text + "</p></div>";
  }
  function bom(a, e) {
    var rows = [
      ["gps", 1, e.gps ? (e.gps.previous ? "Previous unit" : !e.gps.configured ? "Requires configuration" : "Configured") : "Not installed", e.gps ? (e.gps.previous ? "off" : e.gps.configured ? "ok" : "warn") : "off"],
      ["dashcam", 2, e.dashcam ? (e.dashcam.configured ? "Configured" : "Requires configuration") : "Not installed", e.dashcam ? (e.dashcam.configured ? "ok" : "warn") : "off"],
      ["ai", 3, e.dashcam && e.dashcam.ai ? "With Dashcam" : "—", e.dashcam && e.dashcam.ai ? "ok" : "off"],
      ["weight", 4, e.weight ? "Fitted" : "Not fitted", e.weight ? "ok" : "off"],
      ["pwas", 5, e.pwas ? "Fitted" : "Not fitted", e.pwas ? "ok" : "off"],
    ];
    return '<div class="bom" role="group" aria-label="Equipment list"><div class="bom-h"><span>Item</span><span>Equipment</span><span>Status</span></div>' + rows.map(function (r) {
      return '<button type="button" class="bom-r" data-focus="' + r[0] + '"><span class="balloon b-sm">' + r[1] + "</span><span>" + EQ_LABEL[r[0]] + '</span><span class="bom-st">' + mark(r[3]) + esc(r[2]) + "</span></button>";
    }).join("") + "</div>";
  }

  function assetMatches(a, q) {
    if (!q) return "";
    q = q.toLowerCase().replace(/\s+/g, "");
    if (a.no.toLowerCase().indexOf(q) >= 0) return "no";
    if (a.gps && (a.gps.imei.indexOf(q) >= 0)) return "GPS IMEI";
    if (a.gps && a.gps.sim.iccid.indexOf(q) >= 0) return "GPS SIM ICCID";
    if (a.dashcam && a.dashcam.imei.indexOf(q) >= 0) return "Dashcam IMEI";
    if (a.dashcam && a.dashcam.sim.iccid.indexOf(q) >= 0) return "Dashcam SIM ICCID";
    for (var i = 0; i < a.history.length; i++) { if (a.history[i].imei.indexOf(q) >= 0) return "previous GPS IMEI"; if (a.history[i].iccid.indexOf(q) >= 0) return "previous SIM ICCID"; }
    return null;
  }
  function filtered() {
    return ASSETS.map(function (a) { return { a: a, m: assetMatches(a, state.q) }; }).filter(function (x) {
      return x.m !== null && (state.fdept === "all" || x.a.deptCode === state.fdept) && (state.fdc === "all" || (state.fdc === "yes") === !!x.a.dashcam);
    });
  }
  function renderList() {
    var list = filtered();
    $("#al-count").textContent = list.length + " of " + ASSETS.length;
    $("#al-rows").innerHTML = list.length ? list.map(function (x) {
      var a = x.a, f = flags(a), marks = "";
      if (f.offline) marks += mark("bad");
      if (f.publicSim || f.reqConfig) marks += mark("warn");
      if (f.noDriver) marks += mark("off");
      return '<li><button type="button" class="al-row' + (a.no === state.assetNo ? " sel" : "") + '" data-no="' + a.no + '" aria-current="' + (a.no === state.assetNo) + '">' +
        '<svg class="al-g" viewBox="0 0 32 16" aria-hidden="true">' + DR.mini(a.kind) + "</svg>" +
        '<span class="al-no mono">' + a.no + '</span><span class="al-dept">' + a.deptCode + "</span>" +
        '<span class="al-model">' + esc(a.maker + " " + a.model) + "</span>" +
        '<span class="al-eq"><span class="al-tag' + (a.gps ? "" : " no") + '">GPS</span><span class="al-tag' + (a.dashcam ? "" : " no") + '">DC</span>' + (marks ? '<span class="al-marks" aria-hidden="true">' + marks + "</span>" : "") + "</span>" +
        (x.m && x.m !== "no" ? '<span class="al-match">Matched ' + x.m + "</span>" : "") + "</button></li>";
    }).join("") : '<li class="al-empty">No asset matches. Search by asset number, IMEI or ICCID.</li>';
  }
  function syncFilters() {
    $("#al-q").value = state.q; $("#al-dept").value = state.fdept;
    $$(".seg-dc button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-dc") === state.fdc)); });
  }

  function timelineEvents(a) {
    var ev = [];
    a.history.forEach(function (h) {
      ev.push({ d: h.from, t: "GPS", l: "GPS fitted ··" + h.imei.slice(-4) });
      if (!a.gps || Math.abs(dnum(a.gps.installedOn) - dnum(h.to)) > 3) ev.push({ d: h.to, t: "rm", l: "GPS removed" });
    });
    if (a.gps) ev.push({ d: a.gps.installedOn, t: "GPS", l: (a.history.length ? "GPS replaced → ··" : "GPS fitted ··") + a.gps.imei.slice(-4) });
    if (a.dashcam) ev.push({ d: a.dashcam.installedOn, t: "DC", l: "Dashcam fitted" });
    return ev.sort(function (p, q) { return p.d < q.d ? -1 : 1; });
  }

  function renderTwin(animate) {
    var a = BYNO[state.assetNo], date = addDays(state.scrub), e = eqAt(a, date), st = eqStates(a, e);
    var area = $("#ax-area");
    area.setAttribute("data-asset", a.no);
    area.setAttribute("data-sig", eqSig(e));
    var c = custody(a);
    var keys = ["gps", "dashcam"].concat(st.ai ? ["ai"] : []).concat(["weight", "pwas"]);
    area.innerHTML =
      '<div class="slot slot-pwas">' + calloutSmall("pwas", 5, e.pwas, e.pwas ? "Proximity warning fitted on " + (a.kind === "heavy" || a.kind === "crane" ? "the machine" : "the asset") + ". Model not recorded in sample." : "No PWAS recorded for this asset.") + "</div>" +
      '<div class="slot slot-gps">' + calloutGps(a, e) + "</div>" +
      '<div class="slot slot-dc">' + calloutDash(a, e) + "</div>" +
      '<div class="vehicle-box">' + vehicleSVG(a, [{ cls: "cur", eqs: st }]) + "</div>" +
      '<div class="slot slot-weight">' + calloutSmall("weight", 4, e.weight, e.weight ? "Load cell at the axle. Needs the GPS on the asset." : (a.kind === "truck" || a.kind === "tanker" ? "Not fitted. Can be installed once the GPS is on the asset." : "Not fitted on this asset.")) + "</div>" +
      '<div class="slot slot-notes"><div class="notes"><span class="notes-h">Notes</span><ol><li>Equipment positions indicative, not to scale.</li><li>State shown at <b class="mono">' + date + "</b>" + (state.scrub ? " — scrub the history bar to change." : " (today).") + "</li><li>Driver " + (a.driver ? esc(a.driver.name) + " set by " + c.driverBy + " (sample)." : "not set.") + "</li></ol></div></div>" +
      '<div class="slot slot-bom">' + bom(a, e) + "</div>" +
      '<svg class="leaders" aria-hidden="true"></svg>' +
      '<div class="hotspots">' + hotspots(keys, { gps: "GPS unit", dashcam: "Dashcam", ai: "AI camera", weight: "Weight sensor", pwas: "PWAS" }) + "</div>";
    requestAnimationFrame(function () { layoutTwin(area, animate); applyFocus(area, state.focus); });
  }

  function applyFocus(area, k) {
    area.classList.toggle("has-focus", !!k);
    $$("[data-for]", area).forEach(function (n) { n.classList.toggle("is-focus", !!k && n.getAttribute("data-for").split(" ").indexOf(k) >= 0); });
    $$(".m[data-eqw]", area).forEach(function (n) { n.classList.toggle("is-focus", n.getAttribute("data-eqw") === k); });
    $$(".hotspot", area).forEach(function (n) { n.setAttribute("aria-pressed", String(n.getAttribute("data-for") === k)); });
    $$(".bom-r", area).forEach(function (n) { n.classList.toggle("is-focus", n.getAttribute("data-focus") === k); });
    if (k && !RM) {
      var ld = $('.ld[data-for="' + k + '"] .leader', area);
      if (ld) { ld.classList.remove("redraw"); ld.getBoundingClientRect(); ld.classList.add("redraw"); }
    }
  }

  function renderScrubber() {
    var a = BYNO[state.assetNo], ev = timelineEvents(a);
    var min = ev.length ? Math.min.apply(null, ev.map(function (x) { return dnum(x.d); })) - 60 : -365;
    min = Math.min(min, -180);
    var box = $("#ax-scrub");
    var railW = Math.max(260, ($("#ax-stage") ? $("#ax-stage").clientWidth : 760) - 48 - 12 - 390);
    var ends = [-1e9, -1e9];
    var ticks = ev.map(function (x) {
      var p = (dnum(x.d) - min) / (0 - min) * 100, px = p / 100 * railW, w = x.l.length * 5.6 + 78, row = -1;
      for (var r = 0; r < 2; r++) { if (ends[r] < px - 8) { row = r; break; } }
      var cls = (row === 1 ? " lo" : row === -1 ? " nolab" : "") + (px + w > railW ? " rt" : "");
      if (row >= 0) ends[row] = px + w;
      return '<span class="sc-ev sc-' + x.t + cls + '" style="left:' + p.toFixed(2) + '%" title="' + esc(x.l + " · " + x.d) + '"><i></i><em>' + esc(x.l) + '<b class="mono">' + x.d + "</b></em></span>";
    }).join("");
    var years = "";
    for (var y = 2023; y <= 2027; y++) { var dd = dnum(y + "-01-01"); if (dd > min && dd < 0) years += '<span class="sc-yr" style="left:' + ((dd - min) / -min * 100).toFixed(2) + '%">' + y + "</span>"; }
    box.innerHTML =
      '<div class="sc-head"><span class="sc-k">Installation history</span><span class="sc-date" id="sc-date">' + (state.scrub ? "State at <b class=\"mono\">" + addDays(state.scrub) + "</b>" : "State <b>today</b> · <span class=\"mono\">" + TODAY + "</span>") + '</span><button type="button" class="sc-now"' + (state.scrub ? "" : " disabled") + ">Today</button></div>" +
      '<div class="sc-track"><div class="sc-rail">' + years + ticks + '</div><input type="range" id="sc-range" min="' + min + '" max="0" step="1" value="' + state.scrub + '" aria-label="Show the asset at a date" aria-valuetext="' + addDays(state.scrub) + '"></div>';
  }

  function renderDataSheet() {
    var a = BYNO[state.assetNo], c = custody(a), f = flags(a);
    function docRow(label, date, note) {
      if (!date) return '<div class="doc"><span class="doc-k">' + label + '</span><span class="doc-d dim">—</span><span class="doc-s">' + chip("off", note || "Not required") + "</span></div>";
      var n = dnum(date), st = n < 0 ? chip("bad", "Expired") : n <= 30 ? chip("warn", "Expires in " + plural(n, "day")) : chip("ok", "Valid");
      var p = Math.max(0, Math.min(100, (n + 60) / 480 * 100));
      return '<div class="doc"><span class="doc-k">' + label + '</span><span class="doc-d mono">' + date + '</span><span class="doc-s">' + st + '</span><span class="doc-bar" aria-hidden="true"><i class="today" style="left:' + (60 / 480 * 100).toFixed(1) + '%"></i><i class="exp ' + (n < 0 ? "bad" : n <= 30 ? "warn" : "ok") + '" style="left:' + p.toFixed(1) + '%"></i></span></div>';
    }
    var ops = opsHistory(a);
    var dev = devicesHistory(a);
    var tags = [];
    if (f.offline) tags.push(chip(f.offline14 ? "bad" : "warn", "Offline " + a.offlineDays + " d"));
    if (f.publicSim) tags.push(chip("warn", "Public SIM"));
    if (f.reqConfig) tags.push(chip("warn", "Requires configuration"));
    if (f.noDriver) tags.push(chip("off", "No driver"));
    if (f.dup) tags.push(chip("warn", "Duplicate driver"));
    if (FMS_SET[a.no]) tags.push(chip("task", FMS_SET[a.no].ref + " open"));
    pendingFor(a.no).forEach(function (r) { tags.push(chip("task", r + " waiting")); });
    $("#ax-sheet").innerHTML =
      '<header class="ds-head"><span class="sh-kicker">Data sheet · ' + KIND_LABEL[a.kind] + '</span><h2 class="mono">' + a.no + '</h2><p>' + esc(a.maker + " " + a.model) + " · " + a.year + "</p>" + (tags.length ? '<div class="ds-tags">' + tags.join("") + "</div>" : '<div class="ds-tags">' + chip("ok", "No open issue") + "</div>") + "</header>" +
      '<section class="ds-sec"><h3><span class="sec-l">A</span>Fleet details <small>BQ FLEET</small></h3><div class="fd">' +
        '<div class="fd-c fd-w"><span class="fd-k">Model</span><span class="fd-v">' + esc(a.model) + "</span></div>" +
        '<div class="fd-c"><span class="fd-k">Maker</span><span class="fd-v">' + esc(a.maker) + "</span></div>" +
        '<div class="fd-c"><span class="fd-k">Model year</span><span class="fd-v mono">' + a.year + "</span></div>" +
        '<div class="fd-c"><span class="fd-k">Plate</span><span class="fd-v mono">' + esc(a.plate) + "</span></div>" +
        '<div class="fd-c"><span class="fd-k">Asset type</span><span class="fd-v">' + KIND_LABEL[a.kind] + "</span></div></div></section>" +
      '<section class="ds-sec"><h3><span class="sec-l">B</span>Documents · expiry</h3>' + docRow("Registration", a.registrationExpiry) + docRow("Operation card", a.operationCardExpiry, "Only 007- trucks") + "</section>" +
      '<section class="ds-sec"><h3><span class="sec-l">C</span>Department &amp; driver <small>set by / previous: sample</small></h3>' +
      '<div class="cust"><span class="cust-k">Department</span><span class="cust-v"><span class="code">' + a.deptCode + "</span>" + esc(a.dept) + '</span><span class="cust-m">Set by ' + c.deptBy + ' · <span class="mono">' + c.deptOn + "</span> · previous " + esc(c.prevDept) + "</span></div>" +
      '<div class="cust"><span class="cust-k">Driver</span><span class="cust-v">' + (a.driver ? esc(a.driver.name) + ' <span class="mono dim">#' + a.driver.badge + '</span> <span class="dim">· ' + esc(a.driver.position) + "</span>" : '<span class="dim">No driver set</span>') + '</span><span class="cust-m">' + (a.driver ? "Set by " + c.driverBy + ' · <span class="mono">' + c.driverOn + "</span> · " : "") + "previous " + (c.prevDriver ? esc(c.prevDriver.name) + ' <span class="mono">#' + c.prevDriver.badge + "</span>" : "—") + "</span></div></section>" +
      '<section class="ds-sec"><h3><span class="sec-l">D</span>Weight sensor &amp; PWAS</h3><div class="ws"><span>' + (a.weightSensor ? chip("ok", "Weight sensor fitted") : chip("off", "No weight sensor")) + "</span><span>" + (a.pwas ? chip("ok", "PWAS fitted") : chip("off", "No PWAS")) + "</span></div></section>" +
      '<section class="ds-sec"><h3><span class="sec-l">E</span>Operations history <small>' + plural(ops.length, "operation") + "</small></h3><ol class=\"ops\">" + ops.map(function (o) {
        return '<li class="op op-' + o.status + '"><span class="op-dot" aria-hidden="true"></span><span class="op-d mono">' + o.date + '</span><span class="op-t"><b>' + esc(o.cat) + " · " + esc(o.op) + "</b>" + (o.note ? ' <span class="dim">— ' + esc(o.note) + "</span>" : "") + '</span><span class="op-m">' + esc(o.tech) + (o.tx ? ' · <span class="mono">' + o.tx + "</span>" : "") + " · " + (o.status === "waiting" ? "Waiting for review" : o.status === "rejected" ? "Rejected by " + esc(o.by) : "Approved by " + esc(o.by)) + "</span></li>";
      }).join("") + "</ol></section>" +
      '<section class="ds-sec"><h3><span class="sec-l">F</span>Devices history <small>from – to</small></h3><table class="devh"><thead><tr><th>Device</th><th>Identifier</th><th>From</th><th>To</th></tr></thead><tbody>' + dev.map(function (d) {
        return "<tr" + (d.to === "present" ? ' class="cur"' : "") + "><td>" + d.t + '</td><td class="mono">' + d.id + '</td><td class="mono">' + d.from + '</td><td class="mono">' + (d.to === "present" ? "<b>present</b>" : d.to) + "</td></tr>";
      }).join("") + "</tbody></table></section>";
  }

  function opsHistory(a) {
    var ops = [];
    pendingFor(a.no).forEach(function (r) { var ap = APPROVAL[r]; ops.push({ date: ap.performedAt.slice(0, 10), cat: ap.category, op: ap.operation, tech: ap.technician, tx: ap.ref, status: "waiting" }); });
    S.feed.forEach(function (f) { if (f.assetNo === a.no) ops.push({ date: f.at.slice(0, 10), cat: f.category, op: f.operation, tech: f.technician, status: f.status, by: f.by }); });
    if (a.dashcam) ops.push({ date: a.dashcam.installedOn, cat: "Dashcam", op: "New installation", tech: a.dashcam.technician, status: "approved", by: approver(a, "dc"), note: a.dashcam.ai ? "with AI camera" : "" });
    if (a.gps) ops.push({ date: a.gps.installedOn, cat: "GPS", op: a.history.length ? "Device replacement" : "New installation", tech: a.gps.technician, tx: a.gps.tx, status: "approved", by: approver(a, "gps"), note: a.history.length ? a.history[0].reason : "" });
    a.history.forEach(function (h) { ops.push({ date: h.from, cat: "GPS", op: "New installation", tech: S.technicians[hash(a.no + h.imei) % S.technicians.length], status: "approved", by: approver(a, h.imei) }); });
    return ops.sort(function (p, q) { return p.date < q.date ? 1 : -1; });
  }
  function devicesHistory(a) {
    var d = [];
    if (a.gps) { d.push({ t: "GPS", id: a.gps.imei, from: a.gps.installedOn, to: "present" }); d.push({ t: "GPS SIM", id: a.gps.sim.iccid, from: a.gps.installedOn, to: "present" }); }
    if (a.dashcam) { d.push({ t: "Dashcam", id: a.dashcam.imei, from: a.dashcam.installedOn, to: "present" }); d.push({ t: "DC SIM", id: a.dashcam.sim.iccid, from: a.dashcam.installedOn, to: "present" }); }
    a.history.forEach(function (h) { d.push({ t: "GPS", id: h.imei, from: h.from, to: h.to }); d.push({ t: "GPS SIM", id: h.iccid, from: h.from, to: h.to }); });
    if (!d.length) d.push({ t: "—", id: "No device installed", from: "—", to: "—" });
    return d;
  }

  function renderAssets() {
    var root = $("#screen-assets");
    if (!root.dataset.built) {
      root.innerHTML =
        '<div class="ax">' +
        '<aside class="sheet ax-list" aria-label="Find assets">' +
        '<header class="sh-head"><span class="sh-kicker">Sheet 02 · Asset Explorer</span><h2>Assets <span class="al-count" id="al-count"></span></h2></header>' +
        '<label class="al-search">' + icon("search") + '<input id="al-q" type="search" placeholder="Asset no., IMEI or ICCID" autocomplete="off" aria-label="Search by asset number, IMEI or ICCID"></label>' +
        '<div class="al-filters"><label class="al-sel"><span>Department</span><select id="al-dept"><option value="all">All departments</option>' + S.departments.map(function (d) { return '<option value="' + d.code + '">' + esc(d.name) + "</option>"; }).join("") + "</select></label>" +
        '<div class="al-seg"><span>Dashcam</span><div class="seg seg-dc" role="group" aria-label="Dashcam"><button type="button" data-dc="all" aria-pressed="true">All</button><button type="button" data-dc="yes" aria-pressed="false">Yes</button><button type="button" data-dc="no" aria-pressed="false">No</button></div></div></div>' +
        '<ul class="al-rows" id="al-rows"></ul></aside>' +
        '<div class="stage ax-stage" id="ax-stage">' + zones(6, 5) +
        '<div class="stage-head"><div class="st-title"><span class="st-kicker">Asset twin</span><h1 id="ax-title"></h1></div>' +
        '<div class="legend" aria-label="Legend"><span><i class="lg lg-on"></i>Fitted</span><span><i class="lg lg-warn"></i>Attention</span><span><i class="lg lg-ghost"></i>Not fitted</span><span><i class="lg lg-act"></i>Selected</span></div></div>' +
        '<div class="twin-area" id="ax-area"></div>' +
        '<div class="stage-foot ax-foot"><div class="scrub" id="ax-scrub"></div><div class="tb-wrap" id="ax-tb"></div></div>' +
        "</div>" +
        '<aside class="sheet ax-sheet" id="ax-sheet" aria-label="Asset data sheet"></aside>' +
        "</div>";
      root.dataset.built = "1";
      wireAssets(root);
      syncFilters();
    }
    renderList(); selectAsset(state.assetNo, true);
  }
  function selectAsset(no, animate) {
    state.assetNo = no;
    var a = BYNO[no];
    $("#ax-title").innerHTML = '<span class="mono">' + a.no + "</span> <span>· " + esc(a.maker + " " + a.model) + "</span>";
    $("#ax-tb").innerHTML = titleBlock("02", "Asset twin — side elevation", "Asset", a.no);
    $$(".al-row").forEach(function (r) { var on = r.getAttribute("data-no") === no; r.classList.toggle("sel", on); r.setAttribute("aria-current", String(on)); });
    var area = $("#ax-area");
    area.classList.remove("enter"); if (animate && !RM) { area.getBoundingClientRect(); area.classList.add("enter"); }
    renderTwin(animate); renderScrubber(); renderDataSheet();
  }
  function wireAssets(root) {
    $("#al-q", root).addEventListener("input", function (e) { state.q = e.target.value.trim(); renderList(); });
    $("#al-dept", root).addEventListener("change", function (e) { state.fdept = e.target.value; renderList(); });
    root.addEventListener("click", function (e) {
      var t;
      if ((t = e.target.closest(".seg-dc button"))) { state.fdc = t.getAttribute("data-dc"); syncFilters(); renderList(); return; }
      if ((t = e.target.closest(".al-row"))) { state.scrub = 0; state.focus = null; selectAsset(t.getAttribute("data-no"), true); return; }
      if ((t = e.target.closest("#ax-area .hotspot, #ax-area .bom-r"))) { var k = t.getAttribute("data-for") || t.getAttribute("data-focus"); state.focus = state.focus === k ? null : k; applyFocus($("#ax-area"), state.focus); return; }
      if ((t = e.target.closest("#ax-area .callout"))) { var k2 = t.getAttribute("data-for").split(" ")[0]; state.focus = state.focus === k2 ? null : k2; applyFocus($("#ax-area"), state.focus); return; }
      if (e.target.closest(".sc-now")) { state.scrub = 0; scrubTo(0); renderScrubber(); }
    });
    root.addEventListener("mouseover", function (e) { var t = e.target.closest("#ax-area .hotspot"); if (t && !state.focus) applyFocus($("#ax-area"), t.getAttribute("data-for")); });
    root.addEventListener("mouseout", function (e) { var t = e.target.closest("#ax-area .hotspot"); if (t && !state.focus) applyFocus($("#ax-area"), null); });
    root.addEventListener("input", function (e) {
      if (e.target.id !== "sc-range") return;
      var v = Number(e.target.value); state.scrub = v; e.target.setAttribute("aria-valuetext", addDays(v));
      $("#sc-date").innerHTML = v ? 'State at <b class="mono">' + addDays(v) + "</b>" : 'State <b>today</b> · <span class="mono">' + TODAY + "</span>";
      $(".sc-now").disabled = !v;
      scrubTo(v);
    });
  }
  var scrubTimer = null;
  function scrubTo(v) {
    var a = BYNO[state.assetNo], area = $("#ax-area");
    var sig = eqSig(eqAt(a, addDays(v)));
    if (sig === area.getAttribute("data-sig")) { var n = $(".notes b", area); if (n) n.textContent = addDays(v); return; }
    clearTimeout(scrubTimer);
    area.classList.add("xfade");
    scrubTimer = later(function () { renderTwin(false); area.classList.remove("xfade"); }, 160);
  }

  // ================================================================== SHEET 03 — APPROVAL REVIEW
  function isApproved(ref) { return state.decided.some(function (d) { return d.ref === ref && d.decision === "approved"; }); }
  function isRejected(ref) { return state.decided.some(function (d) { return d.ref === ref && d.decision === "rejected"; }); }

  /* Before / after equipment for one approval (sample rules of the real system). */
  function change(ap) {
    var a = ap.asset, cat = ap.category, op = ap.operation;
    var gpsOn = a.gps ? (a.gps.configured ? "on" : "warn") : null;
    var before = { gps: gpsOn || "ghost", dashcam: a.dashcam ? "on" : "ghost", ai: a.dashcam && a.dashcam.ai ? "on" : null, weight: a.weightSensor ? "on" : "ghost", pwas: a.pwas ? "on" : "ghost" };
    var after = JSON.parse(JSON.stringify(before));
    var rows = [], target = null, dep = null, notes = [];
    if (cat === "GPS") {
      target = "gps";
      if (op === "New installation") {
        before.gps = "ghost"; before.dashcam = "ghost"; before.ai = null; before.weight = "ghost";
        after = JSON.parse(JSON.stringify(before)); after.gps = "new";
        rows = [["GPS IMEI", "—", ap.newDevice.imei], ["GPS SIM ICCID", "—", ap.newDevice.iccid], ["SIM profile", "—", "M2MLight"]];
        notes.push("GPS device is Reserved until this is approved, then Installed.");
      } else if (op === "SIM replacement") {
        after.gps = "new";
        rows = [["GPS IMEI", a.gps.imei, "unchanged"], ["GPS SIM ICCID", a.gps.sim.iccid, ap.newDevice.iccid], ["SIM profile", a.gps.sim.profile, "M2MLight"]];
        if (a.gps.sim.profile === "Public") notes.push("Old Public SIM goes to cancellation batch " + S.batches[0].no + " (Draft).");
      } else if (op === "Device replacement") {
        after.gps = "new";
        rows = [["GPS IMEI", a.gps.imei, ap.newDevice.imei], ["GPS SIM ICCID", a.gps.sim.iccid, ap.newDevice.iccid]];
      } else if (op === "Removal") {
        after.gps = "removed"; after.dashcam = a.dashcam ? "ghost" : after.dashcam;
        rows = [["GPS IMEI", a.gps.imei, "removed"], ["GPS SIM ICCID", a.gps.sim.iccid, "removed"]];
      } else {
        after.gps = "new";
        rows = [["GPS IMEI", a.gps.imei, "unchanged"], ["Operation", "—", op], ["Configured", a.gps.configured ? "Yes" : "Requires configuration", "Yes"]];
      }
    } else if (cat === "Dashcam") {
      target = "dashcam";
      var gpsRef = ap.followsGps, gpsWaiting = gpsRef && state.queue.indexOf(gpsRef) >= 0, gpsDone = gpsRef && isApproved(gpsRef);
      before.dashcam = "ghost"; before.ai = null;
      if (gpsRef && !gpsDone) before.gps = "ghost";
      after = JSON.parse(JSON.stringify(before));
      after.dashcam = "new";
      if (gpsRef && gpsWaiting) { after.gps = "pending"; dep = { ref: gpsRef, state: "waiting" }; }
      else if (gpsRef && isRejected(gpsRef)) { dep = { ref: gpsRef, state: "rejected" }; }
      else if (gpsRef && gpsDone) { before.gps = "on"; after.gps = "on"; dep = { ref: gpsRef, state: "approved" }; }
      rows = [["Dashcam IMEI", "—", ap.newDevice.imei], ["Dashcam SIM ICCID", "—", ap.newDevice.iccid]];
      notes.push("Submitted together with the GPS installation " + gpsRef + ".");
    } else if (cat === "Weight sensor") {
      target = "weight"; before.weight = "ghost"; after.weight = "new";
      rows = [["Weight sensor", "Not fitted", "Fitted"], ["Needs GPS", a.gps ? "GPS on asset" : "—", "OK"]];
    } else {
      target = "pwas"; before.pwas = "ghost"; after.pwas = "new";
      rows = [["PWAS", "Not fitted", "Fitted"]];
    }
    return { before: before, after: after, rows: rows, target: target, dep: dep, notes: notes };
  }

  function renderQueue() {
    var q = $("#wf-q");
    var rows = state.queue.map(function (ref) {
      var ap = APPROVAL[ref];
      var catIc = { GPS: "gps", Dashcam: "dashcam", "Weight sensor": "weight", PWAS: "pwas" }[ap.category];
      return '<li class="q-item" data-ref="' + ref + '"><button type="button" class="q-row' + (ref === state.wfSel ? " sel" : "") + '" data-ref="' + ref + '" aria-current="' + (ref === state.wfSel) + '">' +
        '<span class="q-ic">' + icon(catIc) + "</span>" +
        '<span class="q-ref mono">' + ref + '</span><span class="q-ago">' + ago(ap.submittedMinutesAgo) + "</span>" +
        '<span class="q-what"><b>' + esc(ap.category) + "</b> · " + esc(ap.operation) + "</span>" +
        '<span class="q-asset"><svg class="al-g" viewBox="0 0 32 16" aria-hidden="true">' + DR.mini(ap.asset.kind) + '</svg><span class="mono">' + ap.assetNo + '</span><span class="dim">· ' + esc(ap.technician) + "</span></span>" +
        ((ap.offline || ap.followsGps) ? '<span class="q-badges">' + (ap.offline ? '<span class="qb qb-off">' + icon("offline") + "Recorded offline</span>" : "") + (ap.followsGps ? '<span class="qb qb-dep">' + icon("link") + "Follows " + ap.followsGps.slice(-4) + "</span>" : "") + "</span>" : "") +
        "</button></li>";
    }).join("");
    q.innerHTML = rows || '<li class="q-empty">' + icon("check") + "<b>Queue clear</b><span>No operation is waiting for review.</span></li>";
    $("#wf-count").textContent = state.queue.length;
    var dl = $("#wf-decided");
    dl.innerHTML = state.decided.length ? '<h3 class="sh-sub"><span>Decided in this session</span><button type="button" class="wf-reset">' + icon("reset") + "Reset sample</button></h3><ul>" + state.decided.slice().reverse().map(function (d) {
      return '<li class="dec dec-' + d.decision + '">' + mark(d.decision === "approved" ? "ok" : "bad") + '<span class="mono">' + d.ref + "</span><span>" + (d.decision === "approved" ? "Approved · FMS update created" : "Rejected — " + esc(d.reason)) + "</span></li>";
    }).join("") + "</ul>" : "";
    updateCount();
  }

  function renderReview(animate) {
    var ref = state.wfSel, ap = APPROVAL[ref];
    var area = $("#wf-area"), sheet = $("#wf-sheet");
    if (!ap || state.queue.indexOf(ref) < 0) {
      $("#wf-title").innerHTML = "<span>Queue clear</span>";
      area.removeAttribute("data-asset");
      area.innerHTML = '<div class="wf-clear"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26"/><path d="m21 33 8 8 15-17"/></svg><b>All operations reviewed</b><span>Approved changes now wait in FMS Updates to be re-entered in the FMS.</span><button type="button" class="wf-reset btn-ghost">' + icon("reset") + "Reset sample queue</button></div>";
      sheet.innerHTML = '<header class="sh-head"><span class="sh-kicker">Review</span><h2>Nothing selected</h2></header><p class="rv-empty">The approvals queue is empty.</p>';
      $("#wf-tb").innerHTML = titleBlock("03", "Approval review — on the twin", "Operation", "—");
      return;
    }
    var a = ap.asset, ch = change(ap);
    $("#wf-title").innerHTML = '<span class="mono">' + ap.assetNo + "</span> <span>· " + esc(a.maker + " " + a.model) + "</span>";
    $("#wf-tb").innerHTML = titleBlock("03", "Approval review — on the twin", "Operation", ref);
    area.setAttribute("data-asset", a.no);
    area.className = "twin-area wf-area view-" + state.wfView;
    var tLabel = EQ_LABEL[ch.target];
    var beforeRows = ch.rows.map(function (r) { return "<dt>" + esc(r[0]) + '</dt><dd class="mono">' + esc(r[1]) + "</dd>"; }).join("");
    var afterRows = ch.rows.map(function (r) { var same = r[2] === "unchanged"; return "<dt>" + esc(r[0]) + '</dt><dd class="mono' + (same ? " dim" : " chg") + '">' + esc(same ? r[1] : r[2]) + "</dd>"; }).join("");
    var depHtml = "";
    if (ch.dep) {
      depHtml = '<div class="dep dep-' + ch.dep.state + '"><span class="dep-h">' + icon("lock") + "GPS first</span><p>" +
        (ch.dep.state === "waiting" ? "This Dashcam needs the GPS from <b class=\"mono\">" + ch.dep.ref + "</b>, which is still waiting for review. Approve the GPS first." : ch.dep.state === "approved" ? "GPS <b class=\"mono\">" + ch.dep.ref + "</b> approved — the Dashcam can now be approved." : "GPS <b class=\"mono\">" + ch.dep.ref + "</b> was rejected. A Dashcam needs a GPS on the asset first.") +
        "</p>" + (ch.dep.state === "waiting" ? '<button type="button" class="dep-go" data-ref="' + ch.dep.ref + '">Open ' + ch.dep.ref + icon("arrow") + "</button>" : "") + "</div>";
    }
    var srcHtml = '<div class="src">' + (ap.offline ? '<span class="qb qb-off">' + icon("offline") + 'Recorded offline · sent later</span>' : '<span class="qb">Submitted online</span>') + "</div>";
    var bomRows = ["gps", "dashcam", "ai", "weight", "pwas"].map(function (k, i) {
      var b = ch.before[k], f = ch.after[k];
      function lab(s) { return !s ? "—" : s === "ghost" ? "Not fitted" : s === "new" ? (k === ch.target && ch.before[k] !== "ghost" ? "Changed" : "New") : s === "pending" ? "Waiting (GPS first)" : s === "removed" ? "Removed" : s === "warn" ? "Requires config." : "Fitted"; }
      var changed = k === ch.target || (b !== f);
      return '<div class="bom-r' + (changed ? " chg" : "") + '"><span class="balloon b-sm">' + (i + 1) + "</span><span>" + EQ_LABEL[k] + '</span><span class="bom-x"><span class="dim">' + lab(b) + "</span>" + icon("arrow") + "<b>" + lab(f) + "</b></span></div>";
    }).join("");
    area.innerHTML =
      '<div class="slot slot-sum"><div class="sum"><span class="sum-k">Operation</span><span class="sum-ref mono">' + ref + '</span><span class="sum-what">' + esc(ap.category) + " · " + esc(ap.operation) + "</span>" + srcHtml + "</div></div>" +
      '<div class="slot slot-before"><div class="callout co-before" data-for="' + ch.target + '"><div class="co-head"><span class="ba-tag ba-b">Before</span><span class="co-title">' + tLabel + "</span></div>" + (beforeRows ? '<dl class="co-kv">' + beforeRows + "</dl>" : "") + '<div class="co-foot">Current record on ' + esc(ap.assetNo) + "</div></div></div>" +
      '<div class="slot slot-after"><div class="callout co-after" data-for="' + ch.target + '"><div class="co-head"><span class="ba-tag ba-a">After</span><span class="co-title">' + tLabel + "</span></div>" + (afterRows ? '<dl class="co-kv">' + afterRows + "</dl>" : "") + '<div class="co-foot">' + esc(ap.technician) + ' · performed <span class="mono">' + ap.performedAt.replace("T", " ") + "</span></div></div></div>" +
      '<div class="vehicle-box">' + vehicleSVG(a, [{ cls: "layer-before", eqs: ch.before }, { cls: "layer-after", eqs: markChanged(ch) }]) + "</div>" +
      '<div class="slot slot-dep">' + (depHtml || '<div class="notes"><span class="notes-h">Notes</span><ol>' + (ch.notes.length ? ch.notes.map(function (n) { return "<li>" + esc(n) + "</li>"; }).join("") : "<li>Approving creates an FMS update for this change.</li>") + "<li>Ghost outline = before, solid = after.</li></ol></div>") + "</div>" +
      '<div class="slot slot-bom"><div class="bom bom-ba"><div class="bom-h"><span>Item</span><span>Equipment</span><span>Before → after</span></div>' + bomRows + "</div></div>" +
      '<svg class="leaders" aria-hidden="true"></svg>' +
      '<div class="hotspots"><button type="button" class="hotspot hs-target" data-for="' + ch.target + '" aria-label="' + tLabel + ' — changed"><span class="hs-n">!</span></button>' + (ch.dep && ch.dep.state === "waiting" ? '<button type="button" class="hotspot hs-dep" data-for="gps" aria-label="GPS — waiting"><span class="hs-n">G</span></button>' : "") + "</div>";
    if (animate && !RM) {
      area.classList.add("morph-start");
      requestAnimationFrame(function () { layoutTwin(area, true); later(function () { area.classList.remove("morph-start"); }, 260); });
    } else requestAnimationFrame(function () { layoutTwin(area, false); });
    renderReviewSheet(ap, ch);
  }
  function markChanged(ch) {
    var o = JSON.parse(JSON.stringify(ch.after));
    Object.keys(o).forEach(function (k) { if (o[k] && (k === ch.target || o[k] !== ch.before[k]) && o[k] !== "pending" && o[k] !== "removed") o[k] = o[k] + " chg"; });
    if (o[ch.target] === "removed") o[ch.target] = "ghost removed";
    if (o.gps === "pending") o.gps = "pending";
    return o;
  }

  function renderReviewSheet(ap, ch) {
    var photos = "";
    for (var i = 0; i < ap.photos; i++) photos += '<figure class="ph"><span class="ph-box">' + icon("camera") + '</span><figcaption>Photo ' + (i + 1) + "</figcaption></figure>";
    $("#wf-sheet").innerHTML =
      '<header class="sh-head"><span class="sh-kicker">Review · waiting for review</span><h2 class="mono">' + ap.ref + "</h2><p>" + esc(ap.category) + " · " + esc(ap.operation) + "</p></header>" +
      '<dl class="kv2 rv-kv"><dt>Asset</dt><dd><button type="button" class="lnk mono" data-open="' + ap.assetNo + '">' + ap.assetNo + "</button> " + '<span class="dim">' + esc(ap.asset.dept) + "</span></dd>" +
      "<dt>Technician</dt><dd>" + esc(ap.technician) + ' <span class="dim">· phone form</span></dd>' +
      '<dt>Performed</dt><dd class="mono">' + ap.performedAt.replace("T", " ") + "</dd>" +
      "<dt>Submitted</dt><dd>" + ago(ap.submittedMinutesAgo) + "</dd>" +
      "<dt>Source</dt><dd>" + (ap.offline ? '<span class="qb qb-off">' + icon("offline") + "Recorded offline, sent later</span>" : "Online") + "</dd></dl>" +
      '<h3 class="sh-sub"><span>Photos</span><small>' + plural(ap.photos, "photo") + " · placeholders</small></h3><div class=\"photos\">" + photos + "</div>" +
      '<h3 class="sh-sub"><span>Decision</span><small>reject needs a reason</small></h3>' +
      '<div class="decide"><label for="rv-reason">Reason <span class="dim">(required to reject, at least 3 characters)</span></label><textarea id="rv-reason" rows="2" placeholder="e.g. IMEI photo unreadable"></textarea>' +
      '<div class="rv-msg" id="rv-msg" role="alert"></div>' +
      '<div class="rv-btns"><button type="button" class="btn btn-approve" id="rv-approve">' + icon("check") + 'Approve</button><button type="button" class="btn btn-reject" id="rv-reject">' + icon("x") + "Reject</button></div>" +
      '<p class="rv-note">Approving a GPS or Dashcam change creates an FMS update to re-enter it in the FMS.</p></div>';
  }

  function decide(decision) {
    var ref = state.wfSel, ap = APPROVAL[ref], msg = $("#rv-msg");
    msg.className = "rv-msg"; msg.innerHTML = "";
    if (decision === "approved" && ap.followsGps && !isApproved(ap.followsGps)) {
      msg.className = "rv-msg err";
      msg.innerHTML = icon("lock") + "<span>" + (state.queue.indexOf(ap.followsGps) >= 0 ? "Approve the GPS installation " + ap.followsGps + " first." : "A Dashcam needs a GPS on the asset first.") + "</span>";
      var dep = $(".dep"); if (dep && !RM) { dep.classList.remove("shake"); dep.getBoundingClientRect(); dep.classList.add("shake"); }
      var hs = $(".hs-dep"); if (hs) { hs.classList.remove("ping"); hs.getBoundingClientRect(); hs.classList.add("ping"); }
      return;
    }
    var reason = $("#rv-reason").value.trim();
    if (decision === "rejected" && reason.length < 3) {
      msg.className = "rv-msg err"; msg.innerHTML = icon("x") + "<span>Write a reason of at least 3 characters to reject.</span>";
      $("#rv-reason").focus(); return;
    }
    state.decided.push({ ref: ref, decision: decision, reason: reason });
    var idx = state.queue.indexOf(ref);
    var li = $('.q-item[data-ref="' + ref + '"]');
    var next = state.queue[idx + 1] || state.queue[idx - 1] || null;
    function finish() {
      state.queue.splice(state.queue.indexOf(ref), 1);
      state.wfSel = next;
      renderQueue(); renderReview(true);
      toast(decision === "approved" ? ref + " approved" + (ap.category === "GPS" || ap.category === "Dashcam" ? " · FMS update created" : "") + " (sample)" : ref + " rejected — the technician sees the reason (sample)");
    }
    if (li && !RM) { li.style.height = li.offsetHeight + "px"; li.getBoundingClientRect(); li.classList.add("leaving", decision); later(finish, 380); }
    else finish();
  }

  function renderWorkflow() {
    var root = $("#screen-workflow");
    if (!root.dataset.built) {
      root.innerHTML =
        '<div class="wf">' +
        '<aside class="sheet wf-queue" aria-label="Approvals queue">' +
        '<header class="sh-head"><span class="sh-kicker">Sheet 03 · Approvals</span><h2>Waiting for review <span class="al-count" id="wf-count"></span></h2><p class="sh-p">Technician submissions from the phone form. Newest first.</p></header>' +
        '<ul class="q" id="wf-q"></ul><div class="wf-decided" id="wf-decided"></div></aside>' +
        '<div class="stage wf-stage">' + zones(6, 5) +
        '<div class="stage-head"><div class="st-title"><span class="st-kicker">Approval review on the twin</span><h1 id="wf-title"></h1></div>' +
        '<div class="seg seg-dark seg-view" role="group" aria-label="Show before or after"><button type="button" data-view="before" aria-pressed="false">Before</button><button type="button" data-view="after" aria-pressed="true">After</button></div></div>' +
        '<div class="twin-area wf-area" id="wf-area"></div>' +
        '<div class="stage-foot wf-foot"><div class="key key-ba"><span class="key-t">Key</span><span><i class="lg lg-ghost"></i>Before (ghost outline)</span><span><i class="lg lg-act"></i>After — changed</span><span><i class="lg lg-pend"></i>Waiting (dependency)</span></div><div class="tb-wrap" id="wf-tb"></div></div>' +
        "</div>" +
        '<aside class="sheet wf-sheet" id="wf-sheet" aria-label="Review details"></aside>' +
        "</div>";
      root.dataset.built = "1";
      wireWorkflow(root);
    }
    if (state.queue.indexOf(state.wfSel) < 0) state.wfSel = state.queue[0] || null;
    renderQueue(); renderReview(true);
  }
  function wireWorkflow(root) {
    root.addEventListener("click", function (e) {
      var t;
      if ((t = e.target.closest(".q-row"))) { state.wfSel = t.getAttribute("data-ref"); $$(".q-row", root).forEach(function (r) { var on = r === t; r.classList.toggle("sel", on); r.setAttribute("aria-current", String(on)); }); renderReview(true); return; }
      if ((t = e.target.closest(".dep-go"))) { state.wfSel = t.getAttribute("data-ref"); renderQueue(); renderReview(true); return; }
      if ((t = e.target.closest(".seg-view button"))) {
        state.wfView = t.getAttribute("data-view");
        $$(".seg-view button", root).forEach(function (b) { b.setAttribute("aria-pressed", String(b === t)); });
        var area = $("#wf-area"); area.classList.remove("view-before", "view-after"); area.classList.add("view-" + state.wfView); return;
      }
      if (e.target.closest("#rv-approve")) { decide("approved"); return; }
      if (e.target.closest("#rv-reject")) { decide("rejected"); return; }
      if (e.target.closest(".wf-reset")) { state.queue = S.approvals.map(function (a) { return a.ref; }); state.decided = []; state.wfSel = state.queue[0]; renderQueue(); renderReview(true); return; }
      if ((t = e.target.closest("[data-open]"))) { openAsset(t.getAttribute("data-open")); return; }
      if ((t = e.target.closest("#wf-area .hotspot"))) { var ar = $("#wf-area"); var k = t.getAttribute("data-for"); state.wfFocus = state.wfFocus === k ? null : k; applyFocus(ar, state.wfFocus); }
    });
  }

  // ------------------------------------------------------------------ router
  var SCREENS = ["dashboard", "assets", "workflow"];
  function route() {
    var h = (location.hash || "").replace("#", "") || "dashboard";
    if (SCREENS.indexOf(h) < 0) h = "dashboard";
    state.screen = h;
    SCREENS.forEach(function (s) { $("#screen-" + s).hidden = s !== h; });
    $$(".sheet-index a").forEach(function (a) { if (a.getAttribute("data-sheet") === h) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    document.body.setAttribute("data-screen", h);
    if (h === "dashboard") renderDashboard();
    else if (h === "assets") renderAssets();
    else renderWorkflow();
  }
  var rz;
  window.addEventListener("resize", function () {
    clearTimeout(rz);
    rz = setTimeout(function () { layoutTwin($("#ax-area"), false); layoutTwin($("#wf-area"), false); }, 80);
  });
  window.addEventListener("hashchange", route);
  buildTopbar(); updateCount(); route();
})();
