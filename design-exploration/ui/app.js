/* 4S-OMS style preview — one shared app for the three style variations (same layout, navigation,
   content and hierarchy). Sample data only (../shared/sample-data.js). Pages by hash:
   #dashboard · #assets · #devices · #sims · #approvals (other menu items show a preview empty state). */
(function (global, document) {
  "use strict";

  var S = global.BQ_SAMPLE;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var fmt = function (n) { return Number(n).toLocaleString("en-US"); };
  var reduced = global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var date = function (iso) { if (!iso) return "—"; var d = new Date(iso.length === 10 ? iso + "T00:00:00Z" : iso); return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear(); };
  var time = function (iso) { return iso && iso.length > 10 ? iso.slice(11, 16) : ""; };

  // ------------------------------------------------------------------ icons (stroke icons, 24 grid)
  var P = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
    approvals: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
    truck: '<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3.5V16h-7"/><circle cx="7" cy="17.5" r="2"/><circle cx="17" cy="17.5" r="2"/>',
    gps: '<circle cx="12" cy="10" r="3"/><path d="M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11Z"/>',
    camera: '<rect x="2.5" y="6.5" width="13" height="11" rx="2.5"/><path d="m15.5 10.5 6-3v9l-6-3"/>',
    sim: '<path d="M6 3h8l4 4v14H6z"/><rect x="9" y="11" width="6" height="6" rx="1"/>',
    gauge: '<path d="M12 14 16 9"/><path d="M3.5 18a9 9 0 1 1 17 0"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    wifioff: '<path d="M2 8.8a15 15 0 0 1 4.2-2.6"/><path d="M10.7 5.1A15 15 0 0 1 22 8.8"/><path d="M5 12.5a10 10 0 0 1 5.2-2.6"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="m2 2 20 20"/><circle cx="12" cy="20" r=".6"/>',
    file: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="m9 14 2 2 4-4"/>',
    sparkles: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><path d="m6 6 2 2M16 16l2 2M6 18l2-2M16 8l2-2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M21.5 20a6.5 6.5 0 0 0-4-6"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 20a2 2 0 0 0 3.4 0"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    chev: '<path d="m6 9 6 6 6-6"/>',
    chevl: '<path d="m15 6-6 6 6 6"/>',
    chevr: '<path d="m9 6 6 6-6 6"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.2" r=".6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    download: '<path d="M12 4v11m-5-5 5 5 5-5"/><path d="M4 19h16"/>',
    upload: '<path d="M12 20V9m-5 5 5-5 5 5"/><path d="M4 5h16"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    building: '<path d="M4 21V4h11v17"/><path d="M15 9h5v12"/><path d="M8 8h3M8 12h3M8 16h3"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-8 9"/>',
    scale: '<path d="M12 4v16M5 20h14"/><path d="M5 8h14"/><path d="m5 8-3 6h6zM19 8l-3 6h6z"/>',
    pwas: '<path d="M4 18h16"/><path d="M6 18V9l6-4 6 4v9"/><path d="M10 18v-5h4v5"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    wifi: '<path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="20" r=".6"/>',
    collapse: '<path d="m15 6-6 6 6 6"/><path d="M20 5v14"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
  };
  function icon(name) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || "") + "</svg>"; }

  // ------------------------------------------------------------------ derived sample data
  var assets = S.assets;
  var issueOf = function (a) {
    if (a.offlineDays) return { key: "offline", label: "Offline " + a.offlineDays + " d", tone: "bad" };
    if (a.gps && a.gps.sim.profile === "Public") return { key: "public", label: "Public SIM", tone: "warn" };
    if ((a.gps && !a.gps.configured) || (a.dashcam && !a.dashcam.configured)) return { key: "config", label: "Needs configuration", tone: "info" };
    if (a.gps && !a.driver) return { key: "nodriver", label: "No driver", tone: "violet" };
    if (!a.gps) return { key: "nogps", label: "No GPS", tone: "neutral" };
    return { key: "ok", label: "Healthy", tone: "ok" };
  };
  // Every SIM on an asset, plus stock (sample).
  var sims = [];
  assets.forEach(function (a) {
    if (a.gps) sims.push({ iccid: a.gps.sim.iccid, msisdn: a.gps.sim.msisdn, kind: "GPS", profile: a.gps.sim.profile, provider: a.gps.sim.providerStatus, usage: a.gps.sim.usagePct, asset: a, status: a.gps.sim.profile === "Public" ? "Public" : "Installed" });
    if (a.dashcam) sims.push({ iccid: a.dashcam.sim.iccid, msisdn: a.dashcam.sim.msisdn, kind: "Dashcam", profile: "M2MLight", provider: a.dashcam.sim.providerStatus, usage: a.dashcam.sim.usagePct, asset: a, status: "Installed" });
  });
  var seq = 7341;
  var fake = function (prefix, n) { seq = (seq * 9301 + 49297) % 233280; return prefix + String(seq).padStart(6, "0") + String(n * 7919 % 1000000).padStart(n > 99 ? 6 : 6, "0"); };
  for (var i = 0; i < 61; i++) sims.push({ iccid: fake("8996601", i).slice(0, 19).padEnd(19, "4"), msisdn: "966" + String(500000000 + i * 1371), kind: i % 4 === 0 ? "Dashcam" : "GPS", profile: "M2MLight", provider: "Inactive", usage: null, asset: null, status: "Available" });
  for (var j = 0; j < 9; j++) sims.push({ iccid: fake("8996602", j + 80).slice(0, 19).padEnd(19, "2"), msisdn: "966" + String(510000000 + j * 977), kind: "GPS", profile: "Public", provider: "Active", usage: null, asset: null, status: "Removed · to cancel" });
  var installedSims = sims.filter(function (s) { return s.usage != null; });
  var bands = { low: 0, mid: 0, high: 0, over: 0 };
  installedSims.forEach(function (s) { if (s.usage >= 100) bands.over++; else if (s.usage >= 80) bands.high++; else if (s.usage >= 40) bands.mid++; else bands.low++; });

  // Devices: installed ones from the assets, stock from the sample inventory counts.
  var devices = [];
  assets.forEach(function (a) {
    if (a.gps) devices.push({ imei: a.gps.imei, kind: "GPS", status: "Installed", configured: a.gps.configured, asset: a, location: a.dept, since: a.gps.installedOn, sim: a.gps.sim });
    if (a.dashcam) devices.push({ imei: a.dashcam.imei, serial: a.dashcam.serial, kind: "Dashcam", status: "Installed", configured: a.dashcam.configured, asset: a, location: a.dept, since: a.dashcam.installedOn, sim: a.dashcam.sim, ai: a.dashcam.ai });
  });
  var LOC = S.inventory.locations.map(function (l) { return l.name; });
  [["GPS", S.inventory.gps], ["Dashcam", S.inventory.dashcam]].forEach(function (pair) {
    var k = pair[0], inv = pair[1], n = 0;
    [["Available", inv.available], ["Reserved", inv.reserved], ["Maintenance", inv.maintenance], ["Defective", inv.defective]].forEach(function (st) {
      for (var x = 0; x < st[1]; x++, n++) {
        devices.push({ imei: "35" + String(7100000000000 + n * 7919 + (k === "GPS" ? 0 : 500000)).slice(0, 13), kind: k, status: st[0], configured: st[0] === "Available" ? n % 3 !== 0 : true, asset: null, location: st[0] === "Maintenance" ? "Workshop (maintenance)" : LOC[n % 3], since: "2026-" + String(6 + (n % 6)).padStart(2, "0") + "-" + String(1 + (n * 3) % 27).padStart(2, "0") });
      }
    });
  });

  // Installations per month (last 6 months), from the sample installation dates.
  var monthKeys = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  var perMonth = monthKeys.map(function (m) {
    return {
      m: m, label: MONTHS[Number(m.slice(5)) - 1],
      gps: assets.filter(function (a) { return a.gps && a.gps.installedOn.slice(0, 7) === m; }).length,
      dashcam: assets.filter(function (a) { return a.dashcam && a.dashcam.installedOn.slice(0, 7) === m; }).length,
    };
  });
  var approvals = S.approvals.slice();
  var counts = {
    gps: S.summary.installedGps, dashcam: S.summary.installedDashcam, ai: S.summary.installedAiCamera,
    offline: S.summary.offlineGps, offline14: S.summary.offlineOver14, publicSims: S.summary.publicSimsInstalled,
    noDriver: S.summary.noDriver, config: S.summary.requiresConfiguration, fms: S.summary.fmsOpen,
  };
  var DEPT_TONE = { LG: "accent", FC: "violet", "4S": "info", MG: "ok", JF: "warn", RT: "bad", YB: "neutral" };

  // ------------------------------------------------------------------ shell
  var NAV = [
    { group: "Overview", items: [["dashboard", "Dashboard", "home"]] },
    { group: "Operations", items: [["approvals", "Approvals", "approvals", function () { return approvals.length; }], ["operations", "Operations", "history"], ["fms", "FMS Updates", "file"]] },
    { group: "Fleet", items: [["assets", "Assets", "truck"], ["devices", "GPS & Dashcams", "gps"], ["sims", "SIM Cards", "sim"], ["offline", "Offline GPS", "wifioff"]] },
    { group: "More", collapsible: true, items: [["consumption", "SIM Consumption", "gauge"], ["cancellation", "Cancellation Batches", "ban"], ["wasl", "WASL & TGA", "file"], ["lookup", "AI Lookup", "sparkles"]] },
    { group: "Administration", collapsible: true, items: [["users", "Users & Roles", "users"], ["technicians", "Technician List", "user"], ["audit", "Audit Log", "history"], ["departments", "Departments", "building"], ["settings", "Google Sheets Sync", "settings"]] },
  ];
  var TITLES = { dashboard: "Dashboard", approvals: "Approvals", assets: "Assets", devices: "GPS & Dashcams", sims: "SIM Cards", asset: "Assets", device: "GPS & Dashcams" };

  function shell() {
    var navHtml = NAV.map(function (g) {
      var items = g.items.map(function (it) {
        var c = it[3] ? it[3]() : 0;
        return '<a class="nav__item" href="#' + it[0] + '" data-nav="' + it[0] + '" title="' + esc(it[1]) + '">' + icon(it[2]) + "<span>" + esc(it[1]) + "</span>" + (c ? '<em class="nav__count" data-count-for="' + it[0] + '">' + c + "</em>" : "") + "</a>";
      }).join("");
      if (!g.collapsible) return '<div class="nav__group"><span class="nav__label">' + g.group + "</span>" + items + "</div>";
      return '<div class="nav__group"><button class="nav__item" type="button" data-toggle-group aria-expanded="false">' + icon(g.group === "More" ? "layers" : "settings") + "<span>" + g.group + '</span><svg class="nav__chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + P.chev + '</svg></button><div class="nav__sub"><div>' + items + "</div></div></div>";
    }).join("");
    document.body.insertAdjacentHTML("afterbegin",
      '<div class="ambient" aria-hidden="true"><span></span><span></span><span></span></div>' +
      '<div class="app" id="app">' +
      '<aside class="sidebar" aria-label="Main navigation"><div class="brand"><span class="brand__logo" aria-hidden="true"><svg viewBox="0 0 120 120"><defs><linearGradient id="fieldpin-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5e0f0d"/><stop offset="0.5" stop-color="#b3221f"/><stop offset="1" stop-color="#f2594b"/></linearGradient></defs><rect width="120" height="120" rx="26" fill="url(#fieldpin-g)"/><path d="M60 22c-15 0-27 12-27 27 0 19 27 49 27 49s27-30 27-49c0-15-12-27-27-27z" fill="#fff"/><path d="M68 41a9 9 0 0 1-11.8 8.5L47 58.7a3.4 3.4 0 0 1-4.8-4.8l9.2-9.2A9 9 0 0 1 62.3 33l-5.4 5.4 2.2 4.6 4.6 2.2L69.1 40c-.1.3-.1.7-1.1 1z" fill="#1f2328"/></svg></span><span class="brand__name">4S-OMS<small>Operations &amp; Maintenance</small></span></div>' +
      '<nav class="nav">' + navHtml + "</nav>" +
      '<div class="sidebar__foot"><span class="avatar avatar--sm">L</span><span class="who" style="font-size:12.5px;line-height:1.2"><b style="display:block">Lujain</b><span style="opacity:.7">System Administrator</span></span><button class="collapse-btn" type="button" data-collapse aria-label="Collapse the menu">' + icon("collapse") + "</button></div></aside>" +
      '<div class="main"><header class="topbar"><div class="crumbs" id="crumbs"></div>' +
      '<div class="search"><label class="sr-only" for="gsearch">Search</label>' + icon("search") + '<input id="gsearch" type="search" autocomplete="off" placeholder="Search assets, IMEI, ICCID…" /><kbd>/</kbd><div id="gsearch-pop"></div></div>' +
      '<span class="sample-tag" title="All numbers, names and identifiers are fictional">Sample data</span>' +
      '<div style="position:relative"><button class="btn btn--primary" type="button" data-menu="new">' + icon("plus") + 'New</button></div>' +
      '<div style="position:relative"><button class="icon-btn" type="button" data-menu="notifications" aria-label="Notifications">' + icon("bell") + '<span class="dot-badge"></span></button></div>' +
      '<div style="position:relative"><button class="user-btn" type="button" data-menu="user"><span class="avatar">L</span><span class="who"><b>Lujain</b><small>Administrator</small></span></button></div>' +
      '</header><main class="page" id="page" tabindex="-1"></main></div></div><div class="toasts" id="toasts" aria-live="polite"></div>');
  }

  // ------------------------------------------------------------------ small components
  function chip(label, tone, plain) { return '<span class="chip tone-' + tone + (plain ? " chip--plain" : "") + '">' + esc(label) + "</span>"; }
  function deptChip(a) { var t = DEPT_TONE[a.deptCode] || "neutral"; return '<span class="dept"><span class="dept__dot tone-' + t + '">' + esc(a.deptCode) + "</span>" + esc(a.dept) + "</span>"; }
  function eq(on, kind, extra) {
    var ic = kind === "GPS" ? "gps" : "camera";
    if (!on) return '<span class="eq eq--off"><span class="eq__ico tone-neutral">' + icon(ic) + "</span>None</span>";
    return '<span class="eq"><span class="eq__ico tone-' + (extra === "offline" ? "bad" : extra === "config" ? "info" : "ok") + '">' + icon(ic) + "</span>" + (extra === "offline" ? "Offline" : extra === "config" ? "Configure" : "Online") + "</span>";
  }
  function usageBar(p) {
    if (p == null) return '<span class="subtle">—</span>';
    var tone = p >= 100 ? "var(--bad)" : p >= 80 ? "var(--warn)" : "var(--ok-bar)";
    return '<span class="usage"><span class="usage__bar"><i style="width:' + Math.min(100, p) + "%;background:" + tone + '"></i></span><b>' + p + " %</b></span>";
  }
  function empty(title, text, action) {
    return '<div class="empty"><div class="empty__art"><span></span><span></span>' + icon("search") + "</div><h3>" + esc(title) + "</h3><p>" + esc(text) + "</p>" + (action || "") + "</div>";
  }

  function toast(title, sub, tone) {
    var box = $("#toasts");
    var t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = '<span class="toast__icon tone-' + (tone || "ok") + '">' + icon(tone === "bad" ? "alert" : tone === "warn" ? "alert" : "check") + "</span><div><b>" + esc(title) + "</b>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</div>";
    box.appendChild(t);
    setTimeout(function () { t.classList.add("is-leaving"); setTimeout(function () { t.remove(); }, 320); }, 3600);
  }

  function countUp(el) {
    var to = Number(el.getAttribute("data-count"));
    if (reduced) { el.textContent = fmt(to); return; }
    var start = null;
    function step(ts) {
      if (!start) start = ts;
      var k = Math.min(1, (ts - start) / 900);
      el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // ------------------------------------------------------------------ dashboard
  function spark(values, color) {
    var max = Math.max.apply(null, values) || 1;
    var pts = values.map(function (v, i) { return (i * (96 / (values.length - 1))).toFixed(1) + "," + (30 - (v / max) * 26).toFixed(1); });
    return '<svg class="kpi__spark" viewBox="0 0 96 34" aria-hidden="true"><polyline points="' + pts.join(" ") + '" fill="none" stroke="' + color + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  function kpi(opts) {
    return '<button class="kpi card glass card--hover" type="button" data-go="' + opts.go + '"><span class="kpi__top"><span class="kpi__label">' + opts.label + '</span><span class="kpi__icon tone-' + opts.tone + '">' + icon(opts.icon) + "</span></span>" +
      '<span class="kpi__value" data-count="' + opts.value + '">0</span><span class="kpi__foot">' + opts.foot + "</span>" + (opts.spark || "") + "</button>";
  }

  function pageDashboard(root) {
    var pending = approvals.slice(0, 4);
    var attention = [
      ["Public SIMs still installed", "Replace with M2MLight, then cancel", counts.publicSims, "warn", "sim", "sims?public"],
      ["SIMs at 100 % or more", bands.high + " more above 80 % this month", bands.over, "bad", "gauge", "sims?over"],
      ["GPS assets without a driver", "Assign a driver on the asset", counts.noDriver, "violet", "user", "assets?nodriver"],
      ["Devices need configuration", "Configure, then confirm", counts.config, "info", "settings", "devices?config"],
      ["Open FMS updates", "Re-enter the change in FMS", counts.fms, "accent", "file", "fms"],
    ];
    root.innerHTML =
      '<section class="hero stagger"><div style="position:relative"><h1>Good morning, Lujain</h1><p>Here is what is happening across the fleet today · Wednesday, 3 December 2026</p></div>' +
      '<div class="hero__actions"><button class="btn btn--hero" type="button" data-go="assets">' + icon("search") + 'Find an asset</button><button class="btn btn--primary" type="button" data-go="approvals">' + icon("approvals") + "Review " + approvals.length + ' approvals</button></div><span class="hero__glow"></span></section>' +
      '<section class="grid grid--kpi stagger">' +
      kpi({ label: "GPS installed", value: counts.gps, icon: "gps", tone: "accent", go: "devices", foot: '<span class="trend trend--up">+' + perMonth[4].gps + "</span> in November", spark: spark(perMonth.map(function (m) { return m.gps; }), "var(--accent)") }) +
      kpi({ label: "Dashcams installed", value: counts.dashcam, icon: "camera", tone: "violet", go: "devices", foot: counts.ai + " with an AI camera", spark: spark(perMonth.map(function (m) { return m.dashcam; }), "var(--violet)") }) +
      kpi({ label: "Waiting for approval", value: approvals.length, icon: "approvals", tone: "warn", go: "approvals", foot: '<span class="trend trend--warn">Oldest 5 h</span> 2 recorded offline' }) +
      kpi({ label: "Offline GPS", value: counts.offline, icon: "wifioff", tone: "bad", go: "assets?offline", foot: '<span class="trend trend--bad">' + counts.offline14 + " over 14 days</span>" }) +
      "</section>" +
      '<section class="grid grid--2-1 stagger">' +
      '<div class="card glass"><div class="card__head"><div><h2>Installations</h2><span class="subtle" style="font-size:13px">New GPS and Dashcam installations per month</span></div><div class="seg" data-seg="chart"><span class="seg__thumb"></span><button type="button" class="is-on" data-v="both">Both</button><button type="button" data-v="gps">GPS</button><button type="button" data-v="dashcam">Dashcam</button></div></div>' +
      '<div class="chart-wrap" id="chart"></div><div class="chart-legend" style="margin-top:10px"><span><i style="background:var(--chart-1)"></i>GPS</span><span><i style="background:var(--chart-2)"></i>Dashcam</span></div></div>' +
      '<div class="card glass"><div class="card__head"><div><h2>SIM usage</h2><span class="subtle" style="font-size:13px">Billing month 28 Nov – 27 Dec</span></div><button class="link" type="button" data-go="sims">Open</button></div>' +
      '<div class="donut-wrap"><div class="donut" id="donut"></div><div class="legend-list" id="donut-legend"></div></div></div>' +
      "</section>" +
      '<section class="grid grid--3-2 stagger">' +
      '<div class="card glass"><div class="card__head"><h2>Waiting for approval</h2><button class="link" type="button" data-go="approvals">View all ' + approvals.length + '</button></div><div class="list">' +
      pending.map(function (p) {
        return '<button class="list-row" type="button" data-approval="' + p.ref + '"><span class="list-row__icon tone-' + (p.category === "Dashcam" ? "violet" : "accent") + '">' + icon(p.category === "Dashcam" ? "camera" : p.category === "GPS" ? "gps" : p.category === "PWAS" ? "pwas" : "scale") + '</span><span class="list-row__main"><b>' + esc(p.category + " · " + p.operation) + "</b><small>" + esc(p.assetNo + " · " + p.technician + " · " + p.submittedMinutesAgo + " min ago") + '</small></span><span class="list-row__end">' + (p.offline ? chip("Recorded offline", "info", true) + " " : "") + '<span class="btn btn--sm">Review</span></span></button>';
      }).join("") + "</div></div>" +
      '<div class="card glass"><div class="card__head"><h2>Needs attention</h2></div><div class="list">' +
      attention.map(function (r) {
        return '<button class="list-row" type="button" data-go="' + r[5] + '"><span class="list-row__icon tone-' + r[3] + '">' + icon(r[4]) + '</span><span class="list-row__main"><b>' + r[0] + "</b><small>" + r[1] + '</small></span><span class="list-row__num">' + r[2] + "</span></button>";
      }).join("") + "</div></div>" +
      "</section>" +
      '<section class="card glass stagger" style="padding:0;overflow:hidden;margin-bottom:20px"><div class="card__head" style="padding:20px 22px 4px"><h2>Recent operations</h2><button class="link" type="button" data-go="operations">All operations</button></div>' +
      '<table class="table"><thead><tr><th>When</th><th>Asset</th><th>Operation</th><th>Technician</th><th>Status</th></tr></thead><tbody>' +
      S.feed.slice(0, 6).map(function (f, i) {
        var st = f.status === "waiting" ? chip("Waiting", "warn") : f.status === "rejected" ? chip("Rejected", "bad") : chip("Approved", "ok");
        return '<tr style="animation-delay:' + (i * 40) + 'ms" data-asset="' + f.assetNo + '"><td><span class="cell-main">' + date(f.at) + '</span><span class="cell-sub">' + time(f.at) + '</span></td><td class="mono cell-main">' + esc(f.assetNo) + "</td><td>" + esc(f.category + " · " + f.operation) + '</td><td><span class="dept"><span class="avatar avatar--sm">' + esc(f.technician[0]) + "</span>" + esc(f.technician) + "</span></td><td>" + st + "</td></tr>";
      }).join("") + "</tbody></table></section>" +
      '<section class="stagger"><div class="card__head" style="margin-bottom:12px"><h2>Shortcuts</h2></div><div class="quick">' +
      [["plus", "accent", "New operation", "Open the technician form"], ["gps", "violet", "Add a device", "GPS, Dashcam or AI camera"], ["sim", "info", "Add a SIM card", "M2MLight or Public"], ["upload", "ok", "Import usage file", "Weekly SIM consumption"]].map(function (q) {
        return '<button type="button" data-preview-action="' + q[2] + '"><span class="list-row__icon tone-' + q[1] + '">' + icon(q[0]) + "</span><span>" + q[2] + "<small>" + q[3] + "</small></span></button>";
      }).join("") + "</div></section>";

    $$("[data-count]", root).forEach(countUp);
    drawChart("both");
    drawDonut();
    initSeg($("[data-seg=chart]", root), drawChart);
  }

  function drawChart(mode) {
    var box = $("#chart");
    if (!box) return;
    var W = 640, H = 230, padL = 34, padB = 28, padT = 10;
    var max = Math.max.apply(null, perMonth.map(function (m) { return mode === "gps" ? m.gps : mode === "dashcam" ? m.dashcam : m.gps + m.dashcam; })) || 1;
    var step = Math.max(2, Math.ceil(max / 4 / 2) * 2); max = step * 4; // round ticks
    var colW = (W - padL) / perMonth.length;
    var bw = Math.min(46, colW * 0.46);
    var g = "";
    for (var t = 0; t <= 4; t++) {
      var y = padT + (H - padT - padB) * (t / 4);
      g += '<line x1="' + padL + '" x2="' + W + '" y1="' + y + '" y2="' + y + '" stroke="var(--grid-line)" stroke-dasharray="' + (t === 4 ? "0" : "3 5") + '"/><text x="' + (padL - 10) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11" fill="var(--text-3)">' + Math.round(max * (1 - t / 4)) + "</text>";
    }
    var bars = perMonth.map(function (m, i) {
      var x = padL + colW * i + (colW - bw) / 2;
      var hTot = H - padT - padB;
      var gH = mode === "dashcam" ? 0 : (m.gps / max) * hTot;
      var dH = mode === "gps" ? 0 : (m.dashcam / max) * hTot;
      var base = H - padB;
      var out = "";
      if (gH) out += '<rect class="bar" x="' + x + '" y="' + (base - gH) + '" width="' + bw + '" height="' + gH + '" rx="' + Math.min(8, bw / 3) + '" fill="url(#gradA)" style="animation-delay:' + i * 60 + 'ms"/>';
      if (dH) out += '<rect class="bar" x="' + x + '" y="' + (base - gH - dH - (gH ? 3 : 0)) + '" width="' + bw + '" height="' + dH + '" rx="' + Math.min(8, bw / 3) + '" fill="url(#gradB)" style="animation-delay:' + (i * 60 + 30) + 'ms"/>';
      out += '<rect x="' + (padL + colW * i) + '" y="' + padT + '" width="' + colW + '" height="' + (H - padT - padB) + '" fill="transparent" data-tip="' + m.label + " 2026 · GPS " + m.gps + " · Dashcam " + m.dashcam + '" data-x="' + (x + bw / 2) + '" data-y="' + (base - gH - dH - 8) + '"/>';
      out += '<text x="' + (x + bw / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="12" fill="var(--text-3)">' + m.label + (i === perMonth.length - 1 ? " (to date)" : "") + "</text>";
      return out;
    }).join("");
    box.innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="Installations per month"><defs><linearGradient id="gradA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--chart-1)"/><stop offset="1" stop-color="var(--chart-1b)"/></linearGradient><linearGradient id="gradB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--chart-2)"/><stop offset="1" stop-color="var(--chart-2b)"/></linearGradient></defs>' + g + bars + '</svg><div class="tooltip" id="chart-tip" style="opacity:0"></div>';
    var tip = $("#chart-tip");
    $$("[data-tip]", box).forEach(function (r) {
      r.addEventListener("mouseenter", function () {
        var sx = box.clientWidth / W, sy = box.clientHeight / H;
        tip.textContent = r.getAttribute("data-tip");
        tip.style.left = Number(r.getAttribute("data-x")) * sx + "px";
        tip.style.top = Number(r.getAttribute("data-y")) * sy + "px";
        tip.style.opacity = 1;
      });
      r.addEventListener("mouseleave", function () { tip.style.opacity = 0; });
    });
  }

  function drawDonut() {
    var box = $("#donut");
    if (!box) return;
    var parts = [["Under 40 %", bands.low, "var(--ok-bar)"], ["40–79 %", bands.mid, "var(--chart-2)"], ["80–99 %", bands.high, "var(--warn)"], ["100 % or more", bands.over, "var(--bad)"]];
    var total = installedSims.length;
    var r = 42, c = 2 * Math.PI * r, off = 0;
    var arcs = parts.map(function (p, i) {
      var len = (p[1] / total) * c;
      var s = '<circle cx="50" cy="50" r="' + r + '" fill="none" stroke="' + p[2] + '" stroke-width="12" stroke-linecap="butt" stroke-dasharray="' + (reduced ? len : 0) + " " + c + '" stroke-dashoffset="' + -off + '" data-len="' + len + '" style="transition:stroke-dasharray .9s var(--ease) ' + i * 0.12 + 's"/>';
      off += len;
      return s;
    }).join("");
    box.innerHTML = '<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="' + r + '" fill="none" stroke="var(--track)" stroke-width="12"/>' + arcs + '</svg><div class="donut__center"><div><b>' + total + "</b><small>installed SIMs</small></div></div>";
    requestAnimationFrame(function () { requestAnimationFrame(function () { $$("circle[data-len]", box).forEach(function (cEl) { cEl.setAttribute("stroke-dasharray", cEl.getAttribute("data-len") + " " + c); }); }); });
    $("#donut-legend").innerHTML = parts.map(function (p) { return '<div class="legend-row"><i style="background:' + p[2] + '"></i><span>' + p[0] + "</span><b>" + p[1] + "</b></div>"; }).join("");
  }

  function initSeg(seg, onChange) {
    if (!seg) return;
    var thumb = $(".seg__thumb", seg);
    function place(b) { thumb.style.left = b.offsetLeft + "px"; thumb.style.width = b.offsetWidth + "px"; }
    var on = $("button.is-on", seg);
    requestAnimationFrame(function () { place(on); });
    $$("button", seg).forEach(function (b) {
      b.addEventListener("click", function () {
        $$("button", seg).forEach(function (x) { x.classList.toggle("is-on", x === b); });
        place(b);
        onChange(b.getAttribute("data-v"));
      });
    });
  }

  // ------------------------------------------------------------------ assets
  var assetState = { q: "", dept: "", dc: "all", issue: "", page: 1 };
  function pageAssets(root, arg) {
    if (arg) { assetState.issue = arg; assetState.page = 1; }
    var issueCounts = { offline: 0, public: 0, config: 0, nodriver: 0 };
    assets.forEach(function (a) {
      if (a.offlineDays) issueCounts.offline++;
      if (a.gps && a.gps.sim.profile === "Public") issueCounts.public++;
      if ((a.gps && !a.gps.configured) || (a.dashcam && !a.dashcam.configured)) issueCounts.config++;
      if (a.gps && !a.driver) issueCounts.nodriver++;
    });
    root.innerHTML =
      '<div class="page-head stagger"><div><h1>Assets</h1><p>' + assets.length + ' assets from BQ FLEET · select one to see its equipment and history</p></div><div class="head-actions"><button class="btn" type="button" data-preview-action="Export to Excel">' + icon("download") + "Export</button></div></div>" +
      '<section class="card glass table-card stagger"><div class="toolbar">' +
      '<label class="field field--search"><span class="sr-only">Search assets</span>' + icon("search") + '<input id="aq" type="search" placeholder="Asset no., IMEI or ICCID" value="' + esc(assetState.q) + '" autocomplete="off" /></label>' +
      '<div style="position:relative"><button class="select-btn" type="button" id="dept-btn" aria-haspopup="listbox" aria-expanded="false"><span>' + (assetState.dept || "All departments") + "</span>" + icon("chev") + "</button></div>" +
      '<div class="seg" id="dc-seg"><span class="seg__thumb"></span><button type="button" data-v="all"' + (assetState.dc === "all" ? ' class="is-on"' : "") + '>All</button><button type="button" data-v="yes"' + (assetState.dc === "yes" ? ' class="is-on"' : "") + '>With Dashcam</button><button type="button" data-v="no"' + (assetState.dc === "no" ? ' class="is-on"' : "") + ">GPS only</button></div>" +
      '<div class="filter-chips" id="issue-chips">' +
      [["", "All"], ["offline", "Offline"], ["public", "Public SIM"], ["config", "Needs configuration"], ["nodriver", "No driver"]].map(function (c) {
        return '<button class="fchip' + (assetState.issue === c[0] ? " is-on" : "") + '" type="button" data-issue="' + c[0] + '">' + c[1] + (c[0] ? "<b>" + issueCounts[c[0]] + "</b>" : "") + "</button>";
      }).join("") + "</div></div>" +
      '<div id="atable"></div></section>';
    var q = $("#aq");
    q.addEventListener("input", function () { assetState.q = q.value.trim(); assetState.page = 1; renderAssetTable(); });
    $("#dept-btn").addEventListener("click", function (e) { e.stopPropagation(); openDeptMenu(this); });
    initSeg($("#dc-seg"), function (v) { assetState.dc = v; assetState.page = 1; renderAssetTable(); });
    $$("#issue-chips .fchip").forEach(function (b) {
      b.addEventListener("click", function () {
        assetState.issue = b.getAttribute("data-issue"); assetState.page = 1;
        $$("#issue-chips .fchip").forEach(function (x) { x.classList.toggle("is-on", x === b); });
        renderAssetTable();
      });
    });
    renderAssetTable();
  }
  function openDeptMenu(btn) {
    closePops();
    var pop = document.createElement("div");
    pop.className = "pop pop--left";
    pop.setAttribute("role", "listbox");
    pop.innerHTML = [""].concat(S.departments.map(function (d) { return d.name; })).map(function (n) {
      var d = S.departments.filter(function (x) { return x.name === n; })[0];
      return '<button class="pop__item" type="button" data-dept="' + esc(n) + '">' + (d ? '<span class="dept__dot tone-' + (DEPT_TONE[d.code] || "neutral") + '">' + d.code + "</span>" : '<span class="dept__dot tone-neutral">' + icon("layers") + "</span>") + '<span style="align-self:center">' + (n || "All departments") + "</span>" + (assetState.dept === n ? '<span style="margin-left:auto;color:var(--accent-text)">' + icon("check") + "</span>" : "") + "</button>";
    }).join("");
    btn.parentNode.appendChild(pop);
    btn.setAttribute("aria-expanded", "true");
    $$("[data-dept]", pop).forEach(function (b) {
      b.addEventListener("click", function () { assetState.dept = b.getAttribute("data-dept"); assetState.page = 1; btn.firstChild.textContent = assetState.dept || "All departments"; closePops(); renderAssetTable(); });
    });
  }
  function filteredAssets() {
    var q = assetState.q.toLowerCase().replace(/\s+/g, "");
    return assets.filter(function (a) {
      if (assetState.dept && a.dept !== assetState.dept) return false;
      if (assetState.dc === "yes" && !a.dashcam) return false;
      if (assetState.dc === "no" && a.dashcam) return false;
      if (assetState.issue === "offline" && !a.offlineDays) return false;
      if (assetState.issue === "public" && !(a.gps && a.gps.sim.profile === "Public")) return false;
      if (assetState.issue === "config" && !((a.gps && !a.gps.configured) || (a.dashcam && !a.dashcam.configured))) return false;
      if (assetState.issue === "nodriver" && !(a.gps && !a.driver)) return false;
      if (!q) return true;
      var hay = [a.no, a.model, a.maker, a.gps && a.gps.imei, a.gps && a.gps.sim.iccid, a.dashcam && a.dashcam.imei, a.dashcam && a.dashcam.sim.iccid, a.driver && a.driver.name].join(" ").toLowerCase().replace(/\s+/g, "");
      return hay.indexOf(q) !== -1;
    });
  }
  function renderAssetTable() {
    var list = filteredAssets();
    var per = 10, pages = Math.max(1, Math.ceil(list.length / per));
    assetState.page = Math.min(assetState.page, pages);
    var rows = list.slice((assetState.page - 1) * per, assetState.page * per);
    var box = $("#atable");
    if (!list.length) {
      box.innerHTML = empty("No asset matches", "Try another asset number, IMEI or ICCID, or clear the filters.", '<button class="btn" type="button" id="clear-filters">Clear filters</button>');
      $("#clear-filters").addEventListener("click", function () { assetState = { q: "", dept: "", dc: "all", issue: "", page: 1 }; route(); });
      return;
    }
    box.innerHTML = '<table class="table"><thead><tr><th>Asset</th><th>Department</th><th>GPS</th><th>Dashcam</th><th>Driver</th><th>Status</th></tr></thead><tbody>' +
      rows.map(function (a, i) {
        var iss = issueOf(a);
        var gpsState = !a.gps ? null : a.offlineDays ? "offline" : !a.gps.configured ? "config" : "ok";
        var dcState = !a.dashcam ? null : !a.dashcam.configured ? "config" : "ok";
        return '<tr data-asset="' + a.no + '" style="animation-delay:' + i * 25 + 'ms"><td><span class="cell-main mono">' + esc(a.no) + '</span><span class="cell-sub">' + esc(a.maker + " · " + a.model) + "</span></td><td>" + deptChip(a) + "</td><td>" + eq(!!a.gps, "GPS", gpsState) + "</td><td>" + eq(!!a.dashcam, "Dashcam", dcState) + "</td><td>" + (a.driver ? '<span class="cell-main" style="font-weight:500">' + esc(a.driver.name) + '</span><span class="cell-sub mono">' + esc(a.driver.badge) + "</span>" : '<span class="subtle">Not assigned</span>') + "</td><td>" + chip(iss.label, iss.tone) + "</td></tr>";
      }).join("") + "</tbody></table>" +
      '<div class="pager"><span>Showing ' + ((assetState.page - 1) * per + 1) + "–" + Math.min(list.length, assetState.page * per) + " of " + list.length + '</span><span class="pager__btns"><button class="btn btn--sm" type="button" data-page="-1" aria-label="Previous page"' + (assetState.page === 1 ? " disabled" : "") + ">" + icon("chevl") + '</button><button class="btn btn--sm" type="button" data-page="1" aria-label="Next page"' + (assetState.page === pages ? " disabled" : "") + ">" + icon("chevr") + "</button></span></div>";
    $$("[data-page]", box).forEach(function (b) { b.addEventListener("click", function () { assetState.page += Number(b.getAttribute("data-page")); renderAssetTable(); }); });
  }

  // ------------------------------------------------------------------ asset drawer
  function equipmentCard(title, kind, d) {
    if (!d) return '<div class="eqcard"><div class="eqcard__head"><span class="kpi__icon tone-neutral" style="width:38px;height:38px">' + icon(kind === "GPS" ? "gps" : "camera") + "</span><b>" + title + "</b>" + chip("Not installed", "neutral") + '</div><p class="subtle" style="margin:0;font-size:13px">' + (kind === "GPS" ? "Install a GPS through the technician app." : "A Dashcam can be installed after (or together with) the GPS.") + "</p></div>";
    return '<div class="eqcard"><div class="eqcard__head"><span class="kpi__icon tone-' + (kind === "GPS" ? "accent" : "violet") + '" style="width:38px;height:38px">' + icon(kind === "GPS" ? "gps" : "camera") + "</span><b>" + title + "</b>" + (d.configured ? chip("Configured", "ok") : chip("Needs configuration", "info")) + "</div>" +
      '<dl class="kv"><dt>IMEI</dt><dd class="mono">' + d.imei + "</dd>" + (d.serial ? "<dt>Serial</dt><dd class=\"mono\">" + d.serial + "</dd><dt>AI camera</dt><dd class=\"mono\">" + (d.ai || "—") + "</dd>" : "") +
      '<dt>SIM</dt><dd class="mono">' + d.sim.iccid + '</dd><dt>SIM profile</dt><dd>' + (d.sim.profile === "Public" ? chip("Public · replace", "warn") : chip("M2MLight", "ok", true)) + "</dd><dt>Usage</dt><dd>" + usageBar(d.sim.usagePct) + "</dd><dt>Installed</dt><dd>" + date(d.installedOn) + " · " + esc(d.technician) + "</dd></dl></div>";
  }
  /** Every detail opens as a full page (decision 3 Dec 2026): assets and devices have their own page. */
  function openAsset(no) { global.location.hash = "asset?" + encodeURIComponent(no); }

  function assetHistory(a) {
    var hist = [];
    if (a.gps) hist.push({ when: a.gps.installedOn, title: "GPS installed", who: a.gps.technician + " · " + a.gps.tx, tone: "accent" });
    if (a.dashcam) hist.push({ when: a.dashcam.installedOn, title: "Dashcam installed" + (a.dashcam.ai ? " with AI camera" : ""), who: a.dashcam.technician, tone: "violet" });
    a.history.forEach(function (h) { hist.push({ when: h.to, title: "Previous GPS removed · " + h.reason, who: "IMEI …" + h.imei.slice(-5) + " · in use " + date(h.from) + " – " + date(h.to), tone: "neutral" }); });
    S.approvals.filter(function (p) { return p.assetNo === a.no; }).forEach(function (p) { hist.push({ when: p.performedAt.slice(0, 10), title: p.category + " · " + p.operation + " (waiting for approval)", who: p.technician, tone: "warn" }); });
    if (a.driver) hist.push({ when: "2026-08-21", title: "Driver set to " + a.driver.name, who: "Hassan T.", tone: "info" });
    hist.push({ when: "2026-10-12", title: "Department set to " + a.dept, who: "Sara M.", tone: "info" });
    hist.sort(function (x, y) { return x.when < y.when ? 1 : -1; });
    return hist;
  }
  function docRow(name, iso) {
    if (!iso) return "";
    var d = Math.round((new Date(iso) - new Date("2026-12-03")) / 86400000);
    return '<div class="mini"><span class="list-row__icon tone-' + (d < 0 ? "bad" : d <= 30 ? "warn" : "ok") + '">' + icon("file") + '</span><span style="flex:1"><b>' + name + "</b><small>Expires " + date(iso) + "</small></span>" + chip(d < 0 ? "Expired" : d <= 30 ? "In " + d + " days" : "Valid", d < 0 ? "bad" : d <= 30 ? "warn" : "ok") + "</div>";
  }
  function timelineHtml(hist) {
    return '<ul class="timeline">' + hist.map(function (h) { return '<li><span class="timeline__dot tone-' + h.tone + '"></span><b>' + esc(h.title) + "</b><small>" + date(h.when) + " · " + esc(h.who) + "</small></li>"; }).join("") + "</ul>";
  }

  function pageAsset(root, no) {
    var a = assets.filter(function (x) { return x.no === decodeURIComponent(no || ""); })[0];
    if (!a) { root.innerHTML = empty("Asset not found", "It may have been renamed in BQ FLEET.", '<button class="btn btn--primary" type="button" data-go="assets">Back to assets</button>'); return; }
    var iss = issueOf(a);
    var hist = assetHistory(a);
    var tab = 0;
    root.innerHTML =
      '<div class="stagger"><button class="back-link" type="button" data-go="assets">' + icon("chevl") + "All assets</button></div>" +
      '<section class="hero profile-hero stagger"><div style="position:relative">' + deptChip(a) + '<h1 class="mono">' + esc(a.no) + "</h1><p>" + esc(a.maker + " " + a.model + " · " + a.year + " · plate " + a.plate) + '</p><div class="chip-row" style="margin-top:12px">' + chip(iss.label, iss.tone) + (a.gps ? chip("GPS", "neutral", true) : "") + (a.dashcam ? chip("Dashcam", "neutral", true) : "") + (a.weightSensor ? chip("Weight sensor", "neutral", true) : "") + (a.pwas ? chip("PWAS", "neutral", true) : "") + "</div></div>" +
      '<div class="hero__actions"><button class="btn btn--hero" type="button" data-preview-action="Change department">' + icon("building") + 'Department</button><button class="btn btn--primary" type="button" data-preview-action="Change driver">' + icon("user") + 'Driver</button></div><span class="hero__glow"></span></section>' +
      '<div class="page-tabs stagger"><div class="tabs">' + ["Overview", "History", "Documents"].map(function (t, i) { return '<button type="button" data-ptab="' + i + '"' + (i === 0 ? ' class="is-on"' : "") + ">" + t + "</button>"; }).join("") + '<span class="tabs__ink"></span></div></div>' +
      '<div id="ptab-body"></div>';
    var body = $("#ptab-body"), ink = $(".page-tabs .tabs__ink");
    function show(i) {
      tab = i;
      $$("[data-ptab]").forEach(function (b) { b.classList.toggle("is-on", Number(b.getAttribute("data-ptab")) === i); });
      var b = $('[data-ptab="' + i + '"]');
      ink.style.left = b.offsetLeft + "px"; ink.style.width = b.offsetWidth + "px";
      if (i === 0) {
        body.innerHTML = '<div class="stagger">' +
          '<div class="grid grid--2">' + equipmentCard("GPS", "GPS", a.gps) + equipmentCard("Dashcam", "Dashcam", a.dashcam) + "</div>" +
          '<div class="grid grid--4">' +
          '<div class="mini"><span class="list-row__icon tone-' + (a.weightSensor ? "ok" : "neutral") + '">' + icon("scale") + "</span><span><b>Weight sensor</b><small>" + (a.weightSensor ? "Installed" : "Not installed") + "</small></span></div>" +
          '<div class="mini"><span class="list-row__icon tone-' + (a.pwas ? "ok" : "neutral") + '">' + icon("pwas") + "</span><span><b>PWAS</b><small>" + (a.pwas ? "Installed" : "Not installed") + "</small></span></div>" +
          '<div class="mini"><span class="list-row__icon tone-' + (DEPT_TONE[a.deptCode] || "neutral") + '">' + icon("building") + "</span><span><b>" + esc(a.dept) + "</b><small>Set by Sara M. · 12 Oct 2026 · previously Facility</small></span></div>" +
          '<div class="mini"><span class="avatar avatar--sm">' + (a.driver ? esc(a.driver.name[0]) : "?") + "</span><span><b>" + (a.driver ? esc(a.driver.name) + ' <span class="subtle mono" style="font-weight:400">' + esc(a.driver.badge) + "</span>" : "No driver") + "</b><small>" + (a.driver ? esc(a.driver.position) + " · set by Hassan T." : "Assign one on the asset") + "</small></span></div></div>" +
          '<div class="grid grid--3-2"><section class="card glass"><div class="card__head"><h2>Recent history</h2><button class="link" type="button" data-ptab-go="1">Full history</button></div>' + timelineHtml(hist.slice(0, 5)) + "</section>" +
          '<section class="card glass"><div class="card__head"><h2>Documents</h2><span class="subtle" style="font-size:12.5px">From BQ FLEET · read-only</span></div><div class="list" style="gap:10px">' + docRow("Registration", a.registrationExpiry) + docRow("Operation card", a.operationCardExpiry) + (a.operationCardExpiry ? "" : '<p class="subtle" style="margin:4px 0 0;font-size:13px">No operation card needed for this asset type.</p>') + "</div></section></div></div>";
        var more = $("[data-ptab-go]", body);
        if (more) more.addEventListener("click", function () { show(1); });
      } else if (i === 1) {
        body.innerHTML = '<section class="card glass stagger"><div class="card__head"><h2>History</h2><span class="subtle" style="font-size:12.5px">Operations, devices, department and driver changes · newest first</span></div>' + timelineHtml(hist) + "</section>";
      } else {
        body.innerHTML = '<section class="card glass stagger"><div class="card__head"><h2>Documents</h2></div><div class="grid grid--2" style="margin:0">' + docRow("Registration", a.registrationExpiry) + docRow("Operation card", a.operationCardExpiry) + "</div></section>";
      }
    }
    $$("[data-ptab]").forEach(function (b) { b.addEventListener("click", function () { show(Number(b.getAttribute("data-ptab"))); }); });
    requestAnimationFrame(function () { show(tab); });
  }

  function pageDevice(root, imei) {
    var d = devices.filter(function (x) { return x.imei === decodeURIComponent(imei || ""); })[0];
    if (!d) { root.innerHTML = empty("Device not found", "Check the IMEI.", '<button class="btn btn--primary" type="button" data-go="devices">Back to devices</button>'); return; }
    var ST = { Installed: "ok", Available: "accent", Reserved: "violet", Maintenance: "warn", Defective: "bad" };
    root.innerHTML =
      '<div class="stagger"><button class="back-link" type="button" data-go="devices">' + icon("chevl") + "GPS &amp; Dashcams</button></div>" +
      '<section class="hero profile-hero stagger"><div style="position:relative">' + chip(d.kind, "neutral", true) + '<h1 class="mono">' + d.imei + "</h1><p>" + esc(d.status + " · " + d.location) + '</p><div class="chip-row" style="margin-top:12px">' + chip(d.status, ST[d.status] || "neutral") + (d.configured ? chip("Configured", "ok") : chip("Needs configuration", "info")) + "</div></div>" +
      '<div class="hero__actions">' + (d.status === "Installed" ? '<button class="btn btn--primary" type="button" data-open-asset="' + d.asset.no + '">' + icon("truck") + "Open asset " + d.asset.no + "</button>" : '<button class="btn btn--hero" type="button" data-preview-action="Change location">' + icon("gps") + 'Change location</button><button class="btn btn--primary" type="button" data-preview-action="Update status">Update status</button>') + '</div><span class="hero__glow"></span></section>' +
      '<div class="grid grid--3-2 stagger"><section class="card glass"><div class="card__head"><h2>Details</h2></div><dl class="kv"><dt>Type</dt><dd>' + d.kind + "</dd>" + (d.serial ? '<dt>Serial</dt><dd class="mono">' + d.serial + "</dd>" : "") + "<dt>Status</dt><dd>" + esc(d.status) + "</dd><dt>Configuration</dt><dd>" + (d.configured ? "Configured" : "Needs configuration") + "</dd><dt>Location</dt><dd>" + esc(d.location) + "</dd><dt>Since</dt><dd>" + date(d.since) + "</dd></dl></section>" +
      '<section class="card glass"><div class="card__head"><h2>' + (d.asset ? "Installed on" : "In stock") + "</h2></div>" + (d.asset ? '<button class="list-row" type="button" data-open-asset="' + d.asset.no + '"><span class="list-row__icon tone-accent">' + icon("truck") + '</span><span class="list-row__main"><b class="mono">' + d.asset.no + "</b><small>" + esc(d.asset.model + " · " + d.asset.dept) + '</small></span><span class="list-row__end">' + icon("chevr").replace("<svg", '<svg width="18" height="18"') + "</span></button>" + '<div style="margin-top:12px"><h3 class="section-title">SIM</h3><dl class="kv"><dt>ICCID</dt><dd class="mono">' + d.sim.iccid + "</dd><dt>Profile</dt><dd>" + esc(d.sim.profile) + "</dd><dt>Usage</dt><dd>" + usageBar(d.sim.usagePct) + "</dd></dl></div>" : '<p class="muted" style="margin:0">This device is in stock at ' + esc(d.location) + ". Technicians can choose it when they install a " + d.kind + ".</p>") + "</section></div>";
  }
  function openDrawer(o) {
    closeDrawer(true);
    var scrim = document.createElement("div");
    scrim.className = "scrim";
    scrim.id = "scrim";
    var d = document.createElement("aside");
    d.className = "drawer";
    d.id = "drawer";
    d.setAttribute("role", "dialog");
    d.setAttribute("aria-modal", "true");
    d.innerHTML = '<div class="drawer__head">' + (o.eyebrow || "") + "<h2>" + o.title + "</h2><p>" + o.sub + '</p><button class="icon-btn drawer__close" type="button" aria-label="Close">' + icon("x") + "</button></div>" +
      '<div class="tabs">' + o.tabs.map(function (t, i) { return '<button type="button" data-tab="' + i + '"' + (i === 0 ? ' class="is-on"' : "") + ">" + t[0] + "</button>"; }).join("") + '<span class="tabs__ink"></span></div><div class="drawer__body"></div>' + (o.foot ? '<div class="drawer__foot">' + o.foot + "</div>" : "");
    document.body.appendChild(scrim);
    document.body.appendChild(d);
    var body = $(".drawer__body", d), ink = $(".tabs__ink", d);
    function show(i) {
      $$("[data-tab]", d).forEach(function (b) { b.classList.toggle("is-on", Number(b.getAttribute("data-tab")) === i); });
      var b = $('[data-tab="' + i + '"]', d);
      ink.style.left = b.offsetLeft + "px"; ink.style.width = b.offsetWidth + "px";
      body.innerHTML = '<div class="stagger" style="display:grid;gap:16px">' + o.tabs[i][1]() + "</div>";
    }
    $$("[data-tab]", d).forEach(function (b) { b.addEventListener("click", function () { show(Number(b.getAttribute("data-tab"))); }); });
    requestAnimationFrame(function () { show(0); });
    scrim.addEventListener("click", function () { closeDrawer(); });
    $(".drawer__close", d).addEventListener("click", function () { closeDrawer(); });
    $(".drawer__close", d).focus();
  }
  function closeDrawer(now) {
    var d = $("#drawer"), s = $("#scrim");
    if (!d) return;
    if (now || reduced) { d.remove(); s.remove(); return; }
    d.classList.add("is-leaving"); s.classList.add("is-leaving");
    setTimeout(function () { d.remove(); s.remove(); }, 280);
    $$(".table tbody tr.is-selected").forEach(function (tr) { tr.classList.remove("is-selected"); });
  }

  // ------------------------------------------------------------------ devices
  var devState = { kind: "GPS", status: "", q: "" };
  function pageDevices(root, arg) {
    if (arg === "config") devState.status = "config";
    var of = function (k) { return devices.filter(function (d) { return d.kind === devState.kind && (k === "config" ? !d.configured : d.status === k); }).length; };
    root.innerHTML =
      '<div class="page-head stagger"><div><h1>GPS &amp; Dashcams</h1><p>Every device: where it is, whether it is installed and configured</p></div><div class="head-actions"><button class="btn" type="button" data-preview-action="Import devices">' + icon("upload") + 'Import</button><button class="btn btn--primary" type="button" data-preview-action="Add a device">' + icon("plus") + "Add device</button></div></div>" +
      '<div class="stagger" style="margin-bottom:18px"><div class="seg" id="kind-seg"><span class="seg__thumb"></span><button type="button" data-v="GPS"' + (devState.kind === "GPS" ? ' class="is-on"' : "") + '>GPS devices</button><button type="button" data-v="Dashcam"' + (devState.kind === "Dashcam" ? ' class="is-on"' : "") + ">Dashcams</button></div></div>" +
      '<div class="stat-strip stagger">' +
      [["Installed", "ok", "check"], ["Available", "accent", "layers"], ["Maintenance", "warn", "settings"], ["config", "info", "alert"]].map(function (s) {
        return '<button class="stat glass' + (devState.status === s[0] ? " is-on" : "") + '" type="button" data-status="' + s[0] + '"><span class="kpi__icon tone-' + s[1] + '">' + icon(s[2]) + "</span><span><b>" + of(s[0]) + "</b><small>" + (s[0] === "config" ? "Need configuration" : s[0]) + "</small></span></button>";
      }).join("") + "</div>" +
      '<section class="card glass table-card stagger"><div class="toolbar"><label class="field field--search"><span class="sr-only">Search devices</span>' + icon("search") + '<input id="dq" type="search" placeholder="IMEI, asset no. or location" value="' + esc(devState.q) + '" autocomplete="off" /></label><span class="toolbar__count" id="dcount"></span></div><div id="dtable"></div></section>';
    initSeg($("#kind-seg"), function (v) { devState.kind = v; route(); });
    $$("[data-status]", root).forEach(function (b) { b.addEventListener("click", function () { devState.status = devState.status === b.getAttribute("data-status") ? "" : b.getAttribute("data-status"); route(); }); });
    var q = $("#dq");
    q.addEventListener("input", function () { devState.q = q.value.trim(); renderDevTable(); });
    renderDevTable();
  }
  function renderDevTable() {
    var q = devState.q.toLowerCase();
    var list = devices.filter(function (d) {
      if (d.kind !== devState.kind) return false;
      if (devState.status === "config" && d.configured) return false;
      if (devState.status && devState.status !== "config" && d.status !== devState.status) return false;
      return !q || [d.imei, d.asset && d.asset.no, d.location].join(" ").toLowerCase().indexOf(q) !== -1;
    });
    $("#dcount").textContent = fmt(list.length) + " devices";
    var box = $("#dtable");
    if (!list.length) { box.innerHTML = empty("No device matches", "Try another IMEI or location, or choose another status."); return; }
    var ST = { Installed: "ok", Available: "accent", Reserved: "violet", Maintenance: "warn", Defective: "bad" };
    box.innerHTML = '<table class="table"><thead><tr><th>IMEI</th><th>Status</th><th>Configuration</th><th>Asset</th><th>Location</th><th>Since</th></tr></thead><tbody>' +
      list.slice(0, 10).map(function (d, i) {
        return '<tr data-device="' + d.imei + '" style="animation-delay:' + i * 25 + 'ms"><td class="mono cell-main">' + d.imei + (d.serial ? '<span class="cell-sub">Serial ' + d.serial + "</span>" : "") + "</td><td>" + chip(d.status, ST[d.status] || "neutral") + "</td><td>" + (d.configured ? chip("Configured", "ok", true) : chip("Needs configuration", "info", true)) + '</td><td class="mono">' + (d.asset ? d.asset.no : '<span class="subtle">—</span>') + "</td><td>" + esc(d.location) + "</td><td>" + date(d.since) + "</td></tr>";
      }).join("") + "</tbody></table>" + '<div class="pager"><span>Showing 1–' + Math.min(10, list.length) + " of " + fmt(list.length) + "</span><span>Sample preview</span></div>";
    $$("[data-device]", box).forEach(function (tr) { tr.addEventListener("click", function () { global.location.hash = "device?" + tr.getAttribute("data-device"); }); });
  }

  // ------------------------------------------------------------------ SIM cards
  var simState = { filter: "", q: "" };
  function pageSims(root, arg) {
    if (arg === "public") simState.filter = "public";
    if (arg === "over") simState.filter = "over";
    var n = function (f) { return sims.filter(simFilter(f)).length; };
    root.innerHTML =
      '<div class="page-head stagger"><div><h1>SIM Cards</h1><p>SIM inventory, who uses each SIM and how much of this month’s allowance is used</p></div><div class="head-actions"><button class="btn" type="button" data-preview-action="Import usage file">' + icon("upload") + 'Import usage</button><button class="btn btn--primary" type="button" data-preview-action="Add a SIM card">' + icon("plus") + "Add SIM</button></div></div>" +
      '<div class="grid grid--2-1 stagger" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr)">' +
      '<div class="card glass"><div class="card__head"><div><h2>This month’s usage</h2><span class="subtle" style="font-size:13px">Installed SIMs · allowance GPS 10 MB, Dashcam 10 GB</span></div></div><div class="bands">' +
      [["Under 40 %", bands.low, "var(--ok-bar)"], ["40–79 %", bands.mid, "var(--chart-2)"], ["80–99 %", bands.high, "var(--warn)"], ["100 % or more", bands.over, "var(--bad)"]].map(function (b, i) {
        return '<div class="band-row"><span>' + b[0] + '</span><span class="usage__bar"><i style="width:' + Math.round((b[1] / installedSims.length) * 100) + "%;background:" + b[2] + ";animation-delay:" + i * 80 + 'ms"></i></span><b style="text-align:right">' + b[1] + "</b></div>";
      }).join("") + "</div></div>" +
      '<div class="stat-strip" style="grid-template-columns:1fr 1fr;margin:0">' +
      [["", "All SIMs", sims.length, "neutral", "sim"], ["available", "M2MLight available", n("available"), "ok", "check"], ["public", "Public SIMs installed", n("public"), "warn", "alert"], ["over", "At 100 % or more", n("over"), "bad", "gauge"]].map(function (s) {
        return '<button class="stat glass' + (simState.filter === s[0] ? " is-on" : "") + '" type="button" data-sf="' + s[0] + '"><span class="kpi__icon tone-' + s[3] + '">' + icon(s[4]) + "</span><span><b>" + s[2] + "</b><small>" + s[1] + "</small></span></button>";
      }).join("") + "</div></div>" +
      '<section class="card glass table-card stagger"><div class="toolbar"><label class="field field--search"><span class="sr-only">Search SIMs</span>' + icon("search") + '<input id="sq" type="search" placeholder="ICCID, number or asset no." value="' + esc(simState.q) + '" autocomplete="off" /></label><span class="toolbar__count" id="scount"></span></div><div id="stable"></div></section>';
    $$("[data-sf]", root).forEach(function (b) { b.addEventListener("click", function () { simState.filter = b.getAttribute("data-sf"); route(); }); });
    var q = $("#sq");
    q.addEventListener("input", function () { simState.q = q.value.trim(); renderSimTable(); });
    renderSimTable();
  }
  function simFilter(f) {
    return function (s) {
      if (f === "available") return s.status === "Available";
      if (f === "public") return s.profile === "Public" && s.asset;
      if (f === "over") return s.usage >= 100;
      return true;
    };
  }
  function renderSimTable() {
    var q = simState.q.toLowerCase();
    var list = sims.filter(simFilter(simState.filter)).filter(function (s) { return !q || [s.iccid, s.msisdn, s.asset && s.asset.no].join(" ").toLowerCase().indexOf(q) !== -1; });
    $("#scount").textContent = fmt(list.length) + " SIM cards";
    var box = $("#stable");
    if (!list.length) { box.innerHTML = empty("No SIM matches", "Try another ICCID, number or asset."); return; }
    box.innerHTML = '<table class="table"><thead><tr><th>ICCID</th><th>Type</th><th>Profile</th><th>Assigned to</th><th>Status</th><th>Usage this month</th></tr></thead><tbody>' +
      list.slice(0, 10).map(function (s, i) {
        return '<tr data-sim-asset="' + (s.asset ? s.asset.no : "") + '" style="animation-delay:' + i * 25 + 'ms"><td><span class="mono cell-main">' + s.iccid + '</span><span class="cell-sub mono">' + s.msisdn + "</span></td><td>" + chip(s.kind, s.kind === "GPS" ? "accent" : "violet", true) + "</td><td>" + (s.profile === "Public" ? chip("Public", "warn") : chip("M2MLight", "ok")) + '</td><td class="mono">' + (s.asset ? s.asset.no : '<span class="subtle">In stock</span>') + "</td><td>" + esc(s.status) + "</td><td>" + usageBar(s.usage) + "</td></tr>";
      }).join("") + '</tbody></table><div class="pager"><span>Showing 1–' + Math.min(10, list.length) + " of " + fmt(list.length) + "</span><span>Sample preview</span></div>";
    $$("[data-sim-asset]", box).forEach(function (tr) { tr.addEventListener("click", function () { var no = tr.getAttribute("data-sim-asset"); if (no) openAsset(no); else toast("This SIM is in stock", "It is not on an asset yet.", "info"); }); });
  }

  // ------------------------------------------------------------------ approvals
  var selectedApproval = null;
  function pageApprovals(root, arg) {
    if (arg) selectedApproval = arg;
    if (!approvals.length) {
      root.innerHTML = '<div class="page-head"><div><h1>Approvals</h1><p>Technician operations waiting for review</p></div></div><section class="card glass">' + empty("All caught up", "There is nothing waiting for approval. New technician submissions will appear here.", '<button class="btn btn--primary" type="button" data-go="dashboard">Back to dashboard</button>') + "</section>";
      return;
    }
    if (!approvals.some(function (p) { return p.ref === selectedApproval; })) selectedApproval = approvals[0].ref;
    root.innerHTML = '<div class="page-head stagger"><div><h1>Approvals</h1><p><span id="appr-count">' + approvals.length + "</span> technician operations waiting for review · oldest first</p></div></div>" +
      '<div class="approvals stagger"><div class="queue" id="queue"></div><section class="card glass" id="appr-detail"></section></div>';
    renderQueue();
    renderApproval();
  }
  function renderQueue() {
    $("#queue").innerHTML = approvals.map(function (p) {
      return '<button class="qcard' + (p.ref === selectedApproval ? " is-on" : "") + '" type="button" data-q="' + p.ref + '"><span class="list-row__icon tone-' + (p.category === "Dashcam" ? "violet" : p.category === "GPS" ? "accent" : "info") + '">' + icon(p.category === "Dashcam" ? "camera" : p.category === "GPS" ? "gps" : p.category === "PWAS" ? "pwas" : "scale") + '</span><span class="qcard__main"><b>' + esc(p.category + " · " + p.operation) + '</b><small class="mono">' + esc(p.assetNo) + " · " + esc(p.ref) + '</small><span class="qcard__meta">' + chip(p.technician, "neutral", true) + chip(p.submittedMinutesAgo + " min ago", "neutral", true) + (p.offline ? chip("Recorded offline", "info", true) : "") + (p.followsGps ? chip("After GPS", "violet", true) : "") + "</span></span></button>";
    }).join("");
    $$("[data-q]").forEach(function (b) { b.addEventListener("click", function () { selectedApproval = b.getAttribute("data-q"); $$(".qcard").forEach(function (x) { x.classList.toggle("is-on", x === b); }); renderApproval(); }); });
  }
  function renderApproval() {
    var p = approvals.filter(function (x) { return x.ref === selectedApproval; })[0];
    var a = p.asset;
    var cur = p.category === "Dashcam" ? a.dashcam : p.category === "GPS" ? a.gps : null;
    var before = p.operation === "New installation" || p.operation === "Installation" || p.operation === "Install" ? '<p class="subtle" style="margin:0">Not installed</p>' : cur ? '<dl class="kv"><dt>IMEI</dt><dd class="mono">' + cur.imei + '</dd><dt>SIM</dt><dd class="mono">…' + cur.sim.iccid.slice(-6) + "</dd></dl>" : '<p class="subtle" style="margin:0">Installed</p>';
    var after = p.newDevice ? '<dl class="kv"><dt>IMEI</dt><dd class="mono">' + p.newDevice.imei + '</dd><dt>SIM</dt><dd class="mono">…' + p.newDevice.iccid.slice(-6) + "</dd></dl>" : '<p style="margin:0;font-weight:600">' + (p.operation === "Removal" ? "Removed" : p.operation === "Configuration" ? "Configured" : p.category === "PWAS" || p.category === "Weight sensor" ? "Installed" : "Same device · " + p.operation.toLowerCase() + " recorded") + "</p>";
    var box = $("#appr-detail");
    box.innerHTML = '<div class="stagger" style="display:grid;gap:18px"><div class="card__head" style="margin:0"><div><span class="subtle mono" style="font-size:13px">' + p.ref + '</span><h2 style="font-size:22px;margin-top:2px">' + esc(p.category + " · " + p.operation) + '</h2><span class="muted">Asset <b class="mono">' + esc(p.assetNo) + "</b> · " + esc(a.maker + " " + a.model) + " · " + esc(a.dept) + "</span></div>" + chip("Waiting for review", "warn") + "</div>" +
      (p.followsGps ? '<div class="notice tone-violet">' + icon("link") + "<span>Installed together with the GPS <b>" + p.followsGps + "</b>. The GPS installation is approved first, then this " + esc(p.category) + ".</span></div>" : "") +
      '<div class="eq-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="mini"><span class="avatar avatar--sm">' + esc(p.technician[0]) + "</span><span><b>" + esc(p.technician) + '</b><small>Technician</small></span></div><div class="mini"><span class="list-row__icon tone-neutral">' + icon("clock") + "</span><span><b>" + date(p.performedAt) + " · " + time(p.performedAt) + '</b><small>Performed</small></span></div><div class="mini"><span class="list-row__icon tone-' + (p.offline ? "info" : "neutral") + '">' + icon(p.offline ? "wifioff" : "upload") + "</span><span><b>" + p.submittedMinutesAgo + " min ago</b><small>" + (p.offline ? "Recorded offline, sent later" : "Submitted") + "</small></span></div></div>" +
      '<div><h3 class="section-title">Change</h3><div class="compare"><div class="eqcard"><h4>Before</h4>' + before + '</div><span class="compare__arrow">' + icon("arrow") + '</span><div class="eqcard is-after"><h4>After approval</h4>' + after + "</div></div></div>" +
      '<div><h3 class="section-title">Photos (' + p.photos + ')</h3><div class="photos">' + Array.apply(null, Array(p.photos)).map(function (_, i) { return '<div class="photo" title="Sample photo ' + (i + 1) + '">' + icon("image") + "</div>"; }).join("") + "</div></div>" +
      '<div style="display:flex;gap:10px;justify-content:flex-end;padding-top:4px"><button class="btn btn--danger" type="button" id="reject">' + icon("x") + 'Reject</button><button class="btn btn--primary" type="button" id="approve">' + icon("check") + "Approve</button></div></div>";
    $("#approve").addEventListener("click", function () { decide(p, "approved"); });
    $("#reject").addEventListener("click", function () { askReject(p); });
  }
  function decide(p, how, reason) {
    if (how === "approved" && p.followsGps && approvals.some(function (x) { return x.ref === p.followsGps; })) {
      toast("Approve the GPS installation " + p.followsGps + " first", "This " + p.category + " was installed with it.", "warn");
      return;
    }
    var card = $('[data-q="' + p.ref + '"]');
    var finish = function () {
      approvals = approvals.filter(function (x) { return x.ref !== p.ref; });
      selectedApproval = approvals[0] ? approvals[0].ref : null;
      var c = $('[data-count-for="approvals"]');
      if (c) { c.textContent = approvals.length; if (!approvals.length) c.remove(); }
      toast(how === "approved" ? p.ref + " approved" : p.ref + " rejected", how === "approved" ? "The asset is updated and an FMS update was created." : "Reason: " + reason, how === "approved" ? "ok" : "bad");
      route();
    };
    if (card && !reduced) { card.classList.add("is-leaving"); setTimeout(finish, 360); } else finish();
  }
  function askReject(p) {
    var scrim = document.createElement("div");
    scrim.className = "scrim scrim--modal";
    var m = document.createElement("div");
    m.className = "modal";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.innerHTML = "<h3>Reject " + p.ref + "?</h3><p>The technician’s submission stays in the history and the reserved items are released.</p>" +
      '<label class="field" style="display:block"><span class="section-title" style="display:block">Reason</span><textarea id="reason" placeholder="e.g. Photo of the device label is missing"></textarea></label><span class="field-error" id="reason-err"></span>' +
      '<div class="modal__foot"><button class="btn" type="button" id="m-cancel">Cancel</button><button class="btn btn--danger" type="button" id="m-ok">Reject</button></div>';
    document.body.appendChild(scrim);
    document.body.appendChild(m);
    var close = function () { scrim.remove(); m.remove(); };
    $("#reason").focus();
    scrim.addEventListener("click", close);
    $("#m-cancel").addEventListener("click", close);
    $("#m-ok").addEventListener("click", function () {
      var v = $("#reason").value.trim();
      if (v.length < 3) { $("#reason-err").textContent = "Give the reason (at least 3 characters)."; $("#reason").focus(); return; }
      close();
      decide(p, "rejected", v);
    });
  }

  // ------------------------------------------------------------------ placeholder pages
  function pagePlaceholder(root, name) {
    var label = name;
    NAV.forEach(function (g) { g.items.forEach(function (it) { if (it[0] === name) label = it[1]; }); });
    root.innerHTML = '<div class="page-head stagger"><div><h1>' + esc(label) + '</h1><p>Part of 4S-OMS · not included in this style preview</p></div></div><section class="card glass stagger">' +
      empty(label + " keeps all its features", "This style preview shows the Dashboard, Assets, GPS & Dashcams, SIM Cards and Approvals. Every other module gets the same style after you choose one.", '<button class="btn btn--primary" type="button" data-go="dashboard">' + icon("home") + "Back to dashboard</button>") + "</section>";
  }

  // ------------------------------------------------------------------ popovers (search, menus)
  function closePops() {
    $$(".pop").forEach(function (p) { p.remove(); });
    $$("[aria-expanded=true]").forEach(function (b) { if (!b.hasAttribute("data-toggle-group")) b.setAttribute("aria-expanded", "false"); });
  }
  function openMenu(btn, kind) {
    var open = btn.parentNode.querySelector(".pop");
    closePops();
    if (open) return;
    var pop = document.createElement("div");
    pop.className = "pop";
    if (kind === "notifications") {
      pop.style.width = "360px";
      pop.innerHTML = '<div class="pop__title">Notifications <span class="subtle" style="font-weight:500;font-size:12.5px">4 new</span></div>' + [
        ["approvals", "warn", "New operation to review", "GPS · New installation · " + S.approvals[0].assetNo, "approvals"],
        ["gauge", "bad", bands.over + " SIMs at 100 % or more", "Week 1 of the billing month", "sims?over"],
        ["wifioff", "bad", counts.offline14 + " GPS offline for over 14 days", "From the latest offline report", "assets?offline"],
        ["file", "accent", "FMS update waiting", S.fms[0].type + " · " + S.fms[0].assetNo, "fms"],
      ].map(function (n) { return '<button class="pop__item" type="button" data-go="' + n[4] + '"><span class="pop__icon tone-' + n[1] + '">' + icon(n[0]) + "</span><span><b>" + esc(n[2]) + "</b><small>" + esc(n[3]) + "</small></span></button>"; }).join("");
    } else if (kind === "new") {
      pop.innerHTML = [["plus", "accent", "New operation", "Technician form"], ["gps", "violet", "Add a device", "GPS, Dashcam, AI camera"], ["sim", "info", "Add a SIM card", "M2MLight or Public"], ["upload", "ok", "Import a file", "Devices, SIMs, usage"]].map(function (n) {
        return '<button class="pop__item" type="button" data-preview-action="' + n[2] + '"><span class="pop__icon tone-' + n[1] + '">' + icon(n[0]) + "</span><span><b>" + n[2] + "</b><small>" + n[3] + "</small></span></button>";
      }).join("");
    } else {
      pop.innerHTML = '<div class="pop__title">Lujain<span class="subtle" style="font-weight:500;font-size:12.5px">System Administrator</span></div><button class="pop__item" type="button" data-go="settings"><span class="pop__icon tone-neutral">' + icon("settings") + '</span><span style="align-self:center">Settings</span></button><button class="pop__item" type="button" data-preview-action="Sign out"><span class="pop__icon tone-neutral">' + icon("logout") + '</span><span style="align-self:center">Sign out</span></button>';
    }
    btn.parentNode.appendChild(pop);
    btn.setAttribute("aria-expanded", "true");
  }
  function searchResults(q) {
    var box = $("#gsearch-pop");
    q = q.trim().toLowerCase().replace(/\s+/g, "");
    if (!q) { box.innerHTML = ""; return; }
    var hits = assets.filter(function (a) { return [a.no, a.gps && a.gps.imei, a.gps && a.gps.sim.iccid, a.dashcam && a.dashcam.imei, a.dashcam && a.dashcam.sim.iccid].join(" ").toLowerCase().indexOf(q) !== -1; }).slice(0, 6);
    box.innerHTML = '<div class="pop pop--left" style="width:100%">' + (hits.length ? '<div class="pop__title">Assets</div>' + hits.map(function (a, i) {
      return '<button class="pop__item' + (i === 0 ? " is-hl" : "") + '" type="button" data-open-asset="' + a.no + '"><span class="pop__icon tone-accent">' + icon("truck") + '</span><span><b class="mono">' + a.no + "</b><small>" + esc(a.model + " · " + a.dept) + "</small></span></button>";
    }).join("") : '<div class="pop__empty">No asset, IMEI or ICCID matches “' + esc(q) + "”</div>") + "</div>";
  }

  // ------------------------------------------------------------------ router
  var PAGES = { dashboard: pageDashboard, assets: pageAssets, devices: pageDevices, sims: pageSims, approvals: pageApprovals, asset: pageAsset, device: pageDevice };
  function route() {
    var h = (global.location.hash || "#dashboard").slice(1);
    var parts = h.split("?");
    var name = parts[0] || "dashboard";
    var arg = parts[1] || null;
    closePops();
    closeDrawer(true);
    var navName = name === "asset" ? "assets" : name === "device" ? "devices" : name;
    $$("[data-nav]").forEach(function (a) { a.classList.toggle("is-active", a.getAttribute("data-nav") === navName); });
    var label = TITLES[name];
    if (!label) NAV.forEach(function (g) { g.items.forEach(function (it) { if (it[0] === name) label = it[1]; }); });
    var sep = icon("chevr").replace("<svg", '<svg width="14" height="14"');
    $("#crumbs").innerHTML = "<span>4S-OMS</span>" + sep + (arg && (name === "asset" || name === "device") ? "<span>" + esc(label) + "</span>" + sep + '<b class="mono">' + esc(decodeURIComponent(arg)) + "</b>" : "<b>" + esc(label || "Dashboard") + "</b>");
    var page = $("#page");
    page.classList.remove("page-enter");
    void page.offsetWidth;
    page.classList.add("page-enter");
    (PAGES[name] || function (r) { pagePlaceholder(r, name); })(page, arg);
    document.title = (label || "Dashboard") + " · 4S-OMS style preview";
    global.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ global events
  function bind() {
    document.addEventListener("click", function (e) {
      var t = e.target;
      var btn = t.closest(".btn, .icon-btn, .fchip, .stat, .kpi, .quick button");
      if (btn && !reduced) {
        var r = btn.getBoundingClientRect(), s = document.createElement("span");
        s.className = "ripple";
        var size = Math.max(r.width, r.height);
        s.style.width = s.style.height = size + "px";
        s.style.left = e.clientX - r.left - size / 2 + "px";
        s.style.top = e.clientY - r.top - size / 2 + "px";
        btn.appendChild(s);
        setTimeout(function () { s.remove(); }, 560);
      }
      var go = t.closest("[data-go]");
      if (go) { closePops(); global.location.hash = go.getAttribute("data-go"); return; }
      var ap = t.closest("[data-approval]");
      if (ap) { global.location.hash = "approvals?" + ap.getAttribute("data-approval"); return; }
      var oa = t.closest("[data-open-asset]");
      if (oa) { closePops(); $("#gsearch").value = ""; openAsset(oa.getAttribute("data-open-asset")); return; }
      var row = t.closest("tr[data-asset]");
      if (row) { openAsset(row.getAttribute("data-asset")); return; }
      var pa = t.closest("[data-preview-action]");
      if (pa) { closePops(); toast(pa.getAttribute("data-preview-action"), "Style preview: this opens the real form in the application.", "info"); return; }
      var menu = t.closest("[data-menu]");
      if (menu) { e.stopPropagation(); openMenu(menu, menu.getAttribute("data-menu")); return; }
      var grp = t.closest("[data-toggle-group]");
      if (grp) { var g = grp.parentNode; g.classList.toggle("is-open"); grp.setAttribute("aria-expanded", String(g.classList.contains("is-open"))); return; }
      if (t.closest("[data-collapse]")) { $("#app").classList.toggle("is-collapsed"); return; }
      if (!t.closest(".pop")) closePops();
    });
    var gs = $("#gsearch");
    gs.addEventListener("input", function () { searchResults(gs.value); });
    gs.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { var first = $("#gsearch-pop [data-open-asset]"); if (first) first.click(); }
      if (e.key === "Escape") { gs.value = ""; searchResults(""); gs.blur(); }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "/" && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") { e.preventDefault(); gs.focus(); }
      if (e.key === "Escape") { closePops(); closeDrawer(); }
    });
    global.addEventListener("hashchange", route);
  }

  shell();
  bind();
  route();
})(window, document);
