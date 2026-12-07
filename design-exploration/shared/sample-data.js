/* 4S-OMS design exploration — SAMPLE DATA ONLY.
   Every number, IMEI, ICCID, name and asset number below is generated (fictional). It mirrors the
   SHAPE of the real system (modules, rules, statuses) so the concepts can be judged on real
   workflows, but nothing here comes from the live database. Deterministic: the same data on every
   load, so the four concepts show the same fleet.
   Usage: <script src="../shared/sample-data.js"></script>  ->  window.BQ_SAMPLE */
(function (g) {
  "use strict";

  // --- seeded random (mulberry32) so all four concepts see the same fleet
  var seed = 20261203;
  function rnd() {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function pick(a) { return a[Math.floor(rnd() * a.length)]; }
  function digits(n) { var s = ""; for (var i = 0; i < n; i++) s += Math.floor(rnd() * 10); return s; }
  function pad(n, w) { return String(n).padStart(w, "0"); }
  function day(offsetDays) {
    var d = new Date(Date.UTC(2026, 11, 3) - offsetDays * 86400000);
    return d.toISOString().slice(0, 10);
  }

  // --- departments / projects (the real system's department list is managed by the admin; these are sample names)
  var DEPARTMENTS = [
    { id: "d1", name: "Logistics", code: "LG" },
    { id: "d2", name: "Facility", code: "FC" },
    { id: "d3", name: "4S", code: "4S" },
    { id: "d4", name: "MGS Project", code: "MG" },
    { id: "d5", name: "Jafurah Project", code: "JF" },
    { id: "d6", name: "Ras Tanura Project", code: "RT" },
    { id: "d7", name: "Yanbu Project", code: "YB" },
  ];

  var TYPES = [
    { prefix: "007", maker: "VOLVO", model: "TRACTOR HEAD FH440", kind: "truck", weight: 26 },
    { prefix: "007", maker: "MERCEDES", model: "ACTROS 3344 TRACTOR", kind: "truck", weight: 18 },
    { prefix: "006", maker: "TOYOTA", model: "HILUX PICKUP D/C", kind: "pickup", weight: 22 },
    { prefix: "006", maker: "NISSAN", model: "PATROL", kind: "suv", weight: 8 },
    { prefix: "004", maker: "HYUNDAI", model: "COUNTY BUS 30-SEAT", kind: "bus", weight: 7 },
    { prefix: "005", maker: "ISUZU", model: "WATER TANKER 18M3", kind: "tanker", weight: 7 },
    { prefix: "002", maker: "CAT", model: "SIDEBOOM PL61", kind: "heavy", weight: 6 },
    { prefix: "003", maker: "TADANO", model: "MOBILE CRANE 50T", kind: "crane", weight: 4 },
    { prefix: "008", maker: "FRUEHAUF", model: "LOW BED TRAILER", kind: "trailer", weight: 2 },
  ];
  var FIRST = ["Faisal", "Joseph", "Imran", "Waleed", "Sameer", "Anil", "Rashid", "Bilal", "Tariq", "Nasser", "Hamza", "Omar", "Yousef", "Khalid", "Majid", "Saeed", "Ravi", "Arjun", "Ali", "Hassan"];
  var LAST = ["M.", "D.", "R.", "H.", "A.", "P.", "K.", "S.", "T.", "N."];
  var TECHNICIANS = ["Faisal M.", "Joseph D.", "Imran R.", "Waleed H.", "Sameer A.", "Anil P."];
  var OPERATORS = ["Sara M.", "Omar K.", "Hassan T."];

  function weightedType() {
    var total = TYPES.reduce(function (s, t) { return s + t.weight; }, 0);
    var r = rnd() * total;
    for (var i = 0; i < TYPES.length; i++) { r -= TYPES[i].weight; if (r <= 0) return TYPES[i]; }
    return TYPES[0];
  }
  function imei() { return "35" + digits(13); }
  function iccid() { return "89966" + digits(14); }
  function msisdn() { return "9668" + digits(11); }

  var ASSETS = [];
  var used = {};
  for (var i = 0; i < 240; i++) {
    var t = weightedType();
    var no;
    do { no = t.prefix + "-" + pad(1 + Math.floor(rnd() * 9), 2) + "-" + pad(Math.floor(rnd() * 900) + 100, 3); } while (used[no]);
    used[no] = true;
    var dept = DEPARTMENTS[Math.floor(Math.pow(rnd(), 1.4) * DEPARTMENTS.length)];
    var installedDays = 20 + Math.floor(rnd() * 640);
    var hasGps = rnd() < 0.94;
    var publicSim = hasGps && rnd() < 0.11;
    var gps = hasGps ? {
      imei: imei(),
      configured: rnd() > 0.16,
      installedOn: day(installedDays),
      technician: pick(TECHNICIANS),
      tx: "TX-2026-" + pad(Math.floor(rnd() * 900) + 100, 6),
      sim: { iccid: iccid(), msisdn: msisdn(), profile: publicSim ? "Public" : "M2MLight", providerStatus: rnd() > 0.05 ? "Active" : "Inactive", usagePct: Math.round(Math.pow(rnd(), 1.6) * 130) },
    } : null;
    var hasDc = hasGps && (t.kind === "truck" || t.kind === "bus" || t.kind === "tanker" ? rnd() < 0.62 : rnd() < 0.18);
    var dc = hasDc ? {
      imei: imei(), serial: "DC" + digits(8), ai: rnd() < 0.7 ? "AI" + digits(7) : null,
      configured: rnd() > 0.1, installedOn: day(Math.max(5, installedDays - Math.floor(rnd() * 40))), technician: pick(TECHNICIANS),
      sim: { iccid: iccid(), msisdn: msisdn(), profile: "M2MLight", providerStatus: "Active", usagePct: Math.round(Math.pow(rnd(), 1.3) * 115) },
    } : null;
    var history = [];
    if (hasGps && rnd() < 0.22) {
      var from = installedDays + 120 + Math.floor(rnd() * 300);
      history.push({ type: "GPS", imei: imei(), iccid: iccid(), from: day(from), to: day(installedDays + 1), reason: pick(["Device faulty", "Replaced after accident", "Upgrade to 4G unit", "SIM converted to M2MLight"]) });
    }
    var driver = rnd() < 0.86 ? { badge: String(10000 + Math.floor(rnd() * 79999)), name: pick(FIRST) + " " + pick(LAST), position: pick(["Heavy Driver", "Light Driver", "Operator", "Bus Driver"]) } : null;
    var expiryDays = Math.floor(rnd() * 420) - 60;
    ASSETS.push({
      no: no, maker: t.maker, model: t.model, kind: t.kind, year: 2012 + Math.floor(rnd() * 14),
      plate: pad(1000 + Math.floor(rnd() * 8999), 4) + " " + pick(["ABD", "BDR", "JRS", "KHT", "NRA", "RSD", "TXA"]),
      dept: dept.name, deptCode: dept.code,
      gps: gps, dashcam: dc, weightSensor: hasGps && (t.kind === "truck" || t.kind === "tanker") && rnd() < 0.35, pwas: t.kind === "heavy" || t.kind === "crane" ? rnd() < 0.6 : false,
      driver: driver,
      offlineDays: hasGps && rnd() < 0.08 ? 1 + Math.floor(Math.pow(rnd(), 2) * 30) : 0,
      registrationExpiry: day(-expiryDays),
      operationCardExpiry: t.prefix === "007" ? day(-(Math.floor(rnd() * 200) - 30)) : null,
      history: history,
    });
  }

  // Duplicate drivers: a few badges on two assets (a real CR-11 situation, sample values).
  for (var k = 0; k < 6; k++) {
    var a = ASSETS[10 + k * 17], b = ASSETS[11 + k * 19];
    if (a.driver && b) b.driver = { badge: a.driver.badge, name: a.driver.name, position: a.driver.position };
  }

  var CAT = { gps: "GPS", dashcam: "Dashcam", weight_sensor: "Weight sensor", pwas: "PWAS" };
  var OPS = ["New installation", "SIM replacement", "Device replacement", "Removal", "Configuration", "Maintenance"];

  // Waiting for approval (Approvals queue), including a GPS + Dashcam submitted together.
  var APPROVALS = [];
  for (var p = 0; p < 9; p++) {
    var asset = ASSETS[3 + p * 23];
    var cat = p === 1 ? "dashcam" : p === 4 ? "weight_sensor" : p === 6 ? "pwas" : "gps";
    var op = cat === "pwas" ? "Install" : cat === "weight_sensor" ? "Installation" : pick(OPS);
    if (p === 0) op = "New installation";
    if (p === 1) { asset = APPROVALS[0].asset; op = "New installation"; }
    APPROVALS.push({
      ref: "TX-2026-" + pad(1180 + p, 6), asset: asset, assetNo: asset.no, category: CAT[cat], operation: op,
      technician: pick(TECHNICIANS), performedAt: day(Math.floor(p / 3)) + "T0" + (7 + p % 3) + ":" + pad(10 + p * 5, 2),
      submittedMinutesAgo: 12 + p * 37, photos: 1 + (p % 4), offline: p === 2 || p === 5,
      followsGps: p === 1 ? "TX-2026-001180" : null,
      newDevice: cat === "gps" || cat === "dashcam" ? { imei: imei(), iccid: iccid() } : null,
    });
  }

  var FMS = [
    { ref: "FMS-0231", type: "GPS new installation", assetNo: ASSETS[12].no, ageDays: 1 },
    { ref: "FMS-0229", type: "Department change", assetNo: ASSETS[40].no, ageDays: 2, what: "Facility → Logistics" },
    { ref: "FMS-0226", type: "Driver change", assetNo: ASSETS[51].no, ageDays: 4 },
    { ref: "FMS-0224", type: "Dashcam replacement", assetNo: ASSETS[77].no, ageDays: 6 },
    { ref: "FMS-0219", type: "GPS removal", assetNo: ASSETS[90].no, ageDays: 9 },
    { ref: "FMS-0213", type: "Department change", assetNo: ASSETS[133].no, ageDays: 12, what: "4S → MGS Project" },
    { ref: "FMS-0207", type: "GPS device replacement", assetNo: ASSETS[150].no, ageDays: 15 },
  ];

  // Recent operations (activity feed / timelines), newest first.
  var FEED = [];
  for (var f = 0; f < 18; f++) {
    var fa = ASSETS[f * 13 % ASSETS.length];
    FEED.push({
      at: day(Math.floor(f / 4)) + "T" + pad(15 - (f % 8), 2) + ":" + pad((f * 7) % 60, 2),
      assetNo: fa.no, category: pick(["GPS", "GPS", "Dashcam", "Weight sensor"]), operation: pick(OPS),
      technician: pick(TECHNICIANS), status: f < 3 ? "waiting" : f % 7 === 0 ? "rejected" : "approved", by: pick(OPERATORS),
    });
  }

  // SIM consumption: billing month 28 Nov – 27 Dec (week 1 of the month is shown).
  var SIM_WEEKS = [
    { label: "Week 1 (28 Nov – 1 Dec)", over100: 3, over80: 11, zeroInstalled: 6 },
    { label: "Week 2 (28 Nov – 7 Dec)", over100: 0, over80: 0, zeroInstalled: 0, future: true },
  ];

  // Cancellation batches (Public SIMs removed from vehicles).
  var BATCHES = [
    { no: "CB-2026-014", status: "Draft", sims: 9, created: day(1) },
    { no: "CB-2026-013", status: "Sent to IOT", sims: 22, created: day(9), sent: day(7) },
    { no: "CB-2026-012", status: "Confirmed", sims: 31, created: day(25), sent: day(22), confirmed: day(14) },
  ];

  // Inventory counts (sample, consistent with the fleet above).
  var gpsInstalled = ASSETS.filter(function (x) { return x.gps; }).length;
  var dcInstalled = ASSETS.filter(function (x) { return x.dashcam; }).length;
  var INVENTORY = {
    gps: { installed: gpsInstalled, available: 34, reserved: 4, maintenance: 7, defective: 11 },
    dashcam: { installed: dcInstalled, available: 12, reserved: 1, maintenance: 3, defective: 4 },
    aiCamera: { installed: ASSETS.filter(function (x) { return x.dashcam && x.dashcam.ai; }).length, available: 9 },
    sims: { m2mlightAvailable: 61, public: ASSETS.filter(function (x) { return x.gps && x.gps.sim.profile === "Public"; }).length + 9, defective: 6, privateIndividual: 3 },
    locations: [
      { name: "Dammam warehouse", devices: 29 }, { name: "Yanbu Project store", devices: 9 }, { name: "MGS Project store", devices: 6 }, { name: "Workshop (maintenance)", devices: 10 },
    ],
  };

  function count(fn) { return ASSETS.filter(fn).length; }
  var SUMMARY = {
    assets: ASSETS.length,
    installedGps: gpsInstalled,
    installedDashcam: dcInstalled,
    installedAiCamera: INVENTORY.aiCamera.installed,
    installedWeightSensor: count(function (x) { return x.weightSensor; }),
    installedPwas: count(function (x) { return x.pwas; }),
    requiresConfiguration: count(function (x) { return x.gps && !x.gps.configured; }) + count(function (x) { return x.dashcam && !x.dashcam.configured; }),
    publicSimsInstalled: count(function (x) { return x.gps && x.gps.sim.profile === "Public"; }),
    offlineGps: count(function (x) { return x.offlineDays > 0; }),
    offlineOver14: count(function (x) { return x.offlineDays > 14; }),
    noDriver: count(function (x) { return x.gps && !x.driver; }),
    duplicateDrivers: 6,
    waitingApproval: APPROVALS.length,
    fmsOpen: FMS.length,
    simOver100: SIM_WEEKS[0].over100,
    simOver80: SIM_WEEKS[0].over80,
  };
  var BY_DEPT = DEPARTMENTS.map(function (d) {
    var list = ASSETS.filter(function (x) { return x.dept === d.name; });
    return {
      name: d.name, code: d.code, assets: list.length,
      gps: list.filter(function (x) { return x.gps; }).length,
      dashcam: list.filter(function (x) { return x.dashcam; }).length,
      offline: list.filter(function (x) { return x.offlineDays > 0; }).length,
      publicSim: list.filter(function (x) { return x.gps && x.gps.sim.profile === "Public"; }).length,
      noDriver: list.filter(function (x) { return x.gps && !x.driver; }).length,
    };
  });

  g.BQ_SAMPLE = {
    note: "Sample data — generated for the design exploration, not from the live system.",
    today: "2026-12-03",
    departments: DEPARTMENTS, assets: ASSETS, approvals: APPROVALS, fms: FMS, feed: FEED,
    simWeeks: SIM_WEEKS, batches: BATCHES, inventory: INVENTORY, summary: SUMMARY, byDept: BY_DEPT,
    technicians: TECHNICIANS, operators: OPERATORS,
    user: { name: "Lujain (sample)", role: "System Administrator" },
  };
})(typeof window !== "undefined" ? window : globalThis);
