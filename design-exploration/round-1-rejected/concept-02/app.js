/* 4S-OMS · Concept 02 · Spatial Command Center
   Plain JS, no dependencies, no network. All data comes from window.BQ_SAMPLE (fictional). */
(function () {
  "use strict";

  var S = window.BQ_SAMPLE;
  var TODAY = S.today; // 2026-12-03
  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ───────────── helpers ───────────── */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmtDate(iso) { if (!iso) return "—"; var p = iso.slice(0, 10).split("-"); return (+p[2]) + " " + MONTHS[+p[1] - 1] + " " + p[0]; }
  function fmtShort(iso) { var p = iso.slice(0, 10).split("-"); return (+p[2]) + " " + MONTHS[+p[1] - 1]; }
  function dayDiff(iso) { return Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(TODAY)) / 86400000); }
  function addDays(iso, n) { return new Date(Date.parse(iso.slice(0, 10)) + n * 86400000).toISOString().slice(0, 10); }
  function ago(min) { if (min < 60) return min + " min"; var h = Math.floor(min / 60), m = min % 60; return h + " h " + String(m).padStart(2, "0") + " m"; }
  function short(id, n) { return id.slice(0, 6) + "…" + id.slice(-(n || 4)); }
  function plural(n, w, ws) { return n + " " + (n === 1 ? w : (ws || w + "s")); }
  var ICON = {
    tri: '<svg class="ic bad" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.5 13 12.5H1z"/></svg>',
    dia: '<svg class="ic warn" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.8 12.2 7 7 12.2 1.8 7z"/></svg>',
    ring: '<svg class="ic neutral" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="4.6"/></svg>',
    info: '<svg class="ic info" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.2"/><path d="M7 6.2v3.6M7 4.2v.2"/></svg>',
    link: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M5 7 7 5M4.2 5.6 3 6.8a1.8 1.8 0 0 0 2.5 2.5l1.2-1.2M7.8 6.4 9 5.2A1.8 1.8 0 0 0 6.5 2.7L5.3 3.9"/></svg>',
    lock: '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2.5" y="5.5" width="7" height="5" rx="1"/><path d="M4 5.5V4a2 2 0 0 1 4 0v1.5"/></svg>',
    check: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.3 5 8.6 9.6 3.6"/></svg>',
    search: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.6"/><path d="M10.4 10.4 14 14"/></svg>',
    pin: '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.5"/><circle cx="7" cy="7" r="1.6"/></svg>',
  };
  var CAT_ICON = {
    "GPS": '<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="4.5"/><path d="M7 .8v2.4M7 10.8v2.4M.8 7h2.4M10.8 7h2.4"/></svg>',
    "Dashcam": '<svg viewBox="0 0 14 14"><rect x="1.5" y="3.5" width="8" height="7" rx="1"/><path d="m9.5 6 3-1.8v5.6l-3-1.8"/></svg>',
    "Weight sensor": '<svg viewBox="0 0 14 14"><path d="M2 11.5h10M3.5 11.5 5 4h4l1.5 7.5M7 4V2"/></svg>',
    "PWAS": '<svg viewBox="0 0 14 14"><path d="M7 1.5 12.5 12H1.5z"/><path d="M7 5.5v3"/></svg>',
  };

  /* ───────────── data model ───────────── */
  var ASSETS = S.assets;
  var BY_NO = {}; ASSETS.forEach(function (a, i) { a._i = i; BY_NO[a.no] = a; });
  var DEPT_STAT = {}; S.byDept.forEach(function (d) { DEPT_STAT[d.name] = d; });

  // Sites: map department names to approximate places. Positions are approximate on purpose.
  var SITES = [
    { id: "RT", dept: "Ras Tanura Project", name: "Ras Tanura", region: "Project · Eastern Province", place: "Ras Tanura · Eastern Province", anchor: "RT", call: [668, 70] },
    { id: "LG", dept: "Logistics", name: "Logistics", region: "HQ · Dammam", place: "Eastern Province HQ · Dammam", anchor: "DM", call: [668, 158] },
    { id: "FC", dept: "Facility", name: "Facility", region: "HQ · Dammam", place: "Eastern Province HQ · Dammam", anchor: "DM", call: [668, 246] },
    { id: "4S", dept: "4S", name: "4S", region: "HQ · Dammam", place: "Eastern Province HQ · Dammam", anchor: "DM", call: [668, 334] },
    { id: "JF", dept: "Jafurah Project", name: "Jafurah", region: "Project · Eastern Province", place: "Jafurah field · Eastern Province", anchor: "JF", call: [668, 440] },
    { id: "MG", dept: "MGS Project", name: "MGS Project", region: "Project · east of Riyadh (approx.)", place: "East of Riyadh · location approximate", anchor: "MG", call: [432, 448] },
    { id: "YB", dept: "Yanbu Project", name: "Yanbu", region: "Project · Red Sea coast", place: "Yanbu · Red Sea coast", anchor: "YB", call: [214, 250] },
  ];
  var SITE = {}; SITES.forEach(function (s) { SITE[s.id] = s; s.stat = DEPT_STAT[s.dept]; });
  function siteOfDept(dept) { for (var i = 0; i < SITES.length; i++) if (SITES[i].dept === dept) return SITES[i]; return SITES[0]; }
  function siteOfAsset(a) { return siteOfDept(a.dept); }

  function P(lon, lat) { return [(lon - 34.3) * 37.2, (32.5 - lat) * 40.5]; }
  var ANCHORS = {
    DM: { ll: [50.10, 26.43], label: "Dammam HQ", sites: ["LG", "FC", "4S"] },
    RT: { ll: [50.16, 26.64], label: "Ras Tanura", sites: ["RT"] },
    JF: { ll: [49.75, 25.35], label: "Jafurah", sites: ["JF"] },
    MG: { ll: [47.60, 24.90], label: "MGS Project (approx.)", sites: ["MG"] },
    YB: { ll: [38.06, 24.09], label: "Yanbu", sites: ["YB"] },
  };
  Object.keys(ANCHORS).forEach(function (k) { var a = ANCHORS[k]; a.xy = P(a.ll[0], a.ll[1]); });

  // Saudi Arabia, simplified hand-built outline (lon, lat). Approximate — low detail on purpose.
  var OUTLINE = [[34.95, 29.36], [35.8, 29.25], [36.07, 29.19], [36.5, 29.5], [36.75, 29.87], [37.5, 30.0], [37.67, 30.34], [38.0, 30.5], [37.0, 31.51], [38.0, 31.8], [39.2, 32.15], [40.4, 31.95], [41.44, 31.37], [42.08, 31.11], [43.5, 30.2], [44.72, 29.18], [46.4, 29.1], [47.46, 29.0], [47.71, 28.53], [48.42, 28.55], [48.8, 27.69], [49.3, 27.46], [49.47, 27.11], [50.15, 26.69], [50.21, 26.28], [50.11, 25.94], [50.24, 25.61], [50.53, 25.33], [50.66, 24.99], [50.81, 24.75], [51.11, 24.56], [51.39, 24.63], [51.58, 24.25], [51.62, 24.01], [52.0, 23.0], [55.0, 22.5], [55.67, 22.0], [55.21, 20.63], [55.0, 20.0], [52.0, 19.0], [49.12, 18.62], [48.18, 18.17], [47.47, 17.12], [47.0, 16.95], [46.75, 17.28], [46.37, 17.23], [45.4, 17.33], [45.22, 17.43], [44.06, 17.41], [43.79, 17.32], [43.38, 17.58], [43.12, 17.09], [42.78, 16.35], [42.65, 16.77], [42.35, 17.08], [42.27, 17.47], [41.75, 17.83], [41.22, 18.67], [40.94, 19.49], [40.25, 20.17], [39.8, 20.34], [39.14, 21.29], [39.02, 21.99], [39.07, 22.58], [38.49, 23.69], [38.02, 24.08], [37.48, 24.29], [37.15, 24.86], [37.21, 25.08], [36.93, 25.6], [36.64, 25.83], [36.25, 26.57], [35.64, 27.38], [35.13, 28.06], [34.63, 28.06], [34.79, 28.61], [34.83, 28.96]];

  // Duplicate driver badges
  var BADGES = {}; ASSETS.forEach(function (a) { if (a.driver) (BADGES[a.driver.badge] = BADGES[a.driver.badge] || []).push(a); });
  var DUP = {}; Object.keys(BADGES).forEach(function (b) { if (BADGES[b].length > 1) BADGES[b].forEach(function (a) { DUP[a.no] = b; }); });

  // Waiting approvals per asset (affects the "approved record")
  function waitingFor(a) { return state.wf.items.filter(function (x) { return x.assetNo === a.no && x.status === "waiting"; }); }
  function pendingNewGps(a) { return waitingFor(a).filter(function (x) { return x.category === "GPS" && x.operation === "New installation"; })[0]; }
  function pendingNewDc(a) { return waitingFor(a).filter(function (x) { return x.category === "Dashcam" && x.operation === "New installation"; })[0]; }
  function recGps(a) { return pendingNewGps(a) ? null : a.gps; }

  // Top SIM usage (stands in for the SIM Consumption week report: 3 SIMs ≥ 100 %)
  var SIM_TOP = ASSETS.filter(function (a) { return a.gps; }).slice().sort(function (x, y) { return y.gps.sim.usagePct - x.gps.sim.usagePct; }).slice(0, S.summary.simOver100);

  function issuesOf(a) {
    var out = [];
    var g = recGps(a);
    if (g && a.offlineDays > 0) out.push({ k: "offline", sev: "bad", t: "Offline GPS · " + plural(a.offlineDays, "day") });
    if (dayDiff(a.registrationExpiry) < 0) out.push({ k: "docs", sev: "bad", t: "Registration expired " + fmtDate(a.registrationExpiry) });
    if (g && g.sim.profile === "Public") out.push({ k: "public", sev: "warn", t: "Public SIM — replace" });
    if ((g && !g.configured) || (a.dashcam && !a.dashcam.configured)) out.push({ k: "config", sev: "warn", t: "Requires configuration" });
    if (g && !a.driver) out.push({ k: "nodriver", sev: "warn", t: "No driver" });
    if (DUP[a.no]) out.push({ k: "dup", sev: "warn", t: "Duplicate driver badge " + DUP[a.no] });
    return out;
  }
  var ISSUE_TYPES = [
    { k: "offline", t: "Offline GPS", sev: "bad" },
    { k: "docs", t: "Registration expired", sev: "bad" },
    { k: "public", t: "Public SIM", sev: "warn" },
    { k: "config", t: "Requires configuration", sev: "warn" },
    { k: "nodriver", t: "No driver", sev: "warn" },
    { k: "dup", t: "Duplicate driver", sev: "warn" },
  ];

  var KINDS = [
    { k: "truck", t: "Trucks", code: "007" }, { k: "tanker", t: "Water tankers", code: "005" }, { k: "bus", t: "Buses", code: "004" },
    { k: "pickup", t: "Pickups", code: "006" }, { k: "suv", t: "SUVs", code: "006" }, { k: "crane", t: "Mobile cranes", code: "003" },
    { k: "heavy", t: "Sidebooms", code: "002" }, { k: "trailer", t: "Low bed trailers", code: "008" },
  ];

  /* ───────────── state ───────────── */
  var state = {
    mode: "dashboard",
    site: null,
    queue: null,
    tlFocus: null,
    asset: null,
    search: "",
    dc: "all",
    issues: {},
    tab: "equipment",
    fmsExtra: 0,
    wf: {
      items: S.approvals.map(function (a) { return { ref: a.ref, src: a, asset: a.asset, assetNo: a.assetNo, category: a.category, operation: a.operation, status: "waiting", deferred: false }; }),
      sel: null, reasonOpen: false, err: "", tally: { approved: 0, rejected: 0, deferred: 0 }, flash: null,
    },
  };
  // default site: the one with most issues
  state.site = SITES.slice().sort(function (a, b) { return siteIssues(b) - siteIssues(a); })[0].id;
  function siteIssues(s) { return s.stat.offline + s.stat.publicSim + s.stat.noDriver; }
  function waitingItems() { return state.wf.items.filter(function (x) { return x.status === "waiting"; }); }

  /* ───────────── mission queues ───────────── */
  function assetsAt(siteId) { var d = SITE[siteId].dept; return ASSETS.filter(function (a) { return a.dept === d; }); }
  var QUEUES = [
    { id: "approvals", label: "Approvals", sev: "warn", act: "Triage", primary: true,
      count: function () { return waitingItems().length; },
      meta: function () { var w = waitingItems(); if (!w.length) return "Queue clear"; var o = Math.max.apply(null, w.map(function (x) { return x.src.submittedMinutesAgo; })); return "Oldest " + ago(o) + " · " + w.filter(function (x) { return x.src.offline; }).length + " recorded offline"; },
      items: function (sid) { return waitingItems().filter(function (x) { return siteOfAsset(x.asset).id === sid; }).map(function (x) { return { a: x.ref, b: x.category + " · " + x.operation, c: ago(x.src.submittedMinutesAgo) }; }); } },
    { id: "fms", label: "FMS Updates", sev: "warn", act: "Confirm",
      count: function () { return S.fms.length + state.fmsExtra; },
      meta: function () { return "Oldest " + plural(Math.max.apply(null, S.fms.map(function (f) { return f.ageDays; })), "day") + (state.fmsExtra ? " · +" + state.fmsExtra + " from triage" : " · re-enter, then confirm"); },
      items: function (sid) { return S.fms.filter(function (f) { return siteOfAsset(BY_NO[f.assetNo]).id === sid; }).map(function (f) { return { a: f.ref, b: f.type + (f.what ? " (" + f.what + ")" : "") + " · " + f.assetNo, c: plural(f.ageDays, "day") }; }); } },
    { id: "offline", label: "Offline GPS", sev: "bad", act: "Review",
      count: function () { return S.summary.offlineGps; },
      meta: function () { return S.summary.offlineOver14 + " over 14 days · longest " + Math.max.apply(null, ASSETS.map(function (a) { return a.offlineDays; })) + " days"; },
      items: function (sid) { return assetsAt(sid).filter(function (a) { return a.offlineDays > 0; }).sort(function (x, y) { return y.offlineDays - x.offlineDays; }).map(function (a) { return { a: a.no, b: "IMEI " + short(a.gps.imei), c: "offline " + a.offlineDays + " d" }; }); } },
    { id: "public", label: "Public SIMs to replace", sev: "warn", act: "Replace",
      count: function () { return S.summary.publicSimsInstalled; },
      meta: function () { return "Then batch " + S.batches[0].no + " (" + S.batches[0].status + ")"; },
      items: function (sid) { return assetsAt(sid).filter(function (a) { return a.gps && a.gps.sim.profile === "Public"; }).map(function (a) { return { a: a.no, b: "ICCID " + short(a.gps.sim.iccid), c: "since " + fmtShort(a.gps.installedOn) }; }); } },
    { id: "sim", label: "SIM usage ≥ 100 %", sev: "warn", act: "Open",
      count: function () { return S.summary.simOver100; },
      meta: function () { return "Week 1 · 28 Nov – 1 Dec · " + S.summary.simOver80 + " at ≥ 80 %"; },
      items: function (sid) { return SIM_TOP.filter(function (a) { return siteOfAsset(a).id === sid; }).map(function (a) { return { a: a.no, b: "GPS SIM " + short(a.gps.sim.iccid), c: a.gps.sim.usagePct + " % of 10 MB" }; }); } },
    { id: "nodriver", label: "No driver", sev: "neutral", act: "Assign",
      count: function () { return S.summary.noDriver; },
      meta: function () { return "GPS fitted, no current driver"; },
      items: function (sid) { return assetsAt(sid).filter(function (a) { return a.gps && !a.driver; }).map(function (a) { return { a: a.no, b: a.maker + " " + a.model.toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); }), c: "" }; }); } },
    { id: "dup", label: "Duplicate drivers", sev: "warn", act: "Resolve",
      count: function () { return S.summary.duplicateDrivers; },
      meta: function () { return "Same badge on two assets"; },
      items: function (sid) { return assetsAt(sid).filter(function (a) { return DUP[a.no]; }).map(function (a) { return { a: a.no, b: "Badge " + DUP[a.no] + " · " + a.driver.name, c: "" }; }); } },
  ];
  var Q = {}; QUEUES.forEach(function (q) { Q[q.id] = q; });
  function queueAt(qid, sid) { return Q[qid].items(sid).length; }

  /* ───────────── map ───────────── */
  var svg = $("#map"), pinsEl = $("#pins"), stage = $("#stage");
  var FULL = { x: -8, y: -6, w: 916, h: 682 };
  var view = { x: 0, y: 0, w: 900, h: 700 }; // current viewBox
  var pins = [];

  function buildMap() {
    var parts = [];
    var g = "";
    for (var lon = 36; lon <= 56; lon += 2) { var a = P(lon, 33), b = P(lon, 15.5); g += "M" + a[0].toFixed(1) + " " + a[1].toFixed(1) + "V" + b[1].toFixed(1); }
    for (var lat = 16; lat <= 32; lat += 2) { var c = P(33.6, lat), d = P(57, lat); g += "M" + c[0].toFixed(1) + " " + c[1].toFixed(1) + "H" + d[0].toFixed(1); }
    parts.push('<path class="grat" d="' + g + '"/>');
    var d2 = OUTLINE.map(function (p, i) { var q = P(p[0], p[1]); return (i ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1); }).join("") + "Z";
    parts.push('<path class="land" d="' + d2 + '"/>');
    // leaders (dashboard). HQ trio shares one leader to a bracket.
    var dm = ANCHORS.DM.xy, bx = 622;
    parts.push('<path class="leader" data-l="DM" d="M' + dm[0] + " " + dm[1] + "H" + bx + '"/>');
    parts.push('<path class="bracket" d="M' + (bx) + " " + SITE.LG.call[1] + "V" + SITE["4S"].call[1] + "M" + bx + " " + SITE.LG.call[1] + "H668M" + bx + " " + SITE.FC.call[1] + "H668M" + bx + " " + SITE["4S"].call[1] + 'H668"/>');
    ["RT", "JF", "MG", "YB"].forEach(function (id) {
      var an = ANCHORS[SITE[id].anchor].xy, c2 = SITE[id].call;
      parts.push('<path class="leader" data-l="' + id + '" d="M' + an[0].toFixed(1) + " " + an[1].toFixed(1) + "L" + c2[0] + " " + c2[1] + '"/>');
    });
    svg.innerHTML = parts.join("");

    // HTML pins
    var html = [];
    function pin(x, y, inner, cls, attrs) { pins.push({ x: x, y: y }); html.push('<div class="' + cls + '" data-pin="' + (pins.length - 1) + '" ' + (attrs || "") + ">" + inner + "</div>"); }
    // graticule labels
    [18, 22, 26, 30].forEach(function (lat) { var q = P(34.3, lat); pin(q[0] - 2, q[1] - 7, lat + "°N", "lbl", ""); });
    [38, 42, 46].forEach(function (lon) { var q = P(lon, 16.1); pin(q[0] + 14, q[1] + 2, lon + "°E", "lbl", ""); });
    var seaR = P(37.3, 20.0); pin(seaR[0] - 30, seaR[1], "Red Sea", "lbl sea");
    var ry = P(46.72, 24.71); pin(ry[0], ry[1], '<span style="position:absolute;right:10px;top:-8px">Riyadh</span>', "refdot");
    var jd = P(39.17, 21.54); pin(jd[0], jd[1], '<span style="position:absolute;left:10px;top:-8px">Jeddah</span>', "refdot");
    pin(618, 142, "HQ · Dammam", "lbl hq");
    // stores (from inventory.locations): square + devices in stock; names in the tooltip, legend and inspector
    var st = S.inventory.locations;
    var dw = P(49.6, 26.1); pin(dw[0], dw[1], '<span class="slbl slbl-l">' + st[0].devices + "</span>", "storepin", 'title="' + esc(st[0].name) + '"');
    var ms = P(47.95, 24.6); pin(ms[0], ms[1], '<span class="slbl">' + st[2].devices + "</span>", "storepin", 'title="' + esc(st[2].name) + '"');
    var ys = P(38.55, 23.7); pin(ys[0], ys[1], '<span class="slbl">' + st[1].devices + "</span>", "storepin", 'title="' + esc(st[1].name) + '"');
    // anchors
    Object.keys(ANCHORS).forEach(function (k) {
      var an = ANCHORS[k];
      pin(an.xy[0], an.xy[1], '<span class="zl">' + esc(an.label) + "</span>", "anchorpin", 'data-anchor="' + k + '"');
    });
    // site callouts
    SITES.forEach(function (s) {
      pins.push({ x: s.call[0], y: s.call[1] });
      html.push('<button type="button" class="site" data-act="site" data-site="' + s.id + '" data-pin="' + (pins.length - 1) + '" aria-label="' + esc(s.name + ", " + s.stat.assets + " assets") + '">' +
        '<span class="qbadge" aria-hidden="true"></span>' + ringSVG(s) +
        '<span class="site-t"><span class="site-name">' + esc(s.name) + '</span><span class="site-num">' + s.stat.assets + "<small>assets</small></span>" +
        '<span class="site-sub">' + s.stat.gps + " GPS · " + s.stat.dashcam + ' DC · <span class="x">' + siteIssues(s) + " to act</span></span></span></button>");
    });
    pinsEl.innerHTML = html.join("");
  }

  function ringSVG(s) {
    var st = s.stat, C = 28, rG = 19.5, rD = 14, cG = 2 * Math.PI * rG, cD = 2 * Math.PI * rD;
    var fg = st.gps / st.assets, fd = st.dashcam / st.assets;
    var ticks = [];
    var kinds = [];
    for (var i = 0; i < st.offline; i++) kinds.push("off");
    for (i = 0; i < st.publicSim; i++) kinds.push("pub");
    for (i = 0; i < st.noDriver; i++) kinds.push("nod");
    var step = Math.min(9, 330 / Math.max(1, kinds.length));
    kinds.forEach(function (k, j) {
      var ang = (-90 + j * step + step / 2) * Math.PI / 180, r1 = 23.2, r2 = r1 + (k === "off" ? 5 : k === "pub" ? 3.8 : 2.6);
      ticks.push('<line class="tick ' + k + '" stroke-width="1.6" x1="' + (C + r1 * Math.cos(ang)).toFixed(2) + '" y1="' + (C + r1 * Math.sin(ang)).toFixed(2) + '" x2="' + (C + r2 * Math.cos(ang)).toFixed(2) + '" y2="' + (C + r2 * Math.sin(ang)).toFixed(2) + '"/>');
    });
    return '<svg class="ring-svg" viewBox="0 0 56 56" aria-hidden="true">' +
      '<circle cx="28" cy="28" r="28" fill="#0b1118"/>' +
      '<circle class="trk" cx="28" cy="28" r="' + rG + '" stroke-width="3.2"/>' +
      '<circle class="trk" cx="28" cy="28" r="' + rD + '" stroke-width="3.2"/>' +
      '<circle class="arc gps" cx="28" cy="28" r="' + rG + '" stroke-width="3.2" transform="rotate(-90 28 28)" stroke-dasharray="0 ' + cG.toFixed(2) + '" data-dash="' + (fg * cG).toFixed(2) + " " + cG.toFixed(2) + '"/>' +
      '<circle class="arc dc" cx="28" cy="28" r="' + rD + '" stroke-width="3.2" transform="rotate(-90 28 28)" stroke-dasharray="0 ' + cD.toFixed(2) + '" data-dash="' + (fd * cD).toFixed(2) + " " + cD.toFixed(2) + '"/>' +
      ticks.join("") +
      '<text class="ctr" x="28" y="28.5">' + s.id + "</text></svg>";
  }

  function stageSize() { return { W: stage.clientWidth, H: stage.clientHeight }; }
  function scaleOf(v) { var z = stageSize(); return z.W / v.w; }
  function applyView(v) {
    view = v;
    svg.setAttribute("viewBox", v.x.toFixed(2) + " " + v.y.toFixed(2) + " " + v.w.toFixed(2) + " " + v.h.toFixed(2));
    var s = scaleOf(v);
    $$("[data-pin]", pinsEl).forEach(function (el) {
      var p = pins[+el.getAttribute("data-pin")];
      el.style.left = ((p.x - v.x) * s).toFixed(1) + "px";
      el.style.top = ((p.y - v.y) * s).toFixed(1) + "px";
    });
  }
  function fullView() {
    var z = stageSize(), top = 92, bot = 40, side = 8;
    var s = Math.min((z.W - side * 2) / FULL.w, (z.H - top - bot) / FULL.h);
    var ox = (z.W - FULL.w * s) / 2, oy = top + ((z.H - top - bot) - FULL.h * s) / 2;
    return { x: FULL.x - ox / s, y: FULL.y - oy / s, w: z.W / s, h: z.H / s };
  }
  function zoomView(siteId, bandH, rx) {
    var z = stageSize(), an = ANCHORS[SITE[siteId].anchor].xy, s = 3.4;
    var ax = z.W * (rx || 0.66), ay = bandH * 0.5;
    return { x: an[0] - ax / s, y: an[1] - ay / s, w: z.W / s, h: z.H / s };
  }
  var animId = 0;
  function animateView(target, ms) {
    var from = { x: view.x, y: view.y, w: view.w, h: view.h };
    var id = ++animId;
    if (REDUCED || !ms) { applyView(target); return; }
    var t0 = performance.now();
    function ease(t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
    function step(now) {
      if (id !== animId) return;
      var t = Math.min(1, (now - t0) / ms), e = ease(t);
      // interpolate width geometrically for a steady zoom feel
      var w = from.w * Math.pow(target.w / from.w, e), k = (from.w === target.w) ? e : (w - from.w) / (target.w - from.w);
      applyView({ x: from.x + (target.x - from.x) * k, y: from.y + (target.y - from.y) * k, w: w, h: from.h * (w / from.w) });
      if (t < 1) requestAnimationFrame(step); else applyView(target);
    }
    requestAnimationFrame(step);
  }
  function targetView() {
    if (state.mode === "dashboard") return fullView();
    if (state.mode === "assets") return zoomView(state.site, 172);
    var it = curItem();
    return zoomView(it ? siteOfAsset(it.asset).id : state.site, 150, 0.8);
  }

  function paintMap() {
    var sel = state.site, q = state.queue;
    $$(".site", pinsEl).forEach(function (el) {
      var id = el.getAttribute("data-site");
      el.classList.toggle("sel", id === sel);
      el.setAttribute("aria-pressed", id === sel ? "true" : "false");
      var badge = $(".qbadge", el);
      if (q) {
        var n = queueAt(q, id);
        badge.textContent = n; badge.classList.toggle("on", true);
        el.classList.toggle("dim", n === 0);
      } else { badge.classList.remove("on"); el.classList.remove("dim"); }
      var tk = q === "offline" ? "off" : q === "public" ? "pub" : q === "nodriver" ? "nod" : null;
      $$(".tick", el).forEach(function (t) { t.classList.toggle("mute", !!q && (!tk || !t.classList.contains(tk))); });
    });
    var hotAnchor = SITE[sel].anchor;
    if (state.mode === "workflow" && curItem()) hotAnchor = siteOfAsset(curItem().asset).anchor;
    $$(".anchorpin", pinsEl).forEach(function (el) { el.classList.toggle("hot", el.getAttribute("data-anchor") === hotAnchor); });
    $$(".leader", svg).forEach(function (l) {
      var k = l.getAttribute("data-l");
      l.classList.toggle("hot", k === sel || (k === "DM" && SITE[sel].anchor === "DM"));
    });
    // draw ring arcs (segment transition)
    requestAnimationFrame(function () { $$(".arc", pinsEl).forEach(function (a) { a.setAttribute("stroke-dasharray", a.getAttribute("data-dash")); }); });
  }

  /* ───────────── glyphs ───────────── */
  function assetGlyph(a) {
    var g = recGps(a), d = a.dashcam, iss = issuesOf(a);
    var sev = iss.some(function (x) { return x.sev === "bad"; }) ? "bad" : iss.length ? "warn" : "";
    var out = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect class="tile ' + sev + '" x="1" y="1" width="38" height="38" rx="3"/>';
    if (g) {
      if (a.offlineDays > 0) out += '<circle cx="12" cy="13" r="5.5" fill="#ff5d61"/><path d="M9.6 10.6l4.8 4.8" stroke="#0b1118" stroke-width="1.6"/>';
      else if (!g.configured) out += '<circle cx="12" cy="13" r="4.7" fill="none" stroke="#6cb6ff" stroke-width="1.6" stroke-dasharray="2.2 1.6"/>';
      else out += '<circle cx="12" cy="13" r="5.5" fill="#6cb6ff"/>';
    } else if (pendingNewGps(a)) out += '<circle cx="12" cy="13" r="4.7" fill="none" stroke="#e5c540" stroke-width="1.6"/><path d="M12 10.5V13.4l1.8 1" stroke="#e5c540" stroke-width="1.3" fill="none"/>';
    else out += '<path d="M8 13h8" stroke="#3a4d63" stroke-width="1.6"/>';
    if (d) {
      out += d.configured ? '<rect x="23" y="8" width="10" height="10" rx="1" fill="#c3d0de"/>' : '<rect x="23.8" y="8.8" width="8.4" height="8.4" rx="1" fill="none" stroke="#c3d0de" stroke-width="1.6"/>';
      if (d.ai) out += '<circle cx="28" cy="13" r="2" fill="#0b1118"/>';
    } else out += '<path d="M24 13h8" stroke="#3a4d63" stroke-width="1.6"/>';
    out += '<rect x="7" y="27" width="11" height="4" rx="1" fill="' + (a.weightSensor ? "#9fb0c3" : "#22324a") + '"/>';
    out += '<path d="M23.5 31.5h10l-5-7.5z" fill="' + (a.pwas ? "#9fb0c3" : "#22324a") + '"/>';
    return out + "</svg>";
  }

  /* ───────────── rendering: shared ───────────── */
  var left = $("#left"), right = $("#right"), stageUi = $("#stageUi"), overlay = $("#overlay"), timeline = $("#timeline"), shell = $("#shell");

  function setMode(m, opts) {
    var prev = state.mode;
    state.mode = m;
    shell.setAttribute("data-mode", m);
    $$(".mode").forEach(function (a) { var on = a.getAttribute("data-mode") === m; a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    if (m === "workflow" && !state.wf.sel) { var w = orderedQueue(); state.wf.sel = w.length ? w[0].ref : null; }
    if (m === "assets" && (!state.asset || BY_NO[state.asset].dept !== SITE[state.site].dept)) state.asset = defaultAsset(state.site);
    renderAll();
    var first = prev === m && !(opts && opts.force);
    requestAnimationFrame(function () { animateView(targetView(), first ? 0 : 440); });
  }

  function renderAll() {
    $("#modeCount").textContent = waitingItems().length;
    $("#modeCount").style.display = waitingItems().length ? "" : "none";
    if (state.mode === "dashboard") { renderQueues(); renderInspector(); renderCommandUi(); renderTimeline(); overlay.innerHTML = ""; }
    else if (state.mode === "assets") { renderSectorLeft(); renderMatrix(); renderDossier(); stageUi.innerHTML = ""; }
    else { renderTriageQueue(); renderReview(); renderDecision(); stageUi.innerHTML = ""; }
    paintMap();
  }

  /* ───────────── COMMAND (dashboard) ───────────── */
  function renderQueues() {
    var html = '<div class="panel-h"><h2>Mission queues</h2><span class="micro">sample · static</span></div><div class="queues">';
    QUEUES.forEach(function (q) {
      var n = q.count();
      var per = SITES.map(function (s) { return queueAt(q.id, s.id); });
      var mx = Math.max.apply(null, per.concat([1]));
      var bars = per.map(function (v, i) { return '<i title="' + esc(SITES[i].name + ": " + v) + '"><b style="height:' + Math.round(v / mx * 100) + '%"></b></i>'; }).join("");
      var sevCls = q.sev === "bad" ? "bad" : q.sev === "warn" ? "warn" : "";
      html += '<div class="q' + (state.queue === q.id ? " on" : "") + '">' +
        '<button type="button" class="q-sel" data-act="queue" data-q="' + q.id + '" aria-pressed="' + (state.queue === q.id) + '" aria-label="Show ' + esc(q.label) + ' on the map"></button>' +
        '<span class="q-n ' + sevCls + '">' + n + "</span>" +
        '<span class="q-l"><i class="sev ' + q.sev + '" aria-hidden="true"></i>' + esc(q.label) + "</span>" +
        '<span class="q-m">' + esc(q.meta()) + "</span>" +
        '<span class="q-bar" aria-hidden="true">' + bars + "</span>" +
        '<button type="button" class="q-act' + (q.primary ? " primary" : "") + '" data-act="qgo" data-q="' + q.id + '">' + esc(q.act) + "</button></div>";
    });
    html += '</div><div class="left-foot"><span>Bars: share per site, ' + SITES.map(function (s) { return s.id; }).join(" ") + '</span><span><kbd>Esc</kbd> clear</span></div>';
    left.innerHTML = html;
  }

  function renderCommandUi() {
    var sm = S.summary;
    var figs = [[sm.assets, "Assets"], [sm.installedGps, "GPS"], [sm.installedDashcam, "Dashcam"], [sm.installedAiCamera, "AI camera"], [sm.installedWeightSensor, "Weight sensor"], [sm.installedPwas, "PWAS"], [sm.requiresConfiguration, "Require config.", "warn"]];
    var html = '<div class="readout"><div class="ttl"><h1>Fleet by site</h1><span class="micro">Installed equipment · snapshot 3 Dec 2026 16:00 · sample · static</span></div><div class="figs">' +
      figs.map(function (f) { return '<div class="fig ' + (f[2] || "") + '"><b>' + f[0] + "</b><span>" + f[1] + "</span></div>"; }).join("") + "</div></div>";
    if (state.queue) html += '<div class="filterchip">Showing <b>' + esc(Q[state.queue].label) + '</b> by site<button type="button" data-act="clearq">Clear <kbd>Esc</kbd></button></div>';
    html += '<div class="honesty">' + ICON.pin.replace("<svg", '<svg class="hp"') + "Approximate site locations · the system does not track vehicle positions</div>";
    html += '<div class="legend" aria-label="Glyph legend"><span class="micro">Site glyph</span><span><i class="l-gps"></i>Outer arc · GPS fitted</span><span><i class="l-off"></i>Tick · offline GPS</span><span><i class="l-dc"></i>Inner arc · Dashcam</span><span><i class="l-pub"></i>Tick · Public SIM</span><span><i class="l-store"></i>Store · devices in stock</span><span><i class="l-nod"></i>Tick · no driver</span></div>';
    stageUi.innerHTML = html;
  }

  function renderInspector() {
    var s = SITE[state.site], st = s.stat;
    var co = SITES.filter(function (x) { return x.anchor === s.anchor && x.id !== s.id; }).map(function (x) { return x.name; });
    var html = '<div class="insp-h"><div class="micro"><span>Situation · site ' + s.id + '</span><span>[ ] cycle</span></div><h2>' + esc(s.name) + '</h2><div class="place">' + esc(s.place) + (co.length ? " · with " + esc(co.join(", ")) : "") + "</div></div>";
    html += '<div class="bignums">' +
      '<div><span>Assets</span><b>' + st.assets + '</b><em>' + Math.round(st.assets / S.summary.assets * 100) + ' % of fleet</em></div>' +
      '<div><span>GPS</span><b>' + st.gps + '</b><div class="cov"><i style="width:' + (st.gps / st.assets * 100).toFixed(0) + '%"></i></div><em>' + Math.round(st.gps / st.assets * 100) + ' % fitted</em></div>' +
      '<div><span>Dashcam</span><b>' + st.dashcam + '</b><div class="cov dc"><i style="width:' + (st.dashcam / st.assets * 100).toFixed(0) + '%"></i></div><em>' + Math.round(st.dashcam / st.assets * 100) + ' % fitted</em></div></div>';
    var stIdx = { LG: 0, FC: 0, "4S": 0, RT: 0, JF: 0, MG: 2, YB: 1 }[s.id], store = S.inventory.locations[stIdx];
    html += '<div class="storeline"><i class="l-store"></i><span>' + (s.anchor === "DM" || s.id === "MG" || s.id === "YB" ? "Store" : "Nearest store") + ": <b>" + esc(store.name) + "</b></span><span>" + store.devices + " devices in stock</span></div>";
    html += '<div class="scroll">';
    if (state.queue) {
      var q = Q[state.queue], items = q.items(s.id);
      html += '<div class="sect"><h3 class="micro"><span>' + esc(q.label) + " · here</span><span>" + items.length + " of " + q.count() + "</span></h3>";
      if (!items.length) html += '<p class="hint">Nothing in this queue at ' + esc(s.name) + ". Sites with items are highlighted on the map.</p>";
      else html += '<ul class="qitems">' + items.slice(0, 9).map(function (it) { return '<li><span><span class="mono">' + esc(it.a) + "</span> · " + esc(it.b) + "</span><span>" + esc(it.c) + "</span></li>"; }).join("") + (items.length > 9 ? '<li><span>+ ' + (items.length - 9) + " more</span><span></span></li>" : "") + "</ul>";
      html += "</div>";
    }
    html += '<div class="sect"><h3 class="micro"><span>Needs action here</span><span>sample · static</span></h3>';
    var rows = [
      ["offline", ICON.tri, "Offline GPS", st.offline ? "longest " + Math.max.apply(null, assetsAt(s.id).map(function (a) { return a.offlineDays; })) + " d" : "none"],
      ["public", ICON.dia, "Public SIMs to replace", "M2MLight swap, then cancellation"],
      ["nodriver", ICON.ring, "No driver", "GPS fitted, no current driver"],
      ["approvals", ICON.dia, "Approvals waiting", "technician submissions"],
      ["fms", ICON.dia, "FMS updates open", "re-enter in FMS, then confirm"],
      ["dup", ICON.dia, "Duplicate driver badges", "same badge on two assets"],
    ];
    rows.forEach(function (r) {
      var n = queueAt(r[0], s.id);
      html += '<div class="act-row' + (n ? "" : " zero") + '">' + r[1] + '<span class="t">' + r[2] + "<small>" + esc(r[3]) + '</small></span><span class="n">' + n + '</span><button type="button" class="go" data-act="queue" data-q="' + r[0] + '" ' + (n ? "" : "disabled") + ">Show</button></div>";
    });
    html += "</div>";
    if (!state.queue) {
      var feed = S.feed.filter(function (f) { return BY_NO[f.assetNo] && siteOfAsset(BY_NO[f.assetNo]).id === s.id; }).slice(0, 2);
      html += '<div class="sect"><h3 class="micro"><span>Recent operations here</span><span>' + (feed.length ? "" : "none this week") + '</span></h3><ul class="qitems recent">' +
        feed.map(function (f) { return '<li><span><span class="mono">' + esc(f.assetNo) + "</span> · " + esc(f.category + " " + f.operation.toLowerCase()) + " · " + esc(f.technician) + '</span><span><span class="st ' + (f.status === "approved" ? "ok" : f.status === "rejected" ? "bad" : "warn") + '">' + (f.status === "waiting" ? "Waiting" : f.status === "approved" ? "Approved" : "Rejected") + "</span></span></li>"; }).join("") + "</ul></div>";
    }
    html += "</div>";
    html += '<div class="insp-foot"><button type="button" class="btn primary grow" data-act="scope">Open sector scope <kbd>↵</kbd></button><button type="button" class="btn" data-act="tri-site">Approvals here</button></div>';
    right.innerHTML = html;
  }

  /* timeline: today's sample operations on a 24 h axis */
  function todaysOps() {
    var ops = [];
    S.approvals.forEach(function (a) { if (a.performedAt.slice(0, 10) === TODAY) ops.push({ t: a.performedAt.slice(11, 16), tech: a.technician, no: a.assetNo, cat: a.category, op: a.operation, status: "waiting", ref: a.ref, offline: a.offline }); });
    S.feed.forEach(function (f) { if (f.at.slice(0, 10) === TODAY) ops.push({ t: f.at.slice(11, 16), tech: f.technician, no: f.assetNo, cat: f.category, op: f.operation, status: f.status, by: f.by }); });
    return ops.sort(function (a, b) { return a.t < b.t ? -1 : 1; });
  }
  function markSVG(status) {
    if (status === "approved") return '<svg class="tl-mark" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6" fill="#2fb46e"/><path d="M4.2 7.2 6.2 9 9.8 5" stroke="#06140c" stroke-width="1.6" fill="none"/></svg>';
    if (status === "rejected") return '<svg class="tl-mark" viewBox="0 0 14 14" aria-hidden="true"><rect x="1.5" y="1.5" width="11" height="11" fill="#ff5d61"/><path d="m4.5 4.5 5 5m0-5-5 5" stroke="#1f0507" stroke-width="1.6"/></svg>';
    return '<svg class="tl-mark" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1 13 7 7 13 1 7z" fill="#0b1118" stroke="#e5c540" stroke-width="1.8"/></svg>';
  }
  function renderTimeline() {
    var ops = todaysOps();
    var html = '<div class="tl-h"><span class="micro">Operations · 24 h</span><b>Thu 3 Dec 2026</b><span class="s">' + ops.length + " operations today · " + ops.filter(function (o) { return o.status === "waiting"; }).length + ' waiting</span>' +
      '<div class="tl-legend"><span>' + markSVG("approved").replace('class="tl-mark"', 'width="11" height="11"') + 'Approved</span><span>' + markSVG("waiting").replace('class="tl-mark"', 'width="11" height="11"') + 'Waiting</span><span>' + markSVG("rejected").replace('class="tl-mark"', 'width="11" height="11"') + "Rejected</span></div></div>";
    html += '<div class="tl-body" id="tlBody"><span class="tl-snap">Snapshot 16:00 · sample · static</span>';
    html += '<div class="tl-night" style="left:0;width:' + (6 / 24 * 100) + '%"></div><div class="tl-night" style="left:' + (19 / 24 * 100) + '%;right:0"></div><div class="tl-axis"></div>';
    for (var h = 0; h <= 24; h++) {
      html += '<i class="tl-hr' + (h % 3 === 0 ? " major" : "") + '" style="left:' + (h / 24 * 100) + '%"></i>';
      if (h % 3 === 0) html += '<span class="tl-hl" style="left:' + (h / 24 * 100) + '%">' + String(h).padStart(2, "0") + ":00</span>";
    }
    // lanes (greedy, by pixel width estimate set after layout)
    html += ops.map(function (o, i) {
      var mins = +o.t.slice(0, 2) * 60 + +o.t.slice(3, 5);
      var a = BY_NO[o.no], sid = a ? siteOfAsset(a).id : "";
      var on = state.tlFocus === i;
      var mute = state.tlFocus != null && !on;
      return '<button type="button" class="tl-item' + (on ? " on" : "") + (mute ? " mute" : "") + '" data-act="tl" data-i="' + i + '" data-site="' + sid + '" data-min="' + mins + '" style="left:' + (mins / 1440 * 100).toFixed(3) + '%" aria-label="' + esc(o.t + " " + o.tech + ", " + o.cat + " " + o.op + ", " + o.no + ", " + o.status) + '">' +
        '<span class="tl-stem"></span>' + markSVG(o.status) +
        '<span class="tl-card"><b><span class="mono">' + o.t + "</span>" + esc(o.tech) + "</b><span>" + esc(o.cat) + " · " + esc(o.no) + " · " + sid + "</span></span></button>";
    }).join("");
    html += "</div>";
    timeline.innerHTML = html;
    layoutTimeline();
  }
  function layoutTimeline() {
    var body = $("#tlBody"); if (!body) return;
    var W = body.clientWidth, lanesEnd = [-1e9, -1e9, -1e9];
    $$(".tl-item", body).forEach(function (el) {
      var x = +el.getAttribute("data-min") / 1440 * W, lane = 0;
      for (var l = 0; l < lanesEnd.length; l++) { if (x > lanesEnd[l] + 6) { lane = l; break; } lane = l; }
      lanesEnd[lane] = x + 122;
      var hgt = 12 + lane * 31;
      el.style.paddingBottom = hgt + "px";
      el.style.zIndex = 10 - lane; // lower cards sit above later stems
      $(".tl-stem", el).style.height = hgt + "px";
    });
  }

  /* ───────────── ASSETS (sector scope) ───────────── */
  function defaultAsset(sid) {
    var list = assetsAt(sid);
    var best = list.slice().sort(function (a, b) { return score(b) - score(a); })[0];
    function score(a) { return (a.gps ? 2 : 0) + (a.dashcam ? 2 : 0) + (a.dashcam && a.dashcam.ai ? 1 : 0) + (a.history.length ? 2 : 0) + (a.weightSensor ? 1 : 0) + (a.driver ? 1 : 0) + (a.offlineDays ? 1 : 0) + (a.operationCardExpiry ? 1 : 0) - a._i / 1000; }
    return best ? best.no : null;
  }
  function norm(s) { return String(s || "").toLowerCase().replace(/\s+/g, ""); }
  function searchHit(a, q) {
    if (!q) return true;
    var f = [a.no, a.plate, a.gps && a.gps.imei, a.gps && a.gps.sim.iccid, a.gps && a.gps.sim.msisdn, a.dashcam && a.dashcam.imei, a.dashcam && a.dashcam.sim.iccid, a.dashcam && a.dashcam.serial];
    return f.some(function (x) { return x && norm(x).indexOf(q) >= 0; });
  }
  function passFilters(a) {
    if (!searchHit(a, norm(state.search))) return false;
    if (state.dc === "yes" && !a.dashcam) return false;
    if (state.dc === "no" && a.dashcam) return false;
    var want = Object.keys(state.issues).filter(function (k) { return state.issues[k]; });
    if (want.length) { var ks = issuesOf(a).map(function (x) { return x.k; }); if (!want.some(function (k) { return ks.indexOf(k) >= 0; })) return false; }
    return true;
  }
  function renderSectorLeft() {
    var html = '<div class="panel-h"><h2>Sector scope</h2><span class="micro">' + SITES.length + " sites</span></div>";
    html += '<div class="sectors" role="list">' + SITES.map(function (s) {
      return '<button type="button" role="listitem" class="sec-row' + (s.id === state.site ? " on" : "") + '" data-act="site" data-site="' + s.id + '"><span class="code">' + s.id + '</span><span class="nm">' + esc(s.name) + "<small>" + esc(s.region) + '</small></span><span class="ct">' + s.stat.assets + "</span></button>";
    }).join("") + "</div>";
    html += '<div class="fblock"><div class="micro"><span>Find in sector</span><span><kbd>/</kbd> palette</span></div><label class="search">' + ICON.search + '<input id="assetSearch" type="text" value="' + esc(state.search) + '" placeholder="Asset no., IMEI or ICCID" aria-label="Search by asset number, IMEI or ICCID" autocomplete="off"></label><div class="hint" id="otherHits"></div></div>';
    html += '<div class="fblock"><div class="micro"><span>Dashcam</span></div><div class="seg" role="group" aria-label="Dashcam filter">' +
      [["all", "All"], ["yes", "Yes"], ["no", "No"]].map(function (o) { return '<button type="button" data-act="dc" data-v="' + o[0] + '" class="' + (state.dc === o[0] ? "on" : "") + '" aria-pressed="' + (state.dc === o[0]) + '">' + o[1] + "</button>"; }).join("") + "</div></div>";
    var list = assetsAt(state.site);
    html += '<div class="fblock"><div class="micro"><span>Issue</span><span>in ' + esc(SITE[state.site].name) + "</span></div>" +
      ISSUE_TYPES.map(function (t) {
        var n = list.filter(function (a) { return issuesOf(a).some(function (x) { return x.k === t.k; }); }).length;
        return '<label class="chk"><input type="checkbox" data-act="issue" data-k="' + t.k + '"' + (state.issues[t.k] ? " checked" : "") + ">" + (t.sev === "bad" ? ICON.tri : ICON.dia) + "<span>" + t.t + '</span><span class="ct">' + n + "</span></label>";
      }).join("") + "</div>";
    html += '<div class="fblock"><div class="micro"><span>Glyph key</span></div><div class="key-row">' +
      '<span>' + keyGlyph("gps") + "GPS</span><span>" + keyGlyph("gpscfg") + "Needs config</span><span>" + keyGlyph("dc") + "Dashcam · AI</span><span>" + keyGlyph("off") + "Offline GPS</span><span>" + keyGlyph("ws") + "Weight sensor</span><span>" + keyGlyph("pw") + "PWAS</span></div></div>";
    left.innerHTML = html;
    var inp = $("#assetSearch");
    inp.addEventListener("input", function () { state.search = inp.value; updateMatrixFilter(); });
    updateOtherHits();
  }
  function keyGlyph(k) {
    var m = {
      gps: '<circle cx="9" cy="9" r="5" fill="#1d5fd6"/>',
      gpscfg: '<circle cx="9" cy="9" r="4.3" fill="none" stroke="#1d5fd6" stroke-width="1.6" stroke-dasharray="2.2 1.6"/>',
      dc: '<rect x="4" y="4" width="10" height="10" rx="1" fill="#6b7d93"/><circle cx="9" cy="9" r="2" fill="#fff"/>',
      off: '<circle cx="9" cy="9" r="5" fill="#c42f38"/><path d="M6.6 6.6l4.8 4.8" stroke="#fff" stroke-width="1.6"/>',
      ws: '<rect x="3" y="7" width="12" height="4.5" rx="1" fill="#6b7d93"/>',
      pw: '<path d="M3.5 13.5h11l-5.5-9z" fill="#6b7d93"/>',
    };
    return '<svg viewBox="0 0 18 18" aria-hidden="true">' + m[k] + "</svg>";
  }
  function updateOtherHits() {
    var el = $("#otherHits"); if (!el) return;
    var q = norm(state.search);
    if (q.length < 2) { el.innerHTML = "Matches stay in place; everything else dims."; return; }
    var other = {};
    ASSETS.forEach(function (a) { if (a.dept !== SITE[state.site].dept && searchHit(a, q)) { var s = siteOfAsset(a).id; other[s] = (other[s] || 0) + 1; } });
    var keys = Object.keys(other);
    el.innerHTML = keys.length ? "Also in: " + keys.map(function (k) { return '<button type="button" data-act="site" data-site="' + k + '">' + esc(SITE[k].name) + " (" + other[k] + ")</button>"; }).join(" · ") : "No matches in other sectors.";
  }

  var revealTimer = null;
  function renderMatrix() {
    var s = SITE[state.site], list = assetsAt(state.site);
    var iss = list.filter(function (a) { return issuesOf(a).length; }).length;
    var html = '<div class="scope"><div class="scope-band"><div class="scope-head"><span class="micro">Sector · ' + s.id + " · " + esc(s.place) + "</span><h1>" + esc(s.name) + '</h1><div class="s"><b>' + s.stat.assets + "</b> assets · <b>" + s.stat.gps + "</b> GPS · <b>" + s.stat.dashcam + "</b> Dashcam · <b>" + iss + '</b> with an open issue</div><div class="note">' + ICON.pin.replace("<svg", '<svg width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"') + "Site position approximate · assets are listed by assignment, not location</div></div></div>";
    html += '<div class="matrix" id="matrix"><div class="mx-top"><span class="micro">Assets by type · sample</span><span class="cnt" id="mxCount"></span></div><div class="groups">';
    KINDS.forEach(function (k) {
      var g = list.filter(function (a) { return a.kind === k.k; }).sort(function (a, b) { return a.no < b.no ? -1 : 1; });
      if (!g.length) return;
      var gi = g.filter(function (a) { return issuesOf(a).length; }).length;
      html += '<div class="grp"><div class="grp-h"><b>' + k.t + '</b><span class="mono">' + k.code + "-</span><span>" + g.length + "</span>" + (gi ? '<span class="x">' + gi + " to act</span>" : "") + '</div><div class="cells">' +
        g.map(function (a) {
          var is = issuesOf(a);
          var lbl = a.no + ", " + a.maker + " " + a.model + (is.length ? ". " + is.map(function (x) { return x.t; }).join(", ") : ". No open issue");
          return '<button type="button" class="cell' + (a.no === state.asset ? " sel" : "") + '" data-act="asset" data-no="' + a.no + '" title="' + esc(lbl) + '" aria-label="' + esc(lbl) + '">' + assetGlyph(a) + '<span class="no">' + a.no.slice(4) + "</span></button>";
        }).join("") + "</div></div>";
    });
    html += "</div></div></div>";
    overlay.innerHTML = html;
    clearTimeout(revealTimer);
    var cells = $$(".cell", overlay);
    if (REDUCED) cells.forEach(function (c) { c.classList.add("in"); });
    else revealTimer = setTimeout(function () { cells.forEach(function (c, i) { setTimeout(function () { c.classList.add("in"); }, Math.min(i * 5, 260)); }); }, 260);
    updateMatrixFilter();
  }
  function updateMatrixFilter() {
    var shown = 0, total = 0;
    $$(".cell", overlay).forEach(function (c) { var a = BY_NO[c.getAttribute("data-no")]; var ok = passFilters(a); total++; if (ok) shown++; c.classList.toggle("out", !ok); });
    var el = $("#mxCount"); if (el) el.innerHTML = shown === total ? "<b>" + total + "</b> assets" : "Showing <b>" + shown + "</b> of " + total;
    updateOtherHits();
  }

  function renderDossier() {
    var a = BY_NO[state.asset];
    if (!a) { right.innerHTML = '<div class="panel-h"><h2>Dossier</h2></div><p class="hint" style="padding:16px">Select an asset glyph.</p>'; return; }
    var s = siteOfAsset(a), iss = issuesOf(a);
    var html = '<div class="dos-h"><div class="micro"><span>Asset dossier · ' + esc(s.name) + "</span><span>" + a.kind + "</span></div>" +
      '<div class="dos-no">' + a.no + '</div><div class="dos-sub">' + esc(a.maker + " " + a.model) + " · " + a.year + ' · plate <span class="mono">' + esc(a.plate) + "</span></div>" +
      '<div class="dos-flags">' + (iss.length ? iss.map(function (x) { return '<span class="st ' + x.sev + '">' + esc(x.t) + "</span>"; }).join("") : '<span class="st ok">No open issue</span>') + "</div>" +
      '<div class="tabs" role="tablist">' + [["equipment", "Equipment"], ["people", "People & org"], ["docs", "Documents"], ["history", "History"]].map(function (t) {
        return '<button type="button" role="tab" class="tab' + (state.tab === t[0] ? " on" : "") + '" aria-selected="' + (state.tab === t[0]) + '" data-act="tab" data-t="' + t[0] + '">' + t[1] + "</button>";
      }).join("") + "</div></div>";
    html += '<div class="scroll"><div class="dos-body" role="tabpanel">' + ({ equipment: tabEquipment, people: tabPeople, docs: tabDocs, history: tabHistory })[state.tab](a) + "</div></div>";
    html += '<div class="dos-foot"><button type="button" class="btn grow" data-act="soon" data-what="Change department / driver">Change department / driver</button><button type="button" class="btn" data-act="soon" data-what="Operations for ' + a.no + '">Operations</button></div>';
    right.innerHTML = html;
  }
  function usage(pct, capLabel) {
    var cls = pct >= 100 ? "bad" : pct >= 80 ? "warn" : "";
    return '<div class="use"><span class="bar"><i class="' + cls + '" style="width:' + Math.min(100, pct / 130 * 100).toFixed(1) + '%"></i><span class="cap" style="left:' + (100 / 130 * 100).toFixed(1) + '%"></span></span><span><b>' + pct + " %</b> of " + capLabel + (pct >= 100 ? ' <span class="st bad">over</span>' : pct >= 80 ? ' <span class="st warn">≥ 80 %</span>' : "") + "</span></div>";
  }
  function simBox(sim, cap) {
    return '<div class="sim"><dl class="kv"><dt>SIM ICCID</dt><dd class="mono">' + sim.iccid + '</dd><dt>MSISDN</dt><dd class="mono">' + sim.msisdn + "</dd><dt>Profile</dt><dd>" +
      (sim.profile === "Public" ? '<span class="st warn">Public — replace with M2MLight</span>' : '<span class="st ok">' + sim.profile + "</span>") + "</dd><dt>Provider</dt><dd>" +
      (sim.providerStatus === "Active" ? '<span class="st ok">Active</span>' : '<span class="st bad">Inactive</span>') + "</dd></dl>" + usage(sim.usagePct, cap) + "</div>";
  }
  function tabEquipment(a) {
    var g = recGps(a), pg = pendingNewGps(a), d = a.dashcam, pd = pendingNewDc(a), h = "";
    h += '<div class="eq"><div class="eq-h"><b>' + CAT_ICON.GPS.replace("<svg", '<svg fill="none" stroke="currentColor" stroke-width="1.4"') + "GPS device</b>";
    if (g) {
      h += (a.offlineDays ? '<span class="st bad">Offline ' + a.offlineDays + " d</span>" : g.configured ? '<span class="st ok">Installed · configured</span>' : '<span class="st warn">Requires configuration</span>') + "</div>";
      h += '<dl class="kv"><dt>IMEI</dt><dd class="mono">' + g.imei + "</dd><dt>Installed</dt><dd>" + fmtDate(g.installedOn) + " · " + esc(g.technician) + '</dd><dt>Operation</dt><dd class="mono">' + g.tx + "</dd></dl>" + simBox(g.sim, "10 MB");
    } else if (pg) {
      h += '<span class="st warn">Waiting for review</span></div><dl class="kv"><dt>Proposed IMEI</dt><dd class="mono">' + pg.src.newDevice.imei + '</dd><dt>Operation</dt><dd class="mono">' + pg.ref + "</dd><dt>Technician</dt><dd>" + esc(pg.src.technician) + "</dd></dl>";
    } else h += '<span class="st neutral">Not installed</span></div>';
    h += "</div>";
    h += '<div class="eq"><div class="eq-h"><b>' + CAT_ICON.Dashcam.replace("<svg", '<svg fill="none" stroke="currentColor" stroke-width="1.4"') + "Dashcam</b>";
    if (d) {
      h += (d.configured ? '<span class="st ok">Installed · configured</span>' : '<span class="st warn">Requires configuration</span>') + "</div>";
      h += '<dl class="kv"><dt>IMEI</dt><dd class="mono">' + d.imei + '</dd><dt>Serial</dt><dd class="mono">' + d.serial + "</dd><dt>AI camera</dt><dd>" + (d.ai ? '<span class="mono">' + d.ai + "</span> · fitted with the Dashcam" : '<span class="st neutral">Not fitted</span>') + "</dd><dt>Installed</dt><dd>" + fmtDate(d.installedOn) + " · " + esc(d.technician) + "</dd></dl>" + simBox(d.sim, "10 GB");
    } else if (pd) {
      h += '<span class="st warn">Waiting for review</span></div><dl class="kv"><dt>Operation</dt><dd class="mono">' + pd.ref + "</dd><dt>Depends on</dt><dd>GPS " + esc(pd.src.followsGps || "on asset") + "</dd></dl>";
    } else h += '<span class="st neutral">Not installed</span></div>';
    h += "</div>";
    h += '<div class="eq mini2"><div><div class="eq-h"><b>' + CAT_ICON["Weight sensor"].replace("<svg", '<svg fill="none" stroke="currentColor" stroke-width="1.4"') + "Weight sensor</b></div>" + (a.weightSensor ? '<span class="st ok">Installed</span>' : '<span class="st neutral">Not installed</span>') +
      '</div><div><div class="eq-h"><b>' + CAT_ICON.PWAS.replace("<svg", '<svg fill="none" stroke="currentColor" stroke-width="1.4"') + "PWAS</b></div>" + (a.pwas ? '<span class="st ok">Installed</span>' : '<span class="st neutral">Not installed</span>') + "</div></div>";
    return h;
  }
  function derived(a) {
    var i = a._i, ops = S.operators;
    var deptOn = addDays(TODAY, -(40 + (i * 37) % 420));
    var prevDept = null, fmsDept = S.fms.filter(function (f) { return f.assetNo === a.no && f.what; })[0];
    if (fmsDept) prevDept = fmsDept.what.split(" → ")[0];
    else if (i % 2 === 0) { var pd = S.departments[(S.departments.map(function (d) { return d.name; }).indexOf(a.dept) + 2 + i % 3) % S.departments.length].name; prevDept = pd !== a.dept ? pd : null; }
    var drvOn = addDays(TODAY, -(12 + (i * 23) % 300));
    var prevDrv = i % 3 !== 0 ? ASSETS[(i + 37) % ASSETS.length].driver : null;
    return { deptBy: ops[i % ops.length], deptOn: deptOn, prevDept: prevDept, prevDeptTo: addDays(deptOn, -1), drvBy: ops[(i + 1) % ops.length], drvOn: drvOn, prevDrv: prevDrv, prevDrvTo: addDays(drvOn, -1) };
  }
  function tabPeople(a) {
    var d = derived(a), h = "";
    h += '<div class="person"><span class="micro">Department / project</span><div class="who2"><span class="ini">' + esc(a.deptCode) + '</span><span class="nm">' + esc(a.dept) + "<small>Set by " + esc(d.deptBy) + " · " + fmtDate(d.deptOn) + "</small></span></div>" +
      (d.prevDept ? '<div class="prev">Previous: <b>' + esc(d.prevDept) + "</b> · until " + fmtDate(d.prevDeptTo) + "</div>" : '<div class="prev">No earlier department recorded.</div>') + "</div>";
    if (a.driver) {
      h += '<div class="person"><span class="micro">Current driver</span><div class="who2"><span class="ini">' + esc(a.driver.name.split(" ").map(function (p) { return p[0]; }).join("")) + '</span><span class="nm">' + esc(a.driver.name) + "<small>Badge " + a.driver.badge + " · " + esc(a.driver.position) + "</small></span></div>" +
        '<dl class="kv"><dt>Set by</dt><dd>' + esc(d.drvBy) + " · " + fmtDate(d.drvOn) + "</dd></dl>" +
        (d.prevDrv ? '<div class="prev">Previous: <b>' + esc(d.prevDrv.name) + "</b> · badge " + d.prevDrv.badge + " · until " + fmtDate(d.prevDrvTo) + "</div>" : '<div class="prev">No earlier driver recorded.</div>') +
        (DUP[a.no] ? '<div class="alert warn">' + ICON.dia + "<span>Badge " + DUP[a.no] + " is also the current driver on " + BADGES[DUP[a.no]].filter(function (x) { return x.no !== a.no; }).map(function (x) { return x.no; }).join(", ") + ". Resolve in Duplicate Drivers.</span></div>" : "") + "</div>";
    } else {
      h += '<div class="person"><span class="micro">Current driver</span><div class="alert warn">' + ICON.dia + "<span>No driver on this asset" + (a.gps ? " although a GPS is installed" : "") + ". Assigning one creates an FMS update.</span></div>" +
        (d.prevDrv ? '<div class="prev">Previous: <b>' + esc(d.prevDrv.name) + "</b> · badge " + d.prevDrv.badge + " · until " + fmtDate(d.prevDrvTo) + "</div>" : "") + "</div>";
    }
    h += '<p class="hint">Department and driver changes are re-entered in the external FMS and confirmed in FMS Updates.</p>';
    return h;
  }
  function docRow(label, iso, total) {
    if (!iso) return '<div class="doc"><b>' + label + '</b><span class="st neutral">Not applicable</span></div>';
    var dd = dayDiff(iso), cls = dd < 0 ? "bad" : dd < 60 ? "warn" : "";
    var w = Math.max(3, Math.min(100, (dd < 0 ? 100 : (1 - dd / total) * 100)));
    return '<div class="doc"><b>' + label + '</b><span class="d">' + fmtDate(iso) + "</span>" +
      '<span class="st ' + (cls || "ok") + '" style="grid-column:1/-1">' + (dd < 0 ? "Expired " + plural(-dd, "day") + " ago" : dd < 60 ? "Expires in " + plural(dd, "day") : plural(dd, "day") + " left") + "</span>" +
      '<span class="bar"><i class="' + cls + '" style="width:' + w.toFixed(0) + '%"></i></span></div>';
  }
  function tabDocs(a) {
    return docRow("Registration", a.registrationExpiry, 365) +
      '<div class="doc"><b>MVPI</b><span class="st neutral">No date in the sample</span></div>' +
      docRow("Operation card" + (a.no.indexOf("007") === 0 ? "" : " (007- trucks only)"), a.operationCardExpiry, 365) +
      '<p class="hint">Expiry dates come from BQ FLEET. Operation cards apply to 007- trucks (WASL &amp; TGA).</p>';
  }
  function tabHistory(a) {
    var ev = [];
    waitingFor(a).forEach(function (x) { ev.push({ d: x.src.performedAt.slice(0, 10), cls: "warn", t: x.category + " · " + x.operation, s: x.src.technician + " · " + x.ref + " · waiting for review" }); });
    S.feed.forEach(function (f) { if (f.assetNo === a.no) ev.push({ d: f.at.slice(0, 10), cls: f.status === "approved" ? "ok" : f.status === "rejected" ? "bad" : "warn", t: f.category + " · " + f.operation, s: f.technician + " · " + (f.status === "waiting" ? "waiting" : f.status + " by " + f.by) }); });
    if (a.dashcam) ev.push({ d: a.dashcam.installedOn, cls: "ok", t: "Dashcam · New installation", s: a.dashcam.technician + (a.dashcam.ai ? " · with AI camera" : "") });
    if (recGps(a)) ev.push({ d: a.gps.installedOn, cls: "ok", t: "GPS · " + (a.history.length ? "Device replacement" : "New installation"), s: a.gps.technician + " · " + a.gps.tx });
    a.history.forEach(function (hh) { ev.push({ d: addDays(hh.from, 0), cls: "ok", t: hh.type + " · New installation", s: "IMEI " + short(hh.imei) }); });
    ev.sort(function (x, y) { return x.d < y.d ? 1 : -1; });
    var h = '<span class="micro">Operations</span><ul class="tl2">' + ev.map(function (e) { return '<li class="' + e.cls + '"><span class="d">' + fmtDate(e.d) + "</span><br><b>" + esc(e.t) + "</b><small>" + esc(e.s) + "</small></li>"; }).join("") + "</ul>";
    var rows = [];
    if (recGps(a)) rows.push(["GPS", a.gps.imei, a.gps.installedOn, null, "current"]);
    if (a.dashcam) rows.push(["Dashcam", a.dashcam.imei, a.dashcam.installedOn, null, "current"]);
    a.history.forEach(function (hh) { rows.push([hh.type, hh.imei, hh.from, hh.to, hh.reason]); });
    h += '<span class="micro" style="display:block;margin-top:6px">Devices · from – to</span><table class="dev"><thead><tr><th>Device</th><th>IMEI</th><th>From – to</th></tr></thead><tbody>' +
      (rows.length ? rows.map(function (r) { return "<tr><td>" + r[0] + '</td><td class="mono">' + short(r[1], 5) + "</td><td>" + fmtShort(r[2]) + " " + r[2].slice(0, 4) + " – " + (r[3] ? fmtShort(r[3]) + " " + r[3].slice(0, 4) + '<br><small style="color:var(--text-3)">' + esc(r[4]) + "</small>" : "<b>present</b>") + "</td></tr>"; }).join("") : '<tr><td colspan="3">No devices recorded.</td></tr>') + "</tbody></table>";
    return h;
  }

  /* ───────────── TRIAGE (workflow) ───────────── */
  function orderedQueue() {
    var w = waitingItems();
    return w.filter(function (x) { return !x.deferred; }).concat(w.filter(function (x) { return x.deferred; }));
  }
  function curItem() { var r = state.wf.sel; return state.wf.items.filter(function (x) { return x.ref === r && x.status === "waiting"; })[0] || null; }
  function gpsDep(it) { return it.src.followsGps ? state.wf.items.filter(function (x) { return x.ref === it.src.followsGps; })[0] : null; }
  function dependents(it) { return state.wf.items.filter(function (x) { return x.src.followsGps === it.ref && x.status === "waiting"; }); }
  function blockMsg(it) {
    var g = gpsDep(it);
    if (!g || g.status === "approved") return "";
    if (g.status === "rejected") return "A Dashcam needs a GPS on the asset — " + g.ref + " was rejected";
    return "Approve the GPS installation " + g.ref + " first";
  }

  function renderTriageQueue() {
    var list = orderedQueue(), all = state.wf.items.length, t = state.wf.tally;
    var oldest = list.length ? Math.max.apply(null, list.map(function (x) { return x.src.submittedMinutesAgo; })) : 0;
    var html = '<div class="tq-h"><div class="row"><span class="big" id="tqBig">' + list.length + '</span><span class="lbl2">Approvals waiting</span></div>' +
      '<div class="s"><span>Newest first · deferred last</span>' + (list.length ? "<span>oldest " + ago(oldest) + "</span>" : "") + "<span>sample · static</span></div>" +
      '<div class="tally"><span class="st ok">' + t.approved + ' approved</span><span class="st bad">' + t.rejected + ' rejected</span><span class="st neutral">' + t.deferred + " deferred</span></div></div>";
    html += '<div class="scroll"><ul class="tq" id="tq">';
    list.forEach(function (it) {
      var src = it.src, on = it.ref === state.wf.sel, bm = blockMsg(it), deps = dependents(it);
      html += '<li data-ref="' + it.ref + '"><button type="button" class="ti' + (on ? " on" : "") + '" data-act="pick" data-ref="' + it.ref + '" aria-current="' + on + '">' +
        '<span class="cat">' + CAT_ICON[it.category] + "</span>" +
        '<span class="l1">' + esc(it.category) + " · " + esc(it.operation) + '</span><span class="age">' + ago(src.submittedMinutesAgo) + "</span>" +
        '<span class="l2"><span class="mono">' + it.ref + '</span><span class="mono">' + it.assetNo + "</span><span>" + esc(src.technician) + "</span>" +
        (src.offline ? '<span class="badge off">Recorded offline</span>' : "") + (it.deferred ? '<span class="badge def">Deferred</span>' : "") + "</span>" +
        (bm ? '<span class="l3"><span class="chain">' + ICON.lock + esc(bm) + "</span></span>" : "") +
        (deps.length ? '<span class="l3"><span class="chain ok">' + ICON.link + "Unblocks " + deps.map(function (d) { return d.ref + " (" + d.category + ")"; }).join(", ") + "</span></span>" : "") +
        (src.followsGps && !bm ? '<span class="l3"><span class="chain ok">' + ICON.check + "GPS " + src.followsGps + " approved</span></span>" : "") +
        "</button></li>";
    });
    html += "</ul>";
    if (!list.length) html += '<p class="hint" style="padding:16px">Queue clear. Every decision above is sample state only — reload to start again.</p>';
    html += '</div><div class="tq-foot"><span><kbd>J</kbd><kbd>K</kbd> move</span><span><kbd>A</kbd> approve</span><span><kbd>R</kbd> reject</span><span><kbd>D</kbd> defer</span><span><kbd>?</kbd> keys</span></div>';
    left.innerHTML = html;
  }

  function diffRows(it) {
    var a = it.asset, src = it.src, nd = src.newDevice || {}, rows = [];
    var pg = pendingNewGps(a), gRec = recGps(a), d = a.dashcam;
    function gpsDevCell(g) { return g ? '<span class="v">' + g.imei + '</span><span class="v2">' + (g.configured ? "Configured" : "Requires configuration") + "</span>" : '<span class="none">Not installed</span>'; }
    function simCell(sim) { return sim ? '<span class="v">' + sim.iccid + '</span><span class="v2">' + sim.profile + " · " + sim.providerStatus + "</span>" : '<span class="none">None</span>'; }
    var gDev = { cur: gpsDevCell(gRec), next: gpsDevCell(gRec), chg: "same" };
    var gSim = { cur: simCell(gRec && gRec.sim), next: simCell(gRec && gRec.sim), chg: "same" };
    if (it.category === "GPS" && pg && pg.ref !== it.ref) { /* another GPS install waiting — leave */ }
    if (it.category !== "GPS" && pg) {
      gDev.cur = '<span class="v" style="color:var(--warn)">Pending · ' + pg.ref + '</span><span class="v2">New installation waiting for review</span>'; gDev.next = gDev.cur;
      gSim.cur = '<span class="v" style="color:var(--warn)">Pending · ' + pg.ref + "</span>"; gSim.next = gSim.cur;
    }
    var dDev = { cur: d ? '<span class="v">' + d.imei + '</span><span class="v2">Serial ' + d.serial + "</span>" : '<span class="none">Not installed</span>', chg: "same" };
    dDev.next = dDev.cur;
    var dSim = { cur: simCell(d && d.sim), chg: "same" }; dSim.next = dSim.cur;
    var ai = { cur: d ? (d.ai ? '<span class="v">' + d.ai + "</span>" : '<span class="none">Not fitted</span>') : '<span class="none">—</span>', chg: "same" }; ai.next = ai.cur;
    var ws = { cur: a.weightSensor ? '<span class="v">Installed</span>' : '<span class="none">Not installed</span>', chg: "same" }; ws.next = ws.cur;
    var pw = { cur: a.pwas ? '<span class="v">Installed</span>' : '<span class="none">Not installed</span>', chg: "same" }; pw.next = pw.cur;
    var notes = [];
    if (it.category === "GPS") {
      if (it.operation === "New installation") { gDev.next = '<span class="v">' + nd.imei + '</span><span class="v2">Requires configuration until configured</span>'; gDev.chg = "add"; gSim.next = '<span class="v">' + nd.iccid + '</span><span class="v2">M2MLight · Active</span>'; gSim.chg = "add"; notes.push("Reserved GPS and SIM move from Reserved to Installed"); }
      else if (it.operation === "SIM replacement") { gSim.next = '<span class="v">' + nd.iccid + '</span><span class="v2">M2MLight · Active</span>'; gSim.chg = "rep"; if (gRec && gRec.sim.profile === "Public") notes.push("Removed Public SIM goes to cancellation batch " + S.batches[0].no + " (Draft)"); else notes.push("Removed SIM returns to inventory as Available"); }
      else if (it.operation === "Device replacement") { gDev.next = '<span class="v">' + nd.imei + '</span><span class="v2">Requires configuration</span>'; gDev.chg = "rep"; notes.push("Removed GPS goes to Maintenance"); }
      else if (it.operation === "Configuration") { gDev.next = '<span class="v">' + (gRec ? gRec.imei : nd.imei) + '</span><span class="v2">Configured</span>'; gDev.chg = "rep"; }
      else if (it.operation === "Removal") { gDev.next = '<span class="none">Not installed</span>'; gDev.chg = "rem"; gSim.next = '<span class="none">Unlinked</span>'; gSim.chg = "rem"; notes.push("Device returns to Available stock"); }
      else { notes.push("Maintenance only — no device or SIM change"); }
      notes.push("Creates an FMS update to re-enter the GPS change");
    } else if (it.category === "Dashcam") {
      dDev.next = '<span class="v">' + nd.imei + '</span><span class="v2">Requires configuration until configured</span>'; dDev.chg = "add";
      dSim.next = '<span class="v">' + nd.iccid + '</span><span class="v2">M2MLight · Active</span>'; dSim.chg = "add";
      ai.next = '<span class="none">Not fitted in this operation</span>';
      notes.push("A Dashcam needs a GPS on the asset; the GPS is approved first");
      notes.push("Creates an FMS update to re-enter the Dashcam");
    } else if (it.category === "Weight sensor") { ws.next = '<span class="v">Installed</span>'; ws.chg = "add"; notes.push("A weight sensor needs a GPS on the asset"); }
    else if (it.category === "PWAS") { pw.next = '<span class="v">Installed</span><span class="v2">Model as entered on the form</span>'; pw.chg = "add"; }
    rows.push(["GPS device", gDev], ["GPS SIM", gSim], ["Dashcam", dDev], ["Dashcam SIM", dSim], ["AI camera", ai], ["Weight sensor", ws], ["PWAS", pw]);
    return { rows: rows, notes: notes };
  }
  var TAG = { add: '<span class="tag add">Added</span>', rep: '<span class="tag rep">Changed</span>', rem: '<span class="tag rem">Removed</span>', same: '<span class="tag same">Unchanged</span>' };

  function renderReview() {
    var it = curItem();
    if (!it) { overlay.innerHTML = '<div class="review"><div class="rv-band"></div><div class="rv-body"><div class="done-state"><b>Queue clear</b>No operations are waiting for review in this sample.</div></div></div>'; return; }
    var a = it.asset, s = siteOfAsset(a), src = it.src, df = diffRows(it), bm = blockMsg(it), deps = dependents(it);
    var html = '<div class="review"><div class="rv-band"><div class="rv-head"><span class="micro"><span class="mono">' + it.ref + "</span> " + esc(it.category) + " · " + esc(it.operation) + " · " + esc(s.name) + "</span><h1>" + a.no + '</h1><div class="s">' + esc(a.maker + " " + a.model) + " · " + a.year + " · plate " + esc(a.plate) + " · driver " + (a.driver ? esc(a.driver.name) : "none") + "</div></div></div>";
    html += '<div class="rv-body" id="rvBody">';
    if (bm) {
      var g = gpsDep(it);
      html += '<div class="dep' + (state.wf.flash === it.ref ? " shake" : "") + '" id="depBox">' + ICON.lock.replace('viewBox="0 0 12 12"', 'viewBox="0 0 12 12" style="width:18px;height:18px"') + "<span><b>" + esc(bm) + "</b><small>This Dashcam was submitted together with " + g.ref + " (GPS · " + esc(g.operation) + ", " + esc(g.src.technician) + "). A Dashcam needs a GPS on the asset.</small></span>" +
        (g.status === "waiting" ? '<button type="button" data-act="pick" data-ref="' + g.ref + '">Open ' + g.ref.slice(-4) + "</button>" : "<span></span>") + "</div>";
    } else if (src.followsGps) {
      html += '<div class="dep ok">' + ICON.check.replace('viewBox="0 0 12 12"', 'viewBox="0 0 12 12" style="width:18px;height:18px"') + "<span><b>GPS " + src.followsGps + " is approved</b><small>This Dashcam can be approved now.</small></span><span></span></div>";
    }
    if (deps.length) {
      html += '<div class="dep info">' + ICON.link.replace('viewBox="0 0 12 12"', 'viewBox="0 0 12 12" style="width:18px;height:18px"') + "<span><b>Linked: " + deps.map(function (d) { return d.ref + " · " + d.category + " " + d.operation.toLowerCase(); }).join(", ") + "</b><small>Submitted together on the same asset. It waits for this GPS installation to be approved first.</small></span>" +
        '<button type="button" data-act="pick" data-ref="' + deps[0].ref + '">Open ' + deps[0].ref.slice(-4) + "</button></div>";
    }
    html += '<table class="diff"><thead><tr><th>Component</th><th>Current record</th><th></th><th>After approval</th><th style="text-align:right">Change</th></tr></thead><tbody>' +
      df.rows.map(function (r) {
        var c = r[1].chg, cls = c === "same" ? "same" : c === "add" ? "added" : c === "rem" ? "removed" : "changed";
        return '<tr class="' + cls + '"><td class="k">' + r[0] + '</td><td class="cur">' + r[1].cur + '</td><td class="arrow">→</td><td class="next">' + r[1].next + '</td><td class="chg">' + TAG[c] + "</td></tr>";
      }).join("") + "</tbody></table>";
    html += '<div class="rv-notes"><div><h4 class="micro">What approval does</h4><ul>' + df.notes.map(function (n) { return "<li>" + esc(n) + "</li>"; }).join("") + "<li>Operation status: Waiting for review → Approved</li></ul></div>" +
      '<div><h4 class="micro">Site</h4><ul><li>' + esc(s.name) + " · " + esc(s.place) + "</li><li>" + s.stat.assets + " assets · " + s.stat.gps + " GPS · " + s.stat.dashcam + " Dashcam</li><li>Map shows the site, not the vehicle</li></ul></div></div>";
    html += '<div class="rv-photos"><h4 class="micro">Photos from the technician form · ' + src.photos + ' attached · placeholders</h4><div class="phs">';
    var capt = ["Device and IMEI label", "SIM / ICCID", "Mounting position", "Asset plate"];
    for (var p = 0; p < 4; p++) html += p < src.photos ? '<div class="phd"><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="4" width="16" height="12" rx="1.5"/><circle cx="7" cy="9" r="1.6"/><path d="m4 15 4.5-4 3 2.5 2.5-2 2 3.5"/></svg><span>Photo ' + (p + 1) + " · " + capt[p] + "</span></div>" : '<div class="phd empty"><span>No photo ' + (p + 1) + "</span></div>";
    html += "</div></div>";
    html += "</div></div>";
    overlay.innerHTML = html;
  }

  function renderDecision() {
    var it = curItem();
    if (!it) { right.innerHTML = '<div class="dec-h"><span class="micro">Decision</span><h2>Nothing selected</h2></div><p class="hint" style="padding:16px">All sample operations are decided.</p>'; return; }
    var src = it.src, bm = blockMsg(it), wf = state.wf;
    var pAt = src.performedAt;
    var html = '<div class="dec-h"><span class="micro">Decision · ' + it.ref + "</span><h2>" + esc(it.category) + " · " + esc(it.operation) + "</h2></div>";
    html += '<div class="scroll"><div class="facts"><dl class="kv">' +
      "<dt>Technician</dt><dd><b>" + esc(src.technician) + "</b> · phone form</dd>" +
      "<dt>Performed</dt><dd>" + fmtDate(pAt) + " · " + pAt.slice(11, 16) + "</dd>" +
      "<dt>Submitted</dt><dd>" + ago(src.submittedMinutesAgo) + " ago</dd>" +
      "<dt>Sync</dt><dd>" + (src.offline ? '<span class="badge off">Recorded offline · sent later</span>' : "Sent online") + "</dd>" +
      '<dt>Asset</dt><dd class="mono">' + it.assetNo + " · " + esc(it.asset.dept) + "</dd>" +
      "<dt>Status</dt><dd>" + (it.deferred ? '<span class="st neutral">Waiting for review · deferred</span>' : '<span class="st warn">Waiting for review</span>') + "</dd></dl></div>";
    html += '<div class="after"><span class="micro">Then</span><ul>' +
      (it.category === "GPS" || it.category === "Dashcam" ? "<li>" + ICON.check + "FMS update task created for the " + it.category + " change</li>" : "") +
      "<li>" + ICON.check + "Asset record and device inventory updated</li><li>" + ICON.check + "Logged in Audit Log with your name</li></ul></div>";
    var sameTech = waitingItems().filter(function (x) { return x !== it && x.src.technician === src.technician; });
    html += '<div class="after"><span class="micro">Also waiting from ' + esc(src.technician) + "</span>" +
      (sameTech.length ? '<ul class="qitems">' + sameTech.map(function (x) { return '<li><span><span class="mono">' + x.ref.slice(-6) + "</span> · " + esc(x.category + " " + x.operation.toLowerCase()) + ' · <span class="mono">' + x.assetNo + "</span></span><span>" + ago(x.src.submittedMinutesAgo) + "</span></li>"; }).join("") + "</ul>" : '<p class="hint">Nothing else waiting from this technician.</p>') + "</div>";
    var hist = it.asset.gps && recGps(it.asset) ? [["GPS installed", it.asset.gps.installedOn, it.asset.gps.technician]] : [];
    if (it.asset.dashcam) hist.push(["Dashcam installed", it.asset.dashcam.installedOn, it.asset.dashcam.technician]);
    html += '<div class="after"><span class="micro">Asset record so far</span>' + (hist.length ? '<ul class="qitems">' + hist.map(function (x) { return "<li><span>" + x[0] + " · " + esc(x[2]) + "</span><span>" + fmtDate(x[1]) + "</span></li>"; }).join("") + "</ul>" : '<p class="hint">No approved GPS or Dashcam on this asset yet.</p>') + "</div></div>";
    html += '<div class="decide">';
    html += '<div class="btns"><button type="button" class="btn primary' + (bm ? " blocked" : "") + '" data-act="approve"' + (bm ? ' aria-describedby="blockErr"' : "") + ">Approve <kbd>A</kbd></button>" +
      '<button type="button" class="btn reject" data-act="reject">Reject <kbd>R</kbd></button><button type="button" class="btn" data-act="defer">Defer <kbd>D</kbd></button></div>';
    if (wf.err) html += '<div class="inline-err" id="blockErr" role="alert"><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.5 13 12.5H1z"/></svg>' + esc(wf.err) + "</div>";
    html += '<div class="reason' + (wf.reasonOpen ? " open" : "") + '" id="reasonBox"><label for="reasonTxt"><span>Reason for rejection</span><span>sent back to the technician</span></label><textarea id="reasonTxt" placeholder="e.g. IMEI on photo does not match the form"></textarea><div class="msg"><span id="reasonMsg">At least 3 characters</span><span><kbd>↵</kbd> reject · <kbd>Esc</kbd> cancel</span></div></div>';
    html += "</div>";
    right.innerHTML = html;
    if (wf.reasonOpen) { var ta = $("#reasonTxt"); ta.focus(); }
  }

  function selectRel(delta) {
    var list = orderedQueue(); if (!list.length) return;
    var i = list.map(function (x) { return x.ref; }).indexOf(state.wf.sel);
    i = Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i + delta)));
    pick(list[i].ref);
  }
  function pick(ref) {
    var prevSite = curItem() ? siteOfAsset(curItem().asset).anchor : null;
    state.wf.sel = ref; state.wf.reasonOpen = false; state.wf.err = ""; state.wf.flash = null;
    renderTriageQueue(); renderReview(); renderDecision(); paintMap();
    var b = $('.ti[data-ref="' + ref + '"]'); if (b) { b.scrollIntoView({ block: "nearest" }); }
    var nowSite = curItem() ? siteOfAsset(curItem().asset).anchor : null;
    if (prevSite !== nowSite) animateView(targetView(), 420);
  }
  function decide(kind, reason) {
    var it = curItem(); if (!it) return;
    var wf = state.wf;
    if (kind === "approve") {
      var bm = blockMsg(it);
      if (bm) { wf.err = bm; wf.flash = it.ref; renderReview(); renderDecision(); return; }
    }
    var list = orderedQueue(), idx = list.indexOf(it);
    var li = $('#tq li[data-ref="' + it.ref + '"]');
    function finish() {
      if (kind === "defer") {
        it.deferred = true; wf.tally.deferred++;
        var rest = orderedQueue().filter(function (x) { return x !== it; });
        wf.sel = rest.length ? (rest[Math.min(idx, rest.length - 1)] || rest[0]).ref : it.ref;
        toast("Deferred <b>" + it.ref + "</b> · it stays waiting for review, at the end of the queue");
      } else {
        it.status = kind === "approve" ? "approved" : "rejected";
        if (kind === "approve") { wf.tally.approved++; if (it.category === "GPS" || it.category === "Dashcam") state.fmsExtra++; }
        else wf.tally.rejected++;
        var after = orderedQueue();
        wf.sel = after.length ? after[Math.min(idx, after.length - 1)].ref : null;
        toast(kind === "approve" ? "Approved <b>" + it.ref + "</b>" + (it.category === "GPS" || it.category === "Dashcam" ? " · FMS update queued (sample)" : "") : "Rejected <b>" + it.ref + "</b> · reason sent to " + esc(it.src.technician));
      }
      wf.reasonOpen = false; wf.err = ""; wf.flash = null;
      renderAll();
      var big = $("#tqBig"); if (big && kind !== "defer") { big.classList.remove("bump"); void big.offsetWidth; big.classList.add("bump"); }
      animateView(targetView(), 420);
    }
    if (li && !REDUCED) { li.style.maxHeight = li.offsetHeight + "px"; void li.offsetHeight; li.classList.add("leaving"); if (kind === "approve") li.classList.add("approve"); setTimeout(finish, 290); }
    else finish();
  }
  function openReject() { state.wf.reasonOpen = true; state.wf.err = ""; renderDecision(); }
  function confirmReject() {
    var ta = $("#reasonTxt"), box = $("#reasonBox"); if (!ta) return;
    var v = ta.value.trim();
    if (v.length < 3) { box.classList.add("err"); $("#reasonMsg").textContent = "Enter a reason of at least 3 characters"; ta.focus(); return; }
    decide("reject", v);
  }

  /* ───────────── palette ───────────── */
  var MODULES = [
    ["Overview", "Home", "dashboard"], ["Overview", "Dashboard", "dashboard"],
    ["Operations", "Approvals", "workflow"], ["Operations", "FMS Updates", "q:fms"], ["Operations", "Duplicate Drivers", "q:dup"], ["Operations", "Operations", null],
    ["Fleet & Inventory", "Assets", "assets"], ["Fleet & Inventory", "Devices (GPS / Dashcam / AI camera / PWAS)", null], ["Fleet & Inventory", "SIM Cards", null], ["Fleet & Inventory", "Offline GPS", "q:offline"],
    ["SIM Management", "SIM Consumption", "q:sim"], ["SIM Management", "Cancellation Batches", null],
    ["Trucks", "WASL & TGA", null], ["Tools", "AI Lookup", null],
    ["Administration", "Users & Roles", null], ["Administration", "Technician List", null], ["Administration", "Audit Log", null], ["Administration", "Employees", null], ["Administration", "Departments", null], ["Administration", "Google Sheets Sync", null], ["Administration", "Legacy Data", null],
  ];
  var pal = { open: false, items: [], idx: 0 };
  function paletteItems(q) {
    var out = [], ql = q.trim().toLowerCase(), qn = norm(q);
    function m(t) { return !ql || t.toLowerCase().indexOf(ql) >= 0; }
    var modes = [["Command — fleet by site", "dashboard", "1"], ["Assets — sector scope", "assets", "2"], ["Triage — approvals", "workflow", "3"]];
    modes.forEach(function (x) { if (m(x[0])) out.push({ g: "Go to", t: x[0], r: "<kbd>" + x[2] + "</kbd>", go: x[1], ic: "mode" }); });
    var acts = [["Approve next waiting operation", "workflow"], ["Show Offline GPS by site", "q:offline"], ["Show Public SIMs to replace by site", "q:public"], ["Show SIM usage ≥ 100 % by site", "q:sim"], ["Show open FMS updates by site", "q:fms"], ["Show assets with no driver by site", "q:nodriver"], ["Keyboard shortcuts", "keys"]];
    acts.forEach(function (x) { if (m(x[0])) out.push({ g: "Actions", t: x[0], r: "", go: x[1], ic: "act" }); });
    SITES.forEach(function (s) { if (m(s.name + " sector " + s.dept)) out.push({ g: "Sites", t: s.name + " <small>" + esc(s.place) + "</small>", r: s.stat.assets + " assets", go: "site:" + s.id, ic: "site" }); });
    MODULES.forEach(function (x) { if (m(x[1] + " " + x[0])) out.push({ g: "Modules", t: esc(x[1]), r: esc(x[0]), go: x[2] || "soon:" + x[1], ic: "mod" }); });
    if (qn.length >= 2) {
      var hits = [];
      ASSETS.forEach(function (a) {
        var f = [["Asset", a.no], ["Plate", a.plate], ["GPS IMEI", a.gps && a.gps.imei], ["GPS SIM ICCID", a.gps && a.gps.sim.iccid], ["Dashcam IMEI", a.dashcam && a.dashcam.imei], ["Dashcam SIM ICCID", a.dashcam && a.dashcam.sim.iccid]];
        for (var i = 0; i < f.length; i++) { if (f[i][1] && norm(f[i][1]).indexOf(qn) >= 0) { hits.push({ a: a, what: f[i][0], val: f[i][1] }); break; } }
      });
      hits.slice(0, 8).forEach(function (h) {
        var v = esc(h.val), k = v.toLowerCase().indexOf(ql);
        if (k >= 0) v = v.slice(0, k) + "<mark>" + v.slice(k, k + ql.length) + "</mark>" + v.slice(k + ql.length);
        out.push({ g: "Assets (" + hits.length + ")", t: '<span class="mono">' + h.a.no + "</span><small>" + h.what + ' <span class="mono">' + v + "</span></small>", r: esc(siteOfAsset(h.a).name), go: "asset:" + h.a.no, ic: "asset" });
      });
    }
    // assets first when the query looks like a number
    if (/^[\d-]{2,}$/.test(q.trim())) out.sort(function (x, y) { return (y.ic === "asset") - (x.ic === "asset"); });
    return out;
  }
  var PAL_IC = {
    mode: '<svg viewBox="0 0 16 16"><rect x="2" y="2" width="5" height="5"/><rect x="9" y="2" width="5" height="5"/><rect x="2" y="9" width="5" height="5"/><rect x="9" y="9" width="5" height="5"/></svg>',
    act: '<svg viewBox="0 0 16 16"><path d="M3 8h9M9 4.5 12.5 8 9 11.5"/></svg>',
    site: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="2"/></svg>',
    mod: '<svg viewBox="0 0 16 16"><path d="M2.5 4h11M2.5 8h11M2.5 12h7"/></svg>',
    asset: '<svg viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><circle cx="6" cy="6.5" r="1.6"/><path d="M9 9h3v3H9z"/></svg>',
  };
  function openPalette() {
    pal.open = true; $("#palette").hidden = false;
    var inp = $("#palInput"); inp.value = ""; pal.idx = 0; drawPalette(); inp.focus();
  }
  function closePalette() { pal.open = false; $("#palette").hidden = true; }
  function drawPalette() {
    pal.items = paletteItems($("#palInput").value);
    var html = "", lastG = null;
    if (!pal.items.length) html = '<div class="pal-empty">No module, site or asset matches. Try an asset number like 007-0, an IMEI starting 35 or an ICCID starting 89966.</div>';
    pal.items.forEach(function (it, i) {
      if (it.g !== lastG) { html += '<div class="pal-g">' + esc(it.g) + "</div>"; lastG = it.g; }
      html += '<div class="pal-i' + (i === pal.idx ? " on" : "") + '" role="option" aria-selected="' + (i === pal.idx) + '" data-i="' + i + '">' + PAL_IC[it.ic] + '<span class="t">' + it.t + '</span><span class="r">' + it.r + "</span></div>";
    });
    $("#palList").innerHTML = html;
    var on = $(".pal-i.on", $("#palList")); if (on) on.scrollIntoView({ block: "nearest" });
  }
  function runGo(go) {
    if (!go) return;
    if (go === "keys") { showKeys(); return; }
    if (go.indexOf("q:") === 0) { state.queue = go.slice(2); autoSiteForQueue(); navTo("dashboard"); return; }
    if (go.indexOf("site:") === 0) { state.site = go.slice(5); state.asset = defaultAsset(state.site); navTo("assets", true); return; }
    if (go.indexOf("asset:") === 0) { var a = BY_NO[go.slice(6)]; state.site = siteOfAsset(a).id; state.asset = a.no; state.tab = "equipment"; navTo("assets", true); return; }
    if (go.indexOf("soon:") === 0) { toast("<b>" + esc(go.slice(5)) + "</b> would open here — not part of this three-screen exploration"); return; }
    navTo(go);
  }
  function navTo(mode, force) {
    if (("#" + mode) !== location.hash) location.hash = mode; // hashchange → route → setMode
    else setMode(mode, { force: !!force });
  }

  /* ───────────── misc UI ───────────── */
  var toastT = null;
  function toast(html) { var t = $("#toast"); t.innerHTML = html; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove("on"); }, 2800); }
  function showKeys() { $("#keys").hidden = false; $("[data-close-keys]").focus(); }
  function hideKeys() { $("#keys").hidden = true; }
  function autoSiteForQueue() {
    if (!state.queue) return;
    if (queueAt(state.queue, state.site) > 0) return;
    var best = SITES.slice().sort(function (a, b) { return queueAt(state.queue, b.id) - queueAt(state.queue, a.id); })[0];
    if (best && queueAt(state.queue, best.id) > 0) state.site = best.id;
  }
  function flashSite(id) {
    var el = $('.site[data-site="' + id + '"]', pinsEl); if (!el || REDUCED) return;
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
  }
  function cycleSite(d) {
    var i = SITES.map(function (s) { return s.id; }).indexOf(state.site);
    state.site = SITES[(i + d + SITES.length) % SITES.length].id;
    if (state.mode === "assets") { state.asset = defaultAsset(state.site); renderAll(); animateView(targetView(), 440); }
    else { renderAll(); flashSite(state.site); }
  }

  /* ───────────── events ───────────── */
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act]");
    if (e.target.closest("#palette") && !e.target.closest(".palette")) { closePalette(); return; }
    if (e.target.closest("#keys") && !e.target.closest(".keys")) { hideKeys(); return; }
    var pi = e.target.closest(".pal-i"); if (pi) { var it = pal.items[+pi.getAttribute("data-i")]; closePalette(); runGo(it.go); return; }
    if (e.target.closest("[data-close-keys]")) { hideKeys(); return; }
    if (!t) return;
    var act = t.getAttribute("data-act");
    switch (act) {
      case "site":
        var id = t.getAttribute("data-site");
        if (state.mode === "assets") { if (id !== state.site) { state.site = id; state.asset = defaultAsset(id); renderAll(); animateView(targetView(), 460); } }
        else { state.site = id; renderInspector(); paintMap(); flashSite(id); }
        break;
      case "queue":
        var q = t.getAttribute("data-q");
        state.queue = state.queue === q ? null : q; autoSiteForQueue();
        renderQueues(); renderInspector(); renderCommandUi(); paintMap(); flashSite(state.site);
        break;
      case "clearq": state.queue = null; renderAll(); break;
      case "qgo":
        var qq = t.getAttribute("data-q");
        if (qq === "approvals") navTo("workflow");
        else toast("<b>" + esc(Q[qq].label) + "</b> opens its module here — outside this three-screen exploration");
        break;
      case "scope": state.asset = defaultAsset(state.site); navTo("assets", true); break;
      case "tri-site":
        var w = orderedQueue().filter(function (x) { return siteOfAsset(x.asset).id === state.site; });
        if (w.length) state.wf.sel = w[0].ref; else toast("No approvals waiting at <b>" + esc(SITE[state.site].name) + "</b> · opening the full queue");
        navTo("workflow");
        break;
      case "tl":
        var i = +t.getAttribute("data-i");
        state.tlFocus = state.tlFocus === i ? null : i;
        var sid = t.getAttribute("data-site"); if (sid && state.tlFocus != null) state.site = sid;
        renderTimeline(); renderInspector(); paintMap(); if (state.tlFocus != null) flashSite(sid);
        break;
      case "asset": state.asset = t.getAttribute("data-no"); $$(".cell", overlay).forEach(function (c) { c.classList.toggle("sel", c === t); }); renderDossier(); break;
      case "tab": state.tab = t.getAttribute("data-t"); renderDossier(); var tb = $('.tab[data-t="' + state.tab + '"]'); if (tb) tb.focus(); break;
      case "dc": state.dc = t.getAttribute("data-v"); $$(".seg button").forEach(function (b) { var on = b === t; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }); updateMatrixFilter(); break;
      case "issue": break; // handled on change
      case "soon": toast("<b>" + esc(t.getAttribute("data-what")) + "</b> — would open here (not part of this exploration)"); break;
      case "pick": pick(t.getAttribute("data-ref")); break;
      case "approve": decide("approve"); break;
      case "reject": if (state.wf.reasonOpen) confirmReject(); else openReject(); break;
      case "defer": decide("defer"); break;
    }
  });
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.matches('input[data-act="issue"]')) { state.issues[t.getAttribute("data-k")] = t.checked; updateMatrixFilter(); }
  });
  $("#omniBtn").addEventListener("click", openPalette);
  $("#helpBtn").addEventListener("click", showKeys);
  $("#palInput").addEventListener("input", function () { pal.idx = 0; drawPalette(); });
  $("#palList").addEventListener("mousemove", function (e) { var pi = e.target.closest(".pal-i"); if (pi) { var i = +pi.getAttribute("data-i"); if (i !== pal.idx) { pal.idx = i; $$(".pal-i").forEach(function (x, j) { x.classList.toggle("on", j === i); }); } } });

  document.addEventListener("keydown", function (e) {
    var k = e.key, typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "");
    if ((e.ctrlKey || e.metaKey) && (k === "k" || k === "K")) { e.preventDefault(); pal.open ? closePalette() : openPalette(); return; }
    if (pal.open) {
      if (k === "Escape") { e.preventDefault(); closePalette(); $("#omniBtn").focus(); }
      else if (k === "ArrowDown") { e.preventDefault(); pal.idx = Math.min(pal.items.length - 1, pal.idx + 1); drawPalette(); }
      else if (k === "ArrowUp") { e.preventDefault(); pal.idx = Math.max(0, pal.idx - 1); drawPalette(); }
      else if (k === "Enter") { e.preventDefault(); var it = pal.items[pal.idx]; if (it) { closePalette(); runGo(it.go); } }
      return;
    }
    if (!$("#keys").hidden) { if (k === "Escape" || k === "?") { e.preventDefault(); hideKeys(); } return; }
    if (document.activeElement && document.activeElement.id === "reasonTxt") {
      if (k === "Enter" && !e.shiftKey) { e.preventDefault(); confirmReject(); }
      else if (k === "Escape") { e.preventDefault(); state.wf.reasonOpen = false; renderDecision(); }
      else { var box = $("#reasonBox"); if (box && box.classList.contains("err")) { box.classList.remove("err"); $("#reasonMsg").textContent = "At least 3 characters"; } }
      return;
    }
    if (typing) { if (k === "Escape") document.activeElement.blur(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === "/") { e.preventDefault(); openPalette(); return; }
    if (k === "?") { e.preventDefault(); showKeys(); return; }
    if (k === "1") { navTo("dashboard"); return; }
    if (k === "2") { navTo("assets"); return; }
    if (k === "3") { navTo("workflow"); return; }
    if (state.mode === "workflow") {
      var kl = k.toLowerCase();
      if (kl === "j" || k === "ArrowDown") { e.preventDefault(); selectRel(1); }
      else if (kl === "k" || k === "ArrowUp") { e.preventDefault(); selectRel(-1); }
      else if (kl === "a") { e.preventDefault(); decide("approve"); }
      else if (kl === "r") { e.preventDefault(); openReject(); }
      else if (kl === "d") { e.preventDefault(); decide("defer"); }
      return;
    }
    if (k === "[") { cycleSite(-1); return; }
    if (k === "]") { cycleSite(1); return; }
    if (state.mode === "dashboard") {
      if (k === "Escape" && (state.queue || state.tlFocus != null)) { state.queue = null; state.tlFocus = null; renderAll(); return; }
      if (k === "Enter" && (document.activeElement === document.body || document.activeElement === stage)) { state.asset = defaultAsset(state.site); navTo("assets", true); }
    }
  });

  function route() {
    var h = (location.hash || "").replace("#", "");
    var m = h === "assets" || h === "workflow" ? h : "dashboard";
    setMode(m, { force: true });
  }
  window.addEventListener("hashchange", route);
  var rT = null;
  window.addEventListener("resize", function () { clearTimeout(rT); rT = setTimeout(function () { applyView(targetView()); if (state.mode === "dashboard") layoutTimeline(); }, 60); });

  /* ───────────── boot ───────────── */
  buildMap();
  state.mode = null;
  var h0 = (location.hash || "").replace("#", "");
  var m0 = h0 === "assets" || h0 === "workflow" ? h0 : "dashboard";
  state.mode = m0;
  shell.setAttribute("data-mode", m0);
  if (m0 === "assets") state.asset = defaultAsset(state.site);
  if (m0 === "workflow") state.wf.sel = orderedQueue()[0].ref;
  // start from the whole country, then settle on the mode's view
  requestAnimationFrame(function () {
    applyView(fullView());
    setMode(m0, { force: true });
  });
})();
