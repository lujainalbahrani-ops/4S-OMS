/* 4S-OMS · Concept D — "Connected Asset Universe"
   Vanilla JS, no network. Data: window.BQ_SAMPLE (fictional, deterministic).
   Screens by hash: #dashboard (Constellation) · #assets (Explorer) · #workflow (Trace & resolve). */
(function () {
  "use strict";

  var S = window.BQ_SAMPLE;
  var RM = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var TODAY = Date.UTC(2026, 11, 3);
  var USER = S.user.name;

  /* ------------------------------------------------------------------ helpers */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function hash(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function isoAdd(days) { return new Date(TODAY + days * 86400000).toISOString().slice(0, 10); }
  function daysFromToday(iso) { return Math.round((Date.parse(iso + "T00:00:00Z") - TODAY) / 86400000); }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fd(iso) { if (!iso) return "—"; var d = new Date(iso.slice(0, 10) + "T00:00:00Z"); return d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + d.getUTCFullYear(); }
  function fdShort(iso) { if (!iso) return "—"; var d = new Date(iso.slice(0, 10) + "T00:00:00Z"); return d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + String(d.getUTCFullYear()).slice(2); }
  function initials(n) { return n.split(/\s+/).map(function (p) { return p[0]; }).join("").slice(0, 2).toUpperCase(); }
  function ease(t) { return 1 - Math.pow(1 - t, 3); }
  function easeIO(t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function grp(id) { return id.replace(/(\d{5})(?=\d)/g, "$1 "); } // readable long identifiers (display only)

  function tween(ms, step, done) {
    if (RM || ms <= 0) { step(1); if (done) done(); return { stop: function () {} }; }
    var t0 = performance.now(), live = true;
    function f(now) {
      if (!live) return;
      var t = Math.min(1, (now - t0) / ms);
      step(t);
      if (t < 1) requestAnimationFrame(f); else if (done) done();
    }
    requestAnimationFrame(f);
    return { stop: function () { live = false; } };
  }

  var toastTimer;
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ------------------------------------------------------------------ status glyphs (shape + colour) */
  var GLYPH = {
    ok: '<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.2" fill="currentColor"/></svg>',
    warn: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.4 11 10.4H1Z" fill="currentColor"/></svg>',
    bad: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 .9 11.1 6 6 11.1.9 6Z" fill="currentColor"/></svg>',
    neutral: '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="1.5" y="4.8" width="9" height="2.4" rx="1.2" fill="currentColor"/></svg>',
    violet: '<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  };
  function st(kind, text) { return '<span class="st st--' + kind + '">' + GLYPH[kind] + esc(text) + "</span>"; }

  // the four graph glyphs, as small inline SVG (used in legend-like spots, list rows, dock)
  var SG = {
    offline: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" class="g-core"/><path d="M12 4.5 A7.5 7.5 0 1 1 5.5 8.25" class="g-ring"/></svg>',
    publicSim: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" class="g-core"/><path d="M17.5 3.5 21 8.5 15 9Z" class="g-notch"/></svg>',
    reqConfig: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" class="g-core"/><rect x="7.5" y="18" width="9" height="2.6" rx="1" class="g-dash"/></svg>',
    noDriver: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" class="g-core"/><circle cx="5" cy="17" r="2.2" class="g-open"/></svg>',
    dup: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="4" cy="16" r="2.5" class="g-core"/><circle cx="20" cy="16" r="2.5" class="g-core"/><path d="M4 16 Q12 4 20 16" class="g-arc"/></svg>',
    approvals: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/></svg>',
    fms: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10a7 7 0 0 1 12.5-3.5L19 8"/><path d="M19 4v4h-4"/><path d="M19 14a7 7 0 0 1-12.5 3.5L5 16"/><path d="M5 20v-4h4"/></svg>',
    sim: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M7 3h7l4 4v14H7z"/><path d="M10 17v-2M13 17v-5M16 17v-8" stroke-linecap="round"/></svg>',
  };

  var ICON = {
    gps: "M12 21s-6.5-5.6-6.5-10.4a6.5 6.5 0 1 1 13 0C18.5 15.4 12 21 12 21Z M12 8.4a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4Z",
    dashcam: "M3.5 8h11.5v8.5H3.5z M15 11l5.5-3v9l-5.5-3 M7 12.3h.01",
    sim: "M7 3h7l4 4v14H7z M10 11h5v6h-5z M12.5 11v6",
    ai: "M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z M12 9.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8Z",
    weight: "M5 20h14l-2.2-10.5H7.2z M9.2 9.5a2.8 2.8 0 0 1 5.6 0 M12 13v3",
    pwas: "M4 16.5a8 8 0 1 1 16 0 M12 16.5l3.8-4.6 M7 16.5h.01 M17 16.5h.01",
    driver: "M12 11.6a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6Z M4.5 20.5c.9-3.8 3.8-5.8 7.5-5.8s6.6 2 7.5 5.8",
    dept: "M4 20.5V8.5l8-5 8 5v12 M9.2 20.5v-6h5.6v6 M3 20.5h18",
    tech: "M14.8 4.2a4.6 4.6 0 0 0-4.4 6.2L4 16.8 7.2 20l6.4-6.4a4.6 4.6 0 0 0 6.2-4.4l-2.9 1-2.4-2.4Z",
    history: "M12 3.5a8.5 8.5 0 1 0 8.5 8.5 M12 7.5V12l3 2 M20.5 3.5v5h-5",
    asset: "M2.5 7h11v9h-11z M13.5 10h4.2l3.3 3.2V16h-7.5 M6.5 18.5a1.8 1.8 0 1 0 0-.01 M17 18.5a1.8 1.8 0 1 0 0-.01",
  };
  function iconPath(k) { return ICON[k] || ICON.asset; }

  /* ------------------------------------------------------------------ data model (mutable copy for sample state) */
  var ASSETS = S.assets.map(function (a, i) {
    var c = Object.assign({}, a);
    c.idx = i;
    c.driver = a.driver ? Object.assign({}, a.driver) : null;
    return c;
  });
  var BY_NO = {}; ASSETS.forEach(function (a) { BY_NO[a.no] = a; });
  var DEPTS = S.departments;
  var DEPT_BY_NAME = {}; DEPTS.forEach(function (d) { DEPT_BY_NAME[d.name] = d; });

  var BADGES = {};
  function indexBadges() {
    BADGES = {};
    ASSETS.forEach(function (a) { if (a.driver) (BADGES[a.driver.badge] = BADGES[a.driver.badge] || []).push(a); });
  }
  indexBadges();
  function dupGroups() { return Object.keys(BADGES).filter(function (b) { return BADGES[b].length > 1; }).map(function (b) { return BADGES[b]; }); }

  function eqCount(a) { return (a.gps ? 1 : 0) + (a.dashcam ? 1 : 0) + (a.dashcam && a.dashcam.ai ? 1 : 0) + (a.weightSensor ? 1 : 0) + (a.pwas ? 1 : 0); }
  function flags(a) {
    return {
      offline: a.offlineDays > 0,
      offline14: a.offlineDays > 14,
      publicSim: !!(a.gps && a.gps.sim.profile === "Public"),
      reqConfig: !!((a.gps && !a.gps.configured) || (a.dashcam && !a.dashcam.configured)),
      noDriver: !!(a.gps && !a.driver),
      dup: !!(a.driver && BADGES[a.driver.badge] && BADGES[a.driver.badge].length > 1),
    };
  }

  // sample-only metadata the brief asks to show (who set the driver / department, previous driver)
  function meta(a) {
    var h = hash(a.no);
    var prevSrc = S.assets[(a.idx * 7 + 3) % S.assets.length].driver;
    var setOn = isoAdd(-(12 + h % 260));
    return {
      driverSetBy: S.operators[h % 3],
      driverSetOn: setOn,
      deptSetBy: S.operators[(h >> 3) % 3],
      deptSetOn: isoAdd(-(200 + (h >> 5) % 300)),
      prevDriver: (h % 5 !== 0 && prevSrc && (!a.driver || prevSrc.badge !== a.driver.badge)) ? { name: prevSrc.name, badge: prevSrc.badge, until: setOn } : null,
      gpsApprovedBy: S.operators[(h >> 7) % 3],
    };
  }

  function operations(a) {
    var list = [], m = meta(a);
    a.history.forEach(function (h) {
      list.push({ at: h.from, cat: h.type, op: "New installation", tech: S.technicians[hash(h.imei) % 6], status: "approved", note: "IMEI " + h.imei.slice(-6) });
    });
    if (a.gps) list.push({ at: a.gps.installedOn, cat: "GPS", op: a.history.length ? "Device replacement" : "New installation", tech: a.gps.technician, status: "approved", ref: a.gps.tx, by: m.gpsApprovedBy, note: a.history.length ? a.history[0].reason : "" });
    if (a.dashcam) list.push({ at: a.dashcam.installedOn, cat: "Dashcam", op: "New installation", tech: a.dashcam.technician, status: "approved", by: m.gpsApprovedBy, note: a.dashcam.ai ? "with AI camera" : "" });
    S.feed.filter(function (f) { return f.assetNo === a.no; }).forEach(function (f) {
      list.push({ at: f.at.slice(0, 10), cat: f.category, op: f.operation, tech: f.technician, status: f.status, by: f.by });
    });
    S.approvals.filter(function (p) { return p.assetNo === a.no; }).forEach(function (p) {
      list.push({ at: p.performedAt.slice(0, 10), cat: p.category, op: p.operation, tech: p.technician, status: "waiting", ref: p.ref, offline: p.offline, follows: p.followsGps });
    });
    list.sort(function (x, y) { return x.at < y.at ? 1 : x.at > y.at ? -1 : 0; });
    return list;
  }
  function lastTech(a) { var o = operations(a); for (var i = 0; i < o.length; i++) if (o[i].tech) return o[i]; return null; }

  function devicesHistory(a) {
    var rows = [];
    if (a.gps) rows.push({ type: "GPS", id: a.gps.imei, from: a.gps.installedOn, to: null });
    if (a.dashcam) rows.push({ type: "Dashcam", id: a.dashcam.serial, from: a.dashcam.installedOn, to: null });
    if (a.dashcam && a.dashcam.ai) rows.push({ type: "AI camera", id: a.dashcam.ai, from: a.dashcam.installedOn, to: null });
    a.history.forEach(function (h) {
      rows.push({ type: h.type, id: h.imei, from: h.from, to: h.to, reason: h.reason, old: true });
    });
    return rows;
  }

  // Dashboard sets (live: they react to the Trace resolution)
  function topUsage(n) {
    var sims = [];
    ASSETS.forEach(function (a) { if (a.gps) sims.push({ a: a, u: a.gps.sim.usagePct }); if (a.dashcam) sims.push({ a: a, u: a.dashcam.sim.usagePct }); });
    sims.sort(function (x, y) { return y.u - x.u || x.a.idx - y.a.idx; });
    return sims.slice(0, n).map(function (s) { return s.a; });
  }
  function signalDefs() {
    var appr = {}; S.approvals.forEach(function (p) { appr[p.assetNo] = true; });
    var fms = {}; S.fms.forEach(function (f) { fms[f.assetNo] = true; });
    var dups = []; dupGroups().forEach(function (g) { dups = dups.concat(g); });
    var off = ASSETS.filter(function (a) { return a.offlineDays > 0; });
    var sim100 = topUsage(S.summary.simOver100), sim80 = topUsage(S.summary.simOver100 + S.summary.simOver80);
    return [
      { key: "approvals", glyph: "approvals", label: "Approvals waiting", count: S.approvals.length, next: "Review photos · GPS before its Dashcam", set: ASSETS.filter(function (a) { return appr[a.no]; }), tag: function (a) { var p = S.approvals.filter(function (x) { return x.assetNo === a.no; }); return p.map(function (x) { return x.category; }).join(" + "); } },
      { key: "fms", glyph: "fms", label: "FMS updates open", count: S.fms.length, next: "Re-enter in FMS, then confirm", set: ASSETS.filter(function (a) { return fms[a.no]; }), tag: function (a) { return S.fms.filter(function (x) { return x.assetNo === a.no; })[0].ref; } },
      { key: "offline14", glyph: "offline", label: "Offline GPS > 14 days", count: S.summary.offlineOver14, sub: "of " + off.length + " offline", next: "Close as Back online or GPS removed", set: ASSETS.filter(function (a) { return a.offlineDays > 14; }), tag: function (a) { return a.offlineDays + " d"; } },
      { key: "publicSim", glyph: "publicSim", label: "Public SIMs still installed", count: S.summary.publicSimsInstalled, next: "Replace, then add to cancellation batch", set: ASSETS.filter(function (a) { return flags(a).publicSim; }) },
      { key: "sim100", glyph: "sim", label: "SIM usage ≥ 100 %", count: S.summary.simOver100, sub: "≥ 80 %: " + S.summary.simOver80, next: "Week 1 · check SIM Consumption", set: sim80, strong: sim100, tag: function (a) { return Math.max(a.gps ? a.gps.sim.usagePct : 0, a.dashcam ? a.dashcam.sim.usagePct : 0) + " %"; } },
      { key: "noDriver", glyph: "noDriver", label: "GPS assets with no driver", count: ASSETS.filter(function (a) { return flags(a).noDriver; }).length, next: "Set a driver; an FMS update follows", set: ASSETS.filter(function (a) { return flags(a).noDriver; }) },
      { key: "dup", glyph: "dup", label: "Duplicate drivers", count: dupGroups().length, sub: dups.length + " assets", next: "Move the driver or keep both", set: dups, tag: function (a) { return a.driver ? a.driver.name : ""; } },
      { key: "reqConfig", glyph: "reqConfig", label: "Requires configuration", count: S.summary.requiresConfiguration, sub: "devices", next: "Configure, then confirm in FMS", set: ASSETS.filter(function (a) { return flags(a).reqConfig; }) },
    ];
  }

  /* ------------------------------------------------------------------ universal search index */
  var INDEX = [];
  ASSETS.forEach(function (a) {
    INDEX.push({ kind: "asset", id: a.no, a: a, node: "asset", sub: a.maker + " " + a.model + " · " + a.dept });
    if (a.gps) {
      INDEX.push({ kind: "imei", id: a.gps.imei, a: a, node: "gps", sub: "GPS on " + a.no });
      INDEX.push({ kind: "iccid", id: a.gps.sim.iccid, a: a, node: "gpsSim", sub: "GPS SIM · " + a.gps.sim.profile + " · " + a.no });
    }
    if (a.dashcam) {
      INDEX.push({ kind: "imei", id: a.dashcam.imei, a: a, node: "dashcam", sub: "Dashcam on " + a.no });
      INDEX.push({ kind: "iccid", id: a.dashcam.sim.iccid, a: a, node: "dcSim", sub: "Dashcam SIM · " + a.no });
    }
  });
  Object.keys(BADGES).forEach(function (b) {
    var l = BADGES[b];
    INDEX.push({ kind: "badge", id: b, a: l[0], node: "driver", sub: l[0].driver.name + " · " + l.map(function (x) { return x.no; }).join(", ") });
  });
  var KIND_LABEL = { asset: "Asset", imei: "IMEI", iccid: "ICCID", badge: "Badge" };
  var KIND_ICON = { asset: "asset", imei: "gps", iccid: "sim", badge: "driver" };

  function detectKind(q) {
    q = q.replace(/\s+/g, "");
    if (!q) return "";
    if (/^\d{3}-/.test(q)) return "Asset number";
    if (/^89\d{2,}$/.test(q)) return "ICCID";
    if (/^35\d{2,}$/.test(q)) return "IMEI";
    if (/^\d{4,5}$/.test(q)) return "Driver badge";
    if (/^\d+$/.test(q)) return "Number";
    return "Text";
  }
  function search(q, limit) {
    q = q.replace(/\s+/g, "").toLowerCase();
    if (!q) return [];
    var res = [];
    for (var i = 0; i < INDEX.length; i++) {
      var e = INDEX[i], id = e.id.toLowerCase(), pos = id.indexOf(q);
      var hit = pos >= 0 || (e.kind === "badge" && e.sub.toLowerCase().indexOf(q) >= 0) || (e.kind === "asset" && e.sub.toLowerCase().indexOf(q) >= 0 && q.length > 2);
      if (hit) res.push({ e: e, score: (pos === 0 ? 0 : pos > 0 ? 1 : 2) });
    }
    res.sort(function (x, y) { return x.score - y.score || x.e.id.localeCompare(y.e.id); });
    return res.slice(0, limit || 9).map(function (r) { return r.e; });
  }
  function hl(id, q) {
    q = q.replace(/\s+/g, "");
    var i = id.toLowerCase().indexOf(q.toLowerCase());
    if (!q || i < 0) return esc(id);
    return esc(id.slice(0, i)) + "<mark>" + esc(id.slice(i, i + q.length)) + "</mark>" + esc(id.slice(i + q.length));
  }

  /* ================================================================== TOP BAR */
  $("#userName").textContent = USER;
  $("#userRole").textContent = S.user.role;

  var usInput = $("#usearchInput"), usList = $("#usearchList"), usKind = $("#usearchKind");
  var usItems = [], usSel = -1;
  var SUGGEST = [
    ASSETS[106] && { e: INDEX.filter(function (x) { return x.kind === "asset" && x.a.idx === 106; })[0] },
  ];
  function usRender() {
    var q = usInput.value.trim();
    usKind.textContent = detectKind(q);
    var html = "";
    if (!q) {
      var a = ASSETS[106], b = ASSETS[68], c = ASSETS[78];
      usItems = [
        { kind: "asset", id: a.no, a: a, node: "asset", sub: a.maker + " " + a.model + " · " + a.dept },
        { kind: "imei", id: a.dashcam.imei, a: a, node: "dashcam", sub: "Dashcam on " + a.no },
        { kind: "iccid", id: b.gps.sim.iccid, a: b, node: "gpsSim", sub: "GPS SIM · M2MLight · " + b.no },
        { kind: "badge", id: c.driver.badge, a: c, node: "driver", sub: c.driver.name + " · on 2 assets" },
      ];
      html = '<div class="sg-title">Try a sample identifier</div>';
    } else {
      usItems = search(q, 9);
      if (!usItems.length) html = '<div class="sg-empty">Nothing in the sample fleet matches <b class="mono">' + esc(q) + "</b>.</div>";
    }
    var lastKind = null;
    usItems.forEach(function (e, i) {
      if (q && e.kind !== lastKind) { html += '<div class="sg-title">' + KIND_LABEL[e.kind] + (e.kind === "asset" ? "s" : e.kind === "badge" ? "s (drivers)" : "s") + "</div>"; lastKind = e.kind; }
      html += '<div class="sg-row" role="option" id="sg' + i + '" data-i="' + i + '" aria-selected="' + (i === usSel) + '">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + iconPath(KIND_ICON[e.kind]) + '"/></svg>' +
        '<span><span class="sg-id">' + hl(e.id, q) + '</span><span class="sg-sub">' + esc(e.sub) + "</span></span>" +
        '<span class="sg-kind">' + KIND_LABEL[e.kind] + "</span>" +
        '<button type="button" class="sg-trace" data-trace="' + i + '" aria-label="Trace ' + esc(e.id) + '">Trace</button></div>';
    });
    usList.innerHTML = html;
  }
  function usOpen(open) { usList.hidden = !open; usInput.setAttribute("aria-expanded", String(open)); }
  function usPick(i, trace) {
    var e = usItems[i]; if (!e) return;
    usOpen(false); usInput.blur();
    if (trace) { startTrace(e.kind === "asset" ? e.id : e.id, true); location.hash = "workflow"; }
    else { exSelect(e.a, e.node); location.hash = "assets"; }
  }
  usInput.addEventListener("focus", function () { usSel = -1; usRender(); usOpen(true); });
  usInput.addEventListener("input", function () { usSel = -1; usRender(); usOpen(true); });
  usInput.addEventListener("keydown", function (ev) {
    if (ev.key === "ArrowDown") { usSel = Math.min(usItems.length - 1, usSel + 1); usRender(); ev.preventDefault(); }
    else if (ev.key === "ArrowUp") { usSel = Math.max(0, usSel - 1); usRender(); ev.preventDefault(); }
    else if (ev.key === "Enter") { usPick(usSel < 0 ? 0 : usSel, ev.shiftKey); ev.preventDefault(); }
    else if (ev.key === "Escape") { usOpen(false); usInput.blur(); }
  });
  usList.addEventListener("mousedown", function (ev) {
    ev.preventDefault();
    var t = ev.target.closest("[data-trace]"); if (t) { usPick(+t.dataset.trace, true); return; }
    var r = ev.target.closest(".sg-row"); if (r) usPick(+r.dataset.i, false);
  });
  usInput.addEventListener("blur", function () { setTimeout(function () { usOpen(false); }, 120); });

  // Modules menu (the real navigation, compacted)
  var MODULES = [
    ["Overview", [["Home"], ["Dashboard", "#dashboard"]]],
    ["Operations", [["Approvals"], ["FMS Updates"], ["Duplicate Drivers", "#workflow"], ["Operations"]]],
    ["Fleet & Inventory", [["Assets", "#assets"], ["Devices", null, "GPS · Dashcam · AI camera · PWAS"], ["SIM Cards"], ["Offline GPS"]]],
    ["SIM Management", [["SIM Consumption"], ["Cancellation Batches"]]],
    ["Trucks", [["WASL & TGA", null, "007- trucks"]]],
    ["Tools", [["AI Lookup"]]],
    ["Administration", [["Users & Roles"], ["Technician List"], ["Audit Log"], ["Employees"], ["Departments"], ["Google Sheets Sync"], ["Legacy Data"]]],
  ];
  (function () {
    var html = "";
    MODULES.forEach(function (sec) {
      html += '<div class="mod-sec"><h3>' + esc(sec[0]) + "</h3><ul>";
      sec[1].forEach(function (m) {
        html += "<li>" + (m[1] ? '<a href="' + m[1] + '">' + esc(m[0]) + "</a>" : "<span>" + esc(m[0]) + "</span>") + (m[2] ? "<small>" + esc(m[2]) + "</small>" : m[1] ? "<small>" + ({ "#dashboard": "Constellation", "#assets": "Explorer", "#workflow": "Trace" }[m[1]]) + "</small>" : "") + "</li>";
      });
      html += "</ul></div>";
    });
    html += '<div class="mod-foot">Violet dot = reachable in this prototype. In the full product every module opens as a lens over the same graph.</div>';
    $("#modulesPop").innerHTML = html;
  })();
  $("#modulesBtn").addEventListener("click", function () {
    var p = $("#modulesPop"), open = p.hidden; p.hidden = !open; this.setAttribute("aria-expanded", String(open));
  });
  $("#modulesPop").addEventListener("click", function (ev) { if (ev.target.closest("a")) { this.hidden = true; $("#modulesBtn").setAttribute("aria-expanded", "false"); } });
  document.addEventListener("click", function (ev) {
    if (!ev.target.closest(".modules")) { $("#modulesPop").hidden = true; $("#modulesBtn").setAttribute("aria-expanded", "false"); }
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "/" && document.activeElement.tagName !== "INPUT") { ev.preventDefault(); usInput.focus(); }
    if (ev.key === "Escape") {
      $("#modulesPop").hidden = true;
      if (current === "dashboard" && cos.focus) cosUnfocus();
      if (current === "assets" && document.activeElement.tagName !== "INPUT") exCloseDrawer();
    }
  });

  /* ================================================================== ROUTER */
  var SCREENS = ["dashboard", "assets", "workflow"];
  var current = null;
  function route() {
    var h = location.hash.replace("#", "");
    if (SCREENS.indexOf(h) < 0) h = "dashboard";
    if (h === current) return;
    current = h;
    SCREENS.forEach(function (s) { $("#screen-" + s).hidden = s !== h; });
    $$(".lens__item").forEach(function (a) { if (a.dataset.screen === h) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    document.title = { dashboard: "Constellation", assets: "Explorer", workflow: "Trace & resolve" }[h] + " · 4S-OMS (concept D)";
    if (h === "dashboard") enterDashboard();
    if (h === "assets") enterAssets();
    if (h === "workflow") enterWorkflow();
  }
  window.addEventListener("hashchange", route);

  /* ================================================================== 1 · CONSTELLATION */
  var canvas = $("#cosmos"), ctx = canvas.getContext("2d");
  var cos = { W: 0, H: 0, dpr: 1, view: { k: 1, x: 0, y: 0 }, settle: 1, arcs: 1, hover: null, hl: null, hlStrong: null, hlTag: null, pinned: null, focus: null, built: false, entered: false };
  // cluster anchor positions as fractions of the free graph area (left of the Signals dock, above the lens)
  var ANCHOR = {
    d1: { fx: .20, fy: .30, label: "below" },   // Logistics
    d2: { fx: .475, fy: .19, label: "below" },  // Facility
    d3: { fx: .39, fy: .66, label: "below" },   // 4S
    d4: { fx: .765, fy: .26, label: "below" },  // MGS Project
    d5: { fx: .125, fy: .69, label: "below" },  // Jafurah Project
    d6: { fx: .635, fy: .70, label: "below" },  // Ras Tanura Project
    d7: { fx: .875, fy: .66, label: "below" },  // Yanbu Project
  };
  var CL = [], NODES = [];

  function nodeR(a) { return 2.8 + eqCount(a) * 1.35; }

  function buildLayout() {
    var areaW = cos.W - 396, areaH = cos.H - 80;
    CL = DEPTS.map(function (d) {
      var an = ANCHOR[d.id];
      return { d: d, cx: an.fx * areaW, cy: 18 + an.fy * (areaH - 18), labelPos: an.label, nodes: [] };
    });
    NODES = [];
    CL.forEach(function (c) {
      var list = ASSETS.filter(function (a) { return a.dept === c.d.name; });
      list.sort(function (x, y) { return eqCount(y) - eqCount(x) || (x.no < y.no ? -1 : 1); });
      list.forEach(function (a, i) {
        var ang = i * 2.39996323, rad = 11.6 * Math.sqrt(i + 0.6);
        var n = { a: a, c: c, r: nodeR(a), x: c.cx + Math.cos(ang) * rad, y: c.cy + Math.sin(ang) * rad };
        c.nodes.push(n); NODES.push(n);
      });
      // deterministic relaxation so nodes never touch (room for outer glyphs)
      for (var it = 0; it < 90; it++) {
        for (var i = 0; i < c.nodes.length; i++) {
          var p = c.nodes[i];
          for (var j = i + 1; j < c.nodes.length; j++) {
            var q = c.nodes[j], dx = q.x - p.x, dy = q.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || .01, min = p.r + q.r + 8.5;
            if (d < min) { var push = (min - d) / 2, ux = dx / d, uy = dy / d; p.x -= ux * push; p.y -= uy * push; q.x += ux * push; q.y += uy * push; }
          }
          p.x += (c.cx - p.x) * .012; p.y += (c.cy - p.y) * .012;
        }
      }
      var R = 0;
      c.nodes.forEach(function (n) { n.tx = n.x; n.ty = n.y; var d = Math.hypot(n.x - c.cx, n.y - c.cy) + n.r; if (d > R) R = d; });
      c.R = R + 9;
    });
    cos.built = true;
  }

  function resizeCanvas() {
    var r = canvas.getBoundingClientRect();
    if (!r.width) return false;
    var changed = Math.round(r.width) !== cos.W || Math.round(r.height) !== cos.H;
    cos.W = Math.round(r.width); cos.H = Math.round(r.height); cos.dpr = window.devicePixelRatio || 1;
    canvas.width = cos.W * cos.dpr; canvas.height = cos.H * cos.dpr;
    if (changed) { buildLayout(); placeClusterLabels(true); }
    return true;
  }

  function nodePos(n) {
    var s = cos.settle;
    if (s >= 1) return [n.tx, n.ty];
    var e = ease(s), ang = (1 - e) * -0.9, dx = n.tx - n.c.cx, dy = n.ty - n.c.cy, k = 0.25 + 0.75 * e;
    var cs = Math.cos(ang), sn = Math.sin(ang);
    return [n.c.cx + (dx * cs - dy * sn) * k, n.c.cy + (dx * sn + dy * cs) * k];
  }
  function toScreen(x, y) { return [x * cos.view.k + cos.view.x, y * cos.view.k + cos.view.y]; }
  function toWorld(x, y) { return [(x - cos.view.x) / cos.view.k, (y - cos.view.y) / cos.view.k]; }

  var drawQueued = false;
  function requestDraw() { if (drawQueued) return; drawQueued = true; requestAnimationFrame(function () { drawQueued = false; draw(); }); }

  function draw() {
    var W = cos.W, H = cos.H, k = cos.view.k;
    ctx.setTransform(cos.dpr, 0, 0, cos.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // faint survey grid (screen space)
    ctx.fillStyle = "rgba(27,31,36,.07)";
    for (var gx = 14; gx < W; gx += 28) for (var gy = 14; gy < H; gy += 28) ctx.fillRect(gx, gy, 1.2, 1.2);

    ctx.setTransform(cos.dpr * k, 0, 0, cos.dpr * k, cos.dpr * cos.view.x, cos.dpr * cos.view.y);
    var hl = cos.hl, strong = cos.hlStrong, focus = cos.focus;
    var s = ease(cos.settle);

    // cluster orbits
    CL.forEach(function (c) {
      var dim = focus && focus !== c;
      ctx.globalAlpha = (dim ? .25 : 1) * s;
      ctx.beginPath(); ctx.arc(c.cx, c.cy, c.R, 0, Math.PI * 2);
      ctx.strokeStyle = focus === c ? "rgba(106,90,224,.55)" : "rgba(27,31,36,.14)"; ctx.lineWidth = 1 / k; ctx.stroke();
      // tick marks at 4 compass points: a calm, instrument-like orbit
      ctx.beginPath();
      for (var q = 0; q < 4; q++) { var a = q * Math.PI / 2; ctx.moveTo(c.cx + Math.cos(a) * (c.R - 3), c.cy + Math.sin(a) * (c.R - 3)); ctx.lineTo(c.cx + Math.cos(a) * (c.R + 3), c.cy + Math.sin(a) * (c.R + 3)); }
      ctx.stroke();
    });
    ctx.globalAlpha = 1;

    // nodes
    var pos = new Map();
    NODES.forEach(function (n) { pos.set(n.a, nodePos(n)); });
    NODES.forEach(function (n) {
      var p = pos.get(n.a), alpha = 1;
      if (hl) alpha = hl.has(n.a) ? 1 : .13;
      else if (focus && n.c !== focus) alpha = .22;
      drawAssetNode(n, p[0], p[1], alpha, k);
    });

    // duplicate-driver arcs (violet)
    if (cos.arcs > 0) {
      dupGroups().forEach(function (g) {
        for (var i = 0; i < g.length - 1; i++) {
          var A = pos.get(g[i]), B = pos.get(g[i + 1]); if (!A || !B) continue;
          var on = !hl || (hl.has(g[i]) && hl.has(g[i + 1]));
          var mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2, dx = B[0] - A[0], dy = B[1] - A[1], d = Math.hypot(dx, dy) || 1;
          var bend = Math.min(90, d * .28), cx = mx - dy / d * bend, cy = my + dx / d * bend;
          ctx.globalAlpha = cos.arcs * (on ? .9 : .12) * ((focus && !(g[i].dept === focus.d.name || g[i + 1].dept === focus.d.name)) ? .3 : 1);
          ctx.strokeStyle = "#6a5ae0"; ctx.lineWidth = 1.5 / Math.sqrt(k);
          ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.quadraticCurveTo(cx, cy, B[0], B[1]);
          if (!RM && cos.arcs < 1) { ctx.setLineDash([d * 1.3 * cos.arcs, 9999]); }
          ctx.stroke(); ctx.setLineDash([]);
          [A, B].forEach(function (P) { ctx.beginPath(); ctx.arc(P[0], P[1], 1.8, 0, Math.PI * 2); ctx.fillStyle = "#6a5ae0"; ctx.fill(); });
        }
      });
      ctx.globalAlpha = 1;
    }

    // highlight halos
    if (hl) {
      NODES.forEach(function (n) {
        if (!hl.has(n.a)) return;
        var p = pos.get(n.a), big = strong && strong.has(n.a);
        ctx.beginPath(); ctx.arc(p[0], p[1], n.r + (big ? 8 : 6.5), 0, Math.PI * 2);
        ctx.strokeStyle = "#6a5ae0"; ctx.lineWidth = (big ? 2.4 : 1.6) / k; ctx.stroke();
      });
    }
    // hover
    if (cos.hover) {
      var hp = pos.get(cos.hover.a);
      ctx.beginPath(); ctx.arc(hp[0], hp[1], cos.hover.r + 6.5, 0, Math.PI * 2);
      ctx.strokeStyle = "#6a5ae0"; ctx.lineWidth = 2.2 / k; ctx.stroke();
    }

    // screen-space labels (highlight set or focused cluster), greedy collision avoidance
    ctx.setTransform(cos.dpr, 0, 0, cos.dpr, 0, 0);
    var labelNodes = [];
    if (hl && hl.size <= 40) labelNodes = NODES.filter(function (n) { return hl.has(n.a); });
    else if (focus && !hl) labelNodes = focus.nodes.filter(function (n) { var f = flags(n.a); return f.offline || f.publicSim || f.noDriver || f.dup || f.reqConfig; });
    if (labelNodes.length && s >= 1) drawLabels(labelNodes, pos);
  }

  function drawAssetNode(n, x, y, alpha, k) {
    var a = n.a, f = flags(a), r = n.r, lw = 1 / Math.sqrt(k);
    ctx.globalAlpha = alpha;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    if (a.gps) { ctx.fillStyle = "#1f242b"; ctx.fill(); }
    else { ctx.fillStyle = "#edeeec"; ctx.fill(); ctx.strokeStyle = "#7d838c"; ctx.lineWidth = 1.3 * lw; ctx.stroke(); }
    if (a.dashcam && r > 5) { ctx.beginPath(); ctx.arc(x, y, r * .5, 0, Math.PI * 2); ctx.strokeStyle = "rgba(237,238,236,.6)"; ctx.lineWidth = 1 * lw; ctx.stroke(); }
    if (f.offline) {
      ctx.beginPath(); ctx.arc(x, y, r + 3.4, -Math.PI / 4 + .55, -Math.PI / 4 - .55 + Math.PI * 2);
      ctx.strokeStyle = "#cc3434"; ctx.lineWidth = (f.offline14 ? 2.3 : 1.5) * lw; ctx.lineCap = "round"; ctx.stroke(); ctx.lineCap = "butt";
    }
    if (f.publicSim) {
      var ang = -Math.PI / 4, d0 = r + 2.2, tip = r + 7.5, w = .42;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(ang) * tip, y + Math.sin(ang) * tip);
      ctx.lineTo(x + Math.cos(ang - w) * d0, y + Math.sin(ang - w) * d0);
      ctx.lineTo(x + Math.cos(ang + w) * d0, y + Math.sin(ang + w) * d0);
      ctx.closePath(); ctx.fillStyle = "#d4b106"; ctx.fill(); ctx.strokeStyle = "#5d4d00"; ctx.lineWidth = .8 * lw; ctx.stroke();
    }
    if (f.reqConfig) {
      ctx.fillStyle = "#d4b106"; ctx.strokeStyle = "#5d4d00"; ctx.lineWidth = .7 * lw;
      ctx.beginPath(); ctx.rect(x - 4, y + r + 2.6, 8, 2.4); ctx.fill(); ctx.stroke();
    }
    if (f.noDriver) {
      var a2 = Math.PI * .78, dd = r + 3.6;
      ctx.beginPath(); ctx.arc(x + Math.cos(a2) * dd, y + Math.sin(a2) * dd, 2.1, 0, Math.PI * 2);
      ctx.fillStyle = "#edeeec"; ctx.fill(); ctx.strokeStyle = "#5f656e"; ctx.lineWidth = 1.3 * lw; ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawLabels(list, pos) {
    var placed = [];
    // obstacles: all labelled node discs in screen space
    var circles = list.map(function (n) { var p = toScreen.apply(null, pos.get(n.a)); return { x: p[0], y: p[1], r: n.r * cos.view.k + 8 }; });
    ctx.font = "500 11px " + getComputedStyle(document.body).getPropertyValue("--mono");
    ctx.textBaseline = "middle";
    var sig = cos.hlTag;
    list.slice().sort(function (a, b) { return a.a.no < b.a.no ? -1 : 1; }).forEach(function (n) {
      var p = toScreen.apply(null, pos.get(n.a)), rr = n.r * cos.view.k;
      var tag = sig ? sig(n.a) : "";
      var text = n.a.no + (tag ? "  " + tag : "");
      var w = ctx.measureText(text).width + 12, h = 18;
      var cands = [[rr + 9, -h / 2], [-rr - 9 - w, -h / 2], [-w / 2, -rr - 10 - h], [-w / 2, rr + 10], [rr + 6, -rr - h], [-rr - 6 - w, rr]];
      for (var i = 0; i < cands.length; i++) {
        var bx = p[0] + cands[i][0], by = p[1] + cands[i][1];
        if (bx < 4 || by < 4 || bx + w > cos.W - 400 || by + h > cos.H - 4) continue;
        var ok = placed.every(function (q) { return bx + w < q.x || bx > q.x + q.w || by + h < q.y || by > q.y + q.h; });
        ok = ok && circles.every(function (c) { var cx = Math.max(bx, Math.min(c.x, bx + w)), cy = Math.max(by, Math.min(c.y, by + h)); return Math.hypot(cx - c.x, cy - c.y) > c.r - 4; });
        if (ok) {
          placed.push({ x: bx, y: by, w: w, h: h });
          ctx.fillStyle = "rgba(251,251,250,.96)"; ctx.strokeStyle = "rgba(106,90,224,.55)"; ctx.lineWidth = 1;
          roundRect(bx, by, w, h, 5); ctx.fill(); ctx.stroke();
          ctx.fillStyle = "#1b1f24"; ctx.fillText(n.a.no, bx + 6, by + h / 2 + .5);
          if (tag) { var w0 = ctx.measureText(n.a.no + "  ").width; ctx.fillStyle = "#5141c9"; ctx.fillText(tag, bx + 6 + w0, by + h / 2 + .5); }
          break;
        }
      }
    });
  }
  function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

  /* cluster labels (HTML buttons: typographic control + keyboard focus) */
  function placeClusterLabels(rebuild) {
    var box = $("#clusterLabels");
    if (rebuild || !box.children.length) {
      box.innerHTML = CL.map(function (c, i) {
        var bd = S.byDept.filter(function (b) { return b.name === c.d.name; })[0];
        var cfg = c.nodes.filter(function (n) { return flags(n.a).reqConfig; }).length;
        return '<button type="button" class="clabel" data-c="' + i + '" aria-label="Focus ' + esc(c.d.name) + ': ' + bd.assets + ' assets">' +
          '<span class="clabel__name">' + esc(c.d.name) + "<i>" + c.d.code + "</i></span>" +
          '<span class="clabel__fig"><b>' + bd.assets + "</b> assets · <b>" + bd.gps + "</b> GPS · <b>" + bd.dashcam + "</b> Dashcam</span>" +
          '<span class="clabel__flags">' +
          '<span title="GPS offline">' + SG.offline + bd.offline + "</span>" +
          '<span title="Public SIM installed">' + SG.publicSim + bd.publicSim + "</span>" +
          '<span title="Requires configuration">' + SG.reqConfig + cfg + "</span>" +
          '<span title="GPS asset with no driver">' + SG.noDriver + '<b data-nd="' + i + '" style="font-weight:500">' + bd.noDriver + "</b></span>" +
          "</span></button>";
      }).join("");
    }
    CL.forEach(function (c, i) {
      var el = box.children[i]; if (!el) return;
      var p = toScreen(c.cx, c.cy), R = c.R * cos.view.k;
      if (c.labelPos === "right") { el.style.left = (p[0] + R + 8) + "px"; el.style.top = (p[1] - 30) + "px"; el.style.transform = "none"; el.style.textAlign = "left"; }
      else { el.style.left = p[0] + "px"; el.style.top = (p[1] + R + 6) + "px"; }
      el.classList.toggle("is-off", !!cos.focus && cos.focus !== c);
      el.classList.toggle("is-dim", !!cos.hl && !cos.focus);
      var nd = el.querySelector("[data-nd]"); if (nd) nd.textContent = c.nodes.filter(function (n) { return flags(n.a).noDriver; }).length;
    });
  }

  /* hit testing */
  function hitNode(mx, my) {
    var w = toWorld(mx, my), best = null, bd = Infinity;
    NODES.forEach(function (n) { var d = Math.hypot(n.tx - w[0], n.ty - w[1]); if (d < n.r + 5 / cos.view.k && d < bd) { bd = d; best = n; } });
    return best;
  }
  function hitCluster(mx, my) { var w = toWorld(mx, my); for (var i = 0; i < CL.length; i++) if (Math.hypot(CL[i].cx - w[0], CL[i].cy - w[1]) < CL[i].R + 6) return CL[i]; return null; }

  var tip = $("#graphTip");
  function showTip(n, mx, my) {
    var a = n.a, f = flags(a);
    var tags = [];
    if (f.offline) tags.push(st(f.offline14 ? "bad" : "warn", "Offline " + a.offlineDays + " d"));
    if (f.publicSim) tags.push(st("warn", "Public SIM"));
    if (f.reqConfig) tags.push(st("warn", "Requires configuration"));
    if (f.noDriver) tags.push(st("neutral", "No driver"));
    if (f.dup) tags.push(st("violet", "Duplicate driver"));
    tip.innerHTML = '<div class="t-no">' + esc(a.no) + '</div><div class="t-sub">' + esc(a.maker + " " + a.model) + " · " + esc(a.dept) + "</div>" +
      '<div class="t-row"><span>GPS</span><b>' + (a.gps ? (a.gps.configured ? "Configured" : "Requires configuration") : "Not installed") + "</b></div>" +
      '<div class="t-row"><span>Dashcam</span><b>' + (a.dashcam ? "Installed" + (a.dashcam.ai ? " + AI camera" : "") : "No") + "</b></div>" +
      '<div class="t-row"><span>Driver</span><b>' + (a.driver ? esc(a.driver.name) + ' <span class="mono">' + a.driver.badge + "</span>" : "—") + "</b></div>" +
      (tags.length ? '<div class="t-flags">' + tags.join("") + "</div>" : "") +
      '<div class="t-hint">Click to follow its connections in Explorer</div>';
    tip.hidden = false;
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = mx + 16, y = my + 14;
    if (x + tw > cos.W - 390) x = mx - tw - 16;
    if (y + th > cos.H - 10) y = my - th - 14;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }

  canvas.addEventListener("mousemove", function (ev) {
    var r = canvas.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top;
    var n = cos.settle >= 1 ? hitNode(mx, my) : null;
    if (n !== cos.hover) { cos.hover = n; requestDraw(); }
    if (n) { showTip(n, mx, my); canvas.style.cursor = "pointer"; }
    else { tip.hidden = true; canvas.style.cursor = hitCluster(mx, my) ? "zoom-in" : "default"; }
  });
  canvas.addEventListener("mouseleave", function () { cos.hover = null; tip.hidden = true; requestDraw(); });
  canvas.addEventListener("click", function (ev) {
    var r = canvas.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top;
    var n = hitNode(mx, my);
    if (n) { exSelect(n.a, "asset"); location.hash = "assets"; return; }
    var c = hitCluster(mx, my);
    if (c && c !== cos.focus) cosFocus(c); else if (!c && cos.focus) cosUnfocus();
  });
  $("#clusterLabels").addEventListener("click", function (ev) { var b = ev.target.closest(".clabel"); if (b) cosFocus(CL[+b.dataset.c]); });

  var viewAnim;
  function animateView(to, ms) {
    var from = Object.assign({}, cos.view);
    if (viewAnim) viewAnim.stop();
    viewAnim = tween(ms, function (t) {
      var e = easeIO(t);
      cos.view.k = from.k + (to.k - from.k) * e; cos.view.x = from.x + (to.x - from.x) * e; cos.view.y = from.y + (to.y - from.y) * e;
      placeClusterLabels(); draw();
    });
  }
  function cosFocus(c) {
    cos.focus = c; clearHighlight(true);
    var areaW = cos.W - 396, areaH = cos.H - 80;
    var k = Math.min(2.4, (areaH * .62) / (c.R * 2), (areaW * .5) / (c.R * 2));
    var tx = areaW * .56, ty = areaH * .46;
    animateView({ k: k, x: tx - c.cx * k, y: ty - c.cy * k }, 420);
    renderFocusCard(c);
  }
  function cosUnfocus() {
    cos.focus = null; $("#focusCard").hidden = true; $("#legend").hidden = false;
    animateView({ k: 1, x: 0, y: 0 }, 380);
  }
  function renderFocusCard(c) {
    var bd = S.byDept.filter(function (b) { return b.name === c.d.name; })[0];
    var cfg = c.nodes.filter(function (n) { return flags(n.a).reqConfig; }).length;
    var nd = c.nodes.filter(function (n) { return flags(n.a).noDriver; }).length;
    var card = $("#focusCard");
    card.innerHTML = '<div class="focus-card__eyebrow">Department / project · ' + c.d.code + "</div><h2>" + esc(c.d.name) + "</h2>" +
      "<p>Labelled: every asset in this cluster that needs something. Hover a node for its devices and driver.</p>" +
      '<div class="focus-grid">' +
      "<div><b>" + bd.assets + "</b><span>assets</span></div><div><b>" + bd.gps + "</b><span>GPS</span></div><div><b>" + bd.dashcam + "</b><span>Dashcam</span></div>" +
      "<div><b>" + bd.offline + "</b><span>" + SG.offline + "offline</span></div><div><b>" + bd.publicSim + "</b><span>" + SG.publicSim + "Public SIM</span></div><div><b>" + nd + "</b><span>" + SG.noDriver + "no driver</span></div>" +
      "</div>" +
      '<div class="focus-actions"><button class="btn btn--accent btn--small" type="button" data-act="explore">Open ' + bd.assets + ' in Explorer</button><button class="btn btn--small" type="button" data-act="back">Back to fleet <span class="mono" style="font-size:10.5px;color:var(--muted)">Esc</span></button></div>';
    card.hidden = false; $("#legend").hidden = true;
    card.querySelector('[data-act="explore"]').onclick = function () { ex.dept = c.d.name; ex.signal = null; $("#exDept").value = c.d.name; ex.selected = null; location.hash = "assets"; };
    card.querySelector('[data-act="back"]').onclick = cosUnfocus;
    void cfg;
  }

  /* Signals dock */
  var SIGS = [];
  function renderSignals() {
    SIGS = signalDefs();
    var s = S.summary;
    var eq = [["GPS installed", s.installedGps], ["Dashcam", s.installedDashcam], ["AI camera", s.installedAiCamera], ["Weight sensor", s.installedWeightSensor], ["PWAS", s.installedPwas]];
    var html = '<div class="dk-eyebrow">Signals <em>Wed 3 Dec 2026 · sample</em></div>' +
      '<div class="dk-total"><b>' + s.assets + "</b><span>assets in BQ FLEET</span></div>" +
      '<p class="dk-note">' + DEPTS.length + " departments / projects · each cluster on the canvas is one</p>" +
      '<div class="spectrum">' + eq.map(function (r, i) {
        return '<div class="spec-row"><span>' + r[0] + '</span><span class="spec-bar"><i style="width:' + (r[1] / s.assets * 100).toFixed(1) + "%;animation-delay:" + (i * 60) + 'ms"></i></span><b>' + r[1] + "</b></div>";
      }).join("") + "</div>" +
      '<div class="dk-section"><div class="dk-section__head"><h2>Needs attention</h2><small>hover to locate · click to pin</small></div><ul class="sig on-dark">' +
      SIGS.map(function (g, i) {
        var pinned = cos.pinned === g.key;
        return '<li><button type="button" class="sig-row' + (pinned ? " is-pinned" : "") + '" data-sig="' + i + '" aria-pressed="' + pinned + '">' +
          SG[g.glyph].replace("<svg ", '<svg class="sig-glyph" ') +
          '<span><span class="sig-label">' + esc(g.label) + '</span><span class="sig-next">' + esc(g.next) + "</span>" +
          (pinned ? '<span class="sig-go">' + (g.key === "dup" ? "Resolve in Trace" : "Show " + g.set.length + " in Explorer") + ' →</span>' : "") + "</span>" +
          '<span class="sig-count">' + g.count + (g.sub ? "<small>" + esc(g.sub) + "</small>" : "") + "</span></button></li>";
      }).join("") + "</ul></div>" +
      '<div class="dk-foot"><span><b>Billing month</b> 28 Nov – 27 Dec · SIM figures are week 1 (28 Nov – 1 Dec)</span><span><b>Cancellation batch</b> ' + S.batches[0].no + " · " + S.batches[0].status + " · " + S.batches[0].sims + " SIMs</span></div>";
    $("#signals").innerHTML = html;
  }
  function setHighlight(g) {
    cos.hl = new Set(g.set); cos.hlStrong = g.strong ? new Set(g.strong) : null; cos.hlTag = g.tag || null;
    placeClusterLabels(); requestDraw();
  }
  function clearHighlight(force) {
    if (cos.pinned && !force) { var g = SIGS.filter(function (x) { return x.key === cos.pinned; })[0]; if (g) { setHighlight(g); return; } }
    if (force) cos.pinned = null;
    cos.hl = null; cos.hlStrong = null; cos.hlTag = null; placeClusterLabels(); requestDraw();
  }
  $("#signals").addEventListener("mouseover", function (ev) { var b = ev.target.closest("[data-sig]"); if (b) setHighlight(SIGS[+b.dataset.sig]); });
  $("#signals").addEventListener("focusin", function (ev) { var b = ev.target.closest("[data-sig]"); if (b) setHighlight(SIGS[+b.dataset.sig]); });
  $("#signals").addEventListener("mouseleave", function () { clearHighlight(false); });
  $("#signals").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-sig]"); if (!b) return;
    var g = SIGS[+b.dataset.sig];
    if (cos.pinned === g.key) { // second click: follow the next action
      if (g.key === "dup") { startTrace(null, true); location.hash = "workflow"; }
      else { ex.signal = g.key; ex.dept = ""; ex.selected = null; location.hash = "assets"; }
      return;
    }
    if (cos.focus) { cos.focus = null; $("#focusCard").hidden = true; $("#legend").hidden = false; animateView({ k: 1, x: 0, y: 0 }, 300); }
    cos.pinned = g.key; renderSignals(); setHighlight(g);
    var nb = $('[data-sig="' + SIGS.indexOf(g) + '"]'); if (nb) nb.focus();
  });

  function enterDashboard() {
    renderSignals();
    if (!resizeCanvas()) return;
    placeClusterLabels(true);
    if (!cos.entered) {
      cos.entered = true;
      cos.settle = 0; cos.arcs = 0;
      $("#clusterLabels").style.opacity = 0;
      tween(720, function (t) { cos.settle = t; draw(); }, function () {
        cos.settle = 1;
        $("#clusterLabels").style.transition = "opacity .3s"; $("#clusterLabels").style.opacity = 1;
        tween(380, function (t) { cos.arcs = t; draw(); });
      });
    } else { draw(); }
  }
  window.addEventListener("resize", function () { if (current === "dashboard") { resizeCanvas(); placeClusterLabels(true); draw(); } if (current === "assets") exPositionHint(); });

  /* ================================================================== 2 · EXPLORER */
  var ex = { q: "", dept: "", dash: "any", signal: null, selected: null, node: "asset", drawer: true, firstEnter: true };
  var deptSel = $("#exDept");
  deptSel.innerHTML = '<option value="">All departments</option>' + DEPTS.map(function (d) { return '<option value="' + esc(d.name) + '">' + esc(d.name) + "</option>"; }).join("");
  $("#exQ").addEventListener("input", function () { ex.q = this.value; renderList(); });
  deptSel.addEventListener("change", function () { ex.dept = this.value; renderList(); });
  $$(".seg button").forEach(function (b) {
    b.addEventListener("click", function () { ex.dash = b.dataset.dash; $$(".seg button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); renderList(); });
  });

  function filtered() {
    var q = ex.q.replace(/\s+/g, "").toLowerCase();
    var sigSet = null;
    if (ex.signal) { var g = signalDefs().filter(function (x) { return x.key === ex.signal; })[0]; sigSet = g ? new Set(g.set) : null; }
    return ASSETS.filter(function (a) {
      if (ex.dept && a.dept !== ex.dept) return false;
      if (ex.dash === "yes" && !a.dashcam) return false;
      if (ex.dash === "no" && a.dashcam) return false;
      if (sigSet && !sigSet.has(a)) return false;
      if (!q) return true;
      return matchIn(a, q) !== null;
    });
  }
  function matchIn(a, q) {
    if (a.no.toLowerCase().indexOf(q) >= 0) return { what: "", id: "" };
    if (a.gps && a.gps.imei.indexOf(q) >= 0) return { what: "GPS IMEI", id: a.gps.imei, node: "gps" };
    if (a.gps && a.gps.sim.iccid.indexOf(q) >= 0) return { what: "GPS SIM ICCID", id: a.gps.sim.iccid, node: "gpsSim" };
    if (a.dashcam && a.dashcam.imei.indexOf(q) >= 0) return { what: "Dashcam IMEI", id: a.dashcam.imei, node: "dashcam" };
    if (a.dashcam && a.dashcam.sim.iccid.indexOf(q) >= 0) return { what: "Dashcam SIM ICCID", id: a.dashcam.sim.iccid, node: "dcSim" };
    if (a.driver && a.driver.badge.indexOf(q) >= 0) return { what: "Driver badge", id: a.driver.badge, node: "driver" };
    if (a.plate.toLowerCase().replace(/\s/g, "").indexOf(q) >= 0) return { what: "Plate", id: a.plate };
    return null;
  }
  function rowGlyphs(a) {
    var f = flags(a), g = "";
    if (f.offline) g += SG.offline; if (f.publicSim) g += SG.publicSim; if (f.reqConfig) g += SG.reqConfig; if (f.noDriver) g += SG.noDriver; if (f.dup) g += SG.dup;
    return g;
  }
  function renderList() {
    var list = filtered(), q = ex.q.replace(/\s+/g, "").toLowerCase();
    var meta = list.length + " of " + ASSETS.length + " assets";
    var chip = "";
    if (ex.signal) { var g = signalDefs().filter(function (x) { return x.key === ex.signal; })[0]; chip = '<span class="signal-chip">' + esc(g.label) + '<button type="button" id="clearSignal" aria-label="Clear filter ' + esc(g.label) + '"><svg viewBox="0 0 10 10"><path d="M2 2l6 6M8 2l-6 6"/></svg></button></span>'; }
    $("#exMeta").innerHTML = "<span>" + meta + "</span>" + chip;
    var cs = $("#clearSignal"); if (cs) cs.onclick = function () { ex.signal = null; renderList(); };
    $("#exList").innerHTML = list.map(function (a) {
      var m = q ? matchIn(a, q) : null;
      return '<li><button type="button" class="rrow" data-no="' + a.no + '"' + (ex.selected === a ? ' aria-current="true"' : "") + ">" +
        '<span class="rrow__no">' + esc(a.no) + '</span><span class="rrow__dept" title="' + esc(a.dept) + '">' + a.deptCode + "</span>" +
        '<span class="rrow__sub">' + esc(cap(a.maker.toLowerCase()) + " " + a.model.toLowerCase()) + (a.dashcam ? " · Dashcam" : "") + '</span><span class="rrow__glyphs">' + rowGlyphs(a) + "</span>" +
        (m && m.what ? '<span class="rrow__match">' + m.what + " " + hl(m.id, q) + "</span>" : "") +
        "</button></li>";
    }).join("") || '<li style="padding:18px 12px;color:var(--muted)">No asset in the sample fleet matches these filters.</li>';
  }
  $("#exList").addEventListener("click", function (ev) {
    var b = ev.target.closest(".rrow"); if (!b) return;
    var a = BY_NO[b.dataset.no], q = ex.q.replace(/\s+/g, "").toLowerCase(), m = q ? matchIn(a, q) : null;
    exSelect(a, m && m.node ? m.node : "asset"); renderList(); renderEgo(true); renderDrawer();
  });

  function exSelect(a, node) { ex.selected = a; ex.node = node || "asset"; ex.drawer = true; if (current === "assets") { renderList(); renderEgo(true); renderDrawer(); scrollSelected(); } }
  function exCloseDrawer() { ex.drawer = false; $("#screen-assets").classList.remove("has-drawer"); ex.node = null; renderEgo(false); }
  function scrollSelected() { var r = $('.rrow[aria-current="true"]'); if (r) r.scrollIntoView({ block: "center" }); }

  function enterAssets() {
    if (!ex.selected) { var l = filtered(); ex.selected = (ex.firstEnter && !ex.signal && !ex.dept) ? ASSETS[106] : l[0] || ASSETS[106]; ex.node = "asset"; ex.drawer = true; }
    ex.firstEnter = false;
    deptSel.value = ex.dept;
    renderList(); renderEgo(true); renderDrawer(); scrollSelected();
  }
  function exPositionHint() {}

  /* ---- ego network ---- */
  var C = { x: 368, y: 398 }, R1 = 128, R2 = 222, R3 = 292, RH = 350;
  function polar(r, deg) { var t = deg * Math.PI / 180; return { x: C.x + Math.cos(t) * r, y: C.y + Math.sin(t) * r }; }

  function egoModel(a) {
    var N = [], E = [], f = flags(a), m = meta(a), lt = lastTech(a);
    function node(o) { N.push(o); return o; }
    var asset = node({ id: "asset", kind: "asset", x: C.x, y: C.y, r: 50 });
    var gps = node(Object.assign({ id: "gps", icon: "gps", r: 25, title: "GPS", label: "above" }, polar(R1, -138),
      a.gps ? { idt: a.gps.imei, sub: a.gps.configured ? "Configured" : "Requires configuration", flag: a.gps.configured ? null : "reqConfig", flag2: a.offlineDays ? "offline" : null } : { none: true, idt: "Not installed" }));
    E.push({ from: asset, to: gps, label: a.gps ? "GPS installed " + fd(a.gps.installedOn) : "No GPS on this asset", none: !a.gps });
    if (a.gps) {
      var gs = node(Object.assign({ id: "gpsSim", icon: "sim", r: 21, title: "GPS SIM", label: "left" }, polar(R2, -166),
        { idt: "…" + a.gps.sim.iccid.slice(-8), sub: a.gps.sim.profile + " · " + a.gps.sim.usagePct + " %", flag: a.gps.sim.profile === "Public" ? "publicSim" : null }));
      E.push({ from: gps, to: gs, label: "SIM in GPS · " + a.gps.sim.profile });
    }
    var dc = node(Object.assign({ id: "dashcam", icon: "dashcam", r: 25, title: "Dashcam", label: "above" }, polar(R1, -42),
      a.dashcam ? { idt: a.dashcam.serial, sub: a.dashcam.configured ? "Configured" : "Requires configuration", flag: a.dashcam.configured ? null : "reqConfig" } : { none: true, idt: "Not installed" }));
    E.push({ from: asset, to: dc, label: a.dashcam ? "Dashcam installed " + fd(a.dashcam.installedOn) : "No Dashcam (needs a GPS first)", none: !a.dashcam });
    if (a.dashcam) {
      var ds = node(Object.assign({ id: "dcSim", icon: "sim", r: 21, title: "Dashcam SIM", label: "above" }, polar(R2, -66),
        { idt: "…" + a.dashcam.sim.iccid.slice(-8), sub: a.dashcam.sim.profile + " · " + a.dashcam.sim.usagePct + " %" }));
      E.push({ from: dc, to: ds, label: "SIM in Dashcam · M2MLight" });
      var ai = node(Object.assign({ id: "ai", icon: "ai", r: 21, title: "AI camera", label: "right" }, polar(R2, -17),
        a.dashcam.ai ? { idt: a.dashcam.ai, sub: "Fitted with Dashcam" } : { none: true, idt: "Not fitted" }));
      E.push({ from: dc, to: ai, label: a.dashcam.ai ? "AI camera fitted with the Dashcam" : "No AI camera", none: !a.dashcam.ai });
    }
    var ws = node(Object.assign({ id: "weight", icon: "weight", r: 22, title: "Weight sensor", label: "below" }, polar(R1, 152),
      a.weightSensor ? { idt: "Installed", sub: "needs the GPS" } : { none: true, idt: "Not installed" }));
    E.push({ from: asset, to: ws, label: a.weightSensor ? "Weight sensor installed" : "No weight sensor", none: !a.weightSensor });
    var pw = node(Object.assign({ id: "pwas", icon: "pwas", r: 22, title: "PWAS", label: "below" }, polar(R1, 28),
      a.pwas ? { idt: "Installed", sub: "Model not in sample" } : { none: true, idt: "Not installed" }));
    E.push({ from: asset, to: pw, label: a.pwas ? "PWAS installed" : "No PWAS", none: !a.pwas });

    var drv = node(Object.assign({ id: "driver", icon: "driver", r: 24, title: "Driver", label: "below" }, polar(R3, 90),
      a.driver ? { idt: a.driver.name, idMono: false, sub: "Badge " + a.driver.badge + (f.dup ? " · on " + BADGES[a.driver.badge].length + " assets" : ""), flag: f.dup ? "dup" : null }
        : { none: true, idt: "No driver", sub: a.driverEnded ? "ended " + fd(a.driverEnded.at) : "", flag: a.gps ? "noDriver" : null }));
    E.push({ from: asset, to: drv, label: a.driver ? "Current driver · set by " + m.driverSetBy + " " + fd(m.driverSetOn) : "No driver assigned", none: !a.driver });
    var dep = node(Object.assign({ id: "dept", icon: "dept", r: 24, title: "Department", label: "below" }, polar(R3, 134),
      { idt: a.dept, idMono: false, sub: "set by " + m.deptSetBy }));
    E.push({ from: asset, to: dep, label: "Department / project · since " + fd(m.deptSetOn) });
    if (lt) {
      var te = node(Object.assign({ id: "tech", icon: "tech", r: 22, title: "Last technician", label: "below" }, polar(R3, 46),
        { idt: lt.tech, idMono: false, sub: lt.cat + " · " + fdShort(lt.at) }));
      E.push({ from: asset, to: te, label: "Last operation: " + lt.op + " (" + lt.cat + ")" });
    }
    a.history.forEach(function (h, i) {
      var hn = node(Object.assign({ id: "hist" + i, kind: "history", icon: "history", r: 18, title: "Previous " + h.type, label: "left" }, polar(RH, -116 + i * 16),
        { idt: "…" + h.imei.slice(-8), sub: fdShort(h.from) + " – " + fdShort(h.to) }));
      E.push({ from: gps, to: hn, label: "Replaced " + fd(h.to) + " · " + h.reason, history: true });
    });
    if (f.dup) {
      BADGES[a.driver.badge].filter(function (o) { return o !== a; }).forEach(function (o, i) {
        var g = node(Object.assign({ id: "ghost" + i, kind: "ghost", icon: "asset", r: 19, title: "Same driver", label: "right", other: o }, polar(RH, 64 - i * 14),
          { idt: o.no, sub: o.dept }));
        E.push({ from: drv, to: g, label: "Same badge " + a.driver.badge + " · duplicate driver", dup: true });
      });
    }
    return { N: N, E: E };
  }

  function labelSVG(n) {
    var lines = [];
    lines.push('<tspan class="n-title">' + esc(n.title) + "</tspan>");
    var idCls = n.idMono === false || n.none ? "n-id n-id--text" : "n-id";
    var x = n.x, y = n.y, anchor = "middle", dy0, gap = 14;
    var rows = [{ cls: "n-title", t: n.title }, { cls: idCls, t: n.idt, mono: !(n.idMono === false || n.none) }];
    if (n.sub) rows.push({ cls: "n-sub", t: n.sub });
    var h = (rows.length - 1) * gap;
    if (n.label === "below") { dy0 = y + n.r + 15; }
    else if (n.label === "above") { dy0 = y - n.r - 9 - h; }
    else if (n.label === "left") { anchor = "end"; x = n.x - n.r - 10; dy0 = y - h / 2 + 3; }
    else { anchor = "start"; x = n.x + n.r + 10; dy0 = y - h / 2 + 3; }
    var out = '<text text-anchor="' + anchor + '" style="paint-order:stroke;stroke:#edeeec;stroke-width:4px;stroke-linejoin:round">';
    rows.forEach(function (r, i) {
      out += '<tspan class="' + r.cls + '" x="' + x.toFixed(1) + '" y="' + (dy0 + i * gap).toFixed(1) + '"' + (r.cls.indexOf("n-id--text") >= 0 ? ' style="font-family:var(--ui);font-size:12px;font-weight:600"' : "") + ">" + esc(r.t) + "</tspan>";
    });
    return out + "</text>";
  }
  function flagSVG(n, kind, slot) {
    if (!kind) return "";
    var ang = slot ? Math.PI * .75 : -Math.PI / 4;
    if (kind === "reqConfig") return '<rect x="' + (n.x - 6) + '" y="' + (n.y + n.r + 3) + '" width="12" height="3.4" rx="1" class="g-dash"/>';
    if (kind === "publicSim") {
      var d0 = n.r + 2, tip = n.r + 10, w = .32;
      var p = [[Math.cos(ang) * tip, Math.sin(ang) * tip], [Math.cos(ang - w) * d0, Math.sin(ang - w) * d0], [Math.cos(ang + w) * d0, Math.sin(ang + w) * d0]];
      return '<path class="g-notch" d="M' + p.map(function (q) { return (n.x + q[0]).toFixed(1) + " " + (n.y + q[1]).toFixed(1); }).join(" L") + 'Z"/>';
    }
    if (kind === "offline") { var rr = n.r + 4.5; return '<path class="g-ring" d="M' + (n.x + Math.cos(-Math.PI / 4 + .5) * rr).toFixed(1) + " " + (n.y + Math.sin(-Math.PI / 4 + .5) * rr).toFixed(1) + " A" + rr + " " + rr + " 0 1 1 " + (n.x + Math.cos(-Math.PI / 4 - .5) * rr).toFixed(1) + " " + (n.y + Math.sin(-Math.PI / 4 - .5) * rr).toFixed(1) + '"/>'; }
    if (kind === "noDriver") { var a2 = Math.PI * .78, dd = n.r + 5; return '<circle cx="' + (n.x + Math.cos(a2) * dd).toFixed(1) + '" cy="' + (n.y + Math.sin(a2) * dd).toFixed(1) + '" r="3.2" class="g-open"/>'; }
    if (kind === "dup") return '<circle cx="' + n.x + '" cy="' + n.y + '" r="' + (n.r + 5) + '" fill="none" stroke="#6a5ae0" stroke-width="1.6" stroke-dasharray="3 3"/>';
    return "";
  }

  function renderEgo(animate) {
    var a = ex.selected; if (!a) return;
    $("#screen-assets").classList.toggle("has-drawer", !!ex.drawer);
    var M = egoModel(a), svg = "";
    svg += '<g class="' + (animate && !RM ? "ego-enter" : "") + '" style="transform-origin:' + C.x + "px " + C.y + 'px">';
    // rings + labels
    [[R1, "Equipment", -90], [R2, "SIMs · AI camera", -90], [R3, "People · org", 72], [RH, "History", -90]].forEach(function (r, i) {
      svg += '<circle class="ring' + (i === 3 ? " ring--history" : "") + '" cx="' + C.x + '" cy="' + C.y + '" r="' + r[0] + '"/>';
      var p = polar(r[0], r[2]);
      var w = r[1].length * 6.6 + 14;
      svg += '<rect class="ring-label-bg" x="' + (p.x - w / 2).toFixed(1) + '" y="' + (p.y - 7).toFixed(1) + '" width="' + w + '" height="14"/><text class="ring-label" x="' + p.x.toFixed(1) + '" y="' + (p.y + 3.5).toFixed(1) + '" text-anchor="middle">' + esc(r[1]) + "</text>";
    });
    // edges
    M.E.forEach(function (e, i) {
      var cls = "edge" + (e.none ? " edge--none" : "") + (e.history ? " edge--history" : "") + (e.dup ? " edge--dup" : "");
      var lit = ex.node && (e.to.id === ex.node || (e.from.id === ex.node && ex.node !== "asset"));
      var d = "M" + e.from.x.toFixed(1) + " " + e.from.y.toFixed(1) + " L" + e.to.x.toFixed(1) + " " + e.to.y.toFixed(1);
      svg += '<g class="edge-g' + (lit ? " is-lit" : "") + '" data-e="' + i + '"><path class="' + cls + '" d="' + d + '"/><path class="edge-hit" d="' + d + '"/></g>';
    });
    // nodes
    M.N.forEach(function (n) {
      var sel = ex.node === n.id;
      if (n.kind === "asset") {
        svg += '<g class="node node--asset' + (sel ? " is-selected" : "") + '" data-n="asset" tabindex="0" role="button" aria-label="Asset ' + esc(a.no) + ', open details">' +
          '<circle class="n-halo" cx="' + n.x + '" cy="' + n.y + '" r="' + (n.r + 7) + '"/>' +
          '<circle class="n-disc" cx="' + n.x + '" cy="' + n.y + '" r="' + n.r + '"/>' +
          '<text text-anchor="middle"><tspan class="n-id" x="' + n.x + '" y="' + (n.y + 2) + '" style="font-family:var(--mono)">' + esc(a.no) + '</tspan><tspan class="n-sub" x="' + n.x + '" y="' + (n.y + 18) + '">' + esc(a.maker) + "</tspan></text>" +
          '<path transform="translate(' + (n.x - 9) + "," + (n.y - 30) + ') scale(.75)" d="' + ICON.asset + '" fill="none" stroke="#c1c7cf" stroke-width="1.6" stroke-linejoin="round"/>' +
          "</g>";
        return;
      }
      var cls = "node" + (n.kind ? " node--" + n.kind : "") + (n.none ? " is-none" : "") + (sel ? " is-selected" : "");
      var s = n.r / 15;
      svg += '<g class="' + cls + '" data-n="' + n.id + '" tabindex="0" role="button" aria-label="' + esc(n.title + ": " + n.idt) + '">' +
        '<circle class="n-halo" cx="' + n.x.toFixed(1) + '" cy="' + n.y.toFixed(1) + '" r="' + (n.r + 6) + '"/>' +
        '<circle class="n-disc" cx="' + n.x.toFixed(1) + '" cy="' + n.y.toFixed(1) + '" r="' + n.r + '"/>' +
        '<path class="n-icon" transform="translate(' + (n.x - 12 * s * .78).toFixed(1) + "," + (n.y - 12 * s * .78).toFixed(1) + ") scale(" + (s * .78).toFixed(3) + ')" d="' + iconPath(n.icon) + '"/>' +
        flagSVG(n, n.flag, 0) + flagSVG(n, n.flag2, 1) + labelSVG(n) + "</g>";
    });
    svg += "</g>";
    var el = $("#egoSvg"); el.innerHTML = svg; el._model = M;
    var f = flags(a);
    $("#egoHint").innerHTML = "<b>Ego network</b>Hover a line for the relationship, click a node to inspect it. Dashed outer ring: devices that were on this asset before." + (f.dup ? "" : "");
  }

  var egoSvg = $("#egoSvg"), edgeTip = $("#edgeTip");
  egoSvg.addEventListener("mouseover", function (ev) {
    var g = ev.target.closest(".edge-g");
    if (!g) { edgeTip.hidden = true; return; }
    var e = egoSvg._model.E[+g.dataset.e];
    var pt = svgToClient((e.from.x + e.to.x) / 2, (e.from.y + e.to.y) / 2);
    edgeTip.innerHTML = "<b>" + esc((e.from.title || ex.selected.no) + " → " + (e.to.title || "")) + "</b>" + esc(e.label);
    edgeTip.style.left = pt[0] + "px"; edgeTip.style.top = pt[1] + "px"; edgeTip.hidden = false;
  });
  egoSvg.addEventListener("mouseleave", function () { edgeTip.hidden = true; });
  function svgToClient(x, y) {
    var m = egoSvg.getScreenCTM(), box = $("#ego").getBoundingClientRect();
    return [m.a * x + m.e - box.left, m.d * y + m.f - box.top];
  }
  function egoActivate(ev) {
    var g = ev.target.closest(".node"); if (!g) return;
    var id = g.dataset.n, n = egoSvg._model.N.filter(function (x) { return x.id === id; })[0];
    if (n && n.kind === "ghost") { exSelect(n.other, "driver"); renderList(); renderEgo(true); renderDrawer(); scrollSelected(); return; }
    ex.node = id; ex.drawer = true; renderEgo(false); renderDrawer();
    var again = egoSvg.querySelector('[data-n="' + id + '"]'); if (again && ev.type === "keydown") again.focus();
  }
  egoSvg.addEventListener("click", egoActivate);
  egoSvg.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); egoActivate(ev); } });

  /* ---- drawer ---- */
  function docRow(name, iso) {
    if (!iso) return '<div class="doc"><span>' + name + '</span><span class="mono">—</span>' + st("neutral", "No date in sample") + "</div>";
    var d = daysFromToday(iso), s;
    if (d < 0) s = st("bad", "Expired " + (-d) + " d ago"); else if (d <= 60) s = st("warn", "Expires in " + d + " d"); else s = st("ok", "Valid");
    return '<div class="doc"><span>' + name + '</span><span class="mono">' + fd(iso) + "</span>" + s + "</div>";
  }
  function kv(pairs, cols) {
    return '<dl class="kv' + (cols ? " kv--" + cols : "") + '">' + pairs.map(function (p) { return '<div class="' + (p[3] || "") + '"><dt>' + esc(p[0]) + '</dt><dd class="' + (p[2] ? "mono" : "") + '">' + p[1] + "</dd></div>"; }).join("") + "</dl>";
  }
  function usageBlock(sim, kind) {
    var allowance = kind === "GPS" ? 10 : 10240, unit = kind === "GPS" ? "MB" : "GB";
    var used = sim.usagePct / 100 * allowance, usedTxt = kind === "GPS" ? used.toFixed(1) + " MB" : (used / 1024).toFixed(1) + " GB";
    var cls = sim.usagePct >= 100 ? "is-bad" : sim.usagePct >= 80 ? "is-warn" : "";
    var status = sim.usagePct >= 100 ? st("bad", "≥ 100 % of allowance") : sim.usagePct >= 80 ? st("warn", "≥ 80 % of allowance") : st("ok", "Within allowance");
    return '<div class="usage"><div class="usage__nums"><span><b>' + sim.usagePct + ' %</b> &nbsp;' + usedTxt + " of " + (kind === "GPS" ? "10 MB" : "10 GB") + "</span>" + status + "</div>" +
      '<div class="usage__bar" style="margin-top:8px"><i class="' + cls + '" style="width:' + Math.min(100, sim.usagePct / 1.3) + '%"></i><span class="tick" style="left:' + (80 / 1.3) + '%"></span><span class="tick" style="left:' + (100 / 1.3) + '%"></span></div>' +
      '<div class="usage__nums"><span>Billing month 28 Oct – 27 Nov (last closed)</span><span>ticks 80 · 100 %</span></div></div>';
    void unit;
  }

  function renderDrawer() {
    var a = ex.selected, node = ex.node || "asset", dw = $("#drawer");
    if (!a) return;
    var M = egoSvg._model, n = M && M.N.filter(function (x) { return x.id === node; })[0];
    var f = flags(a), m = meta(a);
    var head = "", body = "";
    var crumbs = '<div class="dw-crumbs"><span>Inspector</span><span aria-hidden="true">›</span>' + (node === "asset" ? '<span class="mono">' + esc(a.no) + "</span>" : '<button type="button" data-goto="asset">' + esc(a.no) + '</button><span aria-hidden="true">›</span><span>' + esc(n ? n.title : node) + "</span>") + "</div>";
    var close = '<button class="dw-close" type="button" aria-label="Close inspector"><svg viewBox="0 0 12 12"><path d="M2 2l8 8M10 2l-8 8"/></svg></button>';

    if (node === "asset") {
      var tags = ['<span class="tag" style="color:var(--on-dark-2)">' + esc(a.dept) + "</span>"];
      if (f.offline) tags.push(st(f.offline14 ? "bad" : "warn", "GPS offline " + a.offlineDays + " d"));
      if (f.publicSim) tags.push(st("warn", "Public SIM"));
      if (f.reqConfig) tags.push(st("warn", "Requires configuration"));
      if (f.dup) tags.push(st("violet", "Duplicate driver"));
      if (f.noDriver) tags.push(st("neutral", "No driver"));
      if (!f.offline && !f.publicSim && !f.reqConfig && !f.dup && !f.noDriver) tags.push(st("ok", "Nothing pending"));
      head = '<div class="dw-eyebrow">Asset · BQ FLEET</div><div class="dw-title">' + esc(a.no) + '</div><div class="dw-sub">' + esc(a.maker + " " + a.model) + "</div><div class=\"dw-tags\">" + tags.join("") + "</div>";
      body += '<section class="dw-sec"><h3>Fleet details</h3>' + kv([["Plate", esc(a.plate), true], ["Model year", a.year], ["Type", cap(a.kind)]]) + "</section>";
      body += '<section class="dw-sec"><h3>Documents <small>expiry</small></h3><div class="docs">' + docRow("Registration", a.registrationExpiry) + docRow("MVPI", null) + (a.no.indexOf("007") === 0 ? docRow("Operation card", a.operationCardExpiry) : '<div class="doc"><span>Operation card</span><span class="mono">—</span>' + st("neutral", "Only 007- trucks") + "</div>") + "</div></section>";
      var drvHtml;
      if (a.driver) {
        drvHtml = '<div class="person"><span class="person__av">' + initials(a.driver.name) + '</span><span><div class="person__name">' + esc(a.driver.name) + '</div><div class="person__meta"><span class="mono">' + a.driver.badge + "</span> · " + esc(a.driver.position) + "</div></span>" + (f.dup ? '<button class="btn btn--small btn--ghost-dark" type="button" data-trace-badge="' + a.driver.badge + '">Resolve</button>' : "") + "</div>" +
          '<div class="dw-line"><span>Set by</span><b>' + esc(m.driverSetBy) + " · " + fd(m.driverSetOn) + "</b></div>";
      } else {
        drvHtml = '<div class="person"><span class="person__av">—</span><span><div class="person__name">No driver</div><div class="person__meta">' + (a.driverEnded ? "Assignment ended by " + esc(a.driverEnded.by) + " · " + esc(a.driverEnded.fms) : "GPS asset without a driver") + "</div></span></div>";
      }
      drvHtml += '<div class="dw-line"><span>Previous driver</span><b>' + (a.driverEnded ? esc(a.driverEnded.name) + ' <span class="mono">' + a.driverEnded.badge + "</span> · until " + fdShort(a.driverEnded.at) : m.prevDriver ? esc(m.prevDriver.name) + ' <span class="mono">' + m.prevDriver.badge + "</span> · until " + fdShort(m.prevDriver.until) : "None on record") + "</b></div>";
      body += '<section class="dw-sec"><h3>Department &amp; driver</h3><div class="dw-line" style="margin:0 0 10px"><span>Department / project</span><b>' + esc(a.dept) + " · set by " + esc(m.deptSetBy) + " " + fdShort(m.deptSetOn) + "</b></div>" + drvHtml + "</section>";
      var ops = operations(a), shown = ops.slice(0, 4);
      body += '<section class="dw-sec"><h3>Operations history <small>' + ops.length + " operation" + (ops.length === 1 ? "" : "s") + '</small></h3><ol class="tl">' + shown.map(function (o) {
        var s = o.status === "waiting" ? st("warn", "Waiting for review") : o.status === "rejected" ? st("bad", "Rejected") : st("ok", "Approved" + (o.by ? " · " + o.by : ""));
        return '<li class="is-' + o.status + '"><div class="tl__top"><b>' + esc(o.cat) + " · " + esc(o.op) + "</b><time>" + o.at + '</time></div><div class="tl__meta"><span>' + esc(o.tech) + "</span>" + s + (o.offline ? "<span>recorded offline, sent later</span>" : "") + (o.note ? "<span>" + esc(o.note) + "</span>" : "") + "</div></li>";
      }).join("") + (ops.length > shown.length ? '<li><div class="tl__meta">+ ' + (ops.length - shown.length) + " earlier</div></li>" : "") + "</ol></section>";
      var dh = devicesHistory(a);
      body += '<section class="dw-sec"><h3>Devices history <small>from – to</small></h3><div class="dh">' + (dh.length ? dh.map(function (r) {
        return '<div class="dh__row' + (r.old ? " is-old" : "") + '"' + (r.reason ? ' title="' + esc(r.reason) + '"' : "") + '><span class="dh__type">' + r.type + '</span><span class="dh__id">' + r.id + '</span><span class="dh__span">' + fdShort(r.from) + " – " + (r.to ? fdShort(r.to) : '<span class="now">now</span>') + "</span></div>";
      }).join("") : '<div class="dh__row"><span class="dh__type">—</span><span>No devices on record</span><span></span></div>') + "</div></section>";
    } else if (node === "gps" || node === "dashcam") {
      var isG = node === "gps", d = isG ? a.gps : a.dashcam, label = isG ? "GPS device" : "Dashcam";
      if (!d) { head = '<div class="dw-eyebrow">' + label + '</div><div class="dw-title dw-title--text">Not installed</div><div class="dw-sub">' + (isG ? "Install a GPS first: a Dashcam or weight sensor needs a GPS on the asset." : "A Dashcam can be submitted together with a GPS installation that is still waiting; the GPS is approved first.") + "</div>"; }
      else {
        head = '<div class="dw-eyebrow">' + label + " · Installed</div><div class=\"dw-title\">" + esc(d.imei) + '</div><div class="dw-sub">IMEI' + (isG ? "" : " · serial " + esc(d.serial)) + '</div><div class="dw-tags">' + (d.configured ? st("ok", "Configured") : st("warn", "Requires configuration")) + (isG && a.offlineDays ? st(a.offlineDays > 14 ? "bad" : "warn", "Offline " + a.offlineDays + " d") : "") + "</div>";
        body += '<section class="dw-sec"><h3>Installation</h3>' + kv([["Installed on", fd(d.installedOn)], ["Technician", esc(d.technician)], ["Asset", esc(a.no), true], isG ? ["Operation ref", esc(d.tx), true] : ["AI camera", d.ai ? esc(d.ai) : "Not fitted", !!d.ai], ["Inventory status", "Installed"], ["Location", "On asset " + esc(a.no)]]) + "</section>";
        body += '<section class="dw-sec"><h3>Its SIM</h3>' + kv([["ICCID", esc(grp(d.sim.iccid)), true, "wide"], ["Profile", esc(d.sim.profile)], ["Provider", esc(d.sim.providerStatus)], ["Usage", d.sim.usagePct + " %"]]) + '<div class="dw-actions"><button class="btn btn--small btn--ghost-dark" type="button" data-goto="' + (isG ? "gpsSim" : "dcSim") + '">Inspect SIM</button><button class="btn btn--small btn--ghost-dark" type="button" data-trace-id="' + d.imei + '">Trace this IMEI</button></div></section>';
        if (isG && a.offlineDays) body += '<section class="dw-sec"><h3>Offline GPS</h3>' + kv([["Offline since", fd(isoAdd(-a.offlineDays))], ["Days", a.offlineDays], ["Close as", "Back online / GPS removed"]]) + "</section>";
        if (isG && a.history.length) body += '<section class="dw-sec"><h3>Replaced device</h3>' + kv([["Previous IMEI", esc(a.history[0].imei), true, "wide"], ["From – to", fdShort(a.history[0].from) + " – " + fdShort(a.history[0].to)], ["Reason", esc(a.history[0].reason), false, "wide"]], 2) + "</section>";
      }
    } else if (node === "gpsSim" || node === "dcSim") {
      var g2 = node === "gpsSim", sim = g2 ? a.gps.sim : a.dashcam.sim;
      head = '<div class="dw-eyebrow">SIM · ' + (g2 ? "in GPS" : "in Dashcam") + '</div><div class="dw-title" style="font-size:18px">' + esc(grp(sim.iccid)) + '</div><div class="dw-sub">ICCID</div><div class="dw-tags">' + (sim.profile === "Public" ? st("warn", "Public profile") : st("ok", "M2MLight")) + (sim.providerStatus === "Active" ? st("ok", "Provider: Active") : st("bad", "Provider: Inactive")) + "</div>";
      body += '<section class="dw-sec"><h3>SIM card</h3>' + kv([["MSISDN", esc(sim.msisdn), true, "wide"], ["Profile", esc(sim.profile)], ["Status", sim.profile === "Public" ? "Public" : "Installed"], ["Provider status", esc(sim.providerStatus)]]) + "</section>";
      body += '<section class="dw-sec"><h3>Usage <small>monthly allowance ' + (g2 ? "10 MB (GPS)" : "10 GB (Dashcam)") + "</small></h3>" + usageBlock(sim, g2 ? "GPS" : "Dashcam") + "</section>";
      if (sim.profile === "Public") body += '<section class="dw-sec"><h3>Public SIM rule</h3><div class="rule" style="margin-top:0"><b>A Public SIM must be replaced.</b> After the SIM replacement is approved it goes to a cancellation batch.</div><div class="batch-steps"><span class="is-on">Draft</span><span>Exported</span><span>Sent to IOT</span><span>Confirmed</span></div><div class="dw-line"><span>Open batch</span><b class="mono">' + S.batches[0].no + " · " + S.batches[0].sims + " SIMs</b></div></section>";
      body += '<section class="dw-sec"><h3>Connected to</h3>' + kv([[g2 ? "GPS IMEI" : "Dashcam IMEI", esc(g2 ? a.gps.imei : a.dashcam.imei), true, "wide"], ["Asset", esc(a.no), true], ["Since", fd(g2 ? a.gps.installedOn : a.dashcam.installedOn)]], 2) + '<div class="dw-actions"><button class="btn btn--small btn--ghost-dark" type="button" data-trace-id="' + sim.iccid + '">Trace this ICCID</button></div></section>';
    } else if (node === "ai") {
      var dcc = a.dashcam;
      head = '<div class="dw-eyebrow">AI camera</div><div class="dw-title">' + esc(dcc.ai || "Not fitted") + '</div><div class="dw-sub">Fitted with the Dashcam ' + esc(dcc.serial) + "</div>";
      body += '<section class="dw-sec"><h3>Fitting</h3>' + kv([["Fitted on", fd(dcc.installedOn)], ["Technician", esc(dcc.technician)], ["Dashcam IMEI", esc(dcc.imei), true, "wide"]]) + '<div class="rule">An AI camera is fitted with a Dashcam. Changing it is its own operation type: <b>Replace AI camera</b>.</div></section>';
    } else if (node === "weight" || node === "pwas") {
      var isW = node === "weight", on = isW ? a.weightSensor : a.pwas;
      head = '<div class="dw-eyebrow">' + (isW ? "Weight sensor" : "PWAS") + '</div><div class="dw-title dw-title--text">' + (on ? "Installed" : "Not installed") + '</div><div class="dw-sub">' + esc(a.no) + "</div>";
      body += '<section class="dw-sec"><h3>Rule</h3><div class="rule" style="margin-top:0">' + (isW ? "A weight sensor needs a GPS on the asset. It may be submitted together with a GPS installation that is still waiting; the GPS is approved first." : "PWAS is recorded with its model. The sample data only says whether one is fitted.") + "</div></section>";
      body += '<section class="dw-sec"><h3>Operations</h3>' + kv([["Category", isW ? "Weight sensor" : "PWAS"], ["Types", "Installation · Removal · Maintenance", false, "wide"]], 2) + "</section>";
    } else if (node === "driver") {
      if (a.driver) {
        var others = BADGES[a.driver.badge].filter(function (o) { return o !== a; });
        head = '<div class="dw-eyebrow">Driver · employee</div><div class="dw-title dw-title--text">' + esc(a.driver.name) + '</div><div class="dw-sub"><span class="mono">' + a.driver.badge + "</span> · " + esc(a.driver.position) + '</div><div class="dw-tags">' + (others.length ? st("violet", "Duplicate driver · " + (others.length + 1) + " assets") : st("ok", "One asset")) + "</div>";
        body += '<section class="dw-sec"><h3>Assignment</h3>' + kv([["Asset", esc(a.no), true], ["Set by", esc(m.driverSetBy)], ["Since", fd(m.driverSetOn)], ["Previous driver", m.prevDriver ? esc(m.prevDriver.name) + ' <span class="mono">' + m.prevDriver.badge + "</span>" : "None on record", false, "wide"]]) + "</section>";
        if (others.length) body += '<section class="dw-sec"><h3>Also assigned to</h3>' + others.map(function (o) { return '<div class="dw-line"><span class="mono" style="color:var(--on-dark)">' + o.no + "</span><b>" + esc(o.dept) + "</b></div>"; }).join("") + '<div class="rule">Duplicate Drivers: move the driver to one asset (the other assignment ends and an FMS update is created) or keep both.</div><div class="dw-actions"><button class="btn btn--small btn--accent" type="button" data-trace-badge="' + a.driver.badge + '">Resolve in Trace</button></div></section>';
        body += '<section class="dw-sec"><h3>Changing the driver</h3><div class="rule" style="margin-top:0">Operators can change an asset\'s driver. Each change creates an <b>FMS update</b> that someone confirms after re-entering it in the FMS.</div></section>';
      } else {
        head = '<div class="dw-eyebrow">Driver</div><div class="dw-title dw-title--text">No driver</div><div class="dw-sub">' + (a.driverEnded ? "Ended by " + esc(a.driverEnded.by) + " on " + fd(a.driverEnded.at) : "This GPS asset has no driver set.") + "</div>";
        body += '<section class="dw-sec"><h3>Next action</h3><div class="rule" style="margin-top:0">Set a driver from Employees (or AI Lookup). The change creates an FMS update.</div></section>';
      }
    } else if (node === "dept") {
      var bd = S.byDept.filter(function (b) { return b.name === a.dept; })[0];
      head = '<div class="dw-eyebrow">Department / project · ' + a.deptCode + '</div><div class="dw-title dw-title--text">' + esc(a.dept) + '</div><div class="dw-sub">Set by ' + esc(m.deptSetBy) + " on " + fd(m.deptSetOn) + "</div>";
      body += '<section class="dw-sec"><h3>In this department</h3>' + kv([["Assets", bd.assets], ["GPS", bd.gps], ["Dashcam", bd.dashcam], ["Offline", bd.offline], ["Public SIM", bd.publicSim], ["No driver", bd.noDriver]]) + '<div class="dw-actions"><button class="btn btn--small btn--ghost-dark" type="button" data-filter-dept="' + esc(a.dept) + '">List them here</button><button class="btn btn--small btn--ghost-dark" type="button" data-focus-dept="' + esc(a.dept) + '">Show in Constellation</button></div></section>';
      body += '<section class="dw-sec"><h3>Changing the department</h3><div class="rule" style="margin-top:0">Operators can move an asset to another department / project. The change creates an FMS update (e.g. <span class="mono">FMS-0229 · Facility → Logistics</span>).</div></section>';
    } else if (node === "tech") {
      var lt = lastTech(a), mine = operations(a).filter(function (o) { return o.tech === lt.tech; });
      head = '<div class="dw-eyebrow">Technician</div><div class="dw-title dw-title--text">' + esc(lt.tech) + '</div><div class="dw-sub">Last operation on ' + esc(a.no) + ": " + esc(lt.cat + " · " + lt.op) + "</div>";
      body += '<section class="dw-sec"><h3>On this asset</h3><ol class="tl">' + mine.map(function (o) { return '<li class="is-' + o.status + '"><div class="tl__top"><b>' + esc(o.cat + " · " + o.op) + "</b><time>" + o.at + "</time></div></li>"; }).join("") + "</ol></section>";
      body += '<section class="dw-sec"><h3>How technicians work</h3><div class="rule" style="margin-top:0">Technicians do not sign in. They submit through the shared phone form (works offline); each submission is an operation that waits for approval.</div></section>';
    } else if (node.indexOf("hist") === 0) {
      var h = a.history[+node.slice(4)];
      head = '<div class="dw-eyebrow">Previous ' + h.type + ' · removed</div><div class="dw-title">' + esc(h.imei) + '</div><div class="dw-sub">IMEI</div>';
      body += '<section class="dw-sec"><h3>On this asset</h3>' + kv([["From", fd(h.from)], ["To", fd(h.to)], ["Reason", esc(h.reason), false, "wide"], ["Its SIM (ICCID)", esc(grp(h.iccid)), true, "wide"]]) + "</section>";
    }
    dw.innerHTML = '<div class="dw-head">' + crumbs + close + head + '</div><div class="dw-body">' + body + "</div>";
    dw.scrollTop = 0;
    dw.querySelector(".dw-close").onclick = exCloseDrawer;
  }
  $("#drawer").addEventListener("click", function (ev) {
    var t = ev.target.closest("[data-goto]"); if (t) { ex.node = t.dataset.goto; renderEgo(false); renderDrawer(); return; }
    var b = ev.target.closest("[data-trace-badge]"); if (b) { startTrace(b.dataset.traceBadge, true); location.hash = "workflow"; return; }
    var i = ev.target.closest("[data-trace-id]"); if (i) { startTrace(i.dataset.traceId, true); location.hash = "workflow"; return; }
    var fdp = ev.target.closest("[data-filter-dept]"); if (fdp) { ex.dept = fdp.dataset.filterDept; deptSel.value = ex.dept; renderList(); return; }
    var fc = ev.target.closest("[data-focus-dept]"); if (fc) { var c = CL.filter(function (x) { return x.d.name === fc.dataset.focusDept; })[0]; location.hash = "dashboard"; setTimeout(function () { if (c) cosFocus(c); else { var cc = null; void cc; } }, 60); }
  });

  /* ================================================================== 3 · TRACE & RESOLVE */
  var tr = { input: "", chain: null, timers: [], resolved: null, pending: null };
  var CHIPS = (function () {
    var dupA = ASSETS[68], b = ASSETS[78], c = ASSETS[106];
    var pub = ASSETS.filter(function (a) { return flags(a).publicSim && a.driver && !flags(a).dup; })[0];
    var off = ASSETS.filter(function (a) { return a.offlineDays > 14 && a.driver; })[0];
    return [
      { k: "ICCID · GPS SIM", id: dupA.gps.sim.iccid },
      { k: "Badge", id: b.driver.badge },
      { k: "IMEI · Dashcam", id: c.dashcam.imei },
      { k: "ICCID · Public SIM", id: pub.gps.sim.iccid },
      { k: "IMEI · offline GPS", id: off.gps.imei },
    ];
  })();
  $("#traceChips").innerHTML = CHIPS.map(function (c, i) { return '<button type="button" class="chip" data-chip="' + i + '" aria-pressed="false"><small>' + c.k + "</small><span>" + (c.id.length > 12 ? "…" + c.id.slice(-10) : c.id) + "</span></button>"; }).join("");
  $("#traceChips").addEventListener("click", function (ev) { var b = ev.target.closest("[data-chip]"); if (b) { startTrace(CHIPS[+b.dataset.chip].id, false); } });
  $("#traceInput").addEventListener("input", function () { $("#traceKind").textContent = detectKind(this.value); });
  $("#traceForm").addEventListener("submit", function (ev) { ev.preventDefault(); startTrace($("#traceInput").value.trim(), false); });

  function resolveId(q) {
    q = (q || "").replace(/\s+/g, "");
    if (!q) return null;
    for (var i = 0; i < ASSETS.length; i++) {
      var a = ASSETS[i];
      if (a.no === q) return { a: a, at: 2, via: "Asset number" };
      if (a.gps && a.gps.sim.iccid === q) return { a: a, at: 0, dev: "gps", via: "ICCID" };
      if (a.dashcam && a.dashcam.sim.iccid === q) return { a: a, at: 0, dev: "dashcam", via: "ICCID" };
      if (a.gps && a.gps.imei === q) return { a: a, at: 1, dev: "gps", via: "IMEI" };
      if (a.dashcam && a.dashcam.imei === q) return { a: a, at: 1, dev: "dashcam", via: "IMEI" };
    }
    if (BADGES[q]) return { a: BADGES[q][0], at: 3, via: "Driver badge" };
    // ended assignments still resolve by badge (sample state)
    var ended = ASSETS.filter(function (a) { return a.driverEnded && a.driverEnded.badge === q; })[0];
    if (ended) return null;
    var s = search(q, 1)[0];
    if (s) return resolveId(s.kind === "badge" ? s.id : s.id);
    return null;
  }

  function startTrace(id, deferred) {
    if (!id) id = CHIPS[0].id;
    tr.input = id; tr.resolved = null;
    $("#traceInput").value = id; $("#traceKind").textContent = detectKind(id);
    $$("#traceChips .chip").forEach(function (c) { c.setAttribute("aria-pressed", String(CHIPS[+c.dataset.chip].id === id)); });
    if (deferred && current !== "workflow") { tr.pending = true; return; }
    runTrace();
  }

  function chainFor(r) {
    var a = r.a, devKind = r.dev || (a.gps ? "gps" : a.dashcam ? "dashcam" : "gps");
    var dev = devKind === "gps" ? a.gps : a.dashcam;
    var f = flags(a);
    var nodes = [
      { key: "sim", icon: "sim", title: (devKind === "gps" ? "GPS" : "Dashcam") + " SIM", id: dev ? "…" + dev.sim.iccid.slice(-9) : "—", full: dev ? dev.sim.iccid : "", sub: dev ? dev.sim.profile + " · " + dev.sim.providerStatus : "No SIM", none: !dev, flag: dev && dev.sim.profile === "Public" ? { t: "Public SIM — replace", k: "warn" } : null },
      { key: "dev", icon: devKind === "gps" ? "gps" : "dashcam", title: devKind === "gps" ? "GPS device" : "Dashcam", id: dev ? "…" + dev.imei.slice(-9) : "Not installed", full: dev ? dev.imei : "", sub: dev ? (dev.configured ? "Configured" : "Requires configuration") : "", none: !dev, flag: dev && !dev.configured ? { t: "Requires configuration", k: "warn" } : devKind === "gps" && a.offlineDays ? { t: "Offline " + a.offlineDays + " d", k: a.offlineDays > 14 ? "bad" : "warn" } : null },
      { key: "asset", icon: "asset", title: "Asset", id: a.no, full: a.no, sub: a.maker + " · " + a.plate },
      { key: "driver", icon: "driver", title: "Driver", id: a.driver ? a.driver.name : "No driver", full: a.driver ? a.driver.badge : "", sub: a.driver ? "Badge " + a.driver.badge : (a.gps ? "GPS asset, no driver" : ""), none: !a.driver, text: true, flag: f.dup ? { t: "On " + BADGES[a.driver.badge].length + " assets", k: "violet" } : !a.driver && a.gps ? { t: "No driver", k: "neutral" } : null },
      { key: "dept", icon: "dept", title: "Department", id: a.dept, full: a.dept, sub: "Code " + a.deptCode, text: true },
    ];
    var fork = null;
    if (f.dup) {
      var o = BADGES[a.driver.badge].filter(function (x) { return x !== a; })[0];
      var od = o.gps || o.dashcam;
      fork = { a: o, nodes: [
        { key: "sim", icon: "sim", title: "SIM", id: od ? "…" + od.sim.iccid.slice(-9) : "—", sub: od ? od.sim.profile : "", none: !od },
        { key: "dev", icon: o.gps ? "gps" : "dashcam", title: o.gps ? "GPS device" : "Dashcam", id: od ? "…" + od.imei.slice(-9) : "Not installed", sub: "", none: !od },
        { key: "asset", icon: "asset", title: "Second asset", id: o.no, sub: o.maker + " · " + o.plate },
        { key: "dept", icon: "dept", title: "Its department", id: o.dept, sub: "Code " + o.deptCode, text: true },
      ] };
    }
    return { a: a, at: r.at, via: r.via, nodes: nodes, fork: fork, devKind: devKind };
  }

  var TX = [70, 212, 354, 496, 638], TY = 300, TY2 = 590;
  function tNode(n, x, y, i, extra) {
    var r = n.key === "asset" ? 34 : 29, s = r / 15 * .74;
    var cls = "t-node" + (n.key === "asset" ? " is-asset" : "") + (n.none ? " is-dim" : "") + (extra || "");
    var lbl = '<g class="t-lbl" data-lbl="' + i + '"><text text-anchor="middle" style="paint-order:stroke;stroke:#edeeec;stroke-width:4px;stroke-linejoin:round">' +
      '<tspan class="t-title" x="' + x + '" y="' + (y + r + 19) + '">' + esc(n.title) + "</tspan>" +
      '<tspan class="t-id" x="' + x + '" y="' + (y + r + 36) + '"' + (n.text ? ' style="font-family:var(--ui);font-weight:600;font-size:13px"' : "") + ">" + esc(n.id) + "</tspan>" +
      (n.sub ? '<tspan class="t-sub" x="' + x + '" y="' + (y + r + 52) + '">' + esc(n.sub) + "</tspan>" : "") + "</text>" +
      (n.flag ? flagPill(n.flag, x, y + r + 62) : "") + "</g>";
    return '<g class="' + cls + '" data-tn="' + i + '"><circle class="t-disc" cx="' + x + '" cy="' + y + '" r="' + r + '"/>' +
      '<path class="t-icon" transform="translate(' + (x - 12 * s) + "," + (y - 12 * s) + ") scale(" + s + ')" d="' + iconPath(n.icon) + '"/></g>' + lbl;
  }
  function flagPill(fl, x, y) {
    var col = { warn: ["#d4b106", "#5d4d00", "#5d4d00"], bad: ["#fbe9e9", "#cc3434", "#a32626"], violet: ["#efedfc", "#6a5ae0", "#5141c9"], neutral: ["#f4f4f2", "#858c96", "#454b54"] }[fl.k];
    var w = fl.t.length * 5.9 + 26;
    x = Math.max(w / 2 + 4, x);
    var glyph = fl.k === "warn" ? '<path d="M' + (x - w / 2 + 9) + " " + (y + 4) + " l4.5 8 h-9Z\" fill=\"" + col[1] + '"/>' : fl.k === "bad" ? '<path d="M' + (x - w / 2 + 9) + " " + (y + 3.5) + ' l4.5 4.5 -4.5 4.5 -4.5 -4.5Z" fill="' + col[1] + '"/>' : '<circle cx="' + (x - w / 2 + 9) + '" cy="' + (y + 8) + '" r="3.6" fill="none" stroke="' + col[1] + '" stroke-width="1.6"/>';
    return '<rect x="' + (x - w / 2) + '" y="' + y + '" width="' + w + '" height="16" rx="8" fill="' + (fl.k === "warn" ? "#fbf3cf" : col[0]) + '" stroke="' + col[1] + '" stroke-width=".8"/>' + glyph +
      '<text x="' + (x - w / 2 + 17) + '" y="' + (y + 11.5) + '" class="t-flag" fill="' + col[2] + '">' + esc(fl.t) + "</text>";
  }
  var EDGE_LBL = ["in", "fitted on", "driven by", "works in"];

  function runTrace() {
    tr.timers.forEach(clearTimeout); tr.timers = [];
    var r = resolveId(tr.input);
    var svg = $("#traceSvg");
    if (!r) {
      svg.innerHTML = '<text x="354" y="300" text-anchor="middle" class="t-note">No SIM, device, asset or driver in the sample fleet matches “' + esc(tr.input) + '”.</text>';
      $("#traceLog").innerHTML = ""; renderResolve(null); return;
    }
    var ch = tr.chain = chainFor(r);
    var out = '<text class="t-banner" x="40" y="80">Path · matched on ' + esc(ch.via) + "</text>" +
      '<text class="t-head" x="40" y="112">' + esc(ch.nodes[1].title) + " → " + esc(ch.a.no) + " → " + esc(ch.a.driver ? ch.a.driver.name : "no driver") + " → " + esc(ch.a.dept) + "</text>" +
      '<text class="t-note" x="40" y="138">Each line is a stored relationship in 4S-OMS; nothing here is a live position.</text>';
    // base edges
    for (var i = 0; i < 4; i++) out += '<path class="t-edge" d="M' + TX[i] + " " + TY + " L" + TX[i + 1] + " " + TY + '"/>';
    for (i = 0; i < 4; i++) {
      var len = TX[i + 1] - TX[i];
      out += '<path class="t-edge-lit" data-te="' + i + '" d="M' + TX[i] + " " + TY + " L" + TX[i + 1] + " " + TY + '" style="stroke-dasharray:' + len + ";stroke-dashoffset:" + len + '"/>';
      out += '<g class="t-lbl" data-el="' + i + '"><rect class="t-edge-label-bg" x="' + ((TX[i] + TX[i + 1]) / 2 - 30) + '" y="' + (TY - 24) + '" width="60" height="14"/><text class="t-edge-label" x="' + (TX[i] + TX[i + 1]) / 2 + '" y="' + (TY - 13) + '" text-anchor="middle">' + EDGE_LBL[i] + "</text></g>";
    }
    // step numbers
    ch.nodes.forEach(function (n, i) { out += '<text class="t-step t-lbl" data-sn="' + i + '" x="' + TX[i] + '" y="' + (TY - 50) + '" text-anchor="middle">' + String(i + 1).padStart(2, "0") + (i === ch.at ? " · match" : "") + "</text>"; });
    if (ch.fork) {
      var fk = ch.fork;
      out += '<g class="t-lbl" data-fork="1"><line x1="40" x2="668" y1="' + (TY2 - 122) + '" y2="' + (TY2 - 122) + '" stroke="#d6d9d4" stroke-dasharray="2 4"/>' +
        '<text class="t-banner" x="40" y="' + (TY2 - 100) + '">Same driver, second asset</text>';
      out += '<path class="t-edge" d="M' + TX[0] + " " + TY2 + " L" + TX[2] + " " + TY2 + '"/>';
      out += '<path class="t-edge" d="M' + (TX[2] + 34) + " " + TY2 + " L" + (TX[4] - 29) + " " + TY2 + '"/>';
      out += '<rect class="t-edge-label-bg" x="' + (TX[3] - 32) + '" y="' + (TY2 - 7) + '" width="64" height="14"/><text class="t-edge-label" style="fill:var(--muted)" x="' + TX[3] + '" y="' + (TY2 + 4) + '" text-anchor="middle">department</text>';
      out += '<path class="t-edge-lit t-edge-dup" id="dupEdge" d="M' + (TX[3] - 27) + " " + (TY + 10) + " C" + (TX[3] - 66) + " " + (TY + 25) + " " + (TX[3] - 64) + " " + (TY + 80) + " " + (TX[3] - 64) + " " + (TY + 130) +
        " S" + (TX[2] + 56) + " " + (TY2 - 50) + " " + (TX[2] + 24) + " " + (TY2 - 24) + '"/>';
      out += '<g id="dupEdgeLabel"><text class="t-edge-label" x="' + (TX[3] - 44) + '" y="' + (TY2 - 66) + '">also drives · badge ' + esc(ch.a.driver.badge) + "</text></g>";
      fk.nodes.forEach(function (n, i) { out += tNode(n, TX[i === 3 ? 4 : i], TY2, "f" + i, i < 2 ? " is-dim" : ""); });
      out += "</g>";
    } else {
      // no conflict: show the rest of the asset's neighbourhood as a quiet tree under the asset
      var a0 = ch.a, extra = [];
      if (ch.devKind !== "gps" && a0.gps) extra.push({ key: "x", icon: "gps", title: "GPS", id: "…" + a0.gps.imei.slice(-9), sub: a0.gps.configured ? "Configured" : "Requires configuration" });
      if (ch.devKind !== "dashcam" && a0.dashcam) extra.push({ key: "x", icon: "dashcam", title: "Dashcam", id: a0.dashcam.serial, sub: "SIM …" + a0.dashcam.sim.iccid.slice(-6) });
      if (a0.dashcam && a0.dashcam.ai) extra.push({ key: "x", icon: "ai", title: "AI camera", id: a0.dashcam.ai, sub: "with the Dashcam" });
      if (a0.weightSensor) extra.push({ key: "x", icon: "weight", title: "Weight sensor", id: "Installed", text: true });
      if (a0.pwas) extra.push({ key: "x", icon: "pwas", title: "PWAS", id: "Installed", text: true });
      a0.history.forEach(function (h) { extra.push({ key: "x", icon: "history", title: "Previous " + h.type, id: "…" + h.imei.slice(-9), sub: fdShort(h.from) + " – " + fdShort(h.to) }); });
      if (!extra.length) extra.push({ key: "x", icon: "asset", title: "Nothing else", id: "No other equipment", text: true, none: true });
      extra = extra.slice(0, 5);
      var xs = extra.length === 1 ? [TX[2]] : extra.map(function (_, i) { return TX[0] + i * (TX[4] - TX[0]) / Math.max(4, extra.length - 1); });
      if (extra.length < 5) { var off = TX[2] - (xs[0] + xs[xs.length - 1]) / 2; xs = xs.map(function (x) { return x + off; }); }
      var busY = TY2 - 64;
      out += '<g class="t-lbl" data-fork="1"><line x1="40" x2="668" y1="' + (TY2 - 122) + '" y2="' + (TY2 - 122) + '" stroke="#d6d9d4" stroke-dasharray="2 4"/>' +
        '<text class="t-banner" x="40" y="' + (TY2 - 100) + '">Also on ' + esc(a0.no) + "</text>" +
        '<path class="t-edge" d="M' + TX[2] + " " + (TY + 96) + " V" + busY + (xs.length > 1 ? " M" + xs[0] + " " + busY + " H" + xs[xs.length - 1] : "") + '"/>';
      xs.forEach(function (x) { out += '<path class="t-edge" d="M' + x + " " + busY + " V" + (TY2 - 29) + '"/>'; });
      extra.forEach(function (n, i) { out += tNode(n, xs[i], TY2, "x" + i, n.none ? " is-dim" : ""); });
      out += "</g>";
      ch.extra = extra;
    }
    ch.nodes.forEach(function (n, i) { out += tNode(n, TX[i], TY, i, i === ch.at ? " is-match" : ""); });
    svg.innerHTML = out;
    // log
    var log = ch.nodes.map(function (n, i) {
      return '<li data-log="' + i + '"' + (n.flag ? ' class="is-flagcand"' : "") + "><span><b>" + esc(n.title) + (i === ch.at ? " · matched" : "") + '</b><span class="' + (n.text ? "" : "mono") + '">' + esc(n.full || n.id) + "</span>" + (n.flag ? "<br>" + st(n.flag.k, n.flag.t) : "") + "</span></li>";
    });
    if (ch.fork) log.push('<li data-log="fork"><span><b>Duplicate driver found</b><span>' + esc(ch.a.driver.name) + ' is also the driver of <span class="mono">' + ch.fork.a.no + "</span> (" + esc(ch.fork.a.dept) + ")</span></span></li>");
    $("#traceLog").innerHTML = log.join("");
    renderResolve(null);
    // reveal order: match first, then outwards
    var order = [ch.at], lo = ch.at - 1, hi = ch.at + 1;
    while (lo >= 0 || hi <= 4) { if (hi <= 4) order.push(hi++); if (lo >= 0) order.push(lo--); }
    var lit = {}, STEP = RM ? 0 : 165;
    function light(i) {
      lit[i] = true;
      var g = svg.querySelector('[data-tn="' + i + '"]'); if (g) g.classList.add("is-lit");
      [svg.querySelector('[data-lbl="' + i + '"]'), svg.querySelector('[data-sn="' + i + '"]')].forEach(function (x) { if (x) x.classList.add("is-on"); });
      var li = $('#traceLog [data-log="' + i + '"]'); if (li) li.classList.add("is-on");
      [i - 1, i].forEach(function (e) {
        if (e < 0 || e > 3 || !lit[e] || !lit[e + 1]) return;
        var p = svg.querySelector('[data-te="' + e + '"]'); if (p) { p.style.transition = RM ? "none" : "stroke-dashoffset 160ms ease-out"; p.style.strokeDashoffset = 0; }
        var l = svg.querySelector('[data-el="' + e + '"]'); if (l) l.classList.add("is-on");
      });
    }
    order.forEach(function (i, k) { if (RM) light(i); else tr.timers.push(setTimeout(function () { light(i); }, 80 + k * STEP)); });
    function finish() {
      if (ch.fork) {
        var fg = svg.querySelector('[data-fork="1"]'); if (fg) fg.classList.add("is-on");
        ch.fork.nodes.forEach(function (n, i) { var x = svg.querySelector('[data-lbl="f' + i + '"]'); if (x) x.classList.add("is-on"); });
        var fa = svg.querySelector('[data-tn="f2"]'); if (fa) fa.classList.add("is-lit");
        var li = $('#traceLog [data-log="fork"]'); if (li) li.classList.add("is-on", "is-flag");
      } else {
        var fx = svg.querySelector('[data-fork="1"]'); if (fx) fx.classList.add("is-on");
        (ch.extra || []).forEach(function (n, i) { var x = svg.querySelector('[data-lbl="x' + i + '"]'); if (x) x.classList.add("is-on"); });
      }
      renderResolve(ch);
    }
    if (RM) finish(); else tr.timers.push(setTimeout(finish, 80 + order.length * STEP + 60));
  }

  function renderResolve(ch) {
    var dk = $("#resolve");
    if (!ch) { dk.innerHTML = '<div class="dk-eyebrow">Resolution</div><p class="rs-text" style="margin-top:12px">Tracing…</p>'; return; }
    var a = ch.a;
    if (!ch.fork && !tr.resolved) {
      var issues = ch.nodes.filter(function (n) { return n.flag; });
      dk.innerHTML = '<div class="dk-eyebrow">Resolution <em>sample state</em></div><div class="rs-title">' + (issues.length ? issues.length + " thing" + (issues.length > 1 ? "s" : "") + " to act on" : "No conflicts on this path") + '</div><p class="rs-text">' +
        (issues.length ? "Found while tracing. Each one has its own place in the product:" : "The SIM, device, asset, driver and department are consistent. Nothing waits on this path.") + "</p>" +
        '<ul class="rs-list" style="margin-top:14px">' + issues.map(function (n) {
          var next = n.flag.t.indexOf("Public") === 0 ? "Submit a SIM replacement; the old SIM goes to cancellation batch " + S.batches[0].no : n.flag.t.indexOf("Requires") === 0 ? "Configure the device, then confirm the FMS update" : n.flag.t.indexOf("Offline") === 0 ? "Offline GPS: close as Back online (with the fix) or GPS removed" : n.flag.t === "No driver" ? "Set a driver on the asset; an FMS update is created" : "";
          return "<li><span>" + esc(n.title) + "</span><span>" + st(n.flag.k, n.flag.t) + "<br>" + esc(next) + "</span></li>";
        }).join("") + "</ul>" + pathSummary(ch) +
        '<div class="dw-actions"><button class="btn btn--small btn--ghost-dark" type="button" data-open-asset="' + a.no + '">Open ' + a.no + " in Explorer</button></div>";
      return;
    }
    var badge = a.driver ? a.driver.badge : tr.resolved && tr.resolved.badge, name = a.driver ? a.driver.name : tr.resolved && tr.resolved.name;
    var A = ch.a, B = ch.fork ? ch.fork.a : tr.resolved.other;
    var opts = [
      { key: "A", t: 'Move the driver to <span class="mono">' + A.no + "</span>", s: "Ends the assignment on " + B.no + " · FMS update created" },
      { key: "B", t: 'Move the driver to <span class="mono">' + B.no + "</span>", s: "Ends the assignment on " + A.no + " · FMS update created" },
      { key: "keep", t: "Keep both", s: "Stays listed as a duplicate driver" },
    ];
    var res = tr.resolved;
    var html = '<div class="dk-eyebrow">Duplicate Drivers <em>sample state</em></div>' +
      '<div class="rs-title">' + esc(name) + " drives 2 assets</div>" +
      '<p class="rs-text">A driver should be assigned to one asset. Choose which assignment stays: the other one ends, an FMS update is created and the asset\'s Driver card shows who removed it and when.</p>' +
      '<div class="rs-driver"><span class="person__av">' + initials(name) + '</span><span><div class="person__name">' + esc(name) + '</div><div class="person__meta"><span class="mono">' + badge + "</span> · " + esc((a.driver || res.drv).position) + "</div></span></div>" +
      opts.map(function (o) {
        return '<button type="button" class="rs-opt' + (res && res.key === o.key ? " is-chosen" : "") + '" data-opt="' + o.key + '"' + (res ? " disabled" : "") + "><b>" + o.t + "</b><span>" + esc(o.s) + '</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5"/></svg></button>';
      }).join("");
    if (res) {
      html += '<div class="rs-record"><h4><svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.2" fill="currentColor"/></svg>Applied · ' + res.time + "</h4>" +
        "<p>" + res.text + "</p><small>changed by " + esc(USER) + (res.fms ? " · FMS update created" : "") + "</small>" +
        '<ul class="rs-list">' + (res.fms ? '<li><span>FMS update</span><span><span class="mono">' + res.fms + "</span> · Driver change · " + res.ended + "</span></li>" : "") +
        '<li><span>Duplicate list</span><span>' + (res.key === "keep" ? "Still listed (kept on purpose)" : "Driver left the Duplicate Drivers list") + "</span></li>" +
        '<li><span>Audit log</span><span>Recorded with user and time</span></li></ul>' +
        '<div class="dw-actions"><button class="btn btn--small btn--ghost-dark" type="button" data-undo="1">Undo (sample)</button>' + (res.ended ? '<button class="btn btn--small btn--ghost-dark" type="button" data-open-asset="' + res.ended + '">Open ' + res.ended + "</button>" : "") + "</div></div>";
    }
    if (!res) html += pathSummary(ch);
    dk.innerHTML = html;
  }
  function pathSummary(ch) {
    return '<div class="dk-section"><div class="dk-section__head"><h2>Traced path</h2><small>' + esc(ch.via) + "</small></div>" +
      '<ul class="rs-list">' + ch.nodes.map(function (n) { return "<li><span>" + esc(n.title) + '</span><span class="' + (n.text ? "" : "mono") + '">' + esc(n.full || n.id) + "</span></li>"; }).join("") + "</ul></div>";
  }

  $("#resolve").addEventListener("click", function (ev) {
    var o = ev.target.closest("[data-opt]"); if (o && !o.disabled) { applyResolution(o.dataset.opt); return; }
    var u = ev.target.closest("[data-undo]"); if (u) { undoResolution(); return; }
    var oa = ev.target.closest("[data-open-asset]"); if (oa) { exSelect(BY_NO[oa.dataset.openAsset], "driver"); location.hash = "assets"; }
  });

  var FMS_SEQ = 232;
  function applyResolution(key) {
    var ch = tr.chain; if (!ch || !ch.fork) return;
    var A = ch.a, B = ch.fork.a, drv = Object.assign({}, A.driver);
    var keepOn = key === "A" ? A : key === "B" ? B : null, endOn = key === "A" ? B : key === "B" ? A : null;
    var time = "3 Dec 2026, 10:" + String(40 + (FMS_SEQ - 232) % 20).padStart(2, "0") + " (sample)";
    var res = { key: key, time: time, badge: drv.badge, name: drv.name, drv: drv, A: A, B: B, other: B };
    if (endOn) {
      res.fms = "FMS-0" + (FMS_SEQ++);
      res.ended = endOn.no;
      res.text = "Driver assignment on <span class=\"mono\">" + endOn.no + "</span> ended. " + esc(drv.name) + " stays on <span class=\"mono\">" + keepOn.no + "</span>.";
      res.endedAsset = endOn;
      endOn.driverEnded = { name: drv.name, badge: drv.badge, by: USER, at: "2026-12-03", fms: res.fms };
      endOn.driver = null;
    } else {
      res.text = "Both assignments kept. " + esc(drv.name) + " stays listed as a duplicate driver.";
    }
    tr.resolved = res;
    indexBadges();
    animateResolution(res);
    renderResolve(ch);
    if (cos.entered) placeClusterLabels(true);
  }
  function animateResolution(res) {
    var svg = $("#traceSvg"), dup = svg.querySelector("#dupEdge"), dupLbl = svg.querySelector("#dupEdgeLabel");
    var ch = tr.chain;
    if (res.key === "keep") {
      if (dup) { dup.classList.remove("t-edge-dup"); dup.style.strokeDasharray = "none"; }
      if (dupLbl) dupLbl.querySelector("text").textContent = "kept · listed as duplicate";
      return;
    }
    var cutEl = res.key === "A" ? dup : svg.querySelector('[data-te="2"]');
    if (cutEl) {
      cutEl.classList.add("t-edge-cut"); cutEl.style.transition = "none"; cutEl.style.strokeDashoffset = 0; cutEl.style.strokeDasharray = "3 5";
      cutEl.getBoundingClientRect();
      cutEl.style.transition = RM ? "none" : "opacity 420ms ease 220ms"; cutEl.style.opacity = 0;
    }
    if (res.key === "A") {
      if (dupLbl) dupLbl.querySelector("text").textContent = "assignment ended";
      var fa = svg.querySelector('[data-lbl="f2"] .t-sub'); if (fa) fa.textContent = ch.fork.a.dept + " · No driver now";
      var fn = svg.querySelector('[data-tn="f2"]'); if (fn) fn.classList.remove("is-lit");
    } else {
      // driver now belongs to B: the dashed link becomes the lit path, A loses its driver
      if (dup) { dup.classList.remove("t-edge-dup"); dup.style.strokeDasharray = "none"; }
      if (dupLbl) dupLbl.querySelector("text").textContent = "now the only assignment";
      var l2 = svg.querySelector('[data-el="2"] text'); if (l2) l2.textContent = "ended";
      var an = svg.querySelector('[data-lbl="2"] .t-sub'); if (an) an.textContent = "No driver now";
      var fl = svg.querySelector('[data-tn="f2"]'); if (fl) fl.classList.add("is-lit");
    }
    // driver node: one asset now (the "On 2 assets" pill fades)
    $$("#traceSvg [data-lbl='3'] rect, #traceSvg [data-lbl='3'] path, #traceSvg [data-lbl='3'] circle, #traceSvg [data-lbl='3'] .t-flag").forEach(function (x) { x.style.transition = "opacity .3s"; x.style.opacity = 0; });
    var li = $('#traceLog [data-log="fork"]'); if (li) li.innerHTML = "<span><b>Resolved</b><span>" + (res.ended ? "Assignment on " + res.ended + " ended · " + res.fms : "") + "</span></span>";
  }
  function undoResolution() {
    var res = tr.resolved; if (!res) return;
    if (res.endedAsset) { res.endedAsset.driver = { badge: res.drv.badge, name: res.drv.name, position: res.drv.position }; delete res.endedAsset.driverEnded; FMS_SEQ--; }
    tr.resolved = null; indexBadges();
    // put back original order of the chain: trace again from the same input
    runTrace();
    if (cos.entered) placeClusterLabels(true);
  }

  function enterWorkflow() {
    if (!tr.chain || tr.pending) { tr.pending = false; if (!tr.input) startTrace(CHIPS[0].id, false); else runTrace(); }
  }

  /* ------------------------------------------------------------------ boot */
  route();
})();
