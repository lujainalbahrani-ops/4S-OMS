"use strict";

/**
 * Fictional demo dataset for the 4S-OMS user manuals (screenshots).
 *
 *   node user-manual/tools/manual-env/seed.js
 *
 * - Only the disposable *_test database (NODE_ENV=test), only schema its_manual
 *   (dropped and re-created on every run, so the script is idempotent).
 * - Everything is driven through the app's own HTTP APIs (supertest agents, the
 *   technician API with the shared link key), as the integration tests do. Direct SQL
 *   is used only for the user accounts, for reading ids, and for back-dating.
 * - Back-dating: every step runs in time order at a target time in the last ~10 weeks;
 *   right after it, every timestamp the step wrote (between its start and end) is shifted
 *   back to the target time, in every table (the audit log's append-only trigger is
 *   switched off for that one UPDATE and on again in the same transaction).
 * - Passwords and the technician link key are written to the scratch accounts file only,
 *   never printed.
 * All people, numbers and records are invented.
 */

const ENV = require("./env");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");

const INTEGRATION_KEY = crypto.randomBytes(32).toString("hex");
ENV.applyFakeGoogleEnv(INTEGRATION_KEY);
const config = ENV.safeConfig();

const P = (...p) => require(path.join(ENV.PROJECT_ROOT, ...p));
const logger = P("src", "utils", "logger");
logger.setLevel("silent");
const db = P("src", "config", "db");
const migrator = P("src", "db", "migrator");
const { hashPassword } = P("src", "auth", "password");
const { createApp } = P("src", "app");
const { createSessionMiddleware } = P("src", "config", "session");
const googleAuth = P("src", "services", "googleAuth.service");
const { imeiCheckOk } = P("src", "services", "deviceImport.service");
const { buildXlsx, buildXlsxSheets } = P("test", "helpers", "xlsx");
const { buildWaslTemplate } = P("test", "helpers", "waslTemplate");
const request = require("supertest");

// ------------------------------------------------------------------ basics
let rngState = 20261206;
function rnd() {
  rngState = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (a) => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + rnd() * (b - a);
const int = (a, b) => Math.floor(between(a, b + 1));
const pad = (n, w) => String(n).padStart(w, "0");
const hashNum = (s) => parseInt(crypto.createHash("sha1").update(String(s)).digest("hex").slice(0, 8), 16) / 0xffffffff;

const NOW = Date.now();
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date(NOW));
const [TY, TM, TD] = TODAY.split("-").map(Number);
/** ms timestamp of "daysAgo" days before today, at hh:mm Riyadh time (UTC+3). */
const T = (daysAgo, hhmm = "09:00") => {
  const [h, m] = hhmm.split(":").map(Number);
  return Date.UTC(TY, TM - 1, TD - daysAgo, h - 3, m);
};
const dayStr = (daysAgo) => new Date(Date.UTC(TY, TM - 1, TD - daysAgo)).toISOString().slice(0, 10);
const ddmmyyyy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// ------------------------------------------------------------------ fictional numbers (test formats)
const imei = (prefix, n) => {
  const b = prefix + pad(n, 6);
  for (let d = 0; d <= 9; d++) if (imeiCheckOk(b + d)) return b + d;
  throw new Error("no IMEI check digit");
};
const gpsImei = (n) => imei("35000000", n);
const dcImei = (n) => imei("35000010", n);
const dcSerial = (n) => `DCK24A${pad(n, 4)}`;
const aiSerial = (n) => `AIC24B${pad(n, 4)}`;
const iccid = (n) => "899660110000" + pad(n, 6);
const msisdn = (n) => "96680000" + pad(n, 7);
const imsi = (n) => "00101" + pad(n, 10);

