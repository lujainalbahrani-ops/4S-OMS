/* 4S-OMS — Concept C "Precision Industrial" — design exploration prototype.
   Plain JavaScript, no dependencies, no network. All data comes from window.BQ_SAMPLE (fictional). */
(function () {
  "use strict";

  var S = window.BQ_SAMPLE;
  var A = S.assets;
  var TODAY = S.today;
  var USER = S.user.name;
  var mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  function reduced() { return !!(mq && mq.matches); }

  /* ------------------------------------------------------------------ utilities */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pad(n, w) { return String(n).padStart(w || 2, "0"); }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function t(iso) { return Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)); }
  function addDays(iso, n) { return new Date(t(iso) + n * 86400000).toISOString().slice(0, 10); }
  function dayISO(off) { return addDays(TODAY, -off); }
  function minISO(a, b) { return a < b ? a : b; }
  function daysTo(iso) { return Math.round((t(iso) - t(TODAY)) / 86400000); }
  function longDate(iso) { var d = new Date(t(iso)); return pad(d.getUTCDate()) + " " + MON[d.getUTCMonth()] + " " + d.getUTCFullYear(); }
  function hashStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function pct1(a, b) { return b ? (Math.round((a / b) * 1000) / 10).toFixed(1) : "0.0"; }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function mk(kind, label) { return '<span class="mk mk--' + kind + '" role="img" aria-label="' + esc(label) + '" title="' + esc(label) + '"></span>'; }
  function tail(s, n) { return "…" + s.slice(-n); }
  var ICON = {
    arrow: '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h7M6 2.5 9.5 6 6 9.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
    search: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="6" cy="6" r="4.3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="m9.2 9.2 3.6 3.6" stroke="currentColor" stroke-width="1.4"/></svg>',
    close: '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" stroke-width="1.4"/></svg>',
    lock: '<svg width="10" height="11" viewBox="0 0 10 11" aria-hidden="true"><rect x="1" y="4.5" width="8" height="6" fill="currentColor"/><path d="M2.8 4.5V3a2.2 2.2 0 0 1 4.4 0v1.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
    check: '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m2 6.2 2.6 2.6L10 3.4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  };

  /* ------------------------------------------------------------------ derived sample facts */
  var badgeCount = {};
  A.forEach(function (a) { if (a.driver) badgeCount[a.driver.badge] = (badgeCount[a.driver.badge] || 0) + 1; });
  A.forEach(function (a, i) {
    a._i = i;
    a._f = {
      off: a.offlineDays > 0,
      off14: a.offlineDays > 14,
      pub: !!(a.gps && a.gps.sim.profile === "Public"),
      cfg: !!((a.gps && !a.gps.configured) || (a.dashcam && !a.dashcam.configured)),
      nodrv: !!(a.gps && !a.driver),
      dup: !!(a.driver && badgeCount[a.driver.badge] > 1),
    };
  });
  var BY_NO = {};
  A.forEach(function (a) { BY_NO[a.no] = a; });

  function richness(a) {
    var s = 0;
    if (a.gps) s += 2; if (a.gps && a.gps.configured) s += 1;
    if (a.dashcam) s += 3; if (a.dashcam && a.dashcam.ai) s += 2;
    if (a.history.length) s += 3; if (a.weightSensor) s += 2;
    if (a.driver) s += 1; if (a.operationCardExpiry) s += 1;
    if (a._f.pub) s -= 1;
    return s;
  }
  var FEATURED = A.slice().sort(function (x, y) { return richness(y) - richness(x) || (x.no < y.no ? -1 : 1); })[0];

  // Installed SIMs (GPS + Dashcam). usagePct on the asset = last closed billing month (28 Oct – 27 Nov).
  var SIMS = [];
  A.forEach(function (a) {
    if (a.gps) SIMS.push({ iccid: a.gps.sim.iccid, msisdn: a.gps.sim.msisdn, cat: "GPS", asset: a, pct: a.gps.sim.usagePct, profile: a.gps.sim.profile });
    if (a.dashcam) SIMS.push({ iccid: a.dashcam.sim.iccid, msisdn: a.dashcam.sim.msisdn, cat: "Dashcam", asset: a, pct: a.dashcam.sim.usagePct, profile: a.dashcam.sim.profile });
  });
  // Week 1 file of the billing month 28 Nov – 27 Dec (counts from simWeeks; SIMs picked from the heaviest users).
  var W = S.simWeeks[0];
  var byUse = SIMS.slice().sort(function (x, y) { return y.pct - x.pct || (x.iccid < y.iccid ? -1 : 1); });
  var WEEK1 = {
    over100: byUse.slice(0, W.over100).map(function (s) { return Object.assign({ w1: 100 + Math.round((s.pct - 100) / 3) }, s); }),
    over80: byUse.slice(W.over100, W.over100 + W.over80).map(function (s) { return Object.assign({ w1: Math.min(99, 80 + Math.round((s.pct - 80) / 3)) }, s); }),
    zero: SIMS.filter(function (s) { return s.pct === 0; }).slice(0, W.zeroInstalled).map(function (s) { return Object.assign({ w1: 0 }, s); }),
  };

  /* ------------------------------------------------------------------ navigation model */
  var SECTIONS = [
    { n: "01", name: "Overview", mods: [{ name: "Home" }, { name: "Dashboard", route: "dashboard" }] },
    { n: "02", name: "Operations", mods: [
      { name: "Approvals", note: S.summary.waitingApproval + " waiting for review" },
      { name: "FMS Updates", note: S.summary.fmsOpen + " open" },
      { name: "Duplicate Drivers", note: S.summary.duplicateDrivers + " badges on two assets" },
      { name: "Operations" }] },
    { n: "03", name: "Fleet & Inventory", mods: [
      { name: "Assets", route: "assets", note: S.summary.assets + " assets" },
      { name: "Devices", note: "GPS / Dashcam / AI camera / PWAS" },
      { name: "SIM Cards", note: S.inventory.sims.m2mlightAvailable + " M2MLight available" },
      { name: "Offline GPS", note: S.summary.offlineGps + " offline · " + S.summary.offlineOver14 + " > 14 days" }] },
    { n: "04", name: "SIM Management", mods: [
      { name: "SIM Consumption", route: "workflow", note: "Week 1 · " + S.summary.simOver100 + " SIMs ≥ 100 %" },
      { name: "Cancellation Batches", route: "workflow", note: "Draft → Exported → Sent to IOT → Confirmed" }] },
    { n: "05", name: "Trucks", mods: [{ name: "WASL & TGA", note: "007- trucks: WASL forms, operation cards, WASL drivers" }] },
    { n: "06", name: "Tools", mods: [{ name: "AI Lookup", note: "Department / driver lookup files" }] },
    { n: "07", name: "Administration", mods: [{ name: "Users & Roles" }, { name: "Technician List" }, { name: "Audit Log" }, { name: "Employees" }, { name: "Departments" }, { name: "Google Sheets Sync" }, { name: "Legacy Data" }] },
  ];
  var ROUTES = {
    dashboard: { sec: 0, trail: ["01 Overview", "Dashboard"], doc: "Doc 01.2" },
    assets: { sec: 2, trail: ["03 Fleet & Inventory", "Assets"], doc: "Doc 03.1" },
    workflow: { sec: 3, trail: ["04 SIM Management", "SIM Consumption → Cancellation Batches"], doc: "Doc 04.1–04.2" },
  };

  function renderChrome() {
    $("#userName").innerHTML = esc(USER) + "<small>" + esc(S.user.role) + "</small>";
    $("#sectionIndex").innerHTML = SECTIONS.map(function (s, i) {
      return '<li><button type="button" class="index__btn" data-sec="' + i + '" aria-expanded="false" aria-controls="mega"><span class="n">' + s.n + "</span>" + esc(s.name) + "</button></li>";
    }).join("");
    $("#mega").innerHTML = SECTIONS.map(function (s, i) {
      return '<div class="mega__col" data-col="' + i + '"><div class="mega__no">' + s.n + '</div><div class="micro mega__name">' + esc(s.name) + "</div><ul>" +
        s.mods.map(function (m, j) {
          var n = s.n + "." + (j + 1);
          var inner = '<span class="n">' + n + "</span><span>" + esc(m.name) + "</span>" + (m.note ? "<small>" + esc(m.note) + "</small>" : "") +
            (m.route ? '<span class="go">Open ' + ICON.arrow + "</span>" : "");
          return "<li>" + (m.route
            ? '<button type="button" class="mega__mod" data-go="' + m.route + '">' + inner + "</button>"
            : '<div class="mega__mod" aria-disabled="true">' + inner + "</div>") + "</li>";
        }).join("") + "</ul></div>";
    }).join("") +
      '<div class="mega__foot micro"><span>7 sections · 26 modules</span><span>Prototype routes: 01.2 Dashboard · 03.1 Assets · 04.1–04.2 SIM lifecycle</span><span style="margin-left:auto">Esc to close</span></div>';
  }

  var megaTimer = null;
  function openMega(i) {
    clearTimeout(megaTimer);
    var mega = $("#mega");
    mega.classList.add("is-open");
    $$(".mega__col").forEach(function (c) { c.classList.toggle("is-hot", +c.dataset.col === i); });
    $$(".index__btn").forEach(function (b) {
      var on = +b.dataset.sec === i;
      b.classList.toggle("is-hover", on);
      b.setAttribute("aria-expanded", on ? "true" : "false");
    });
  }
  function closeMega() {
    $("#mega").classList.remove("is-open");
    $$(".index__btn").forEach(function (b) { b.classList.remove("is-hover"); b.setAttribute("aria-expanded", "false"); });
  }
  function bindChrome() {
    var head = $("#masthead");
    $("#sectionIndex").addEventListener("mouseover", function (e) {
      var b = e.target.closest(".index__btn"); if (b) openMega(+b.dataset.sec);
    });
    $("#sectionIndex").addEventListener("click", function (e) {
      var b = e.target.closest(".index__btn"); if (!b) return;
      var open = $("#mega").classList.contains("is-open") && b.getAttribute("aria-expanded") === "true";
      if (open && e.detail !== 0 && !b.classList.contains("is-hover")) closeMega(); else openMega(+b.dataset.sec);
    });
    $(".band").addEventListener("mouseleave", function (e) {
      if (e.relatedTarget && $("#mega").contains(e.relatedTarget)) return;
      megaTimer = setTimeout(closeMega, 160);
    });
    $("#mega").addEventListener("mouseenter", function () { clearTimeout(megaTimer); });
    $("#mega").addEventListener("mouseleave", function () { megaTimer = setTimeout(closeMega, 160); });
    $("#mega").addEventListener("click", function (e) {
      var b = e.target.closest("[data-go]"); if (!b) return;
      closeMega(); go(b.dataset.go);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && $("#mega").classList.contains("is-open")) {
        closeMega();
        var cur = $('.index__btn[aria-current="true"]'); if (cur) cur.focus();
      }
    });
    document.addEventListener("click", function (e) { if (!head.contains(e.target)) closeMega(); });
  }

  function go(route) {
    if (location.hash === "#" + route) render(); else location.hash = route;
  }

  /* ------------------------------------------------------------------ number roll */
  var rollPrev = {};
  function rollHTML(key, value, cls) {
    return '<span class="roll ' + (cls || "") + '" data-roll="' + esc(key) + '" data-v="' + esc(value) + '" role="text" aria-label="' + esc(value) + '"></span>';
  }
  function buildRoll(el, str) {
    el.innerHTML = "";
    el._strips = [];
    el._len = str.length;
    for (var i = 0; i < str.length; i++) {
      var c = str[i];
      if (/\d/.test(c)) {
        var d = document.createElement("span"); d.className = "roll__d"; d.setAttribute("aria-hidden", "true");
        var s = document.createElement("span"); s.className = "roll__s";
        for (var k = 0; k < 10; k++) { var x = document.createElement("span"); x.textContent = k; s.appendChild(x); }
        d.appendChild(s); el.appendChild(d); el._strips.push(s);
      } else {
        var cc = document.createElement("span"); cc.className = "roll__c"; cc.setAttribute("aria-hidden", "true"); cc.textContent = c;
        el.appendChild(cc); el._strips.push(null);
      }
    }
  }
  function placeRoll(el, str, animate) {
    el._strips.forEach(function (s, i) {
      if (!s) return;
      if (!animate) s.style.transition = "none";
      s.style.transform = "translateY(" + (-(+str[i]) * 10) + "%)";
      if (!animate) { void s.offsetHeight; s.style.transition = ""; }
    });
  }
  function initRolls(root) {
    $$("[data-roll]", root).forEach(function (el) {
      if (el._strips) return;
      var key = el.dataset.roll, v = String(el.dataset.v);
      var prev = rollPrev[key];
      buildRoll(el, v);
      if (reduced() || prev === v) { placeRoll(el, v, false); }
      else {
        var from = prev != null && String(prev).length === v.length ? String(prev) : v.replace(/\d/g, "0");
        placeRoll(el, from, false);
        requestAnimationFrame(function () { requestAnimationFrame(function () { placeRoll(el, v, true); }); });
      }
      rollPrev[key] = v;
    });
  }

  /* ------------------------------------------------------------------ shared blocks */
  function docHead(o) {
    return '<section class="doc-head"><div class="doc-head__main"><div class="doc-head__kicker"><span class="no">' + o.no + '</span><span class="micro">' + esc(o.kicker) + "</span></div>" +
      "<h1>" + esc(o.title) + "</h1>" + (o.lede ? '<p class="doc-head__lede">' + o.lede + "</p>" : "") + "</div>" +
      (o.kv ? '<dl class="kv">' + o.kv.map(function (r) { return "<dt>" + esc(r[0]) + "</dt><dd>" + r[1] + "</dd>"; }).join("") + "</dl>" : "") + "</section>";
  }
  function sh(n, title, meta) {
    return '<header class="sh"><span class="sh__n">' + n + "</span><h2>" + esc(title) + "</h2>" + (meta ? '<span class="sh__meta">' + meta + "</span>" : "") + "</header>";
  }

  /* ================================================================== 01.2 DASHBOARD */
  function viewDashboard() {
    var s = S.summary;
    var cfgG = A.filter(function (a) { return a.gps && !a.gps.configured; }).length;
    var cfgD = A.filter(function (a) { return a.dashcam && !a.dashcam.configured; }).length;
    var figs = [
      { k: "assets", label: "Assets", v: s.assets, sub: S.departments.length + " departments / projects", share: 1 },
      { k: "gps", label: "GPS installed", v: s.installedGps, sub: pct1(s.installedGps, s.assets) + " % of assets", share: s.installedGps / s.assets },
      { k: "dc", label: "Dashcam installed", v: s.installedDashcam, sub: pct1(s.installedDashcam, s.installedGps) + " % of GPS assets", share: s.installedDashcam / s.installedGps },
      { k: "ai", label: "AI camera", v: s.installedAiCamera, sub: "with " + pct1(s.installedAiCamera, s.installedDashcam) + " % of Dashcams", share: s.installedAiCamera / s.installedDashcam },
      { k: "ws", label: "Weight sensor", v: s.installedWeightSensor, sub: "trucks and tankers", share: s.installedWeightSensor / s.installedGps },
      { k: "pwas", label: "PWAS", v: s.installedPwas, sub: "sidebooms and cranes", share: s.installedPwas / s.assets },
      { k: "cfg", label: "Requires configuration", v: s.requiresConfiguration, sub: "GPS " + cfgG + " · Dashcam " + cfgD, share: s.requiresConfiguration / (s.installedGps + s.installedDashcam), warn: true },
    ];
    var figsHTML = '<section class="figs" aria-label="Installed equipment">' + figs.map(function (f) {
      return '<div class="fig' + (f.warn ? " fig--warn" : "") + '"><div class="fig__label micro">' + (f.warn ? mk("warn", "Needs action") : "") + esc(f.label) + "</div>" +
        '<span class="fig__value">' + rollHTML("fig-" + f.k, f.v) + "</span>" +
        '<div class="fig__sub">' + esc(f.sub) + '</div><div class="fig__share" aria-hidden="true"><i style="transform:scaleX(' + f.share.toFixed(3) + ')"></i></div></div>';
    }).join("") + "</section>";

    return '<div class="view">' +
      docHead({
        no: "01.2", kicker: "Overview / Dashboard", title: "Operations ledger",
        lede: "<b>" + s.assets + " assets</b> in " + S.departments.length + " departments. <b>" + s.waitingApproval + " operations</b> wait for review, <b>" + s.fmsOpen + " FMS updates</b> are open and <b>" + s.publicSimsInstalled + " Public SIMs</b> are still installed.",
        kv: [["Issued", longDate(TODAY)], ["Billing month", "28 Nov – 27 Dec"], ["SIM file", "Week 1 · 28 Nov – 01 Dec"], ["Source", "Sample data, fictional"]],
      }) +
      figsHTML +
      '<div class="grid12 ledger"><div class="ledger__left">' + matrixHTML() + stripHTML() + stockHTML() + "</div>" +
      '<div class="ledger__right">' + attentionHTML() + feedHTML() + "</div></div></div>";
  }

  function matrixHTML() {
    var D = S.byDept;
    var maxA = Math.max.apply(null, D.map(function (d) { return d.assets; }));
    var maxDots = 9;
    function dots(n, kind) {
      var h = '<span class="dots dots--' + kind + '" aria-hidden="true">';
      for (var i = 0; i < Math.min(n, maxDots); i++) h += "<i></i>";
      return h + "</span>";
    }
    function m(n, viz) { return '<div class="m"><span class="m__n' + (n ? "" : " zero") + '">' + n + "</span>" + viz + "</div>"; }
    var rows = D.map(function (d, i) {
      return '<tr tabindex="0" data-dept="' + esc(d.name) + '" aria-label="Open the ' + esc(d.name) + ' assets">' +
        '<td class="idx">' + pad(i + 1) + "</td>" +
        '<td><span class="dept"><span class="code">' + esc(d.code) + "</span>" + esc(d.name) + "</span></td>" +
        "<td>" + m(d.assets, '<span class="bar" aria-hidden="true"><i style="width:' + (d.assets / maxA * 100).toFixed(1) + '%"></i></span>') + "</td>" +
        "<td>" + m(d.gps, '<span class="bar__pct">' + Math.round(d.gps / d.assets * 100) + "%</span>") + "</td>" +
        "<td>" + m(d.dashcam, '<span class="bar bar--cov" aria-hidden="true"><i style="width:' + (d.dashcam / d.gps * 100).toFixed(1) + '%"></i></span>') + "</td>" +
        "<td>" + m(d.offline, dots(d.offline, "bad")) + "</td>" +
        "<td>" + m(d.publicSim, dots(d.publicSim, "bad")) + "</td>" +
        "<td>" + m(d.noDriver, dots(d.noDriver, "warn")) + "</td>" +
        '<td class="go">' + ICON.arrow + "</td></tr>";
    }).join("");
    var tot = D.reduce(function (t, d) { ["assets", "gps", "dashcam", "offline", "publicSim", "noDriver"].forEach(function (k) { t[k] = (t[k] || 0) + d[k]; }); return t; }, {});
    return sh("A", "Department matrix", D.length + " departments × 6 measures · select a row to open its assets") +
      '<table class="matrix"><colgroup><col style="width:30px"><col style="width:160px"><col><col style="width:84px"><col><col style="width:90px"><col style="width:104px"><col style="width:112px"><col style="width:20px"></colgroup>' +
      "<thead><tr><th>№</th><th>Department / project</th><th>Assets</th><th>GPS · cover</th><th>Dashcam · of GPS</th><th>Offline GPS</th><th>Public SIMs</th><th>GPS, no driver</th><th></th></tr></thead>" +
      "<tbody>" + rows + "</tbody>" +
      '<tfoot><tr><td></td><td>All departments</td><td><div class="m"><span class="m__n">' + tot.assets + '</span></div></td><td><div class="m"><span class="m__n">' + tot.gps + '</span><span class="bar__pct">' + Math.round(tot.gps / tot.assets * 100) + '%</span></div></td><td><div class="m"><span class="m__n">' + tot.dashcam + '</span></div></td><td><div class="m"><span class="m__n">' + tot.offline + '</span></div></td><td><div class="m"><span class="m__n">' + tot.publicSim + '</span></div></td><td><div class="m"><span class="m__n">' + tot.noDriver + "</span></div></td><td></td></tr></tfoot></table>";
  }

  function stripHTML() {
    var Wd = 898, L = 168, R = 884, top = 26, bandH = 56, gapB = 14;
    var rowsDef = [
      { key: "GPS", label: "GPS SIM", alloc: "10 MB / month" },
      { key: "Dashcam", label: "Dashcam SIM", alloc: "10 GB / month" },
    ];
    var maxP = 130;
    function x(p) { return L + Math.min(p, maxP) / maxP * (R - L); }
    var axisY = top + rowsDef.length * bandH + (rowsDef.length - 1) * gapB + 8;
    var H = axisY + 22;
    var svg = '<svg viewBox="0 0 ' + Wd + " " + H + '" role="img" aria-label="Usage of installed SIMs, last closed billing month, as a dot plot with 80 % and 100 % reference lines">';
    for (var p = 0; p <= maxP; p += 10) {
      svg += '<line class="tick" x1="' + x(p) + '" x2="' + x(p) + '" y1="' + top + '" y2="' + axisY + '"/>';
      if (p % 20 === 0 || p === 130) svg += '<text class="tkl" x="' + x(p) + '" y="' + (axisY + 15) + '" text-anchor="middle">' + p + (p === 0 ? " %" : "") + "</text>";
    }
    svg += '<line class="ax" x1="' + L + '" x2="' + R + '" y1="' + axisY + '" y2="' + axisY + '"/>';
    rowsDef.forEach(function (r, ri) {
      var y0 = top + ri * (bandH + gapB);
      var list = SIMS.filter(function (s) { return s.cat === r.key; });
      var sorted = list.map(function (s) { return s.pct; }).sort(function (a, b) { return a - b; });
      var med = sorted[Math.floor(sorted.length / 2)];
      var n100 = list.filter(function (s) { return s.pct >= 100; }).length;
      var n80 = list.filter(function (s) { return s.pct >= 80 && s.pct < 100; }).length;
      svg += '<rect x="' + L + '" y="' + y0 + '" width="' + (R - L) + '" height="' + bandH + '" fill="#f7f7f4"/>';
      svg += '<text class="row-l" x="0" y="' + (y0 + 14) + '">' + r.label + "</text>";
      svg += '<text class="row-s" x="0" y="' + (y0 + 29) + '">' + list.length + " installed · " + r.alloc + "</text>";
      svg += '<text class="row-s" x="0" y="' + (y0 + 42) + '">80–99 %: ' + n80 + "  ·  ≥ 100 %: " + n100 + "</text>";
      svg += '<text class="row-s" x="0" y="' + (y0 + 55) + '" fill="#2340d8" style="fill:#2340d8">median ' + med + " %</text>";
      list.forEach(function (s) {
        var jy = y0 + 6 + (hashStr(s.iccid) % 1000) / 1000 * (bandH - 12);
        var fill = s.pct >= 100 ? "#d0302c" : s.pct >= 80 ? "#d4b106" : "#0c0e12";
        var op = s.pct >= 80 ? 0.9 : 0.42;
        svg += '<circle data-sim="' + esc(s.iccid) + '" cx="' + x(s.pct).toFixed(1) + '" cy="' + jy.toFixed(1) + '" r="2.7" fill="' + fill + '" fill-opacity="' + op + '"' + (s.pct >= 80 && s.pct < 100 ? ' stroke="#7a6600" stroke-width=".6"' : "") + "><title>" + esc(s.asset.no + " · " + s.cat + " SIM " + s.iccid + " · " + s.pct + " %") + "</title></circle>";
      });
      svg += '<line x1="' + x(med) + '" x2="' + x(med) + '" y1="' + (y0 - 2) + '" y2="' + (y0 + bandH + 2) + '" stroke="#2340d8" stroke-width="1.5"/>';
    });
    svg += '<line x1="' + x(80) + '" x2="' + x(80) + '" y1="' + (top - 10) + '" y2="' + axisY + '" stroke="#b39500" stroke-width="1.2" stroke-dasharray="3 3"/>';
    svg += '<text class="rl" x="' + (x(80) - 4) + '" y="' + (top - 13) + '" text-anchor="end" fill="#6b5900">80 %</text>';
    svg += '<line x1="' + x(100) + '" x2="' + x(100) + '" y1="' + (top - 10) + '" y2="' + axisY + '" stroke="#d0302c" stroke-width="1.4"/>';
    svg += '<text class="rl" x="' + (x(100) + 4) + '" y="' + (top - 13) + '" fill="#b3221f">100 % = monthly allowance</text>';
    svg += "</svg>";
    return '<section class="strip">' + sh("C", "SIM usage distribution", "Installed SIMs · usage % of the monthly allowance · last closed billing month 28 Oct – 27 Nov") + svg +
      '<div class="strip__caption"><span class="key">' + mk("none", "Below 80 %") + "below 80 %</span><span class=\"key\">" + mk("warn", "80 to 99 %") + "80–99 %</span><span class=\"key\">" + mk("bad", "100 % or more") + "≥ 100 %</span><span class=\"key\">" + mk("cobalt", "Median") + "median</span>" +
      '<span class="strip__readout" id="stripReadout">Point at a mark to read the SIM</span></div></section>';
  }

  function attentionHTML() {
    var s = S.summary;
    var oldest = Math.max.apply(null, S.approvals.map(function (p) { return p.submittedMinutesAgo; }));
    var follow = S.approvals.filter(function (p) { return p.followsGps; })[0];
    var fmsOld = S.fms.slice().sort(function (a, b) { return b.ageDays - a.ageDays; })[0];
    var E = [
      { k: "appr", t: "Approvals waiting for review", v: s.waitingApproval, sev: "warn", owner: "02.1 Approvals",
        meta: "oldest " + Math.floor(oldest / 60) + " h " + pad(oldest % 60) + " min",
        act: "Approve GPS " + follow.followsGps + " before its Dashcam" },
      { k: "fms", t: "FMS updates open", v: s.fmsOpen, sev: "warn", owner: "02.2 FMS Updates",
        meta: "oldest " + fmsOld.ref + " · " + fmsOld.ageDays + " days",
        act: "Re-enter each change in FMS, then confirm" },
      { k: "off", t: "GPS offline more than 14 days", v: s.offlineOver14, sev: "bad", owner: "03.4 Offline GPS", small: "of " + s.offlineGps,
        meta: s.offlineGps + " offline in total",
        act: "Close as Back online or GPS removed", route: "assets", filter: { flag: "off" } },
      { k: "pub", t: "Public SIMs still installed", v: s.publicSimsInstalled, sev: "bad", owner: "04 SIM Management",
        meta: "replace, then cancel in a batch",
        act: "Open the SIM lifecycle", route: "workflow" },
      { k: "s100", t: "SIM usage ≥ 100 %", v: s.simOver100, sev: "bad", owner: "04.1 SIM Consumption", small: "week 1",
        meta: "allowance reached in week 1",
        act: "Check the device on each asset", route: "workflow" },
      { k: "s80", t: "SIM usage 80–99 %", v: s.simOver80, sev: "warn", owner: "04.1 SIM Consumption", small: "week 1",
        meta: "close to the allowance",
        act: "Watch them in the week 2 file", route: "workflow" },
      { k: "nodrv", t: "GPS assets with no driver", v: s.noDriver, sev: "warn", owner: "03.1 Assets",
        meta: "Operator sets the driver",
        act: "Open the assets with no driver", route: "assets", filter: { flag: "nodrv" } },
      { k: "dup", t: "Duplicate drivers", v: s.duplicateDrivers, sev: "warn", owner: "02.3 Duplicate Drivers",
        meta: "one badge on two assets",
        act: "Open the assets that share a badge", route: "assets", filter: { flag: "dup" } },
    ];
    return '<section class="attn inv" aria-label="Attention register">' + sh("B", "Attention register", E.length + " entries · owner · next action") + "<ol>" +
      E.map(function (e, i) {
        var act = e.route
          ? '<button type="button" class="attn__act" data-route="' + e.route + '"' + (e.filter ? " data-filter='" + JSON.stringify(e.filter) + "'" : "") + ">" + ICON.arrow + esc(e.act) + "</button>"
          : '<span class="attn__act is-static" title="Module not in this prototype">' + ICON.arrow + esc(e.act) + "</span>";
        return '<li><span class="attn__no">' + pad(i + 1) + '</span><div><div class="attn__title">' + esc(e.t) + '</div><div class="attn__meta"><span class="mono">' + esc(e.owner) + "</span> · " + esc(e.meta) + "</div>" + act + "</div>" +
          '<div class="attn__figwrap"><div class="attn__fig">' + mk(e.sev, e.sev === "bad" ? "Problem" : "Warning") + rollHTML("attn-" + e.k, e.v) + "</div>" + (e.small ? "<small>" + esc(e.small) + "</small>" : "") + "</div></li>";
      }).join("") + "</ol></section>";
  }

  function stockHTML() {
    var I = S.inventory;
    function c(v) { return v == null ? '<td class="z">—</td>' : v === 0 ? '<td class="z">0</td>' : "<td>" + v + "</td>"; }
    var locMax = Math.max.apply(null, I.locations.map(function (l) { return l.devices; }));
    return '<section class="stock">' + sh("D", "Device stock", "Inventory status · Available stock · Reserved (picked by a waiting operation) · Maintenance · Defective") +
      '<div class="stock__grid"><table><thead><tr><th>Item</th><th>Installed</th><th>Available</th><th>Reserved</th><th>Maintenance</th><th>Defective</th></tr></thead><tbody>' +
      "<tr><td>GPS</td>" + c(I.gps.installed) + c(I.gps.available) + c(I.gps.reserved) + c(I.gps.maintenance) + c(I.gps.defective) + "</tr>" +
      "<tr><td>Dashcam</td>" + c(I.dashcam.installed) + c(I.dashcam.available) + c(I.dashcam.reserved) + c(I.dashcam.maintenance) + c(I.dashcam.defective) + "</tr>" +
      "<tr><td>AI camera</td>" + c(I.aiCamera.installed) + c(I.aiCamera.available) + c(null) + c(null) + c(null) + "</tr>" +
      "<tr><td>SIM · M2MLight</td>" + c(null) + c(I.sims.m2mlightAvailable) + c(null) + c(null) + c(I.sims.defective) + "</tr>" +
      "</tbody></table>" +
      '<div class="stock__loc"><div class="micro">Device locations</div><ul>' + I.locations.map(function (l) {
        return "<li><span>" + esc(l.name) + '</span><span class="bar" aria-hidden="true"><i style="width:' + (l.devices / locMax * 100).toFixed(1) + '%"></i></span><b>' + l.devices + "</b></li>";
      }).join("") + "</ul></div></div></section>";
  }

  function feedHTML() {
    var ST = { waiting: ["warn", "Waiting"], approved: ["ok", "Approved"], rejected: ["bad", "Rejected"] };
    return '<section class="feed">' + sh("E", "Operations log", "Latest 9 · technician · status") + "<ol>" +
      S.feed.slice(0, 9).map(function (f) {
        var s = ST[f.status];
        return '<li><span class="mono f-t">' + f.at.slice(8, 10) + " " + MON[+f.at.slice(5, 7) - 1] + " " + f.at.slice(11) + '</span><span class="mono f-a">' + esc(f.assetNo) + '</span><span class="f-o"><span class="sub">' + esc(f.category) + "</span> " + esc(f.operation) + '</span><span class="f-p">' + esc(f.technician) + '</span><span class="f-s">' + mk(s[0], s[1]) + "<span>" + s[1] + "</span></span></li>";
      }).join("") + "</ol></section>";
  }

  function bindDashboard(root) {
    root.addEventListener("click", function (e) {
      var tr = e.target.closest("tr[data-dept]");
      if (tr) { setRegFilter({ dept: tr.dataset.dept }); go("assets"); return; }
      var b = e.target.closest("[data-route]");
      if (b) { if (b.dataset.filter) setRegFilter(JSON.parse(b.dataset.filter)); go(b.dataset.route); }
    });
    root.addEventListener("keydown", function (e) {
      var tr = e.target.closest && e.target.closest("tr[data-dept]");
      if (tr && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setRegFilter({ dept: tr.dataset.dept }); go("assets"); }
    });
    var ro = $("#stripReadout");
    var simMap = {};
    SIMS.forEach(function (s) { simMap[s.iccid] = s; });
    root.addEventListener("mouseover", function (e) {
      var c = e.target.closest && e.target.closest("circle[data-sim]");
      if (!c || !ro) return;
      var s = simMap[c.getAttribute("data-sim")];
      ro.textContent = s.asset.no + " · " + s.asset.dept + " · " + s.cat + " SIM " + s.iccid + " · " + s.profile + " · " + s.pct + " %";
    });
  }

  /* ================================================================== 03.1 ASSETS — asset register */
  var reg = { q: "", dept: "", dc: "", flag: "", sort: "no", dir: 1, open: null, autoOpened: false };
  function setRegFilter(f) {
    reg.q = ""; reg.dept = f.dept || ""; reg.dc = ""; reg.flag = f.flag || "";
    reg.open = null; reg.autoOpened = true;
  }
  var FLAG_DEF = {
    off: { label: "OFF", kind: "bad", title: "GPS offline" },
    pub: { label: "PUB", kind: "bad", title: "Public SIM installed — must be replaced" },
    cfg: { label: "CFG", kind: "warn", title: "Requires configuration" },
    nodrv: { label: "NO DRV", kind: "warn", title: "GPS asset with no driver" },
    dup: { label: "DUP", kind: "warn", title: "Duplicate driver — badge on two assets" },
  };
  var FLAG_ORDER = ["off", "pub", "cfg", "nodrv", "dup"];
  function flagsOf(a) { return FLAG_ORDER.filter(function (k) { return a._f[k]; }); }

  function filtered() {
    var q = reg.q.trim().toLowerCase().replace(/\s+/g, "");
    var list = A.filter(function (a) {
      if (reg.dept && a.dept !== reg.dept) return false;
      if (reg.dc === "yes" && !a.dashcam) return false;
      if (reg.dc === "no" && a.dashcam) return false;
      if (reg.flag && !a._f[reg.flag]) return false;
      if (q) {
        var hay = [a.no, a.gps && a.gps.imei, a.gps && a.gps.sim.iccid, a.dashcam && a.dashcam.imei, a.dashcam && a.dashcam.sim.iccid].filter(Boolean).join(" ").toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    var key = {
      no: function (a) { return a.no; },
      model: function (a) { return a.maker + " " + a.model; },
      dept: function (a) { return a.dept; },
      gps: function (a) { return a.gps ? (a.gps.configured ? "1" : "0") + a.gps.imei : "2"; },
      dc: function (a) { return a.dashcam ? "0" + a.dashcam.imei : "1"; },
      sim: function (a) { return a.gps ? a.gps.sim.profile : "~"; },
      usage: function (a) { return a.gps ? a.gps.sim.usagePct : -1; },
      driver: function (a) { return a.driver ? a.driver.name : "~"; },
      flags: function (a) { return flagsOf(a).length; },
    }[reg.sort];
    list.sort(function (x, y) {
      var a = key(x), b = key(y);
      var r = typeof a === "number" ? a - b : a < b ? -1 : a > b ? 1 : 0;
      return r * reg.dir || (x.no < y.no ? -1 : 1);
    });
    return list;
  }
  function hl(s) {
    var q = reg.q.trim().replace(/\s+/g, "");
    if (!q) return esc(s);
    var i = String(s).toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return esc(s);
    return esc(s.slice(0, i)) + "<mark>" + esc(s.slice(i, i + q.length)) + "</mark>" + esc(s.slice(i + q.length));
  }
  function ubar(p) {
    var cls = p >= 100 ? "is-bad" : p >= 80 ? "is-warn" : "";
    return '<span class="ubar" aria-hidden="true"><i class="' + cls + '" style="width:' + (Math.min(p, 130) / 130 * 100).toFixed(1) + '%"></i><b style="left:' + (80 / 130 * 100).toFixed(1) + '%"></b><b style="left:' + (100 / 130 * 100).toFixed(1) + '%"></b></span>';
  }

  var COLS = [
    { k: null, label: "№", w: 44 },
    { k: "no", label: "Asset no.", w: 100 },
    { k: "model", label: "Model", w: null },
    { k: "dept", label: "Department", w: 152 },
    { k: "gps", label: "GPS · IMEI", w: 150 },
    { k: "dc", label: "Dashcam · IMEI", w: 172 },
    { k: "sim", label: "GPS SIM profile", w: 150 },
    { k: "usage", label: "Usage", w: 112, num: true },
    { k: "driver", label: "Driver", w: 140 },
    { k: "flags", label: "Flags", w: 122 },
  ];

  function viewAssets() {
    var deptOpts = '<option value="">All departments</option>' + S.departments.map(function (d) { return '<option value="' + esc(d.name) + '"' + (reg.dept === d.name ? " selected" : "") + ">" + esc(d.code + " · " + d.name) + "</option>"; }).join("");
    var flagOpts = '<option value="">Any flag</option>' + FLAG_ORDER.map(function (k) { return '<option value="' + k + '"' + (reg.flag === k ? " selected" : "") + ">" + FLAG_DEF[k].label + " · " + esc(FLAG_DEF[k].title) + "</option>"; }).join("");
    var legend = FLAG_ORDER.map(function (k) { return mk(FLAG_DEF[k].kind, FLAG_DEF[k].title) + " " + FLAG_DEF[k].label; }).join("&nbsp;&nbsp; ");
    return '<div class="view view--register">' +
      docHead({
        no: "03.1", kicker: "Fleet & Inventory / Assets", title: "Asset register",
        lede: null,
        kv: [["Usage", "GPS SIM · last closed month 28 Oct – 27 Nov"], ["Flags", '<span style="display:inline-flex;gap:4px;align-items:center;font-size:11px">' + legend + "</span>"]],
      }) +
      '<div class="controls" role="search">' +
      '<div class="ctl"><label for="q">Find</label><div class="search">' + ICON.search + '<input id="q" class="field" type="search" autocomplete="off" spellcheck="false" placeholder="Asset no., IMEI or ICCID" value="' + esc(reg.q) + '"></div></div>' +
      '<div class="ctl"><label for="dept">Department</label><select id="dept" class="field">' + deptOpts + "</select></div>" +
      '<div class="ctl"><span class="ctl__l" id="dcl">Dashcam</span><div class="seg" role="group" aria-labelledby="dcl">' +
      [["", "All"], ["yes", "Yes"], ["no", "No"]].map(function (o) { return '<button type="button" data-dc="' + o[0] + '" aria-pressed="' + (reg.dc === o[0]) + '">' + o[1] + "</button>"; }).join("") + "</div></div>" +
      '<div class="ctl"><label for="flag">Flag</label><select id="flag" class="field">' + flagOpts + "</select></div>" +
      '<div class="controls__count"><div><span class="big" id="regCount"></span> <span class="of">of ' + A.length + ' assets</span></div><button type="button" class="linkbtn" id="regClear">Clear filters</button></div>' +
      "</div>" +
      '<div class="reg-scroll" id="regScroll"><table class="reg" aria-label="Asset register"><colgroup>' + COLS.map(function (c) { return "<col" + (c.w ? ' style="width:' + c.w + 'px"' : "") + ">"; }).join("") + "</colgroup>" +
      '<thead><tr id="regHead"></tr></thead><tbody id="regBody"></tbody></table></div></div>';
  }

  function renderRegHead() {
    $("#regHead").innerHTML = COLS.map(function (c) {
      if (!c.k) return '<th scope="col"><span class="th">' + c.label + "</span></th>";
      var on = reg.sort === c.k;
      return '<th scope="col"' + (c.num ? ' class="num"' : "") + (on ? ' aria-sort="' + (reg.dir > 0 ? "ascending" : "descending") + '"' : "") + '><button type="button" data-sort="' + c.k + '">' + esc(c.label) + '<span class="arr" aria-hidden="true">' + (on ? (reg.dir > 0 ? "↑" : "↓") : "") + "</span></button></th>";
    }).join("");
  }

  function rowHTML(a, n) {
    var open = reg.open === a.no;
    var g = a.gps, d = a.dashcam;
    var fl = flagsOf(a);
    var flags = fl.slice(0, 3).map(function (k) {
      var f = FLAG_DEF[k];
      return '<span class="flag" title="' + esc(f.title) + '">' + mk(f.kind, f.title) + (k === "off" ? "OFF " + a.offlineDays + "d" : f.label) + "</span>";
    }).join("") + (fl.length > 3 ? '<span class="flag">+' + (fl.length - 3) + "</span>" : "");
    var q = reg.q.trim();
    var simTail = g ? (q && g.sim.iccid.indexOf(q) >= 0 ? hl(g.sim.iccid) : tail(g.sim.iccid, 6)) : "";
    return '<tr class="r' + (open ? " is-open" : "") + '" data-no="' + esc(a.no) + '" tabindex="0" aria-expanded="' + open + '">' +
      '<td class="c-idx">' + pad(n, 3) + "</td>" +
      '<td class="c-no"><span class="mono">' + hl(a.no) + "</span></td>" +
      '<td class="c-model" title="' + esc(a.maker + " " + a.model + " · " + a.year) + '"><span class="sub">' + esc(a.maker) + "</span> " + esc(a.model) + "</td>" +
      '<td><div class="cellf"><span class="code">' + esc(a.deptCode) + '</span><span class="t">' + esc(a.dept) + "</span></div></td>" +
      "<td>" + (g ? '<div class="cellf">' + mk(g.configured ? "ok" : "warn", g.configured ? "Configured" : "Requires configuration") + '<span class="mono">' + hl(g.imei) + "</span></div>" : '<span class="none">No GPS</span>') + "</td>" +
      "<td>" + (d ? '<div class="cellf">' + mk(d.configured ? "ok" : "warn", d.configured ? "Configured" : "Requires configuration") + '<span class="mono">' + hl(d.imei) + "</span>" + (d.ai ? '<span class="ai" title="AI camera fitted">AI</span>' : "") + "</div>" : '<span class="none">—</span>') + "</td>" +
      "<td>" + (g ? '<div class="cellf">' + mk(g.sim.profile === "Public" ? "bad" : "none", g.sim.profile) + '<span class="t">' + esc(g.sim.profile) + '</span><span class="mono sub">' + simTail + "</span></div>" : '<span class="none">—</span>') + "</td>" +
      '<td class="num">' + (g ? '<div class="cellf" style="justify-content:flex-end">' + ubar(g.sim.usagePct) + '<span class="upct">' + g.sim.usagePct + "%</span></div>" : '<span class="none">—</span>') + "</td>" +
      "<td>" + (a.driver ? esc(a.driver.name) + ' <span class="mono sub">' + esc(a.driver.badge) + "</span>" : '<span class="none">' + (g ? "No driver" : "—") + "</span>") + "</td>" +
      '<td><div class="flags">' + (flags || '<span class="none">—</span>') + "</div></td>" +
      "</tr>" + (open ? specRowHTML(a, true) : "");
  }

  function renderRegBody() {
    var list = filtered();
    if (reg.open && !list.some(function (a) { return a.no === reg.open; })) reg.open = null;
    $("#regCount").innerHTML = rollHTML("reg-count", list.length);
    initRolls($("#regCount").parentNode);
    $("#regBody").innerHTML = list.length ? list.map(function (a, i) { return rowHTML(a, i + 1); }).join("")
      : '<tr class="reg-empty"><td colspan="' + COLS.length + '">No asset matches' + (reg.dept || reg.dc || reg.flag ? " with the current filters" + (reg.flag ? " (" + FLAG_DEF[reg.flag].label + ")" : "") + ' — <button type="button" class="linkbtn" data-clear>clear filters</button>.' : ".") + "<br>Search by asset number (e.g. 007-01-158), a 15-digit IMEI or a 19-digit ICCID.</td></tr>";
    renderRegHead();
  }

  /* -------- spec sheet (inverse) -------- */
  function driverMeta(a) {
    var h = hashStr(a.no + "/driver");
    var setOn = dayISO(6 + (h % 170));
    var src = A[(a._i * 7 + 11) % A.length].driver;
    var prev = src && (!a.driver || src.badge !== a.driver.badge) ? src : null;
    return { setBy: S.operators[h % 3], setOn: setOn, prev: prev, deptBy: S.operators[(h >>> 3) % 3], deptSince: dayISO(40 + ((h >>> 5) % 420)) };
  }
  function opsFor(a) {
    var h = hashStr(a.no + "/ops");
    var ops = [];
    function by(k) { return S.operators[(h >>> k) % 3]; }
    function tx(date, k) { return "TX-" + date.slice(0, 4) + "-" + pad(((h >>> k) % 900) + 100, 6); }
    a.history.forEach(function (x, i) {
      ops.push({ d: x.from, cat: "GPS", op: "New installation", note: "IMEI " + tail(x.imei, 6), tech: S.technicians[(h >>> (i + 2)) % 6], st: "approved", by: by(1), ref: tx(x.from, 3) });
    });
    if (a.gps) {
      var g = a.gps;
      ops.push({ d: g.installedOn, cat: "GPS", op: a.history.length ? "Device replacement" : "New installation", note: a.history.length ? a.history[0].reason : "", tech: g.technician, st: "approved", by: by(2), ref: g.tx });
      if (g.configured) ops.push({ d: minISO(addDays(g.installedOn, 1 + (h % 3)), TODAY), cat: "GPS", op: "Configuration", tech: g.technician, st: "approved", by: by(4), ref: tx(g.installedOn, 5) });
    }
    if (a.dashcam) {
      var dc = a.dashcam;
      ops.push({ d: dc.installedOn, cat: "Dashcam", op: "New installation", note: dc.ai ? "AI camera fitted" : "", tech: dc.technician, st: "approved", by: by(6), ref: tx(dc.installedOn, 7) });
      if (!dc.configured) ops.push({ d: dc.installedOn, cat: "Dashcam", op: "Configuration", note: "requires configuration", tech: "—", st: "open", ref: "—" });
    }
    if (a.weightSensor && a.gps) ops.push({ d: minISO(addDays(a.gps.installedOn, 4 + (h % 21)), TODAY), cat: "Weight sensor", op: "Installation", tech: S.technicians[(h >>> 8) % 6], st: "approved", by: by(9), ref: tx(a.gps.installedOn, 10) });
    if (a.pwas) ops.push({ d: dayISO(30 + (h % 300)), cat: "PWAS", op: "Install", tech: S.technicians[(h >>> 11) % 6], st: "approved", by: by(12), ref: tx(TODAY, 13) });
    S.feed.filter(function (f) { return f.assetNo === a.no; }).forEach(function (f) {
      ops.push({ d: f.at.slice(0, 10), cat: f.category, op: f.operation, tech: f.technician, st: f.status, by: f.by, ref: "—" });
    });
    S.approvals.filter(function (p) { return p.assetNo === a.no; }).forEach(function (p) {
      ops.push({ d: p.performedAt.slice(0, 10), cat: p.category, op: p.operation, tech: p.technician, st: "waiting", ref: p.ref, note: p.offline ? "recorded offline" : "" });
    });
    ops.sort(function (x, y) { return x.d < y.d ? 1 : x.d > y.d ? -1 : 0; });
    return ops;
  }
  function docStatus(iso, label) {
    if (!iso) return '<dd><span class="absent">' + label + "</span></dd>";
    var n = daysTo(iso);
    var k = n < 0 ? "bad" : n <= 30 ? "warn" : "ok";
    var txt = n < 0 ? "Expired " + -n + " d ago" : n <= 30 ? "Expires in " + n + " d" : "Valid · " + n + " d";
    return '<dd><span class="mono">' + iso + "</span>" + mk(k, txt) + '<span class="q">' + txt + "</span></dd>";
  }
  function ibar(p) {
    var cls = p >= 100 ? "is-bad" : p >= 80 ? "is-warn" : "";
    return '<span class="ibar" aria-hidden="true"><i class="' + cls + '" style="width:' + (Math.min(p, 130) / 130 * 100).toFixed(1) + '%"></i><b style="left:' + (80 / 130 * 100).toFixed(1) + '%"></b><b style="left:' + (100 / 130 * 100).toFixed(1) + '%"></b></span>';
  }
  function devicesGantt(a) {
    var rows = [];
    a.history.forEach(function (x) {
      rows.push({ l: "GPS (previous)", id: x.imei, from: x.from, to: x.to, prev: true, why: x.reason });
      rows.push({ l: "GPS SIM (prev.)", id: x.iccid, from: x.from, to: x.to, prev: true });
    });
    if (a.gps) {
      rows.push({ l: "GPS", id: a.gps.imei, from: a.gps.installedOn, to: null });
      rows.push({ l: "GPS SIM", id: a.gps.sim.iccid, from: a.gps.installedOn, to: null });
    }
    if (a.dashcam) {
      rows.push({ l: "Dashcam", id: a.dashcam.imei, from: a.dashcam.installedOn, to: null });
    }
    if (!rows.length) return '<p class="tl__more">No device has been installed on this asset.</p>';
    var start = rows.reduce(function (m, r) { return r.from < m ? r.from : m; }, TODAY);
    var t0 = t(start) - 30 * 86400000, t1 = t(TODAY) + 20 * 86400000;
    function x(iso) { return ((t(iso) - t0) / (t1 - t0) * 100).toFixed(2) + "%"; }
    var ticks = [];
    for (var y = new Date(t0).getUTCFullYear(); y <= 2027; y++) {
      [[y + "-01-01", String(y)], [y + "-07-01", "Jul"]].forEach(function (p) { var tt = t(p[0]); if (tt > t0 && tt < t1) ticks.push(p); });
    }
    if (ticks.length < 2) {
      ticks = [];
      var dd = new Date(t0); dd = new Date(Date.UTC(dd.getUTCFullYear(), dd.getUTCMonth() + 1, 1));
      while (dd.getTime() < t1) { var iso = dd.toISOString().slice(0, 10); ticks.push([iso, dd.getUTCMonth() === 0 ? String(dd.getUTCFullYear()) : MON[dd.getUTCMonth()]]); dd = new Date(Date.UTC(dd.getUTCFullYear(), dd.getUTCMonth() + 1, 1)); }
    }
    var axis = '<div class="gantt__axis"><span></span><div class="gantt__ticks">' + ticks.map(function (p) { return '<span style="left:' + x(p[0]) + '">' + p[1] + "</span>"; }).join("") + "</div></div>";
    var gl = ticks.map(function (p) { return '<span class="gl" style="left:' + x(p[0]) + '"></span>'; }).join("");
    return '<div class="gantt">' + axis + rows.map(function (r, i) {
      var l = x(r.from), w = ((t(r.to || TODAY) - t(r.from)) / (t1 - t0) * 100).toFixed(2) + "%";
      return '<div class="gantt__row"><div class="gantt__lbl">' + esc(r.l) + '<span class="mono">' + esc(tail(r.id, 8)) + '</span></div><div class="gantt__track">' + gl +
        (i === 0 ? '<span class="gantt__today" style="left:' + x(TODAY) + '" title="Today"></span>' : "") +
        '<span class="gantt__bar' + (r.prev ? " prev" : " open") + '" style="left:' + l + ";width:" + w + '"></span>' +
        '<span class="gantt__txt" style="left:' + l + '">' + r.from + " → " + (r.to || "present") + (r.why ? " · " + esc(r.why) : "") + "</span></div></div>";
    }).join("") + "</div>";
  }

  function specRowHTML(a, openNow) {
    var g = a.gps, d = a.dashcam, dm = driverMeta(a), ops = opsFor(a);
    var MAXOPS = 5;
    function dl(rows) { return '<dl class="dl">' + rows.join("") + "</dl>"; }
    function r(k, v) { return "<dt>" + esc(k) + "</dt><dd>" + v + "</dd>"; }
    function sep(t2) { return '<div class="sep">' + esc(t2) + "</div>"; }
    function m(v) { return '<span class="mono">' + esc(v) + "</span>"; }
    var absent = function (t2) { return '<span class="absent">' + esc(t2) + "</span>"; };

    var b1 = dl([
      r("Maker", esc(a.maker)), r("Model", esc(a.model)), r("Model year", m(a.year)), r("Plate", m(a.plate)), r("Chassis", absent("Not in sample")),
      sep("Documents · expiry"),
      "<dt>Registration</dt>" + docStatus(a.registrationExpiry),
      "<dt>MVPI</dt>" + docStatus(null, "No date in sample"),
      "<dt>Operation card</dt>" + docStatus(a.operationCardExpiry, "Not required (non-007)"),
    ]);
    var b2 = g ? dl([
      r("IMEI", m(g.imei)), r("State", mk(g.configured ? "ok" : "warn", "") + (g.configured ? "Configured" : "Requires configuration")),
      r("Installed", m(g.installedOn) + '<span class="q">' + esc(g.technician) + "</span>"), r("Transaction", m(g.tx)),
      sep("SIM"),
      r("ICCID", m(g.sim.iccid)), r("MSISDN", m(g.sim.msisdn)),
      r("Profile", mk(g.sim.profile === "Public" ? "bad" : "none", "") + esc(g.sim.profile) + (g.sim.profile === "Public" ? '<span class="q">replace</span>' : "")),
      r("Provider", esc(g.sim.providerStatus)),
      r("Usage", ibar(g.sim.usagePct) + m(g.sim.usagePct + " %") + '<span class="q">of 10 MB</span>'),
    ]) : '<p class="tl__more">No GPS installed. A Dashcam or weight sensor needs a GPS on the asset.</p>';
    var b3 = d ? dl([
      r("IMEI", m(d.imei)), r("Serial", m(d.serial)),
      r("AI camera", d.ai ? m(d.ai) : absent("Not fitted")),
      r("State", mk(d.configured ? "ok" : "warn", "") + (d.configured ? "Configured" : "Requires configuration")),
      r("Installed", m(d.installedOn) + '<span class="q">' + esc(d.technician) + "</span>"),
      sep("SIM"),
      r("ICCID", m(d.sim.iccid)), r("MSISDN", m(d.sim.msisdn)), r("Profile", mk("none", "") + esc(d.sim.profile)),
      r("Usage", ibar(d.sim.usagePct) + m(d.sim.usagePct + " %") + '<span class="q">of 10 GB</span>'),
    ]) : dl([r("Dashcam", absent("Not installed")), r("AI camera", absent("—")), r("Note", '<span class="q">Optional · needs the GPS first</span>')]);
    var b4 = dl([
      r("Weight sensor", a.weightSensor ? mk("ok", "") + "Yes" : absent("No")),
      r("PWAS", a.pwas ? mk("ok", "") + "Installed" : absent("No")),
      sep("Department & driver"),
      r("Department", '<span class="mono">' + esc(a.deptCode) + "</span> " + esc(a.dept)),
      r("Dept. set by", esc(dm.deptBy) + '<span class="q">' + dm.deptSince + "</span>"),
      r("Driver", a.driver ? esc(a.driver.name) + ' <span class="mono q">' + esc(a.driver.badge) + "</span>" + (a._f.dup ? mk("warn", "Duplicate driver") : "") : (g ? mk("warn", "") + "No driver" : absent("—"))),
      r("Position", a.driver ? esc(a.driver.position) : absent("—")),
      r("Driver set by", esc(dm.setBy) + '<span class="q">' + dm.setOn + "</span>"),
      r("Previous", dm.prev ? esc(dm.prev.name) + ' <span class="mono q">' + esc(dm.prev.badge) + "</span>" : absent("None recorded")),
    ]);
    var STL = { approved: ["ok", "Approved"], waiting: ["warn", "Waiting"], rejected: ["bad", "Rejected"], open: ["warn", "Open"] };
    var tl = '<ul class="tl">' + ops.slice(0, MAXOPS).map(function (o) {
      var s = STL[o.st] || ["none", o.st];
      return '<li><span class="d">' + o.d + '</span><span class="rail"><i class="' + (o.st === "waiting" || o.st === "open" ? "w" : o.st === "rejected" ? "x" : "") + '"></i></span><span class="cat">' + esc(o.cat) + '</span><span class="op">' + esc(o.op) + (o.note ? " <span>· " + esc(o.note) + "</span>" : "") + '</span><span class="tech">' + esc(o.tech) + '</span><span class="st">' + mk(s[0], s[1]) + s[1] + '</span><span class="ref">' + esc(o.ref) + "</span></li>";
    }).join("") + "</ul>" + (ops.length > MAXOPS ? '<div class="tl__more">+ ' + (ops.length - MAXOPS) + " earlier operations</div>" : "");

    var desc = esc(a.maker) + " · " + esc(a.model) + ' <span>· ' + a.year + " · plate " + esc(a.plate) + " · " + esc(a.kind) + "</span>";
    var sheet = '<div class="spec" role="region" aria-label="Specification sheet ' + esc(a.no) + '">' +
      '<div class="spec__head"><div><div class="micro">Specification sheet · 03.1</div><div class="spec__no">' + esc(a.no) + '</div></div><div class="spec__desc">' + desc + "</div>" +
      '<div class="spec__tools"><span class="micro">Sample record</span><button type="button" class="btn-inv" data-close="' + esc(a.no) + '">' + ICON.close + "Close</button></div></div>" +
      '<div class="spec__grid">' +
      '<section class="blk blk--3"><div class="blk__h"><span class="n">01</span><h3>Fleet details</h3></div>' + b1 + "</section>" +
      '<section class="blk blk--3"><div class="blk__h"><span class="n">02</span><h3>GPS + SIM</h3>' + (g ? '<span class="r">' + (a._f.off ? "Offline " + a.offlineDays + " d" : "Online") + "</span>" : "") + "</div>" + b2 + "</section>" +
      '<section class="blk blk--3"><div class="blk__h"><span class="n">03</span><h3>Dashcam + SIM · AI camera</h3></div>' + b3 + "</section>" +
      '<section class="blk blk--3"><div class="blk__h"><span class="n">04</span><h3>Sensors · Department · Driver</h3></div>' + b4 + "</section>" +
      '<section class="blk blk--7"><div class="blk__h"><span class="n">05</span><h3>Operations history</h3><span class="r">' + ops.length + " operations · technician · status · transaction</span></div>" + tl + "</section>" +
      '<section class="blk blk--5"><div class="blk__h"><span class="n">06</span><h3>Devices history</h3><span class="r">from → to</span></div>' + devicesGantt(a) + "</section>" +
      "</div></div>";
    return '<tr class="spec-row" data-spec="' + esc(a.no) + '"><td colspan="' + COLS.length + '"><div class="spec-wrap' + (openNow ? " open" : "") + '"><div>' + sheet + "</div></div></td></tr>";
  }

  function toggleRow(no) {
    var body = $("#regBody");
    var cur = reg.open;
    if (cur) {
      var tr = body.querySelector('tr.r[data-no="' + cur + '"]');
      var sp = body.querySelector('tr.spec-row[data-spec="' + cur + '"]');
      if (tr) { tr.classList.remove("is-open"); tr.setAttribute("aria-expanded", "false"); }
      if (sp) {
        if (reduced()) sp.remove();
        else { var w = sp.querySelector(".spec-wrap"); w.classList.remove("open"); setTimeout(function () { sp.remove(); }, 360); }
      }
    }
    if (cur === no) { reg.open = null; return; }
    reg.open = no;
    var row = body.querySelector('tr.r[data-no="' + no + '"]');
    row.classList.add("is-open"); row.setAttribute("aria-expanded", "true");
    row.insertAdjacentHTML("afterend", specRowHTML(BY_NO[no], reduced()));
    if (!reduced()) {
      var wrap = row.nextElementSibling.querySelector(".spec-wrap");
      requestAnimationFrame(function () { requestAnimationFrame(function () { wrap.classList.add("open"); }); });
    }
    // keep the opened row in view, below the sticky header
    setTimeout(function () {
      var sc = $("#regScroll");
      var top = row.offsetTop - 32 - 32 * 2;
      var bottom = row.offsetTop + 560;
      if (row.offsetTop - 32 < sc.scrollTop || bottom > sc.scrollTop + sc.clientHeight) sc.scrollTo({ top: Math.max(0, top), behavior: reduced() ? "auto" : "smooth" });
    }, cur && cur !== no ? 370 : 10);
  }

  function bindAssets(root) {
    var q = $("#q", root), timer;
    q.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { reg.q = q.value; renderRegBody(); }, 120); });
    $("#dept", root).addEventListener("change", function (e) { reg.dept = e.target.value; renderRegBody(); });
    $("#flag", root).addEventListener("change", function (e) { reg.flag = e.target.value; renderRegBody(); });
    $("#regClear", root).addEventListener("click", function () {
      reg.q = ""; reg.dept = ""; reg.dc = ""; reg.flag = ""; q.value = ""; $("#dept").value = ""; $("#flag").value = "";
      $$("[data-dc]", root).forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.dc === "")); });
      renderRegBody();
    });
    root.addEventListener("click", function (e) {
      var dc = e.target.closest("[data-dc]");
      if (dc) { reg.dc = dc.dataset.dc; $$("[data-dc]", root).forEach(function (b) { b.setAttribute("aria-pressed", String(b === dc)); }); renderRegBody(); return; }
      var s = e.target.closest("[data-sort]");
      if (s) { var k = s.dataset.sort; if (reg.sort === k) reg.dir = -reg.dir; else { reg.sort = k; reg.dir = k === "usage" || k === "flags" ? -1 : 1; } renderRegBody(); return; }
      var c = e.target.closest("[data-close]");
      if (e.target.closest("[data-clear]")) { $("#regClear").click(); return; }
      if (c) { var no = c.dataset.close; toggleRow(no); var tr = $('tr.r[data-no="' + no + '"]'); if (tr) tr.focus({ preventScroll: true }); return; }
      var tr2 = e.target.closest("tr.r");
      if (tr2) toggleRow(tr2.dataset.no);
    });
    root.addEventListener("keydown", function (e) {
      var tr = e.target.closest && e.target.closest("tr.r");
      if (!tr || e.target !== tr) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleRow(tr.dataset.no); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        var rows = $$("tr.r", $("#regBody")); var i = rows.indexOf(tr);
        var n = rows[i + (e.key === "ArrowDown" ? 1 : -1)]; if (n) n.focus();
      }
    });
  }

  function afterAssets() {
    if (!reg.autoOpened && !reg.q && !reg.dept && !reg.dc && !reg.flag) {
      reg.autoOpened = true;
      reg.open = FEATURED.no;
    }
    renderRegBody();
    if (reg.open) {
      var row = $('tr.r[data-no="' + reg.open + '"]');
      if (row) $("#regScroll").scrollTop = Math.max(0, row.offsetTop - 32 - 32);
    }
  }

  /* ================================================================== 04 SIM lifecycle workflow */
  var wf = null;
  function wfInit() {
    var removed = [];
    A.forEach(function (a) {
      a.history.forEach(function (h) {
        if (h.reason === "SIM converted to M2MLight") removed.push({ iccid: h.iccid, cat: "GPS", last: a.no, dept: a.dept, removedOn: h.to, state: "waiting" });
      });
    });
    removed.sort(function (x, y) { return x.removedOn < y.removedOn ? 1 : -1; });
    var sel = {};
    removed.forEach(function (r) { sel[r.iccid] = true; });
    wf = {
      tab: "over100",
      pub: A.filter(function (a) { return a._f.pub; }).map(function (a) {
        return { no: a.no, dept: a.dept, code: a.deptCode, iccid: a.gps.sim.iccid, pct: a.gps.sim.usagePct, since: a.gps.installedOn, tech: a.gps.technician };
      }).sort(function (x, y) { return y.pct - x.pct; }),
      removed: removed,
      sel: sel,
      batch: null,
      clock: 9 * 60 + 14,
      enter: null,
      prevStep: 0,
      fresh: null,
    };
  }
  var STEPS = [
    { k: "draft", t: "Draft" },
    { k: "exported", t: "Exported" },
    { k: "sent", t: "Sent to IOT" },
    { k: "confirmed", t: "Confirmed" },
  ];
  function stepIndex() { if (!wf.batch) return 0; return { draft: 1, exported: 2, sent: 3, confirmed: 4 }[wf.batch.status]; }
  function stamp() { wf.clock += 3 + (wf.clock % 4); return TODAY + " " + pad(Math.floor(wf.clock / 60)) + ":" + pad(wf.clock % 60); }
  var NEW_NO = "CB-2026-015";

  function viewWorkflow() {
    if (!wf) wfInit();
    return '<div class="view">' +
      docHead({
        no: "04.1–04.2", kicker: "SIM Management / SIM Consumption → Cancellation Batches", title: "SIM lifecycle — consumption to cancellation",
        lede: "From the week 1 consumption file to the cancellation of removed Public SIMs at IOT — every step recorded with user and date.",
        kv: [["Billing month", "28 Nov – 27 Dec 2026"], ["Allowance", "GPS 10 MB · Dashcam 10 GB"], ["Batch rule", "First export freezes the contents"]],
      }) +
      '<div id="wfProc"></div>' +
      '<div class="grid12 wf-row"><div class="wf-left"><section class="wf-a" id="wfA"></section><section class="wf-b" id="wfB"></section></div><section class="wf-c" id="wfC"></section></div></div>';
  }

  function renderProc() {
    var si = stepIndex();
    var waiting = wf.removed.filter(function (r) { return r.state === "waiting"; }).length;
    var steps = STEPS.map(function (s, i) {
      var cls = i < si ? "on" : i === si ? "cur" : "";
      return '<span class="' + cls + '"><i></i>' + s.t + "</span>" + (i < 3 ? '<span class="arr">→</span>' : "");
    }).join("");
    $("#wfProc").innerHTML = '<div class="proc" aria-label="Lifecycle">' +
      '<div class="proc__seg"><span class="proc__l">A</span><span class="proc__t">Consumption · week 1<small>' + (W.over100 + W.over80 + W.zeroInstalled) + " SIMs to look at</small></span><span class=\"proc__arrow\">" + ICON.arrow + "</span></div>" +
      '<div class="proc__seg"><span class="proc__l">B</span><span class="proc__t">Replace Public SIMs<small>' + wf.pub.length + " still installed</small></span><span class=\"proc__arrow\">" + ICON.arrow + "</span></div>" +
      '<div class="proc__seg"><span class="proc__l">C</span><span class="proc__t">Cancellation batch<small>' + waiting + " removed SIMs waiting · " + (wf.batch ? NEW_NO + " " + STEPS[si - 1].t : "no open batch") + '</small></span><span class="proc__steps">' + steps + "</span></div></div>";
  }

  function monthRuler() {
    var Wd = 548, x0 = 0, x1 = Wd - 2;
    var days = 30; // 28 Nov .. 27 Dec
    function x(i) { return x0 + i / (days - 1) * (x1 - x0); }
    var labels = { 0: "W1 · 28 Nov – 01 Dec", 9: "W2 · 07 Dec", 16: "W3 · 14 Dec", 23: "W4 · 21 Dec", 29: "27 Dec" };
    var cut = [3, 9, 16, 23, 29];
    var s = '<svg viewBox="0 0 ' + Wd + ' 40" role="img" aria-label="Billing month 28 November to 27 December; week 1 file covers 28 November to 1 December; today is 3 December">';
    s += '<rect x="' + x(0) + '" y="12" width="' + (x(3) - x(0)) + '" height="6" class="wk1"/>';
    s += '<rect x="' + x(3) + '" y="12" width="' + (x(29) - x(3)) + '" height="6" fill="#e7e7e3"/>';
    for (var i = 0; i < days; i++) {
      var isCut = cut.indexOf(i) >= 0;
      s += '<line class="tk' + (isCut ? " wk" : "") + '" x1="' + x(i) + '" x2="' + x(i) + '" y1="' + (isCut ? 8 : 20) + '" y2="24"/>';
      if (labels[i]) s += '<text x="' + x(i) + '" y="36" text-anchor="' + (i === 0 ? "start" : i === 29 ? "end" : "middle") + '"' + (i === 0 ? ' class="wk1" style="font-weight:500"' : "") + ">" + labels[i] + "</text>";
    }
    s += '<line class="today" x1="' + x(5) + '" x2="' + x(5) + '" y1="0" y2="24"/><text class="todayl" x="' + (x(5) + 5) + '" y="7">TODAY · 03 DEC</text>';
    return '<div class="month">' + s + "</svg></div>";
  }

  var TABS = {
    over100: { t: "≥ 100 %", text: "<b>At or above the monthly allowance</b> after only the first week. The SIM will be far over by the 27th — check the device on the asset (configuration, a stuck upload) before the week 2 file." },
    over80: { t: "80–99 %", text: "<b>Between 80 % and 100 %</b> of the allowance in week 1. Not over yet; these are listed first again if they cross 100 % in the week 2 file." },
    zero: { t: "0 % installed", text: "<b>Installed but no data used.</b> The device may be offline or the SIM inactive — compare with Offline GPS and the provider status before replacing anything." },
  };
  function renderA() {
    var list = WEEK1[wf.tab];
    var rows = list.map(function (s) {
      var cls = s.w1 >= 100 ? "is-bad" : s.w1 >= 80 ? "is-warn" : "";
      return '<tr><td class="mono">' + esc(s.iccid) + "</td><td>" + s.cat + '</td><td class="mono">' + esc(s.asset.no) + '</td><td><span class="code">' + esc(s.asset.deptCode) + '</span></td><td class="num"><div class="cellf" style="justify-content:flex-end"><span class="ubar"><i class="' + cls + '" style="width:' + (Math.min(s.w1, 130) / 130 * 100).toFixed(1) + '%"></i><b style="left:61.5%"></b><b style="left:76.9%"></b></span><span class="upct">' + s.w1 + '%</span></div></td><td class="num sub">' + s.pct + "%</td></tr>";
    }).join("");
    $("#wfA").innerHTML = sh("A", "Consumption · week 1 file", "SIMs to look at") + monthRuler() +
      '<div class="tabs" role="tablist" aria-label="Week 1 groups">' + ["over100", "over80", "zero"].map(function (k) {
        return '<button type="button" role="tab" id="tab-' + k + '" aria-controls="wfAList" aria-selected="' + (wf.tab === k) + '" data-tab="' + k + '">' +
          mk(k === "over100" ? "bad" : k === "over80" ? "warn" : "none", TABS[k].t) + TABS[k].t + '<span class="c">' + WEEK1[k].length + "</span></button>";
      }).join("") + "</div>" +
      '<p class="explain">' + TABS[wf.tab].text + "</p>" +
      '<div class="scroller" id="wfAList" role="tabpanel" aria-labelledby="tab-' + wf.tab + '"><table class="list"><colgroup><col style="width:158px"><col style="width:62px"><col style="width:86px"><col style="width:40px"><col><col style="width:56px"></colgroup>' +
      '<thead><tr><th>ICCID</th><th>SIM</th><th>Asset</th><th>Dept</th><th class="num">Week 1</th><th class="num">Last mo.</th></tr></thead><tbody>' + rows + "</tbody></table></div>";
  }

  function renderB(keepScroll) {
    var sc = $("#wfB .scroller"), top = sc ? sc.scrollTop : 0;
    var rows = wf.pub.map(function (p) {
      return '<tr data-pub="' + esc(p.iccid) + '"><td class="mono">' + esc(p.no) + '</td><td><span class="code" title="' + esc(p.dept) + '">' + esc(p.code) + '</span></td><td class="mono">' + esc(p.iccid) + '</td><td class="num">' + p.pct + '%</td><td class="mono sub">' + p.since + '</td><td class="num"><button type="button" class="btn btn--sm btn--ghost" data-replace="' + esc(p.iccid) + '" title="Sample only: as if a technician\'s SIM replacement was approved">Replace ' + ICON.arrow + "</button></td></tr>";
    }).join("");
    $("#wfB").innerHTML = sh("B", "Public SIMs still installed", rollHTML("wf-pub", wf.pub.length) + " assets · each must get an M2MLight SIM") +
      '<p class="explain" style="min-height:0">A technician submits a <b>SIM replacement</b> from the phone form; once it is approved in 02.1 Approvals the Public SIM is removed and waits in C for a cancellation batch.</p>' +
      '<div class="scroller"><table class="list"><colgroup><col style="width:82px"><col style="width:40px"><col style="width:150px"><col style="width:48px"><col style="width:80px"><col></colgroup>' +
      '<thead><tr><th>Asset</th><th>Dept</th><th>Public SIM · ICCID</th><th class="num">Usage</th><th>Installed</th><th class="num">Next · sample</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6" class="sub">No Public SIM is installed any more.</td></tr>') + "</tbody></table></div>";
    initRolls($("#wfB"));
    if (keepScroll) $("#wfB .scroller").scrollTop = top;
  }

  function renderC(keepScroll) {
    var sc = $("#wfC .scroller"), top = sc ? sc.scrollTop : 0;
    var b = wf.batch, si = stepIndex();
    var editable = !b || b.status === "draft";
    var inBatch = function (r) { return b && b.sims.indexOf(r.iccid) >= 0; };
    var waiting = wf.removed.filter(function (r) { return r.state === "waiting"; });
    var selCount = b ? b.sims.length : waiting.filter(function (r) { return wf.sel[r.iccid]; }).length;

    var simRows = wf.removed.map(function (r) {
      var checked = b ? inBatch(r) : !!wf.sel[r.iccid];
      var dis = !editable || r.state === "cancelled" || (b && b.status !== "draft");
      var st;
      if (r.state === "cancelled") st = mk("ok", "Cancelled") + "Cancelled · " + NEW_NO;
      else if (inBatch(r)) st = (b.status === "draft" ? mk("none", "In batch") + "In " + NEW_NO : mk("cobalt", "Frozen") + "Frozen in " + NEW_NO);
      else st = mk("warn", "Waiting") + (b && b.status !== "draft" ? "Waiting · next batch" : "Waiting");
      return '<tr data-sim="' + esc(r.iccid) + '"' + (wf.fresh === r.iccid ? ' class="tr-fresh"' : "") + '><td><input type="checkbox" class="chk" data-pick="' + esc(r.iccid) + '" aria-label="Include ' + esc(r.iccid) + '"' + (checked ? " checked" : "") + (dis ? " disabled" : "") + '></td><td class="mono">' + esc(r.iccid) + "</td><td>" + r.cat + '</td><td class="mono">' + esc(r.last) + '</td><td class="mono sub">' + r.removedOn + '</td><td><span class="state">' + st + "</span></td></tr>";
    }).join("");

    var gpsN = b ? b.sims.length : selCount;
    var head = '<div class="batch__head"><div><div class="micro" style="color:var(--inv-mute)">Cancellation batch</div><div class="batch__no' + (b ? "" : " is-ghost") + '">' + NEW_NO + "</div></div>" +
      '<span class="batch__st">' + (b ? mk(b.status === "confirmed" ? "ok" : b.status === "draft" ? "none" : "cobalt", STEPS[si - 1].t) + STEPS[si - 1].t : mk("none", "Not created") + "Not created yet") + "</span>" +
      (b && b.status !== "draft" ? '<span class="frozen">' + ICON.lock + "Contents frozen</span>" : "") +
      '<div class="batch__facts"><div><span class="micro">SIMs</span><span class="v">' + rollHTML("wf-bsims", gpsN) + '</span></div><div><span class="micro">GPS</span><span class="v">' + rollHTML("wf-bgps", gpsN) + '</span></div><div><span class="micro">Dashcam</span><span class="v">' + rollHTML("wf-bdc", 0) + "</span></div></div></div>";

    var cells = STEPS.map(function (s, i) {
      var state = i < si ? "is-done" : i === si ? "is-next" : "is-pending";
      var rec = "", act = "";
      var L = b && b.log[s.k];
      if (L) {
        if (s.k === "draft") rec = '<span class="mono">' + L.at + "</span><br>by <b>" + esc(L.by) + "</b><br>" + L.n + " SIMs selected";
        if (s.k === "exported") rec = '<span class="mono">' + L.at + "</span><br>by <b>" + esc(L.by) + '</b><br><span class="mono">' + NEW_NO + ".xlsx</span> · frozen";
        if (s.k === "sent") rec = "Sent on <span class=\"mono\">" + L.date + "</span><br>by <b>" + esc(L.by) + "</b><br>recorded " + L.at.slice(11);
        if (s.k === "confirmed") rec = "Confirmed <span class=\"mono\">" + L.date + "</span><br>by <b>" + esc(L.by) + "</b><br>" + (L.ref ? "IOT ref <span class=\"mono\">" + esc(L.ref) + "</span>" : "No IOT reference");
      } else if (state === "is-next") {
        if (s.k === "draft") act = '<span class="step__rec" style="margin:0">' + selCount + " removed SIM" + (selCount === 1 ? "" : "s") + ' selected</span><button type="button" class="btn btn--primary" data-act="create"' + (selCount ? "" : " disabled") + ">Create batch " + NEW_NO + "</button>";
        if (s.k === "exported") act = '<span class="step__rec" style="margin:0">The first export freezes the contents.</span><button type="button" class="btn btn--primary" data-act="export"' + (b.sims.length ? "" : " disabled") + ">Export for IOT</button>";
        if (s.k === "sent") act = '<label for="sentOn">Sent on</label><input id="sentOn" type="date" value="' + TODAY + '"><button type="button" class="btn btn--primary" data-act="sent">Mark sent to IOT</button>';
        if (s.k === "confirmed") act = '<label for="confOn">Confirmed on</label><input id="confOn" type="date" value="' + TODAY + '"><label for="iotRef">IOT reference (optional)</label><input id="iotRef" type="text" maxlength="80" placeholder="e.g. IOT-55102"><button type="button" class="btn btn--primary" data-act="confirm">Confirm cancellation</button>';
      } else {
        rec = "Pending · " + { draft: "records who created it", exported: "Excel file for IOT; the first export freezes the contents", sent: "records the date the file went to IOT", confirmed: "records the date and the IOT reference" }[s.k];
      }
      return '<div class="step ' + state + (wf.enter === i ? " is-enter" : "") + '"><div class="step__h"><span class="step__i">' + (i + 1) + '/4</span><span class="step__t">' + s.t + '</span><span class="step__mk" aria-hidden="true"></span></div>' +
        (rec ? '<div class="step__rec">' + rec + "</div>" : "") + (act ? '<div class="step__act">' + act + "</div>" : "") + "</div>";
    }).join("");
    var progFrom = (wf.prevStep / 4 * 100).toFixed(1), progTo = (si / 4 * 100).toFixed(1);

    var hist = (b ? [{ no: NEW_NO, status: STEPS[si - 1].t, sims: b.sims.length, created: TODAY, sent: b.log.sent && b.log.sent.date, confirmed: b.log.confirmed && b.log.confirmed.date, isNew: true }] : []).concat(S.batches);
    var pipN = { Draft: 1, Exported: 2, "Sent to IOT": 3, Confirmed: 4 };
    var histRows = hist.map(function (h) {
      var n = pipN[h.status];
      return "<tr" + (h.isNew ? ' class="is-new"' : "") + '><td class="mono">' + h.no + '</td><td><span class="pips" aria-hidden="true">' + [1, 2, 3, 4].map(function (k) { return '<i class="' + (k <= n ? "on" : "") + '"></i>'; }).join("") + "</span> " + h.status + '</td><td class="num">' + h.sims + '</td><td class="mono">' + h.created + '</td><td class="mono">' + (h.sent || "—") + '</td><td class="mono">' + (h.confirmed || "—") + "</td></tr>";
    }).join("");

    $("#wfC").innerHTML = sh("C", "Cancellation batch", rollHTML("wf-wait", waiting.length) + " removed Public SIMs waiting · Draft → Exported → Sent to IOT → Confirmed") +
      '<div class="wf-c__sims">' +
      '<div class="selbar"><span>' + (b && b.status !== "draft" ? "<b>" + b.sims.length + "</b> in " + NEW_NO + " · <b>" + waiting.length + "</b> waiting for the next batch" : "<b>" + selCount + "</b> of " + (b ? b.sims.length + waiting.length : waiting.length) + " selected") + "</span>" +
      (editable ? '<button type="button" class="linkbtn" data-act="all">Select all waiting</button><button type="button" class="linkbtn" data-act="none">None</button>' : '<span class="frozen" style="color:var(--ink)">' + ICON.lock + "Batch contents frozen</span>") +
      '<button type="button" class="linkbtn" data-act="reset" style="margin-left:auto">Reset sample</button></div>' +
      '<div class="scroller"><table class="list"><colgroup><col style="width:26px"><col style="width:160px"><col style="width:46px"><col style="width:86px"><col style="width:84px"><col></colgroup>' +
      "<thead><tr><th></th><th>ICCID</th><th>SIM</th><th>Last asset</th><th>Removed</th><th>State</th></tr></thead><tbody>" + simRows + "</tbody></table></div></div>" +
      '<div class="batch inv">' + head +
      '<div class="ledger-h" role="list" aria-label="Step ledger"><div class="ledger-h__prog" aria-hidden="true"><i style="width:' + progFrom + '%"></i></div>' + cells + "</div></div>" +
      '<div class="batches">' + '<table><thead><tr><th>Batch</th><th>Status</th><th class="num">SIMs</th><th>Created</th><th>Sent to IOT</th><th>Confirmed</th></tr></thead><tbody>' + histRows + "</tbody></table></div>";
    initRolls($("#wfC"));
    var prog = $("#wfC .ledger-h__prog i");
    if (progFrom !== progTo) requestAnimationFrame(function () { requestAnimationFrame(function () { prog.style.width = progTo + "%"; }); });
    else prog.style.width = progTo + "%";
    wf.prevStep = si; wf.enter = null; wf.fresh = null;
    if (keepScroll) $("#wfC .scroller").scrollTop = top;
  }

  function toast(msg) {
    var el = $("#toast");
    el.innerHTML = ICON.check + esc(msg);
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }

  function bindWorkflow(root) {
    root.addEventListener("click", function (e) {
      var tab = e.target.closest("[data-tab]");
      if (tab) { wf.tab = tab.dataset.tab; renderA(); $("#tab-" + wf.tab).focus(); return; }
      var rep = e.target.closest("[data-replace]");
      if (rep) {
        var iccid = rep.dataset.replace;
        var p = wf.pub.filter(function (x) { return x.iccid === iccid; })[0];
        var tr = rep.closest("tr");
        var done = function () {
          wf.pub = wf.pub.filter(function (x) { return x.iccid !== iccid; });
          wf.removed.unshift({ iccid: p.iccid, cat: "GPS", last: p.no, dept: p.dept, removedOn: TODAY, state: "waiting" });
          if (!wf.batch) wf.sel[p.iccid] = true;
          wf.fresh = p.iccid;
          renderProc(); renderB(true); renderC(true);
          toast(p.no + ": SIM replacement approved (sample) — Public SIM now waits for a batch");
        };
        if (reduced()) done(); else { tr.classList.add("tr-leave"); setTimeout(done, 260); }
        return;
      }
      var pick = e.target.closest("[data-pick]");
      if (pick) {
        var id = pick.dataset.pick;
        if (wf.batch && wf.batch.status === "draft") {
          var i = wf.batch.sims.indexOf(id);
          if (pick.checked && i < 0) { wf.batch.sims.push(id); wf.removed.forEach(function (r) { if (r.iccid === id) r.state = "batch"; }); }
          if (!pick.checked && i >= 0) { wf.batch.sims.splice(i, 1); wf.removed.forEach(function (r) { if (r.iccid === id) r.state = "waiting"; }); }
        } else { wf.sel[id] = pick.checked; }
        renderProc(); renderC(true);
        return;
      }
      var act = e.target.closest("[data-act]");
      if (!act) return;
      var a = act.dataset.act, b = wf.batch;
      if (a === "all" || a === "none") {
        wf.removed.forEach(function (r) {
          if (r.state === "cancelled" || (b && b.status !== "draft")) return;
          if (b) {
            var j = b.sims.indexOf(r.iccid);
            if (a === "all" && j < 0) { b.sims.push(r.iccid); r.state = "batch"; }
            if (a === "none" && j >= 0) { b.sims.splice(j, 1); r.state = "waiting"; }
          } else if (r.state === "waiting") wf.sel[r.iccid] = a === "all";
        });
        renderProc(); renderC(true); return;
      }
      if (a === "reset") { wfInit(); rollPrev["wf-pub"] = null; renderProc(); renderA(); renderB(); renderC(); toast("Sample state reset"); return; }
      if (a === "create") {
        var sims = wf.removed.filter(function (r) { return r.state === "waiting" && wf.sel[r.iccid]; }).map(function (r) { return r.iccid; });
        if (!sims.length) return;
        wf.batch = { status: "draft", sims: sims, log: { draft: { at: stamp(), by: USER, n: sims.length } } };
        wf.removed.forEach(function (r) { if (sims.indexOf(r.iccid) >= 0) r.state = "batch"; });
        wf.enter = 0; toast(NEW_NO + " created — Draft, " + sims.length + " SIMs");
      } else if (a === "export") {
        b.status = "exported"; b.log.exported = { at: stamp(), by: USER };
        wf.enter = 1; toast(NEW_NO + " exported — its contents are now frozen");
      } else if (a === "sent") {
        var d = ($("#sentOn") || {}).value || TODAY;
        b.status = "sent"; b.log.sent = { at: stamp(), by: USER, date: d };
        wf.enter = 2; toast(NEW_NO + " sent to IOT on " + longDate(d));
      } else if (a === "confirm") {
        var d2 = ($("#confOn") || {}).value || TODAY, ref = (($("#iotRef") || {}).value || "").trim();
        b.status = "confirmed"; b.log.confirmed = { at: stamp(), by: USER, date: d2, ref: ref };
        wf.removed.forEach(function (r) { if (b.sims.indexOf(r.iccid) >= 0) r.state = "cancelled"; });
        wf.enter = 3; toast(NEW_NO + " — cancellation confirmed");
      }
      renderProc(); renderC(true);
      var next = $("#wfC .step.is-next .btn--primary, #wfC .step.is-next input");
      if (next) next.focus({ preventScroll: true });
    });
  }

  /* ================================================================== router */
  var VIEWS = {
    dashboard: { html: viewDashboard, bind: bindDashboard },
    assets: { html: viewAssets, bind: bindAssets, after: afterAssets },
    workflow: { html: viewWorkflow, bind: bindWorkflow, after: function () { renderProc(); renderA(); renderB(); renderC(); } },
  };
  var current = null;
  function render() {
    var route = (location.hash || "").replace(/^#\/?/, "").split(/[?/]/)[0];
    if (!VIEWS[route]) route = "dashboard";
    var meta = ROUTES[route];
    closeMega();
    $$(".index__btn").forEach(function (b) { b.setAttribute("aria-current", String(+b.dataset.sec === meta.sec)); });
    $("#pathTrail").innerHTML = '<span>4S-OMS</span><span class="path__sep">/</span><span>' + esc(meta.trail[0]) + '</span><span class="path__sep">/</span><b>' + esc(meta.trail[1]) + "</b>";
    $("#pathDoc").textContent = meta.doc + " · Rev. " + TODAY;
    document.title = meta.trail[1] + " · 4S-OMS · Concept C";
    var main = $("#main");
    var fresh = main.cloneNode(false); // drop old listeners
    main.parentNode.replaceChild(fresh, main);
    fresh.innerHTML = VIEWS[route].html();
    VIEWS[route].bind(fresh);
    if (VIEWS[route].after) VIEWS[route].after();
    initRolls(fresh);
    if (current !== route) window.scrollTo(0, 0);
    current = route;
  }

  renderChrome();
  bindChrome();
  window.addEventListener("hashchange", render);
  if (mq && mq.addEventListener) mq.addEventListener("change", render);
  render();
})();