// ------------------------------------------------------------------ pictures (generated PNGs + the app's own depot photo)
function makePng(w, h, paint) {
  const row = w * 3 + 1;
  const raw = Buffer.alloc(row * h);
  const px = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    raw[y * row] = 0;
    for (let x = 0; x < w; x++) {
      paint(x, y, px);
      const o = y * row + 1 + x * 3;
      raw[o] = Math.max(0, Math.min(255, px[0] | 0));
      raw[o + 1] = Math.max(0, Math.min(255, px[1] | 0));
      raw[o + 2] = Math.max(0, Math.min(255, px[2] | 0));
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}
const noise = (x, y, k = 10) => ((Math.imul(x * 374761393 + y * 668265263, 1274126177) >>> 24) / 255 - 0.5) * k;
const inRect = (x, y, x0, y0, x1, y1) => x >= x0 && x < x1 && y >= y0 && y < y1;
const inCircle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const W = 640;
const H = 480;
function truckPic(body) {
  return makePng(W, H, (x, y, p) => {
    const n = noise(x, y);
    if (y < H * 0.62) { const k = y / (H * 0.62); p[0] = 110 + 90 * k + n; p[1] = 160 + 60 * k + n; p[2] = 215 + 25 * k + n; } else { p[0] = 196 + n * 2; p[1] = 172 + n * 2; p[2] = 132 + n * 2; }
    if (inRect(x, y, 70, 300, 520, 318) && y > 300) { p[0] *= 0.7; p[1] *= 0.7; p[2] *= 0.7; }
    if (inRect(x, y, 70, 170, 400, 300)) { p[0] = body[0] + n; p[1] = body[1] + n; p[2] = body[2] + n; }
    if (inRect(x, y, 400, 140, 530, 300)) { p[0] = body[0] * 0.85 + n; p[1] = body[1] * 0.85 + n; p[2] = body[2] * 0.85 + n; }
    if (inRect(x, y, 430, 160, 515, 215)) { p[0] = 150 + n; p[1] = 195 + n; p[2] = 225 + n; }
    if (inRect(x, y, 520, 265, 535, 295)) { p[0] = 240; p[1] = 210; p[2] = 90; }
    for (const cx of [140, 290, 470]) {
      if (inCircle(x, y, cx, 305, 36)) { p[0] = 35 + n; p[1] = 35 + n; p[2] = 38 + n; }
      if (inCircle(x, y, cx, 305, 13)) { p[0] = 160; p[1] = 160; p[2] = 165; }
    }
  });
}
function devicePic(led) {
  return makePng(W, H, (x, y, p) => {
    const n = noise(x, y, 8);
    const g = 38 + (y / H) * 22;
    p[0] = g + n; p[1] = g + 2 + n; p[2] = g + 8 + n;
    if (inRect(x, y, 190, 150, 450, 330)) { p[0] = 22 + n / 2; p[1] = 22 + n / 2; p[2] = 25 + n / 2; }
    if (inRect(x, y, 215, 175, 425, 235)) { p[0] = 236; p[1] = 236; p[2] = 230; if (inRect(x, y, 230, 195, 410, 225) && (x * 7) % 11 < 5) { p[0] = 20; p[1] = 20; p[2] = 20; } }
    if (inCircle(x, y, 240, 290, 9)) { p[0] = led[0]; p[1] = led[1]; p[2] = led[2]; }
    if (inCircle(x, y, 275, 290, 9)) { p[0] = 230; p[1] = 150; p[2] = 30; }
    if (inRect(x, y, 450, 230, 640, 242)) { p[0] = 200; p[1] = 40; p[2] = 40; }
    if (inRect(x, y, 450, 255, 640, 265)) { p[0] = 30; p[1] = 30; p[2] = 30; }
  });
}
function simPic() {
  return makePng(W, H, (x, y, p) => {
    const n = noise(x, y, 6);
    p[0] = 70 + n; p[1] = 90 + n; p[2] = 120 + n;
    if (inRect(x, y, 170, 110, 470, 370) && !(x > 430 && y < 150 && x - 430 > y - 110)) { p[0] = 245 + n / 3; p[1] = 245 + n / 3; p[2] = 242 + n / 3; }
    if (inRect(x, y, 210, 180, 300, 260)) { p[0] = 212; p[1] = 175; p[2] = 70; if ((x - 210) % 30 < 2 || (y - 180) % 27 < 2) { p[0] = 150; p[1] = 120; p[2] = 40; } }
    if (inRect(x, y, 320, 300, 450, 340) && (x * 5) % 9 < 4) { p[0] = 30; p[1] = 30; p[2] = 30; }
  });
}
function screenPic() {
  return makePng(W, H, (x, y, p) => {
    p[0] = 244; p[1] = 246; p[2] = 249;
    if (y < 48) { p[0] = 28; p[1] = 58; p[2] = 108; }
    if (inRect(x, y, 16, 64, 380, 464)) { p[0] = 222 + noise(x, y, 4); p[1] = 232; p[2] = 214; if ((x + 2 * y) % 97 < 3 || (3 * x - y) % 131 < 3) { p[0] = 250; p[1] = 250; p[2] = 250; } }
    if (inCircle(x, y, 210, 250, 10)) { p[0] = 30; p[1] = 160; p[2] = 70; }
    if (inRect(x, y, 396, 64, 624, 464) && (y - 64) % 40 < 1) { p[0] = 210; p[1] = 214; p[2] = 220; }
    if (inRect(x, y, 410, 78, 560, 90) || inRect(x, y, 410, 118, 520, 130) || inRect(x, y, 410, 158, 580, 170)) { p[0] = 120; p[1] = 128; p[2] = 140; }
    if (inCircle(x, y, 600, 84, 6)) { p[0] = 30; p[1] = 160; p[2] = 70; }
  });
}
function sensorPic() {
  return makePng(W, H, (x, y, p) => {
    const n = noise(x, y, 10);
    p[0] = 92 + n; p[1] = 95 + n; p[2] = 100 + n;
    if (inRect(x, y, 0, 300, 640, 360)) { p[0] = 45 + n; p[1] = 45 + n; p[2] = 48 + n; }
    if (inRect(x, y, 230, 200, 410, 300)) { p[0] = 235 + n / 2; p[1] = 190 + n / 2; p[2] = 40; }
    if (inRect(x, y, 300, 120, 312, 200)) { p[0] = 25; p[1] = 25; p[2] = 25; }
  });
}
const PICS = {};
function pics() {
  if (PICS.ready) return PICS;
  PICS.truckWhite = truckPic([236, 236, 232]);
  PICS.truckYellow = truckPic([230, 190, 45]);
  PICS.truckBlue = truckPic([60, 100, 160]);
  PICS.deviceGreen = devicePic([40, 220, 90]);
  PICS.deviceBlue = devicePic([60, 140, 240]);
  PICS.sim = simPic();
  PICS.screen = screenPic();
  PICS.sensor = sensorPic();
  PICS.depot = fs.readFileSync(path.join(ENV.PROJECT_ROOT, "src", "public", "shared", "img", "login", "depot-technician.jpg"));
  PICS.ready = true;
  return PICS;
}
const png = (buf, name) => ({ buf, name, type: "image/png" });
const jpg = (buf, name) => ({ buf, name, type: "image/jpeg" });

// ------------------------------------------------------------------ fictional master data
const DEPTS_NEW = ["Transportation", "Rig Move", "Workshop Administration"];
const COLORS = ["White", "White", "White", "Yellow", "Silver", "Blue"];
const LOCATIONS = ["Dammam Main Store", "Jubail Workshop", "Jafurah Site Store", "Ras Tanura Site Store"];
const VIN = {
  "MERCEDES-BENZ": "WDB9341611L", VOLVO: "YV2RT40A0KA", MAN: "WMA13XZZ5JM", ISUZU: "JALFVZ34SJ7", TOYOTA: "MR0HA3CD2M0", NISSAN: "JN1TESY61Z0",
  "ASHOK LEYLAND": "MB1PBEFC2JE", TADANO: "TAD5GR500EX", LIEBHERR: "LTM1090W4K0", CATERPILLAR: "CAT0950GCH5", JCB: "JCB3CX4TP2J", HINO: "JHDFS8JT7GX",
};
// asset no | maker | description | use | M.Year | department | equipment at the start (gps, gpspub, gpscfg, dc, dcpub, dccfg, ai, ws, pwas:MODEL, nodriver)
const FLEET_TEXT = `
007-04-101|MERCEDES-BENZ|ACTROS 3344 TRACTOR HEAD|Heavy Transport|2019|Logistics|gps dc ai ws pwas:HQ-YX924
007-04-117|VOLVO|FH 440 TRACTOR HEAD|Heavy Transport|2020|Logistics|gps gpspub dc ai
007-05-122|MAN|TGS 40.440 TRACTOR HEAD|Heavy Transport|2018|Rig Move|gps dc dccfg
007-05-139|MERCEDES-BENZ|ACTROS 2644 TRACTOR HEAD|Heavy Transport|2018|Rig Move|gps gpscfg
007-06-145|VOLVO|FH 460 TRACTOR HEAD|Heavy Transport|2021|Jafurah Project|gps gpspub dc dcpub ai
007-06-158|ISUZU|GIGA CYZ TRACTOR HEAD|Heavy Transport|2017|Jafurah Project|gps ws
007-08-163|MAN|TGS 33.400 LOWBED TRACTOR|Heavy Transport|2016|Rig Move|gps gpspub
007-08-171|MERCEDES-BENZ|ACTROS 3341 TRACTOR HEAD|Heavy Transport|2019|Logistics|gps dc
007-09-140|VOLVO|FMX 460 TRACTOR HEAD|Heavy Transport|2022|Ras Tanura Project|gps dc
007-09-152|MAN|TGS 41.440 TRACTOR HEAD|Heavy Transport|2015|Ras Tanura Project|gps gpspub
007-10-205|MERCEDES-BENZ|AROCS 4145 TRACTOR HEAD|Heavy Transport|2023|MGS Project|gps dc ai
007-10-219|VOLVO|FH 500 TRACTOR HEAD|Heavy Transport|2014|MGS Project|gps gpscfg
007-11-226|ISUZU|GIGA EXZ TRACTOR HEAD|Heavy Transport|2024||
007-11-233|MAN|TGS 40.480 TRACTOR HEAD|Heavy Transport|2024||
007-11-240|MERCEDES-BENZ|ACTROS 2645 TRACTOR HEAD|Heavy Transport|2025||
007-02-087|MERCEDES-BENZ|ACTROS 2640 TRACTOR HEAD|Heavy Transport|2005|Logistics|gps nodriver
007-02-094|VOLVO|FH12 420 TRACTOR HEAD|Heavy Transport|2008|Logistics|gps gpspub
007-03-099|MAN|TGA 33.480 TRACTOR HEAD|Heavy Transport|2010|Workshop Administration|gps dc
007-12-345|MERCEDES-BENZ|ACTROS 3351 TRACTOR HEAD|Heavy Transport|2021|Yanbu Project|gps dc ai ws
007-12-352|VOLVO|FH 460 TRACTOR HEAD|Heavy Transport|2021|Yanbu Project|gps
007-07-180|ISUZU|GIGA CYH TRACTOR HEAD|Heavy Transport|2017|Transportation|gps pwas:HQ-YX924
007-07-188|MAN|TGS 26.440 TRACTOR HEAD|Heavy Transport|2018||
002-05-192|TOYOTA|HILUX D/C 4X4 PICKUP|Service|2021|Facility|gps
002-05-198|TOYOTA|HILUX D/C 4X4 PICKUP|Service|2021|Facility|gps gpspub
002-06-204|ISUZU|D-MAX D/C PICKUP|Service|2022|Logistics|gps
002-06-211|NISSAN|PATROL Y61 PICKUP|Service|2020|4S|gps dc
002-07-118|TOYOTA|HILUX S/C PICKUP|Service|2019|Jafurah Project|gps
002-07-125|TOYOTA|HILUX S/C PICKUP|Service|2019|Jafurah Project|gps gpscfg
002-08-131|ISUZU|D-MAX S/C PICKUP|Service|2023|Ras Tanura Project|gps gpspub
002-08-137|ISUZU|D-MAX S/C PICKUP|Service|2023|Ras Tanura Project|gps
002-09-142|TOYOTA|HILUX D/C 4X4 PICKUP|Service|2022|MGS Project|gps gpspub
002-09-149|NISSAN|PATROL Y62 STATION WAGON|Service|2022|MGS Project|gps dc
002-10-156|TOYOTA|HILUX D/C 4X4 PICKUP|Service|2024||
002-10-163|TOYOTA|HILUX D/C 4X4 PICKUP|Service|2024||
002-03-071|TOYOTA|HILUX S/C PICKUP|Service|2012|Facility|gps gpspub nodriver
002-03-078|TOYOTA|HILUX S/C PICKUP|Service|2012||
004-02-031|TOYOTA|COASTER 30 SEATER BUS|Passenger Transport|2016|Transportation|gps dc dcpub ai
004-02-038|TOYOTA|COASTER 30 SEATER BUS|Passenger Transport|2016|Transportation|gps dc dccfg
004-03-044|ASHOK LEYLAND|FALCON 66 SEATER BUS|Passenger Transport|2018|Transportation|gps dc dcpub ai
004-03-051|ASHOK LEYLAND|FALCON 66 SEATER BUS|Passenger Transport|2018|Yanbu Project|gps
004-04-057|TOYOTA|COASTER 26 SEATER BUS|Passenger Transport|2020|Jafurah Project|gps gpspub dc
004-04-063|TOYOTA|COASTER 26 SEATER BUS|Passenger Transport|2020||
005-03-112|TADANO|GR-500EX ROUGH TERRAIN CRANE|Lifting|2015|Rig Move|gps ws
005-03-118|LIEBHERR|LTM 1090 MOBILE CRANE|Lifting|2016|Rig Move|gps gpspub nodriver
005-04-121|CATERPILLAR|950GC WHEEL LOADER|Earthmoving|2017|Workshop Administration|gps ws pwas:ENSCO681
005-04-127|JCB|3CX BACKHOE LOADER|Earthmoving|2017|Facility|gps gpspub
005-05-133|TADANO|GR-300EX ROUGH TERRAIN CRANE|Lifting|2019|MGS Project|gps gpscfg nodriver
005-05-139|LIEBHERR|LTM 1060 MOBILE CRANE|Lifting|2019||
006-08-201|MERCEDES-BENZ|AXOR WATER TANKER 20000L|Water Supply|2014|Facility|gps ws pwas:HQ-YX924
006-08-208|MAN|TGS DUMP TRUCK 6X4|Earthmoving|2015|Rig Move|gps ws
006-09-215|HINO|700 DUMP TRUCK|Earthmoving|2016|Ras Tanura Project|gps dc
006-09-222|MERCEDES-BENZ|ACTROS FUEL TANKER|Fuel Supply|2016|Logistics|gps gpspub
006-10-230|MAN|TGS WATER TANKER 32000L|Water Supply|2018|Jafurah Project|gps gpspub ws pwas:ENSCO681
006-10-237|HINO|500 DUMP TRUCK|Earthmoving|2018|MGS Project|gps dc dcpub ai
006-11-244|MERCEDES-BENZ|AROCS DUMP TRUCK|Earthmoving|2020|Yanbu Project|gps gpspub
006-11-251|MAN|TGS SEWAGE TANKER|Water Supply|2020||
`;
// BQ FLEET records with nothing installed: the records new assets added by technicians match by chassis.
const CANDIDATES_TEXT = `
007-31-251|MERCEDES-BENZ|ACTROS 3344 TRACTOR HEAD|Heavy Transport|2025||B5251
005-09-041|TADANO|GR-600EX ROUGH TERRAIN CRANE|Lifting|2025||C9044
005-09-047|TADANO|GR-600EX ROUGH TERRAIN CRANE|Lifting|2025||C9044
006-14-301|MAN|TGS 41.400 DUMP TRUCK|Earthmoving|2025||D4310
006-14-311|MAN|TGS 41.400 DUMP TRUCK|Earthmoving|2025||D4310
`;
const LATE_RECORD = "007-31-208|MERCEDES-BENZ|ACTROS 3344 TRACTOR HEAD|Heavy Transport|2025||A1208"; // added to BQ FLEET before the 2nd sync
const DROPPED = "002-07-118"; // no longer in BQ FLEET at the 2nd sync
const AR_LETTERS = ["أ", "ب", "ح", "د", "ر", "س", "ص", "ط", "ع", "ق", "ك", "ل", "م", "ن", "ه", "و", "ى"];
const OC_OVERRIDE = { "007-05-139": "2026-11-20", "007-03-099": "2026-11-30", "007-08-171": "2026-12-20", "007-09-140": "2026-12-28", "007-12-352": "2027-01-02", "007-10-219": "" };
const REG_OVERRIDE = { "002-03-078": "2026-10-15", "004-02-038": "2026-12-01" };
const MVPI_OVERRIDE = { "006-08-201": "2026-11-05", "002-07-118": "2026-12-18" };

function parseAssets(text, candidate = false) {
  return text.trim().split("\n").map((line) => {
    const [no, maker, desc, use, year, dept, flags] = line.split("|");
    const f = new Set((flags || "").split(/\s+/).filter(Boolean));
    const pw = [...f].find((x) => x.startsWith("pwas:"));
    const last5 = candidate ? flags : String(int(10000, 99999));
    const vin = (VIN[maker] + "ABCDEFGHJKLMNPRSTUVWXYZ"[int(0, 22)]).slice(0, 12) + last5;
    const plateAr = `${pick(AR_LETTERS)} ${pick(AR_LETTERS)} ${pick(AR_LETTERS)} ${int(1000, 9899)}`;
    const d = (a, b) => dayStr(-int(a, b));
    const isTruck = no.startsWith("007-");
    return {
      no, maker, desc, use, year: Number(year), dept: candidate ? "" : dept, chassis: vin, plateAr, color: pick(COLORS), serialReg: String(int(700000000, 799999999)),
      gps: f.has("gps"), gpspub: f.has("gpspub"), gpscfg: f.has("gpscfg"), dc: f.has("dc"), dcpub: f.has("dcpub"), dccfg: f.has("dccfg"), ai: f.has("ai"), ws: f.has("ws"),
      pwas: pw ? pw.slice(5) : null, nodriver: f.has("nodriver"),
      reg: no in REG_OVERRIDE ? REG_OVERRIDE[no] : d(30, 420),
      mvpi: no in MVPI_OVERRIDE ? MVPI_OVERRIDE[no] : d(20, 330),
      oc: no in OC_OVERRIDE ? OC_OVERRIDE[no] : d(isTruck ? 60 : 40, 400),
    };
  });
}
const FLEET = parseAssets(FLEET_TEXT);
const CANDIDATES = parseAssets(CANDIDATES_TEXT, true);
const LATE = parseAssets(LATE_RECORD, true)[0];
const RENTALS = [
  { no: "RENT 5523", maker: "TOYOTA", desc: "HIACE VAN", dept: "Logistics", gps: true, nodriver: true },
  { no: "RENT 5530", maker: "MITSUBISHI", desc: "CANTER 4.2T", dept: "Workshop Administration", gps: true, nodriver: true },
];
const BASE_GPS = [...FLEET.filter((a) => a.gps), ...RENTALS];

const FLEET_HEADER = ["SN", "Asset No.", "Maker", "Description", "Use", "Chassis (Full)", "M.Year", "Plate No.", "Color", "Registration", "Serial Reg. No.",
  "M", "Y", "Registration Exp. Date", "M", "Y", "MVPI EXP. Date", "M", "Y", "Operation Card EXP. Date"];
function fleetSheet({ late = false, dropped = false } = {}) {
  const ex = (iso) => (iso ? [String(+iso.slice(5, 7)), iso.slice(0, 4), ddmmyyyy(iso)] : ["", "", ""]);
  const list = [...FLEET, ...CANDIDATES, ...(late ? [LATE] : [])].filter((a) => !(dropped && a.no === DROPPED));
  const rows = list.map((a, i) => [String(i + 1), a.no, a.maker, a.desc, a.use, a.chassis, String(a.year), a.plateAr, a.color, "Private Transport", a.serialReg,
    ...ex(a.reg), ...ex(a.mvpi), ...ex(a.oc)]);
  return [["BQ FLEET — FLEET REGISTER (fictional demo data)"], FLEET_HEADER, ...rows];
}

// People (invented names; IDs 10000xxxxx, mobiles 0500000xxx)
// Invented names, built within one naming tradition each (common first names, common family names).
const NAME_GROUPS = [
  { w: 0.4, first: ["Abdullah", "Faisal", "Yousef", "Hamad", "Saeed", "Nasser", "Omar", "Ibrahim", "Ali", "Hassan", "Waleed", "Sultan", "Mansour", "Badr", "Turki", "Fahad", "Ziyad", "Majid", "Adel", "Hisham"],
    last: ["Al-Mutairi", "Al-Shammari", "Al-Anazi", "Al-Zahrani", "Al-Malki", "Al-Subaie", "Al-Rashidi", "Al-Juhani", "Al-Yami", "Al-Balawi"], middle: true },
  { w: 0.25, first: ["Shahid", "Arif", "Naveed", "Zubair", "Tahir", "Bashir", "Kamal", "Imtiaz", "Asif", "Sajid"], last: ["Khan", "Iqbal", "Akhtar", "Qasim", "Farooq", "Hussain", "Mehmood", "Butt"] },
  { w: 0.2, first: ["Suresh", "Manoj", "Prakash", "Ramesh", "Vinod", "Anil", "Biju", "Sanjay", "Deepak", "Rajeev"], last: ["Pillai", "Nair", "Reddy", "Varghese", "Menon", "Thomas", "Kurian", "Das"] },
  { w: 0.15, first: ["Jomar", "Rodel", "Arnel", "Jerome", "Marlon", "Ronaldo", "Edwin"], last: ["Santos", "Reyes", "Mendoza", "Dela Cruz", "Bautista", "Garcia", "Villanueva"] },
];
function inventName() {
  let r = rnd();
  const g = NAME_GROUPS.find((x) => (r -= x.w) < 0) || NAME_GROUPS[0];
  const first = pick(g.first);
  if (!g.middle) return `${first} ${pick(g.last)}`;
  let father = pick(g.first);
  while (father === first) father = pick(g.first);
  return `${first} ${father} ${pick(g.last)}`;
}
const EMPLOYEES = [];
{
  const used = new Set();
  while (EMPLOYEES.length < 79) {
    const name = inventName();
    if (used.has(name)) continue;
    used.add(name);
    const n = EMPLOYEES.length + 1;
    EMPLOYEES.push({ n, badge: String(41000 + n), id: "10000" + pad(n * 7 + 103, 5), name, mobile: "0500000" + pad(n, 3) });
  }
}
// Drivers at the start: GPS assets in sheet order (except the ones marked nodriver).
const DRIVER_OF = {};
{
  let e = 0;
  for (const a of BASE_GPS) if (!a.nodriver) DRIVER_OF[a.no] = ++e;
}
const SPARE = (k) => 42 + k; // employees 43.. are not drivers at the start
for (const e of EMPLOYEES) {
  const asset = Object.keys(DRIVER_OF).find((k) => DRIVER_OF[k] === e.n) || "";
  e.position = asset.startsWith("004-") ? "Bus Driver" : asset.startsWith("005-") ? "Crane Operator" : asset.startsWith("002-") ? "Light Vehicle Driver"
    : asset.startsWith("006-") ? pick(["Heavy Duty Driver", "Water Tanker Driver", "Equipment Operator"]) : asset ? "Heavy Duty Driver" : pick(["Heavy Duty Driver", "Light Vehicle Driver", "Equipment Operator", "Bus Driver"]);
}
const DROPPED_EMPLOYEES = new Set([DRIVER_OF["004-02-038"], 70, 71]);

const USERS = [
  { key: "sys", email: "preview-sysadmin@test.local", name: "Rakan Al-Dosari", role: "system_administrator", note: "setup only" },
  { key: "admin", email: "preview-admin@test.local", name: "Noura Al-Harbi", role: "admin" },
  { key: "approver", email: "preview-approver@test.local", name: "Majed Al-Qahtani", role: "approver" },
  { key: "operator", email: "preview-operator@test.local", name: "Huda Al-Shehri", role: "operator" },
  { key: "viewer", email: "preview-viewer@test.local", name: "Salem Al-Ghamdi", role: "viewer" },
  { key: "tga", email: "preview-tga@test.local", name: "Latifa Al-Otaibi", role: "tga_agent" },
];
const TECHS = { AR: "Ahmed Rafiq", BS: "Bilal Siddiqui", IQ: "Imran Qureshi", JM: "Joseph Mathew", KN: "Khalid Nasser", RK: "Rajesh Kumar", TM: "Tariq Mahmood", SH: "Sameer Hassan" };
const WASL_DRIVERS = [
  // added with the Iqama picture (TGA), imported from Excel (no picture), added later
  { emp: DRIVER_OF["007-04-117"], dob: "1984-03-12", how: "add", d: 66 },
  { emp: DRIVER_OF["007-09-152"], dob: "1979-11-02", how: "add", d: 66 },
  { emp: DRIVER_OF["007-02-094"], dob: "1988-06-21", how: "add", d: 66 },
  { emp: DRIVER_OF["007-12-345"], dob: "1990-01-30", how: "add", d: 66 },
  { emp: DRIVER_OF["007-10-219"], dob: "1982-09-14", how: "import", d: 60 },
  { emp: DRIVER_OF["007-06-145"], dob: "1986-04-08", how: "import", d: 60 },
  { emp: SPARE(4), dob: "1993-12-19", how: "import", d: 60 },
  { emp: SPARE(1), dob: "1987-07-25", how: "add", d: 40 },
];

// ------------------------------------------------------------------ app, agents, HTTP helper
let app;
let TECH_KEY = null;
const AG = {};
const TECH_ID = {};
const OPS = {};
const STATE = {};
const failures = [];

async function call(agent, method, url, opts = {}) {
  let r = agent[method](url);
  for (const [k, v] of Object.entries(opts.headers || {})) r = r.set(k, v);
  if (opts.raw) {
    r = r.set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent(opts.name || "file.xlsx")).send(opts.raw);
  } else if (opts.fields || opts.files) {
    for (const [k, v] of Object.entries(opts.fields || {})) if (v !== undefined && v !== null) r = r.field(k, String(v));
    for (const f of opts.files || []) r = r.attach(f.field, f.buf, { filename: f.name, contentType: f.type });
  } else if (method !== "get" && method !== "delete") {
    r = r.send(opts.json || {});
  }
  const res = await r;
  if (res.status >= 400 && !(opts.allow || []).includes(res.status)) {
    const b = res.body || {};
    const detail = b.errors ? b.errors.map((e) => `${e.field || ""}: ${e.message}`).join("; ") : "";
    const err = new Error(`${method.toUpperCase()} ${url.split("?")[0]} -> ${res.status} ${b.message || b.code || ""} ${detail}`.trim());
    err.status = res.status;
    err.body = b;
    throw err;
  }
  return res;
}
const data = async (...a) => (await call(...a)).body.data;
/** Administrator first; System Administrator when the action is System-Administrator-only. */
async function adm(method, url, opts) {
  try {
    return await data(AG.admin, method, url, opts);
  } catch (e) {
    if (e.status === 403) return data(AG.sys, method, url, opts);
    throw e;
  }
}
const TECHA = {
  get: (u) => request(app).get(u).set("X-Technician-Key", TECH_KEY),
  post: (u) => request(app).post(u).set("X-Technician-Key", TECH_KEY),
};
async function signIn(u) {
  const agent = request.agent(app);
  await call(agent, "post", "/api/auth/login", { json: { email: u.email, password: u.password } });
  return agent;
}
const q = async (sql, p) => (await db.query(sql, p)).rows;
const one = async (sql, p) => (await q(sql, p))[0];
const assetId = async (no) => {
  const r = await one("SELECT id FROM assets WHERE asset_no = $1", [no]);
  if (!r) throw new Error(`asset ${no} not found`);
  return r.id;
};
const empId = async (n) => (await one("SELECT id FROM employees WHERE badge = $1", [String(41000 + n)])).id;
const deptId = async (name) => (await one("SELECT id FROM departments WHERE name = $1", [name])).id;
const xlsx = (rows, sheet) => buildXlsx(rows, sheet);

// ------------------------------------------------------------------ back-dating
let WARP = null;
async function loadWarpColumns() {
  const rows = await q(
    `SELECT c.table_name, c.column_name FROM information_schema.columns c
       JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
      WHERE c.table_schema = $1 AND c.data_type IN ('timestamp with time zone', 'timestamp without time zone')
        AND c.table_name NOT IN ('sessions', 'schema_migrations')
      ORDER BY c.table_name, c.ordinal_position`,
    [ENV.SCHEMA]
  );
  WARP = new Map();
  for (const r of rows) {
    if (!WARP.has(r.table_name)) WARP.set(r.table_name, []);
    WARP.get(r.table_name).push(r.column_name);
  }
}
const clock = async () => (await one("SELECT (clock_timestamp() - interval '1 second')::text AS a, clock_timestamp()::text AS b")).a;
async function warp(t0, target) {
  const t1 = (await one("SELECT (clock_timestamp() + interval '1 second')::text AS t")).t;
  const lo = `'${t0}'::timestamptz`;
  const hi = `'${t1}'::timestamptz`;
  const shift = `(${lo} - '${new Date(target).toISOString()}'::timestamptz)`;
  const stmts = ["BEGIN", "ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_update_delete"];
  for (const [table, cols] of WARP) {
    const sets = cols.map((c) => `"${c}" = CASE WHEN "${c}" BETWEEN ${lo} AND ${hi} THEN "${c}" - ${shift} ELSE "${c}" END`).join(", ");
    const where = cols.map((c) => `"${c}" BETWEEN ${lo} AND ${hi}`).join(" OR ");
    stmts.push(`UPDATE "${table}" SET ${sets} WHERE ${where}`);
  }
  stmts.push("ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_no_update_delete", "COMMIT");
  const c = await db.getPool().connect();
  try {
    await c.query(stmts.join(";\n"));
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

const EVENTS = [];
let SEQ = 0;
const on = (t, label, fn) => EVENTS.push({ t, label, fn, seq: SEQ++ });

async function runEvents() {
  // Today's steps are squeezed before the real "now" if the script runs early in the day.
  const todayStart = T(0, "00:00");
  const limit = Date.now() - 10 * 60 * 1000;
  const latest = Math.max(...EVENTS.map((e) => e.t));
  if (latest > limit && limit > todayStart) {
    const ratio = (limit - todayStart) / (latest - todayStart);
    for (const e of EVENTS) if (e.t > todayStart) e.t = todayStart + (e.t - todayStart) * ratio;
  }
  EVENTS.sort((a, b) => a.t - b.t || a.seq - b.seq);
  let done = 0;
  for (const [idx, e] of EVENTS.entries()) {
    if (idx && idx % 50 === 0) console.log(`  ... ${idx}/${EVENTS.length} steps`);
    const t0 = await clock();
    try {
      await e.fn(e.t);
      done += 1;
    } catch (err) {
      failures.push(`${new Date(e.t).toISOString().slice(0, 16)} ${e.label}: ${err.message}`);
      console.log(`  ! ${e.label}: ${err.message}`);
    } finally {
      await warp(t0, e.t);
    }
  }
  return done;
}

// ------------------------------------------------------------------ technician operations
const DEFAULT_NOTES = {
  gps: { new: ["New GPS unit fitted behind the dashboard; antenna on the cab roof.", "GPS installed and tested; position visible in FMS.", ""], sim: ["SIM had no data connection; replaced.", "Old SIM damaged; new SIM fitted and tested.", ""],
    dev: ["Unit not powering on; replaced with a stock unit.", "Device replaced after water ingress.", ""], rem: ["GPS removed and returned to store."], cfg: ["Server and APN configured; reporting every 60 s.", ""],
    mnt: ["Loose power connector re-crimped.", "Antenna cable replaced.", "Fuse replaced; unit reporting again."] },
  dashcam: { new: ["Dashcam fitted on the windscreen; driver-facing camera aligned.", ""], sim: ["Dashcam SIM replaced; live view OK.", ""], dev: ["Dashcam not recording; replaced.", ""],
    rem: ["Dashcam removed at the workshop."], cfg: ["Video server configured; live view OK.", ""], mnt: ["Camera re-aimed and SD card replaced.", "Power cable re-routed."], ai: ["AI camera replaced; calibration done.", ""] },
  weight_sensor: { new: ["Weight sensor installed and calibrated.", ""], rem: ["Weight sensor removed (damaged)."], mnt: ["Load cell recalibrated.", "Sensor cable re-routed."] },
  pwas: { new: ["PWAS installed; alarm tested with the driver.", ""], rem: ["PWAS removed."], mnt: ["PWAS sensor cleaned; alarm tested OK."] },
};
function photosFor(s) {
  const p = pics();
  const truck = pick([p.truckWhite, p.truckYellow, p.truckBlue]);
  const list = [];
  if (s.cat === "gps" || s.cat === "dashcam") list.push(png(pick([p.deviceGreen, p.deviceBlue]), "device.png"));
  else list.push(png(p.sensor, "sensor.png"));
  if (s.op === "sim") list.push(png(p.sim, "sim-label.png"));
  if (s.op === "cfg" || s.screen) list.push(png(p.screen, "fms-screen.png"));
  if (rnd() < 0.7) list.push(png(truck, "vehicle.png"));
  if (rnd() < 0.25) list.push(jpg(p.depot, "IMG_2041.jpg"));
  return list.map((f) => ({ ...f, field: "photos" }));
}
async function stock(category, kind, preferConfigured) {
  const res = await call(TECHA, "get", `/api/technician/stock?category=${category}&kind=${kind}`);
  const items = res.body.data;
  if (!items.length) throw new Error(`no free ${category} ${kind} in stock`);
  let list = items;
  if (preferConfigured) {
    const c = items.filter((i) => /^Configured/.test(i.detail || ""));
    if (c.length) list = c;
  }
  return pick(list.slice(0, 12)).id;
}
async function submitOp(s, t) {
  const cat = s.cat;
  const op = s.op;
  const performed = s.performed ? T(...s.performed) : t - Math.round(between(20, 140)) * 60000;
  const notes = s.notes !== undefined ? s.notes : pick(DEFAULT_NOTES[cat][op] || [""]);
  const f = {
    technicianId: TECH_ID[s.tech], ownership: s.ownership || "company", category: cat, operation: op,
    performedAt: new Date(performed).toISOString(), notes: notes || undefined,
  };
  if (s.newAsset) {
    Object.assign(f, { newAssetNo: s.newAsset.no, newAssetReason: s.newAsset.reason || "new_asset", newAssetType: s.newAsset.type, newAssetChassis5: s.newAsset.chassis5, newAssetPlate: s.newAsset.plate || undefined });
  } else {
    f.assetId = await assetId(s.asset);
  }
  if (cat === "gps" || cat === "dashcam") {
    if (op === "new" || op === "dev") f.newDeviceId = await stock(cat, "device", cat === "gps" && rnd() < 0.75);
    if (op === "new" || op === "dev" || op === "sim") f.newSimId = await stock(cat, "sim");
    if ((op === "new" && s.ai) || op === "ai") f.newAiId = await stock("dashcam", "ai");
    if (op === "dev" || op === "rem") f.oldDeviceGoesTo = s.old || "available";
    if (op === "dev" || op === "rem" || op === "sim") f.oldSimBecomes = s.oldSim || "available";
    if (op === "ai" || (op === "rem" && cat === "dashcam")) f.oldAiGoesTo = s.oldAi || "available";
  }
  if (cat === "pwas" && op === "new") f.pwasModel = s.pwas;
  if (s.offline) Object.assign(f, { clientId: crypto.randomUUID(), capturedOffline: "true" });
  const res = await call(TECHA, "post", "/api/technician/operations", { fields: f, files: photosFor(s) });
  const ref = res.body.data.reference;
  const tx = await one("SELECT id FROM transactions WHERE reference = $1", [ref]);
  OPS[s.key] = { id: tx.id, reference: ref, spec: s };
}
/**
 * One technician operation: submitted at day d / time, then approved or rejected
 * (dec = hours after submission, or [day, "hh:mm"]), or left pending.
 * Maintenance is recorded at once (no approval).
 */
function op(key, d, time, tech, asset, cat, operation, x = {}) {
  const s = { key, tech, asset, cat, op: operation, ...x };
  const t = T(d, time);
  on(t, `${key} ${TECHS[tech]} ${asset || x.newAsset.no} ${cat}/${operation}`, (tt) => submitOp(s, tt));
  if (operation === "mnt" || x.dec === undefined) return;
  const dt = Array.isArray(x.dec) ? T(...x.dec) : t + x.dec * 3600000 + int(0, 50) * 60000;
  on(dt, `${key} decision`, async () => {
    const o = OPS[key];
    if (!o) throw new Error("not submitted");
    const agent = AG[x.by || "admin"];
    if (x.rej) await data(agent, "post", `/api/admin/transactions/${o.id}/reject`, { json: { reason: x.rej } });
    else await data(agent, "post", `/api/admin/transactions/${o.id}/approve`, { json: {} });
  });
}

// ------------------------------------------------------------------ the story
function defineStory() {
  // ---- setup (system administrator / administrator)
  on(T(72, "08:00"), "departments", async () => {
    for (const name of DEPTS_NEW) await data(AG.sys, "post", "/api/admin/departments", { json: { name } });
  });
  on(T(72, "08:20"), "technicians", async () => {
    for (const name of Object.values(TECHS)) await data(AG.sys, "post", "/api/admin/technicians", { json: { displayName: name } });
    for (const [k, name] of Object.entries(TECHS)) TECH_ID[k] = (await one("SELECT id FROM technicians WHERE display_name = $1", [name])).id;
  });
  on(T(72, "08:40"), "technician link", async () => {
    TECH_KEY = (await data(AG.sys, "post", "/api/admin/technician-link", { json: {} })).key;
  });
  on(T(72, "10:00"), "BQ EMP import", async () => {
    const rows = [["BQ-Badge", "ID", "HR_CANDIDATE_FULL_NAME", "PHONE NUMBER", "POSITION"], ...EMPLOYEES.filter((e) => e.n <= 75).map((e) => [Number(e.badge), Number(e.id), e.name, e.mobile, e.position])];
    await adm("post", "/api/admin/employees/import", { raw: xlsx(rows), name: "BQ EMP - October 2026.xlsx" });
  });
  on(T(71, "08:00"), "Google connect", async () => {
    const start = await adm("post", "/api/admin/integrations/google/connect", { json: {} });
    const state = new URL(start.url).searchParams.get("state");
    let agent = AG.admin;
    try {
      await call(AG.admin, "get", `/api/admin/integrations/google/callback?code=good-code&state=${encodeURIComponent(state)}`, { allow: [303] });
    } catch (e) {
      agent = AG.sys;
      if (e.status !== 403) throw e;
    }
    if (agent === AG.sys) {
      const s2 = await data(AG.sys, "post", "/api/admin/integrations/google/connect", { json: {} });
      await call(AG.sys, "get", `/api/admin/integrations/google/callback?code=good-code&state=${encodeURIComponent(new URL(s2.url).searchParams.get("state"))}`, { allow: [303] });
    }
  });
  on(T(71, "08:15"), "BQ FLEET sync 1", async () => {
    STATE.sheet = fleetSheet();
    await adm("post", "/api/admin/integrations/bq-fleet/sync", { json: {} });
  });
  on(T(71, "09:30"), "GPS device import 1", async () => {
    const rows = [["IMEI", "Reconfiguration Status"]];
    BASE_GPS.forEach((a, i) => rows.push([gpsImei(i + 1), a.gpscfg ? "Pending" : "Done"]));
    for (let n = BASE_GPS.length + 1; n <= 85; n++) rows.push([gpsImei(n), n % 3 === 0 ? "Pending" : "Done"]);
    await adm("post", "/api/admin/devices/import/gps", { raw: xlsx(rows), name: "GPS devices - delivery 1.xlsx" });
  });
  on(T(71, "09:45"), "Dashcam import", async () => {
    const rows = [["D_IMEI", "D_Serial", "Configuration Status"]];
    const dcs = FLEET.filter((a) => a.dc);
    for (let n = 1; n <= 48; n++) rows.push([dcImei(n), n >= 47 ? "" : dcSerial(n), (dcs[n - 1] && dcs[n - 1].dccfg) || (n > dcs.length && n % 4 === 0) ? "Pending" : "Done"]);
    await adm("post", "/api/admin/devices/import/dashcam", { raw: xlsx(rows), name: "Dashcams - delivery 1.xlsx" });
  });
  on(T(71, "09:55"), "AI camera import", async () => {
    const rows = [["A.I Camera No."]];
    for (let n = 1; n <= 24; n++) rows.push([aiSerial(n)]);
    await adm("post", "/api/admin/devices/import/ai_camera", { raw: xlsx(rows), name: "AI cameras - delivery 1.xlsx" });
  });
  const simRow = (n, type, pkg, active, date) => [imsi(n), msisdn(n), iccid(n), type, pkg, active ? "ACTIVE" : "INACTIVE", date];
  const GPSP = "10 MB - GPS";
  const DCP = "10 GB - Dashcam";
  const simType = (n) => (n <= 15 || (n >= 501 && n <= 504) ? "Public" : n >= 121 && n <= 126 ? "Private individual" : "M2MLight");
  on(T(71, "10:30"), "SIM import 1", async () => {
    const rows = [["IMSI", "MSISDN", "ICCID", "SIM TYPE", "Package", "SIM Status", "Activation Date"]];
    for (const n of [...Array(100).keys()].map((i) => i + 1).concat([121, 122, 123, 124, 125, 126])) {
      rows.push(simRow(n, simType(n), GPSP, !(n >= 96 && n <= 100), dayStr(int(120, 900))));
    }
    for (let n = 501; n <= 550; n++) rows.push(simRow(n, simType(n), DCP, n !== 549, dayStr(int(120, 700))));
    await adm("post", "/api/admin/sims/import", { raw: xlsx(rows, "ALL SIMS"), name: "ALL SIMs - October 2026.xlsx" });
  });
  on(T(70, "09:00"), "installation sheet", async () => {
    const HEAD = ["SN", "Asset No.", "Brand", "Model", "Location/Dept", "Badge No", "Iqama", "Emp Name", "Mobile No", "Technician Name",
      "GPS Device", "GPS Installation Date", "GPS IMEI No", "GPS SIM Serial", "GPS SIM No", "GPS SIM Type", "Weight Sensor",
      "Dashcam", "Dashcam Installation Date", "Dashcam_IMEI No", "Dashcam_Serial", "A.I Camera No.", "D_Sim ICCID", "D_Sim MSISDN", "D_SIM Type", "Sim Status"];
    const GROUP = ["fleet Details", null, null, null, null, null, null, null, null, null, null, "DRIVER DETAILS"];
    const rows = [GROUP, HEAD];
    let pub = 0;
    let m2m = 15;
    let dc = 0;
    let dpub = 500;
    let dm2m = 504;
    let ai = 0;
    BASE_GPS.forEach((a, i) => {
      const g = a.gpspub ? ++pub : ++m2m;
      const gDate = dayStr(int(90, 1100));
      const r = [i + 1, a.no, a.maker, a.desc, a.dept, a.nodriver ? "" : EMPLOYEES[DRIVER_OF[a.no] - 1].badge, "", "", "", pick(Object.values(TECHS)),
        "Yes", ddmmyyyy(gDate), gpsImei(i + 1), iccid(g), msisdn(g), a.gpspub ? "Public" : "M2MLight", a.ws ? "Yes" : "No"];
      if (a.dc) {
        const dn = ++dc;
        const s = a.dcpub ? ++dpub : ++dm2m;
        const dDate = gDate > dayStr(100) ? gDate : dayStr(int(80, 400));
        r.push("Yes", ddmmyyyy(dDate), dcImei(dn), dcSerial(dn), a.ai ? aiSerial(++ai) : "", iccid(s), msisdn(s), a.dcpub ? "Public" : "M2MLight", "Active");
      } else {
        r.push("", "", "", "", "", "", "", "", "");
      }
      rows.push(r);
    });
    await adm("post", "/api/admin/installations/import", { raw: xlsx(rows, "Main Trucks List"), name: "Installations Tracking - Main Trucks List.xlsx" });
  });
  on(T(70, "11:00"), "PWAS import", async () => {
    const rows = [["Asset Number", "Model"], ...FLEET.filter((a) => a.pwas).map((a) => [a.no, a.pwas])];
    await adm("post", "/api/admin/pwas/import", { raw: xlsx(rows), name: "PWAS list.xlsx" });
  });
  on(T(69, "10:00"), "legacy cancelled SIMs", async () => {
    const n = null;
    const rows = [
      ["GPS SIM", n, n, n, n, n, n, n, n, n, "DASHCAM SIM"],
      ["#", "SIM Card", "SIM No", "SIM Type", "Service Profile", "SIM Status", "Activated sim card date", "Status", "Comment", n, "#", "SIM Card", "SIM No", "SIM Type", "Service Profile", "SIM Status", "Activated sim card date", "Status"],
    ];
    const gpsOld = ["006-02-014", "007-01-033", "002-02-045", "004-01-012", "005-01-027", "006-03-118", "002-01-090", "007-01-061"];
    for (let i = 0; i < 8; i++) {
      const g = [i + 1, iccid(901 + i), msisdn(901 + i), "Public", "10 MB", "INACTIVE", dayStr(int(500, 900)), `Removed from ${gpsOld[i]}`, i % 3 === 0 ? "Cancelled with IOT (old batch)" : n];
      const d = i < 4 ? [n, i + 1, iccid(951 + i), msisdn(951 + i), "Public", "10 GB", "INACTIVE", dayStr(int(400, 800)), "Removed"] : [];
      rows.push([...g, ...d]);
    }
    await data(AG.sys, "post", "/api/admin/legacy/import", {
      raw: buildXlsxSheets([{ name: "CANCELLED SIMs", rows }]), name: "Installations Tracking (old workbook, fictional).xlsx",
      headers: { "X-Import-Options": encodeURIComponent(JSON.stringify({ sections: ["cancelled_sims"] })) },
    });
  });
  on(T(68, "09:00"), "stock locations and statuses", async () => {
    const dev = async (type, im) => (await one("SELECT id FROM devices WHERE device_type = $1 AND (imei = $2 OR serial_number = $2)", [type, im])).id;
    const move = async (type, list, location, note) => adm("post", "/api/admin/devices/location", { json: { ids: await Promise.all(list.map((x) => dev(type, x))), location, note } });
    const range = (a, b, f) => [...Array(b - a + 1).keys()].map((i) => f(a + i));
    await move("gps", range(49, 70, gpsImei), "Dammam Main Store", "Opening stock count");
    await move("gps", range(71, 80, gpsImei), "Jubail Workshop", "Stock for the Jubail workshop");
    await move("gps", range(81, 85, gpsImei), "Jafurah Site Store", "Site stock");
    await move("dashcam", range(18, 35, dcImei), "Dammam Main Store", "Opening stock count");
    await move("dashcam", range(36, 48, dcImei), "Jubail Workshop", "Stock for the Jubail workshop");
    await move("ai_camera", range(9, 24, aiSerial), "Dammam Main Store", "Opening stock count");
    const st = async (type, im, inventoryStatus, reason) => adm("patch", `/api/admin/devices/${await dev(type, im)}/status`, { json: { inventoryStatus, reason } });
    await st("gps", gpsImei(49), "maintenance", "Sent to the vendor for firmware repair");
    await st("gps", gpsImei(50), "maintenance", "Sent to the vendor for firmware repair");
    await st("gps", gpsImei(51), "maintenance", "Power board check");
    await st("gps", gpsImei(52), "defective", "Does not power on");
    await st("gps", gpsImei(53), "defective", "Water damage");
    await st("gps", gpsImei(54), "retired", "Old model, no longer supported");
    await st("gps", gpsImei(55), "retired", "Old model, no longer supported");
    await st("dashcam", dcImei(18), "maintenance", "Screen flicker — vendor check");
    await st("dashcam", dcImei(19), "defective", "Lens cracked");
    await st("dashcam", dcImei(20), "retired", "End of life");
    await st("ai_camera", aiSerial(9), "defective", "No video output");
    await st("ai_camera", aiSerial(10), "retired", "End of life");
    const sim = async (n) => (await one("SELECT id FROM sim_cards WHERE iccid = $1", [iccid(n)])).id;
    for (const n of [49, 50, 51, 518]) await adm("patch", `/api/admin/sims/${await sim(n)}/status`, { json: { status: "defective" } });
    await adm("patch", `/api/admin/sims/${await sim(121)}/status`, { json: { profile: "m2mlight", status: "available" } });
    for (const n of [52, 53, 54, 55]) await adm("patch", `/api/admin/sims/${await sim(n)}/status`, { json: { location: "Dammam Main Store" } });
  });
  on(T(45, "09:00"), "GPS device import 2 + SIM import 2", async () => {
    const rows = [["IMEI", "Reconfiguration Status"]];
    for (let n = 86; n <= 110; n++) rows.push([gpsImei(n), n % 4 === 0 ? "Pending" : "Done"]);
    await adm("post", "/api/admin/devices/import/gps", { raw: xlsx(rows), name: "GPS devices - delivery 2.xlsx" });
    const sims = [["IMSI", "MSISDN", "ICCID", "SIM TYPE", "Package", "SIM Status", "Activation Date"]];
    for (const n of [...Array(20).keys()].map((i) => 101 + i).concat([127, 128, 129, 130])) sims.push(simRow(n, "M2MLight", GPSP, !(n >= 117 && n <= 120), dayStr(47)));
    await adm("post", "/api/admin/sims/import", { raw: xlsx(sims, "ALL SIMS"), name: "ALL SIMs - new GPS SIMs November 2026.xlsx" });
    const ids = (await q("SELECT id FROM devices WHERE device_type = 'gps' AND imei = ANY($1)", [[...Array(15).keys()].map((i) => gpsImei(86 + i))])).map((r) => r.id);
    await adm("post", "/api/admin/devices/location", { json: { ids, location: "Dammam Main Store", note: "Delivery 2 received" } });
    const ids2 = (await q("SELECT id FROM devices WHERE device_type = 'gps' AND imei = ANY($1)", [[...Array(10).keys()].map((i) => gpsImei(101 + i))])).map((r) => r.id);
    await adm("post", "/api/admin/devices/location", { json: { ids: ids2, location: "Ras Tanura Site Store", note: "Delivery 2 — site stock" } });
  });
  on(T(20, "13:00"), "device added by hand", async () => {
    await adm("post", "/api/admin/devices", { json: { deviceType: "gps", imei: gpsImei(111), configurationStatus: "configured", location: "Dammam Main Store", notes: "Returned from vendor repair (exchange unit)" } });
  });
  on(T(30, "08:00"), "BQ EMP import 2", async () => {
    const rows = [["BQ-Badge", "ID", "HR_CANDIDATE_FULL_NAME", "PHONE NUMBER", "POSITION"], ...EMPLOYEES.filter((e) => !DROPPED_EMPLOYEES.has(e.n)).map((e) => [Number(e.badge), Number(e.id), e.name, e.mobile, e.position])];
    await adm("post", "/api/admin/employees/import", { raw: xlsx(rows), name: "BQ EMP - November 2026.xlsx" });
  });
  on(T(30, "15:00"), "technician deactivated", async () => {
    await data(AG.sys, "patch", `/api/admin/technicians/${TECH_ID.SH}`, { json: { isActive: false } });
  });
  on(T(27, "11:30"), "PWAS removed by hand", async () => {
    const u = await one("SELECT id FROM pwas_units WHERE asset_no = '007-07-180' AND removed_at IS NULL");
    await adm("post", `/api/admin/pwas/${u.id}/remove`, { json: { removalDate: dayStr(27), reason: "Unit removed at the workshop — trailer coupling changed" } });
  });
  on(T(8, "07:30"), "BQ FLEET sync 2", async () => {
    STATE.sheet = fleetSheet({ late: true, dropped: true });
    await adm("post", "/api/admin/integrations/bq-fleet/sync", { json: {} });
  });
  on(T(6, "10:00"), "BQ FLEET record chosen for 005-09-044", async () => {
    const ov = await data(AG.admin, "get", "/api/admin/bq-fleet-links");
    const item = ov.items.find((i) => i.assetNo === "005-09-044");
    if (!item || !item.candidates.length) throw new Error("005-09-044 has no candidates");
    const c = item.candidates.find((k) => k.assetNo === "005-09-047") || item.candidates[0];
    await data(AG.admin, "post", `/api/admin/bq-fleet-links/${item.assetId}/link`, { json: { candidateId: c.id } });
  });

  // ---- technician operations (submitted from the phone form)
  op("sh1", 66, "10:00", "SH", "006-10-230", "gps", "mnt", { notes: "Unit was rebooting; power cable replaced." });
  op("o01", 65, "09:20", "AR", "004-04-063", "gps", "new", { notes: "New unit fitted under the dashboard; antenna on the roof.", dec: [65, "13:10"], by: "admin" });
  op("o02", 65, "09:40", "AR", "004-04-063", "dashcam", "new", { ai: true, notes: "Installed together with the GPS.", dec: [65, "13:15"], by: "admin" });
  op("o03", 64, "08:50", "BS", "007-04-117", "gps", "sim", { notes: "Public SIM had no data — replaced with an M2M SIM.", dec: 5, by: "approver" });
  op("o04", 64, "11:30", "IQ", "005-03-118", "gps", "mnt", { notes: "Loose power connector re-crimped; unit reporting again." });
  op("o05", 63, "08:40", "JM", "002-07-125", "gps", "cfg", { dec: 6, by: "admin" });
  op("o06", 63, "10:15", "KN", "007-09-152", "gps", "dev", { old: "defective", notes: "Unit burnt (water ingress). Replaced with a new unit and SIM.", dec: 4, by: "approver" });
  op("o07", 62, "09:05", "RK", "006-09-222", "gps", "sim", { dec: 7, by: "admin" });
  op("o08", 62, "13:20", "TM", "007-12-345", "gps", "mnt", { notes: "Antenna cable replaced." });
  op("o09", 61, "08:30", "AR", "004-02-031", "dashcam", "sim", { notes: "Public SIM swapped for a Dashcam data SIM.", dec: 5, by: "approver" });
  op("o10", 61, "10:40", "BS", "002-05-198", "gps", "rem", { old: "available", notes: "Vehicle going for body repair; GPS taken out and returned to store.", dec: 3, by: "admin" });
  op("o11", 60, "08:45", "IQ", "006-11-251", "gps", "new", { dec: [60, "14:00"], by: "approver" });
  op("o12", 60, "09:10", "IQ", "006-11-251", "weight_sensor", "new", { notes: "Weight sensor installed with the GPS.", dec: [60, "14:05"], by: "approver" });
  op("o13", 59, "09:30", "JM", "007-05-139", "gps", "cfg", { notes: "", dec: 5, by: "approver", rej: "The photos do not show the FMS configuration screen. Please resubmit with a screenshot." });
  op("o14", 58, "08:20", "JM", "007-05-139", "gps", "cfg", { notes: "Resubmitted with the FMS screenshot.", screen: true, dec: 3, by: "approver" });
  op("o15", 58, "11:00", "KN", "004-03-044", "dashcam", "ai", { oldAi: "defective", notes: "AI camera lens cracked.", dec: 4, by: "admin" });
  op("o16", 57, "09:15", "RK", "007-06-145", "gps", "sim", { dec: 6, by: "admin" });
  op("o17", 56, "08:40", "TM", "005-04-121", "weight_sensor", "mnt", { notes: "Recalibrated the load cell." });
  op("o18", 56, "10:30", "AR", "007-11-226", "gps", "new", { dec: 5, by: "approver" });
  op("o19", 55, "09:00", "BS", "006-08-201", "pwas", "mnt", {});
  op("o20", 54, "08:50", "IQ", "002-06-211", "dashcam", "dev", { old: "maintenance", dec: 6, by: "admin" });
  op("o21", 53, "09:40", "JM", "007-02-094", "gps", "sim", { dec: 4, by: "approver" });
  op("o22", 52, "08:30", "KN", "006-10-230", "weight_sensor", "rem", { notes: "Sensor damaged during loading; removed.", dec: 5, by: "admin" });
  op("o23", 52, "11:10", "RK", "007-08-171", "dashcam", "rem", { old: "available", dec: 6, by: "approver", rej: "The photo shows the dashcam still installed. Please check the vehicle." });
  op("o24", 51, "09:20", "TM", "007-10-219", "gps", "dev", { old: "maintenance", dec: 5, by: "admin" });
  op("o25", 50, "08:45", "AR", "002-09-142", "gps", "sim", { dec: 4, by: "approver" });
  op("o26", 49, "10:00", "BS", "007-06-158", "pwas", "new", { pwas: "HQ-YX924", dec: 6, by: "admin" });
  op("o27", 48, "09:30", "IQ", "004-02-031", "dashcam", "mnt", {});
  op("o28", 47, "08:40", "JM", "005-04-127", "gps", "dev", { old: "defective", dec: 5, by: "approver" });
  op("o29", 46, "09:10", "KN", "007-05-122", "dashcam", "cfg", { dec: 4, by: "admin" });
  op("o31", 45, "09:30", "RK", "002-10-156", "gps", "new", { dec: 6, by: "approver" });
  op("o32", 44, "08:30", "TM", "006-08-208", "weight_sensor", "mnt", {});
  op("o33", 43, "09:00", "AR", "007-04-101", "dashcam", "ai", { oldAi: "available", dec: 5, by: "admin" });
  op("o34", 42, "08:50", "BS", "006-11-251", "dashcam", "new", { dec: 6, by: "approver" });
  op("o35", 41, "09:20", "IQ", "002-05-198", "gps", "new", { notes: "Body repair finished; GPS re-installed.", dec: 4, by: "admin" });
  op("o36", 40, "10:10", "JM", "006-09-215", "dashcam", "sim", { dec: 5, by: "approver" });
  op("o37", 39, "09:00", "KN", "005-03-112", "weight_sensor", "rem", { dec: 6, by: "approver", rej: "The weight sensor is still visible on the crane in the photo. Please confirm what was removed." });
  op("o38", 38, "08:40", "RK", "002-08-131", "gps", "mnt", {});
  op("o39", 37, "09:30", "TM", "007-12-345", "dashcam", "dev", { old: "defective", dec: 5, by: "admin" });
  op("o40", 36, "08:50", "AR", "004-03-044", "dashcam", "sim", { dec: 4, by: "approver" });
  op("o41", 35, "09:10", "BS", "004-04-057", "dashcam", "rem", { old: "available", dec: 6, by: "admin" });
  op("o42", 34, "08:30", "IQ", "007-04-101", "gps", "dev", { old: "maintenance", dec: 5, by: "approver" });
  op("o43", 33, "09:40", "JM", null, "gps", "new", { newAsset: { no: "RNT-4471", reason: "rental_asset", type: "TOYOTA HIACE VAN (RENTAL)", chassis5: "R4471", plate: "4471 ABD" }, ownership: "rental", notes: "Rental van for the Rig Move crew.", dec: 6, by: "admin" });
  op("o44", 32, "09:00", "KN", "002-10-163", "gps", "new", { dec: 4, by: "approver", rej: "The SIM ICCID on the photo does not match the SIM selected in the form." });
  op("o45", 31, "08:40", "KN", "002-10-163", "gps", "new", { notes: "Resubmitted with the correct SIM.", dec: 5, by: "approver" });
  op("o46", 30, "09:00", "RK", "005-04-121", "pwas", "rem", { notes: "Loader moved to a site without the PWAS requirement.", dec: 5, by: "admin" });
  op("o47", 30, "10:30", "TM", "007-12-352", "gps", "sim", { dec: 6, by: "approver" });
  op("o48", 29, "09:10", "AR", "005-05-133", "gps", "cfg", { dec: 4, by: "admin" });
  op("o49", 28, "08:50", "BS", null, "gps", "new", { newAsset: { no: "007-31-208", type: "MERCEDES-BENZ ACTROS 3344 (NEW TRUCK)", chassis5: "A1208" }, notes: "New truck, not yet in BQ FLEET.", dec: 6, by: "approver" });
  op("o50", 27, "09:00", "IQ", null, "gps", "new", { newAsset: { no: "007-31-215", type: "MERCEDES-BENZ ACTROS 3344 (NEW TRUCK)", chassis5: "B5251", plate: "7215 RBA" }, dec: 5, by: "admin" });
  op("o51", 26, "09:20", "JM", null, "gps", "new", { newAsset: { no: "005-09-044", type: "TADANO GR-600EX CRANE (NEW)", chassis5: "C9044" }, dec: 6, by: "approver" });
  op("o52", 25, "08:40", "KN", null, "gps", "new", { newAsset: { no: "006-14-310", type: "MAN TGS DUMP TRUCK (NEW)", chassis5: "D4310" }, dec: 5, by: "admin" });
  op("o53", 24, "09:10", "RK", null, "gps", "new", { newAsset: { no: "002-22-090", type: "TOYOTA HILUX D/C (NEW)", chassis5: "E2090", plate: "2090 NDA" }, dec: 4, by: "approver" });
  op("o54", 23, "08:50", "TM", "007-08-163", "gps", "rem", { old: "available", notes: "Truck sent for disposal; GPS removed.", dec: 5, by: "admin" });
  op("o55", 22, "09:00", "AR", "007-10-205", "dashcam", "dev", { old: "available", dec: [22, "14:00"], by: "approver" });
  op("o56", 21, "08:40", "BS", "007-11-233", "gps", "new", { dec: 5, by: "admin" });
  op("o57", 20, "09:10", "IQ", "006-08-201", "weight_sensor", "rem", { dec: 5, by: "approver" });
  op("o57b", 20, "11:00", "KN", "004-04-057", "gps", "sim", { dec: 4, by: "admin" });
  op("o58", 19, "08:30", "JM", "002-08-137", "gps", "dev", { old: "defective", dec: [19, "13:00"], by: "admin" });
  op("o58r", 19, "10:00", "TM", "005-05-133", "gps", "rem", { old: "available", dec: 5, by: "approver", rej: "Removal not agreed with the department — the crane is still in service." });
  op("o59", 18, "09:00", "KN", "004-02-038", "dashcam", "cfg", { dec: 4, by: "approver" });
  op("o60", 17, "09:20", "RK", "RNT-4471", "dashcam", "new", { ai: true, ownership: "rental", dec: 5, by: "admin" });
  op("o61", 16, "08:40", "TM", "006-08-208", "gps", "sim", { dec: 4, by: "approver" });
  op("o62", 16, "10:30", "AR", "007-02-094", "dashcam", "new", { ai: true, dec: 6, by: "admin" });
  op("o63", 15, "09:00", "BS", "002-03-071", "gps", "mnt", {});
  op("o64", 14, "08:50", "IQ", "007-06-145", "dashcam", "sim", { dec: 5, by: "approver" });
  op("o65", 13, "09:10", "JM", "006-09-222", "dashcam", "new", { dec: 5, by: "admin" });
  op("o66", 12, "08:30", "KN", "007-05-122", "dashcam", "mnt", {});
  op("o67", 12, "10:00", "RK", "005-03-112", "weight_sensor", "rem", { dec: 5, by: "approver" });
  op("o69", 10, "08:40", "AR", "007-09-140", "dashcam", "dev", { old: "maintenance", dec: [10, "13:00"], by: "approver" });
  op("o70", 9, "09:00", "BS", "006-10-230", "pwas", "rem", { dec: 5, by: "admin", rej: "The PWAS unit is still fitted in the photo. Please send a photo after removal." });
  op("o71", 8, "08:30", "IQ", "002-09-149", "dashcam", "rem", { old: "available", dec: 5, by: "approver" });
  op("o73", 7, "09:00", "KN", "005-04-127", "gps", "cfg", { dec: 5, by: "admin" });
  op("o74", 6, "08:40", "RK", "006-11-244", "gps", "sim", { dec: 4, by: "approver" });
  op("o75", 6, "10:20", "TM", "007-07-180", "weight_sensor", "new", { dec: 6, by: "admin" });
  op("o76", 5, "08:30", "AR", "007-04-101", "gps", "mnt", {});
  op("o72", 5, "09:40", "JM", "007-11-240", "gps", "new", { dec: [4, "10:00"], by: "approver" });
  op("o77", 4, "09:00", "BS", "007-12-345", "weight_sensor", "mnt", {});
  op("o78", 3, "08:40", "IQ", "002-06-204", "gps", "dev", { old: "available", dec: 5, by: "admin" });
  op("o79", 3, "10:00", "JM", "006-08-201", "pwas", "mnt", {});
  op("o79b", 3, "11:00", "RK", "005-03-118", "gps", "sim", { dec: 4, by: "approver" });
  op("o80", 2, "08:30", "KN", "007-03-099", "gps", "sim", { dec: 5, by: "admin" });
  // more history on two trucks (good asset-profile examples)
  op("o90", 33, "10:30", "IQ", "007-04-101", "gps", "cfg", { notes: "Configured the replacement unit fitted yesterday.", screen: true, dec: 4, by: "admin" });
  op("o91", 27, "14:00", "TM", "007-12-345", "dashcam", "cfg", { dec: 3, by: "approver" });
  op("o92", 20, "14:00", "AR", "007-04-101", "dashcam", "mnt", { notes: "Driver-facing camera re-aimed after cab cleaning." });
  op("o93", 9, "13:30", "AR", "007-12-345", "dashcam", "sim", { dec: 4, by: "admin" });
  // still waiting for approval at the end
  op("p01", 2, "10:40", "RK", "002-05-192", "dashcam", "new", { notes: "Dashcam requested by the department." });
  op("p02", 2, "13:10", "TM", "007-07-188", "gps", "new", {});
  op("p03", 1, "08:20", "AR", null, "gps", "new", { newAsset: { no: "007-31-230", type: "VOLVO FH 500 (NEW TRUCK)", chassis5: "F7230" }, notes: "New truck delivered to Dammam yard." });
  op("p04", 1, "08:45", "AR", null, "dashcam", "new", { newAsset: { no: "007-31-230", type: "VOLVO FH 500 (NEW TRUCK)", chassis5: "F7230" }, ai: true, notes: "Installed together with the GPS." });
  op("p05", 1, "10:10", "BS", null, "gps", "new", { newAsset: { no: "RNT-4480", reason: "rental_asset", type: "NISSAN URVAN (RENTAL)", chassis5: "R4480", plate: "4480 KSA" }, ownership: "rental" });
  op("p06", 1, "11:30", "IQ", "004-03-051", "dashcam", "new", {});
  op("p07", 1, "14:00", "JM", "007-10-205", "gps", "sim", { offline: true, performed: [2, "16:30"], notes: "Recorded offline at the Jafurah site (no signal)." });
  op("p08", 0, "07:20", "KN", "005-03-112", "weight_sensor", "new", {});
  op("p09", 0, "07:50", "RK", "006-08-208", "gps", "dev", { old: "maintenance" });
  op("p10", 0, "08:15", "TM", "007-08-171", "dashcam", "rem", { old: "available", notes: "Dashcam removed — truck going for sale." });
  op("p11", 0, "08:40", "AR", "005-04-121", "pwas", "new", { pwas: "ENSCO681" });

  // ---- returns to approval
  on(T(21, "09:30"), "operator returns o55", async () => {
    const f = await one("SELECT id FROM fms_tasks WHERE transaction_id = $1 AND status = 'waiting'", [OPS.o55.id]);
    await data(AG.operator, "post", `/api/admin/fms/${f.id}/return`, { json: { reason: "Dashcam serial in FMS does not match the serial on the approved operation." } });
  });
  on(T(21, "13:00"), "approver keeps o55", async () => {
    const r = await one("SELECT id FROM operation_returns WHERE transaction_id = $1", [OPS.o55.id]);
    await data(AG.approver, "post", `/api/admin/returns/${r.id}/keep`, { json: { note: "Checked with the technician — the serial on the operation is correct; FMS needs updating." } });
  });
  on(T(20, "10:30"), "operator confirms o55 FMS", async () => {
    const f = await one("SELECT id FROM fms_tasks WHERE transaction_id = $1 AND status = 'waiting'", [OPS.o55.id]);
    await data(AG.operator, "post", `/api/admin/fms/${f.id}/confirm`, { json: { note: "Serial corrected in FMS." } });
  });
  on(T(18, "09:15"), "operator returns o58", async () => {
    const f = await one("SELECT id FROM fms_tasks WHERE transaction_id = $1 AND status = 'waiting'", [OPS.o58.id]);
    await data(AG.operator, "post", `/api/admin/fms/${f.id}/return`, { json: { reason: "The new IMEI is not reporting in FMS — wrong device selected on the form?" } });
  });
  on(T(17, "11:00"), "approver reverses o58", async () => {
    const r = await one("SELECT id FROM operation_returns WHERE transaction_id = $1", [OPS.o58.id]);
    await data(AG.approver, "post", `/api/admin/returns/${r.id}/reverse`, { json: { note: "Wrong device recorded; reversed so it can be corrected." } });
  });
  on(T(8, "10:00"), "operator returns o69", async () => {
    const f = await one("SELECT id FROM fms_tasks WHERE transaction_id = $1 AND status = 'waiting'", [OPS.o69.id]);
    await data(AG.operator, "post", `/api/admin/fms/${f.id}/return`, { json: { reason: "Wrong SIM recorded — the SIM label in the photo does not match the selected SIM." } });
  });

  // ---- FMS updates: the operator works through the queue every few days
  const KEEP = () => new Set([OPS.o65 && OPS.o65.id].filter(Boolean));
  const NOTES = { gps_new: "Unit added to the asset in FMS.", gps_rep: "Device / SIM updated in FMS.", gps_rem: "Unit unlinked in FMS.", dc_new: "Dashcam added in the video platform.", dc_rep: "Dashcam updated in the video platform.", dc_rem: "Dashcam unlinked.", dept: "Department moved in FMS.", driver: "Driver updated in FMS." };
  // [days ago, who, at most how many] — the last one only clears part of the queue (some confirmed this month, a busy queue left).
  for (const [d, who, max] of [[62, "operator"], [58, "operator"], [54, "operator"], [50, "operator"], [46, "operator"], [42, "operator"], [38, "operator"], [34, "admin"], [30, "operator"], [26, "operator"], [22, "operator"], [18, "operator"], [14, "admin"], [10, "operator"], [7, "operator"], [2, "operator", 4]]) {
    on(T(d, "15:30"), `FMS sweep d-${d}`, async (t) => {
      const keep = KEEP();
      const rows = await q("SELECT id, task_type, transaction_id FROM fms_tasks WHERE status = 'waiting' AND created_at < $1 ORDER BY created_at", [new Date(t - 36 * 3600000)]);
      let n = 0;
      for (const r of rows) {
        if (r.transaction_id && keep.has(r.transaction_id)) continue;
        if (max && n++ >= max) break;
        await data(AG[who], "post", `/api/admin/fms/${r.id}/confirm`, { json: { note: NOTES[r.task_type] || "Updated in FMS." } });
      }
    });
  }

  // ---- departments and drivers (operator)
  const setDept = (d, time, no, dept) => on(T(d, time), `department ${no}`, async () => data(AG.operator, "put", `/api/admin/assets/${await assetId(no)}/department`, { json: { departmentId: await deptId(dept) } }));
  const setDriver = (d, time, no, empN, cancelOthers) => on(T(d, time), `driver ${no}`, async () => {
    const json = { employeeId: await empId(empN) };
    if (cancelOthers !== undefined) json.cancelOthers = cancelOthers;
    await data(AG.operator, "put", `/api/admin/assets/${await assetId(no)}/driver`, { json });
  });
  for (const [d, no, dept, emp] of [[64, "004-04-063", "Transportation", SPARE(1)], [59, "006-11-251", "Rig Move", SPARE(2)], [55, "007-11-226", "Logistics", SPARE(3)],
    [44, "002-10-156", "Facility", SPARE(5)], [32, "RNT-4471", "Rig Move", SPARE(6)], [30, "002-10-163", "MGS Project", SPARE(7)], [27, "007-31-208", "Logistics", SPARE(8)],
    [26, "007-31-215", "Jafurah Project", SPARE(9)], [25, "005-09-044", "Rig Move", SPARE(10)], [24, "006-14-310", "Facility", SPARE(11)], [23, "002-22-090", "4S", SPARE(12)],
    [20, "007-11-233", "Logistics", SPARE(13)], [4, "007-11-240", "Yanbu Project", SPARE(14)]]) {
    setDept(d, "11:00", no, dept);
    setDriver(d, "11:05", no, emp);
  }
  setDept(18, "10:30", "002-06-204", "Facility");
  setDriver(16, "10:00", "007-12-352", DRIVER_OF["007-08-163"], false);
  setDriver(15, "10:00", "002-08-131", DRIVER_OF["002-06-204"], false);
  setDriver(15, "10:10", "002-08-137", DRIVER_OF["002-06-204"], false);
  setDriver(11, "10:00", "002-06-211", DRIVER_OF["002-05-192"], false);
  setDriver(10, "11:00", "006-11-244", DRIVER_OF["006-08-208"], false);
  setDriver(3, "10:00", "002-09-142", SPARE(15));
  on(T(9, "10:00"), "duplicate driver cancelled on 002-06-211", async () => data(AG.operator, "post", `/api/admin/drivers/duplicates/${await assetId("002-06-211")}/cancel`, { json: {} }));
  on(T(7, "10:30"), "driver removed from 004-03-051", async () => data(AG.operator, "delete", `/api/admin/assets/${await assetId("004-03-051")}/driver`));

  // ---- cancellation batches (administrator)
  const B = {};
  on(T(58, "10:00"), "batch 1", async () => { B[1] = (await data(AG.admin, "post", "/api/admin/cancellation-batches", { json: {} })).id; });
  on(T(58, "10:20"), "batch 1 export", async () => call(AG.admin, "post", `/api/admin/cancellation-batches/${B[1]}/export`, { json: {} }));
  on(T(57, "09:00"), "batch 1 sent", async () => data(AG.admin, "post", `/api/admin/cancellation-batches/${B[1]}/sent`, { json: { sentAt: dayStr(57), notes: "Sent to IOT by e-mail." } }));
  on(T(50, "12:00"), "batch 1 confirmed", async () => data(AG.admin, "post", `/api/admin/cancellation-batches/${B[1]}/confirm`, { json: { confirmedAt: dayStr(50), iotReference: "IOT-55102" } }));
  on(T(44, "10:00"), "batch 2", async () => {
    B[2] = (await data(AG.admin, "post", "/api/admin/cancellation-batches", { json: {} })).id;
    const s = await one(`SELECT i.sim_card_id AS id FROM installations i JOIN assets a ON a.id = i.asset_id JOIN sim_cards s ON s.id = i.sim_card_id
                          WHERE a.asset_no = '005-04-127' AND i.device_type = 'gps' AND s.profile = 'public' AND i.removed_at IS NOT NULL`);
    await data(AG.admin, "delete", `/api/admin/cancellation-batches/${B[2]}/sims/${s.id}`);
  });
  on(T(44, "10:40"), "batch 2 export", async () => call(AG.admin, "post", `/api/admin/cancellation-batches/${B[2]}/export`, { json: {} }));
  on(T(42, "09:30"), "batch 2 sent", async () => data(AG.admin, "post", `/api/admin/cancellation-batches/${B[2]}/sent`, { json: { sentAt: dayStr(42) } }));
  on(T(30, "11:00"), "batch 3", async () => { B[3] = (await data(AG.admin, "post", "/api/admin/cancellation-batches", { json: {} })).id; });
  on(T(29, "09:00"), "batch 3 export", async () => call(AG.admin, "post", `/api/admin/cancellation-batches/${B[3]}/export`, { json: {} }));
  on(T(12, "11:00"), "batch 4", async () => { B[4] = (await data(AG.admin, "post", "/api/admin/cancellation-batches", { json: {} })).id; });
  on(T(11, "09:00"), "batch 4 cancelled", async () => data(AG.admin, "post", `/api/admin/cancellation-batches/${B[4]}/cancel`, { json: { reason: "Prepared by mistake — SIMs to be checked against the IOT list first." } }));
  on(T(5, "11:00"), "batch 5 (draft)", async () => { B[5] = (await data(AG.admin, "post", "/api/admin/cancellation-batches", { json: {} })).id; });

  // ---- offline GPS (administrator)
  const OFF_HEAD = ["Asset No.", "Project / Department", "GPS IMEI", "SIM ICCID", "SIM No", "SIM Type", "Configuration Status", "Last Communication Date"];
  const offRow = async (no, lastDaysAgo, o = {}) => {
    const r = await one(
      `SELECT a.asset_no, d.name AS dept, v.imei, s.iccid, s.msisdn, s.profile, v.configuration_status FROM assets a
         LEFT JOIN departments d ON d.id = a.department_id
         LEFT JOIN installations i ON i.asset_id = a.id AND i.device_type = 'gps' AND i.removed_at IS NULL
         LEFT JOIN devices v ON v.id = i.device_id LEFT JOIN sim_cards s ON s.id = i.sim_card_id WHERE a.asset_no = $1`, [no]);
    const x = r || { asset_no: no, dept: "Logistics", imei: o.imei, iccid: "", msisdn: "", profile: "m2mlight", configuration_status: "configured" };
    return [no, x.dept || "", o.imei || x.imei || "", x.iccid || "", x.msisdn || "", x.profile === "public" ? "Public" : "M2MLight", x.configuration_status === "configured" ? "Configured" : "Pending",
      `${ddmmyyyy(dayStr(lastDaysAgo))} ${pad(int(5, 20), 2)}:${pad(int(0, 59), 2)}`];
  };
  const offImport = (d, name, list) => on(T(d, "09:30"), `offline import ${name}`, async () => {
    const rows = [OFF_HEAD];
    for (const [no, last, o] of list) rows.push(await offRow(no, last, o));
    STATE[`off_${d}`] = await data(AG.admin, "post", "/api/admin/offline/import", { raw: xlsx(rows), name });
  });
  const offClose = (d, time, no, status, fix, notes) => on(T(d, time), `offline ${no} ${status}`, async () => {
    const list = await data(AG.admin, "get", "/api/admin/offline");
    const c = list.items.find((i) => i.assetNo === no);
    if (!c) throw new Error(`no open offline case for ${no}`);
    const files = status === "back_online" ? [{ field: "proof", ...png(pics().screen, "fms-online.png") }] : [];
    await data(AG.admin, "post", `/api/admin/offline/${c.id}/status`, { fields: { status, closedOn: dayStr(d), fix: fix || undefined, notes }, files });
  });
  offImport(40, "Offline GPS report - week 45.xlsx", [["007-08-171", 52], ["002-07-118", 45], ["005-03-118", 47], ["006-09-215", 43], ["004-02-038", 41], ["007-02-087", 60],
    ["008-01-999", 42, { imei: gpsImei(99) }], ["006-10-237", 44, { imei: gpsImei(98) }]]);
  offClose(38, "11:00", "007-08-171", "back_online", "configuration_done", "Reconfigured remotely; reporting again.");
  offClose(36, "10:00", "005-03-118", "back_online", "sim_replaced", "Public SIM replaced on site.");
  offClose(35, "15:00", "006-09-215", "back_online", "maintenance", "Power cable repaired.");
  offClose(30, "12:00", "002-07-118", "gps_removed", null, "Vehicle off-hired; GPS taken out at the workshop.");
  offImport(21, "Offline GPS report - week 48.xlsx", [["007-02-087", 60], ["006-10-237", 44, { imei: gpsImei(98) }], ["007-08-171", 24], ["002-09-149", 26], ["006-11-244", 23], ["004-03-051", 22]]);
  on(T(21, "10:00"), "offline: close the cases not in the report", async () => {
    const imp = STATE.off_21;
    const ids = (imp.missing || []).filter((m) => m.tick !== false).map((m) => m.caseId);
    if (ids.length) await data(AG.admin, "post", `/api/admin/offline/imports/${imp.importId}/close-missing`, { json: { caseIds: ids } });
  });
  offClose(19, "11:00", "002-09-149", "back_online", "gps_replaced", "GPS unit replaced by the technician.");
  offClose(15, "10:30", "004-03-051", "back_online", "configuration_done", "Server address corrected.");
  offClose(12, "14:00", "006-10-237", "back_online", "maintenance", "Antenna replaced; IMEI in the report was a typo.");
  offImport(5, "Offline GPS report - week 50.xlsx", [["007-02-087", 60], ["007-08-171", 24], ["006-11-244", 23], ["007-12-352", 9], ["002-05-192", 7], ["005-04-127", 8], ["006-08-208", 6]]);
  offClose(4, "11:00", "006-11-244", "back_online", "sim_replaced", "SIM replaced (see TX for the SIM replacement).");
  offClose(2, "10:00", "005-04-127", "back_online", "configuration_done", "Configuration done; reporting again.");

  // ---- SIM consumption (administrator): cumulative usage within the billing month (28th → 27th)
  const billingStart = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    const s = d >= 28 ? new Date(Date.UTC(y, m - 1, 28)) : new Date(Date.UTC(y, m - 2, 28));
    return s.toISOString().slice(0, 10);
  };
  const rate = (ic, cat) => {
    const h = hashNum(ic);
    if (cat === "dashcam") return h < 0.12 ? between(420, 480) : h < 0.18 ? 0 : 150 + h * 180;
    return h < 0.1 ? 0.48 + h * 0.5 : h < 0.16 ? 0 : h < 0.28 ? 0.29 : 0.08 + h * 0.2;
  };
  const consumption = (d, opts = {}) => on(T(d, opts.time || "09:00"), `consumption ${dayStr(opts.tillAgo || d + 1)}${opts.replace ? " (replace)" : ""}`, async () => {
    const till = dayStr(opts.tillAgo || d + 1);
    const from = billingStart(till);
    const days = Math.round((Date.parse(till) - Date.parse(from)) / 86400000) + 1;
    const sims = await q(`SELECT s.iccid, s.msisdn, s.imsi, s.sim_category,
                                 EXISTS (SELECT 1 FROM installations i WHERE i.sim_card_id = s.id AND i.removed_at IS NULL) AS installed
                            FROM sim_cards s
                           WHERE s.status <> 'defective' AND (s.profile = 'public' OR EXISTS (SELECT 1 FROM installations i WHERE i.sim_card_id = s.id AND i.removed_at IS NULL))
                           ORDER BY s.sim_category DESC, s.iccid`);
    const rows = [["IMSI", "MSISDN", "ICCID", "Service Profile", "Staus SIM", "Sum of Total Volume Data (MB)", null]];
    sims.forEach((s, i) => {
      let mb = s.installed ? rate(s.iccid, s.sim_category) * days : 0;
      if (opts.partial && i % 9 === 0) return;
      if (opts.lower && i === 5) mb *= 0.4;
      rows.push([s.imsi || "", s.msisdn || "", s.iccid, s.sim_category === "dashcam" ? "10 GB" : "10 MB", "ACTIVE", Math.round(mb * 100) / 100, null]);
    });
    rows.push([imsi(995), msisdn(995), iccid(995), "10 MB", "ACTIVE", 3.2, null]);
    rows.push([imsi(996), msisdn(996), iccid(996), "10 GB", "ACTIVE", 812.5, null]);
    rows.push(rows[1].slice());
    rows.push(["", "", "12345", "10 MB", "ACTIVE", 1, null]);
    const name = `SIM usage ${ddmmyyyy(from).replace(/\//g, "-")} TO ${ddmmyyyy(till).replace(/\//g, "-")}${opts.replace ? " (corrected)" : ""}.xlsx`;
    await adm("post", `/api/admin/consumption/import?usageTill=${till}${opts.replace ? "&replace=1" : ""}`, { raw: xlsx(rows), name });
  });
  consumption(55);
  consumption(41);
  consumption(31);
  consumption(24);
  consumption(17, { partial: true });
  consumption(16, { replace: true, time: "10:00", tillAgo: 18 }); // corrected file for the same "usage till" day
  consumption(10, { lower: true });
  consumption(3);

  // ---- AI Lookup (administrator)
  on(T(25, "13:00"), "department lookup", async () => {
    const cur = async (no) => (await one("SELECT d.name FROM assets a LEFT JOIN departments d ON d.id = a.department_id WHERE a.asset_no = $1", [no])).name;
    const rows = [["Asset No.", "Department"]];
    for (const no of ["007-04-101", "007-05-122", "002-05-192", "004-02-031", "006-08-208"]) rows.push([no, await cur(no)]);
    rows.push(["002-07-118", "Logistics"], ["006-09-215", "MGS Project"], ["004-03-051", "Transportation"], ["005-03-112", "Workshop Administration"]);
    rows.push(["007-99-999", "Logistics"], ["006-11-244", "Nowhere Project"], ["002-08-131", "Facility"], ["002-08-131", "Ras Tanura Project"]);
    STATE.deptRun = await adm("post", "/api/admin/lookups/department/import", { raw: xlsx(rows), name: "AI Lookup - departments (fleet photos Nov).xlsx" });
  });
  on(T(25, "14:00"), "department lookup: confirm two", async () => {
    for (const no of ["006-09-215", "004-03-051"]) {
      const d = STATE.deptRun.differences.find((x) => x.assetNo === no);
      if (d) await adm("post", `/api/admin/lookups/differences/${d.id}/confirm`, { json: {} });
    }
  });
  on(T(12, "13:00"), "driver lookup", async () => {
    const badge = (n) => EMPLOYEES[n - 1].badge;
    const rows = [["Asset No.", "Driver Badge"]];
    for (const no of ["007-04-117", "007-09-152", "004-02-031", "006-08-201"]) rows.push([no, Number(badge(DRIVER_OF[no]))]);
    rows.push(["002-10-156", Number(badge(SPARE(16)))], ["006-14-310", Number(badge(SPARE(17)))], ["004-04-063", Number(badge(SPARE(18)))]);
    rows.push(["002-07-118", Number(badge(DRIVER_OF["002-07-125"]))], ["007-04-101", 49999], ["007-09-140", ""]);
    STATE.drvRun = await adm("post", "/api/admin/lookups/driver/import", { raw: xlsx(rows), name: "AI Lookup - drivers (gate camera Dec).xlsx" });
  });
  on(T(12, "14:30"), "driver lookup: confirm one", async () => {
    const d = STATE.drvRun.differences.find((x) => x.assetNo === "002-10-156");
    if (d) await adm("post", `/api/admin/lookups/differences/${d.id}/confirm`, { json: {} });
  });

  // ---- WASL & TGA (TGA agent)
  on(T(66, "09:00"), "WASL template", async () => data(AG.tga, "post", "/api/admin/wasl/template", { raw: buildWaslTemplate(), name: "WASL Form (vendor template).xlsx" }));
  const WD = {};
  const iqama = () => [{ field: "iqama", ...jpg(pics().depot, "iqama.jpg") }];
  for (const w of WASL_DRIVERS.filter((x) => x.how === "add")) {
    on(T(w.d, w.d === 66 ? "09:30" : "10:00"), `WASL driver ${w.emp}`, async () => {
      const e = EMPLOYEES[w.emp - 1];
      const r = await data(AG.tga, "post", "/api/admin/wasl/drivers", { fields: { name: e.name, idNumber: e.id, dob: w.dob, mobile: e.mobile }, files: iqama() });
      WD[w.emp] = r.id;
    });
  }
  on(T(60, "10:00"), "WASL drivers import", async () => {
    const rows = [["Driver Name", "Driver ID Number", "Date of Birth", "Mobile Number"]];
    for (const w of WASL_DRIVERS.filter((x) => x.how === "import")) {
      const e = EMPLOYEES[w.emp - 1];
      rows.push([e.name, e.id, ddmmyyyy(w.dob), e.mobile]);
    }
    rows.push(["Test Row Without Id", "3000000001", "01/01/1990", "0500000999"]);
    await data(AG.tga, "post", "/api/admin/wasl/drivers/import", { raw: xlsx(rows), name: "WASL drivers.xlsx" });
    for (const w of WASL_DRIVERS.filter((x) => x.how === "import")) {
      const r = await one("SELECT id FROM wasl_drivers WHERE id_number = $1 AND removed_at IS NULL", [EMPLOYEES[w.emp - 1].id]);
      if (r) WD[w.emp] = r.id;
    }
  });
  on(T(50, "11:00"), "WASL driver Iqama added", async () => data(AG.tga, "post", `/api/admin/wasl/drivers/${WD[DRIVER_OF["007-10-219"]]}/iqama`, { files: iqama() }));
  on(T(20, "09:00"), "WASL driver removed", async () => data(AG.tga, "delete", `/api/admin/wasl/drivers/${WD[DRIVER_OF["007-09-152"]]}`));
  const FORMS = {};
  const form = (key, d, no, empNo) => on(T(d, "11:30"), `WASL form ${no}`, async () => {
    const r = await data(AG.tga, "post", "/api/admin/wasl/forms", { fields: { assetId: await assetId(no), driverId: WD[empNo] }, files: [{ field: "istimara", ...jpg(pics().depot, "istimara.jpg") }] });
    FORMS[key] = r.id;
  });
  const formStatus = (key, d, time, status, remarks) => on(T(d, time), `WASL ${key} ${status}`, async () => data(AG.tga, "post", `/api/admin/wasl/forms/${FORMS[key]}/status`, { json: { status, remarks } }));
  form("f1", 63, "007-04-117", DRIVER_OF["007-04-117"]);
  formStatus("f1", 62, "10:00", "Sent to IOT", "Sent to IOT by e-mail.");
  formStatus("f1", 58, "12:00", "Integration completed", "IOT confirmed the integration.");
  formStatus("f1", 55, "09:30", "OC Printed", "Operation card printed and handed to the driver.");
  form("f2", 60, "007-09-152", DRIVER_OF["007-09-152"]);
  formStatus("f2", 59, "10:00", "Sent to IOT", "");
  formStatus("f2", 52, "13:00", "Integration completed", "");
  form("f3", 54, "007-11-226", DRIVER_OF["007-02-094"]);
  formStatus("f3", 53, "09:30", "Sent to IOT", "");
  form("f5", 49, "007-10-219", DRIVER_OF["007-12-345"]);
  form("f6", 20, "007-06-145", DRIVER_OF["007-10-219"]);
  formStatus("f6", 19, "10:00", "Sent to IOT", "Waiting for IOT to confirm the IMEI.");
  form("f4", 14, "007-02-094", DRIVER_OF["007-02-094"]);
  formStatus("f4", 13, "10:00", "Sent to IOT", "");
  formStatus("f4", 6, "12:00", "OC Printed", "Printed after IOT confirmed by phone.");
  form("f7", 2, "007-12-345", DRIVER_OF["007-12-345"]);

  // ---- notifications: everybody read everything 3 days ago (newer ones stay unread)
  on(T(3, "07:30"), "notifications read", async () => {
    for (const k of ["sys", "admin", "approver", "operator", "viewer", "tga"]) await call(AG[k], "post", "/api/admin/notifications/read", { json: {}, allow: [403] });
  });
}

// ------------------------------------------------------------------ main
async function main() {
  const t0 = Date.now();
  console.log(`Seeding the fictional manual dataset into schema ${ENV.SCHEMA} (test database)...`);
  const admin = db.createPool({ max: 1 });
  try {
    await admin.query(`DROP SCHEMA IF EXISTS ${ENV.SCHEMA} CASCADE`);
    await admin.query(`CREATE SCHEMA ${ENV.SCHEMA}`);
  } finally {
    await admin.end();
  }
  fs.rmSync(ENV.UPLOADS_ROOT, { recursive: true, force: true });
  fs.mkdirSync(ENV.UPLOADS_ROOT, { recursive: true });
  const pool = db.getPool();
  const cur = (await pool.query("SELECT current_schema() AS s")).rows[0].s;
  if (cur !== ENV.SCHEMA) throw new Error("search_path is not the manual schema");
  await migrator.migrateUp({ pool, migrationsDir: config.paths.migrationsDir, appliedBy: "manual-seed" });
  await loadWarpColumns();
  googleAuth.setFetchForTesting(ENV.fakeGoogleFetch(googleAuth.SHEETS_SCOPE, () => STATE.sheet || []));
  app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });

  for (const u of USERS) u.password = `${crypto.randomBytes(9).toString("base64url")}-Mn7!`;
  const usersAt = T(73, "08:00");
  const c0 = await clock();
  for (const u of USERS) {
    const hash = await hashPassword(u.password);
    const { rows } = await pool.query("INSERT INTO users (email, display_name, password_hash, must_change_password, is_active) VALUES ($1, $2, $3, false, true) RETURNING id", [u.email, u.name, hash]);
    await pool.query("INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = $2", [rows[0].id, u.role]);
  }
  await warp(c0, usersAt);
  for (const u of USERS) AG[u.key] = await signIn(u);
  console.log("Accounts created. Running the story (about 300 steps)...");

  defineStory();
  const done = await runEvents();

  // Dates the app sets to "today" in a reversal: put them on the (back-dated) day of the change.
  await pool.query("UPDATE installations SET removed_on = (removed_at AT TIME ZONE 'Asia/Riyadh')::date WHERE removal_source = 'reversal' AND removed_at IS NOT NULL");

  // Fresh sign-ins (the Users screen shows today's sign-in) and the accounts file.
  for (const u of USERS) AG[u.key] = await signIn(u);
  const accounts = {
    note: "Fictional demo accounts for the user-manual screenshots (schema its_manual in the local *_test database). Do not reuse these passwords anywhere.",
    baseUrl: `http://127.0.0.1:${ENV.PORT}`,
    accounts: USERS.map((u) => ({ email: u.email, role: u.role, displayName: u.name, password: u.password, ...(u.note ? { note: u.note } : {}) })),
    technician: { key: TECH_KEY, path: `/t/#k=${TECH_KEY}`, url: `http://127.0.0.1:${ENV.PORT}/t/#k=${TECH_KEY}` },
  };
  fs.writeFileSync(ENV.ACCOUNTS_FILE, JSON.stringify(accounts, null, 2), "utf8");
  fs.writeFileSync(ENV.GOOGLE_FILE, JSON.stringify({ integrationKey: INTEGRATION_KEY, sheet: STATE.sheet }), "utf8");

  const count = async (sql) => (await one(sql)).n;
  const summary = {
    assets: await count("SELECT count(*)::int AS n FROM assets"),
    transactions: await count("SELECT count(*)::int AS n FROM transactions"),
    pending: await count("SELECT count(*)::int AS n FROM transactions WHERE status = 'pending'"),
    rejected: await count("SELECT count(*)::int AS n FROM transactions WHERE status = 'rejected'"),
    fmsWaiting: await count("SELECT count(*)::int AS n FROM fms_tasks WHERE status = 'waiting'"),
    auditEntries: await count("SELECT count(*)::int AS n FROM audit_logs"),
  };
  console.log(`Done: ${done}/${EVENTS.length} steps in ${Math.round((Date.now() - t0) / 1000)} s.`, JSON.stringify(summary));
  if (failures.length) {
    console.log(`${failures.length} step(s) failed:`);
    for (const f of failures) console.log(`  - ${f}`);
  }
  console.log(`Accounts and the technician link were written to ${ENV.ACCOUNTS_FILE} (not printed).`);
  await db.closePool();
  process.exitCode = failures.length ? 2 : 0;
}

main().catch(async (err) => {
  console.error("Seed failed:", err.message);
  try {
    await db.closePool();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
