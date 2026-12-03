"use strict";

const crypto = require("node:crypto");
const readXlsxFile = require("read-excel-file/node").default;
const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const consumption = require("./consumption.service");
const { digitCell, shown, normalizeMsisdn } = require("./simImport.service");
const { buildWorkbook } = require("../utils/xlsxWriter");

/**
 * Legacy data (Sprint 8, go-live): the history kept in the old "Installations Tracking"
 * workbook that had nowhere to go in Sprints 2-7. The current inventory, assets and
 * installations were already loaded from their own files; this brings in:
 *
 *   cancelled_sims        sheet "CANCELLED SIMs" (GPS and Dashcam blocks) -> legacy_cancelled_sims.
 *                         A SIM that is in the inventory is left alone (exception row).
 *   installation_dates    sheets "GPS Record" / "Dashcam Record" -> installed_on of the CURRENT
 *                         installation of the same device on the same asset, only where the
 *                         system has no date. A different date in the system is kept (exception).
 *   repeat_installations  sheet "Repetitive Installations" (1st...5th GPS installation date)
 *                         -> legacy_installation_dates, shown on the asset profile.
 *   consumption           chosen weekly blocks of "SIM Data Consumption", each with its
 *                         "usage till" date, stored as ordinary consumption imports.
 *   old_private_sims      sheet "Old Private GPS SIMs": report only (which are not in the inventory).
 *
 * Nothing is written by preview(). apply() runs in one transaction and is safe to repeat:
 * what is already there is counted as "already imported", never duplicated or overwritten.
 */

const MAX_BYTES = 20 * 1024 * 1024;
const SECTIONS = ["cancelled_sims", "installation_dates", "repeat_installations", "consumption"];
const SECTION_LABEL = {
  cancelled_sims: "Cancelled SIMs",
  installation_dates: "Installation dates",
  repeat_installations: "Repetitive installations",
  consumption: "Weekly consumption",
  old_private_sims: "Old Private GPS SIMs",
};
const SHEET = {
  cancelled: "cancelled sims",
  gpsRecord: "gps record",
  dashcamRecord: "dashcam record",
  repetitive: "repetitive installations",
  consumption: "sim data consumption",
  oldPrivate: "old private gps sims",
};
const MAX_EXCEPTIONS = 20000;

const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s_]+/g, " ");
const keyOf = (s) => String(s || "").replace(/\s+/g, "").toUpperCase();
const isoDay = (d) => d.toISOString().slice(0, 10);
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const ymd = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? isoDay(dt) : null;
};

/** A date cell: a real date, an Excel serial number or text YYYY-MM-DD / DD/MM/YYYY. */
function dayOf(v) {
  if (v === null || v === undefined) return { value: null };
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return { error: "Not a valid date" };
    if (v.getUTCFullYear() < 1950) return { value: null }; // Excel's "zero" date
    return checkDay(isoDay(v));
  }
  if (typeof v === "number") {
    if (v < 1) return { value: null };
    if (v < 18264 || v > 73051) return { error: "Not a valid date" };
    return checkDay(isoDay(new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000)));
  }
  const s = String(v).trim();
  if (!s || /^[-–—\s.]*$/.test(s)) return { value: null };
  let m;
  let out = null;
  const mon = (t) => MONTHS[String(t).slice(0, 3).toLowerCase()];
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) out = ymd(+m[1], +m[2], +m[3]);
  else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) out = ymd(+m[3], +m[2], +m[1]);
  // Typed in the old workbook: "July 26 , 2026", "1 Sep , 2026", "28-Oct.2026".
  else if ((m = s.match(/^([a-z]{3,9})\.?\s*(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})$/i)) && mon(m[1])) out = ymd(+m[3], mon(m[1]), +m[2]);
  else if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-/.]*([a-z]{3,9})[\s\-/.,]*(\d{4})$/i)) && mon(m[2])) out = ymd(+m[3], mon(m[2]), +m[1]);
  return out ? checkDay(out) : { error: `"${s.slice(0, 30)}" is not a date` };
}
function checkDay(d) {
  if (d < "2000-01-01") return { error: "Date is before the year 2000" };
  if (d > isoDay(new Date(Date.now() + 86400000))) return { error: "Date is in the future" };
  return { value: d };
}

/** The last date written in a block label, e.g. "Usage till 14-Nov-2026", "28 SEP 2026 TO 03 OCT 2026". */
function proposeTill(...texts) {
  for (const t of texts) {
    const s = String(t || "");
    const p = consumption.periodFromName(s);
    if (p) return p.till;
    const named = [...s.matchAll(/(\d{1,2})(?:st|nd|rd|th)?[\s\-/.]*([a-z]{3})[a-z]*[\s\-/.,]*(\d{4})/gi)]
      .map((m) => (MONTHS[m[2].toLowerCase()] ? ymd(+m[3], MONTHS[m[2].toLowerCase()], +m[1]) : null))
      .filter(Boolean);
    if (named.length) return named[named.length - 1];
    const numeric = [...s.matchAll(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/g)].map((m) => ymd(+m[3], +m[2], +m[1])).filter(Boolean);
    if (numeric.length) return numeric[numeric.length - 1];
  }
  // No year written ("WEEK 2 Mar 8TH", "June 3rd", "28-09 > 10-10"): the latest such date that is not in the future.
  for (const t of texts) {
    const s = String(t || "");
    const md = [...s.matchAll(/\b([a-z]{3,10})\s*(\d{1,2})(?:st|nd|rd|th)?\b/gi)].filter((m) => MONTHS[m[1].slice(0, 3).toLowerCase()]).map((m) => [MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]]);
    const dm = [...s.matchAll(/\b(\d{1,2})[-/.](\d{1,2})\b(?![-/.]\d)/g)].map((m) => [+m[2], +m[1]]);
    const last = (md.length ? md : dm).pop();
    if (last) {
      const today = isoDay(new Date());
      const y = Number(today.slice(0, 4));
      const d = [y, y - 1].map((yy) => ymd(yy, last[0], last[1])).find((x) => x && x <= today);
      if (d) return d;
    }
  }
  return null;
}

// ------------------------------------------------------------------ reading
async function readWorkbook(buffer) {
  if (!buffer || buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw AppError.validation([{ field: "file", message: "The file is not an Excel workbook (.xlsx)" }]);
  }
  if (buffer.length > MAX_BYTES) throw AppError.payloadTooLarge("The file is larger than 20 MB");
  let sheets;
  try {
    sheets = await readXlsxFile(buffer);
  } catch {
    throw AppError.validation([{ field: "file", message: "The Excel file could not be read" }]);
  }
  const byName = new Map(sheets.map((s) => [norm(s.sheet), s]));
  const found = Object.fromEntries(Object.entries(SHEET).map(([k, n]) => [k, byName.get(n) || null]));
  if (!Object.values(found).some(Boolean)) {
    throw AppError.validation([{ field: "file", message: "This is not the old Installations Tracking workbook: none of its sheets were found" }]);
  }
  return { found, sha: crypto.createHash("sha256").update(buffer).digest("hex") };
}

const headerRowOf = (data, test, max = 6) => data.slice(0, max).findIndex((row) => (row || []).some((c) => test(norm(c))));
const colOf = (header, test, from = 0, to = header.length) => {
  for (let i = from; i < to; i++) if (test(norm(header[i]))) return i;
  return -1;
};

// ------------------------------------------------------------------ system state
async function loadContext(c) {
  // One after another: inside apply() these run on the transaction's single client.
  const run = async (list) => {
    const out = [];
    for (const [sql, params] of list) out.push(await c.query(sql, params));
    return out;
  };
  const [sims, legacySims, devices, installs, assets, legacyDates, imports] = await run([
    ["SELECT iccid, profile, status FROM sim_cards"],
    ["SELECT iccid FROM legacy_cancelled_sims"],
    ["SELECT imei FROM devices WHERE imei IS NOT NULL"],
    [
      `SELECT i.id, i.device_type, to_char(i.installed_on, 'YYYY-MM-DD') AS installed_on, v.imei, a.asset_no
         FROM installations i JOIN devices v ON v.id = i.device_id JOIN assets a ON a.id = i.asset_id
        WHERE i.removed_at IS NULL AND v.imei IS NOT NULL`,
    ],
    ["SELECT id, asset_no FROM assets"],
    ["SELECT asset_key, device_type, seq FROM legacy_installation_dates"],
    ["SELECT usage_till::text AS till, file_sha256 FROM sim_consumption_imports WHERE status = 'active'"],
  ]);
  return {
    sims: new Map(sims.rows.map((r) => [r.iccid, r])),
    legacySims: new Set(legacySims.rows.map((r) => r.iccid)),
    devices: new Set(devices.rows.map((r) => r.imei)),
    installs: new Map(installs.rows.map((r) => [`${r.device_type}:${r.imei}`, r])),
    assets: new Map(assets.rows.map((r) => [keyOf(r.asset_no), r.id])),
    legacyDates: new Set(legacyDates.rows.map((r) => `${r.asset_key}:${r.device_type}:${r.seq}`)),
    importTills: new Set(imports.rows.map((r) => r.till)),
    importShas: new Set(imports.rows.map((r) => r.file_sha256)),
  };
}

// ------------------------------------------------------------------ sections
function planCancelled(sheet, ctx, ex) {
  const out = { found: Boolean(sheet), rows: 0, toAdd: [], alreadyImported: 0, inInventory: 0, invalid: 0, duplicates: 0 };
  if (!sheet) return out;
  const data = sheet.data || [];
  const h = headerRowOf(data, (v) => v === "sim card");
  if (h === -1) {
    ex("cancelled_sims", sheet.sheet, null, "", "No “SIM Card” header row found; the sheet was skipped");
    return out;
  }
  const header = data[h];
  const labels = h > 0 ? data[h - 1] || [] : [];
  const starts = header.map((v, i) => (norm(v) === "sim card" ? i : -1)).filter((i) => i !== -1);
  const seen = new Map();
  starts.forEach((start, b) => {
    const end = b + 1 < starts.length ? starts[b + 1] : header.length;
    // The block title ("GPS SIM", "DASHCAM SIM") is above the "#" column just before "SIM Card".
    const from = b === 0 ? 0 : starts[b - 1] + 1;
    const label = labels.slice(from, start + 1).filter((v) => v !== null && v !== undefined).map(String).join(" ");
    const category = /dash/i.test(label) ? "dashcam" : "gps";
    const col = (test) => colOf(header, test, start, end);
    const ci = {
      msisdn: col((v) => v === "sim no" || v === "sim no." || v === "msisdn"),
      type: col((v) => v === "sim type"),
      profile: col((v) => v === "service profile"),
      providerStatus: col((v) => v === "sim status"),
      activated: col((v) => /activat/.test(v)),
      note: col((v) => v === "status"),
      comment: col((v) => v === "comment" || v === "comments" || v === "remarks"),
    };
    const cell = (row, k) => (ci[k] === -1 ? null : row[ci[k]]);
    data.slice(h + 1).forEach((row, i) => {
      if (!row) return;
      const rowNo = h + 2 + i;
      const ic = digitCell(row[start], "ICCID");
      if (!ic.value && !ic.error) return; // empty row of this block
      out.rows += 1;
      if (ic.error || !/^\d{18,20}$/.test(ic.value)) {
        out.invalid += 1;
        return void ex("cancelled_sims", sheet.sheet, rowNo, shown(row[start]), ic.error || "ICCID must be 18–20 digits");
      }
      if (seen.has(ic.value)) {
        out.duplicates += 1;
        return void ex("cancelled_sims", sheet.sheet, rowNo, ic.value, `Duplicate of row ${seen.get(ic.value)}`);
      }
      seen.set(ic.value, rowNo);
      const inv = ctx.sims.get(ic.value);
      if (inv) {
        out.inInventory += 1;
        return void ex("cancelled_sims", sheet.sheet, rowNo, ic.value, `In the SIM inventory (${inv.profile} / ${inv.status}): left as it is, not added as cancelled`);
      }
      if (ctx.legacySims.has(ic.value)) return void (out.alreadyImported += 1);
      const ms = digitCell(cell(row, "msisdn"), "SIM No");
      const msisdn = ms.value ? normalizeMsisdn(ms.value) : null;
      const act = dayOf(cell(row, "activated"));
      const text = (k, n) => shown(cell(row, k)).slice(0, n) || null;
      out.toAdd.push({
        iccid: ic.value, msisdn: msisdn && /^\d{9,15}$/.test(msisdn) ? msisdn : null, category, row: rowNo,
        simType: text("type", 40), profile: text("profile", 60), providerStatus: text("providerStatus", 30),
        activatedOn: act.value || null, note: text("note", 500), comment: text("comment", 500),
      });
    });
  });
  out.byCategory = { gps: out.toAdd.filter((x) => x.category === "gps").length, dashcam: out.toAdd.filter((x) => x.category === "dashcam").length };
  return out;
}

function planDates(sheet, type, ctx, ex) {
  const out = { found: Boolean(sheet), rows: 0, toFill: [], sameDate: 0, conflicts: 0, unknownDevices: 0, notInstalledNow: 0, assetDiffers: 0, invalidDates: 0, otherDateKept: 0 };
  if (!sheet) return out;
  const data = sheet.data || [];
  const imeiTest = (v) => v === "imei" || v === "d imei" || v === "gps imei" || v === "dashcam imei";
  const h = headerRowOf(data, imeiTest);
  if (h === -1) {
    ex("installation_dates", sheet.sheet, null, "", "No IMEI header row found; the sheet was skipped");
    return out;
  }
  const header = data[h];
  const ci = { imei: colOf(header, imeiTest), date: colOf(header, (v) => /^instal\w* date$/.test(v)), asset: colOf(header, (v) => /^asset no\.?$/.test(v)) };
  if (ci.date === -1 || ci.asset === -1) {
    ex("installation_dates", sheet.sheet, null, "", "The Installation Date or Asset No. column is missing; the sheet was skipped");
    return out;
  }
  const byImei = new Map();
  data.slice(h + 1).forEach((row, i) => {
    if (!row) return;
    const rowNo = h + 2 + i;
    const im = digitCell(row[ci.imei], "IMEI");
    if (!im.value || im.error || !/^\d{15}$/.test(im.value)) return; // rows without a device number carry no date to bring in
    const d = dayOf(row[ci.date]);
    if (!d.value && !d.error) return;
    out.rows += 1;
    if (d.error) {
      out.invalidDates += 1;
      return void ex("installation_dates", sheet.sheet, rowNo, im.value, `Installation date: ${d.error}`);
    }
    if (!byImei.has(im.value)) byImei.set(im.value, []);
    byImei.get(im.value).push({ row: rowNo, date: d.value, assetNo: shown(row[ci.asset]) });
  });
  for (const [imei, list] of byImei) {
    const inst = ctx.installs.get(`${type}:${imei}`);
    if (!inst) {
      if (ctx.devices.has(imei)) out.notInstalledNow += 1;
      else {
        out.unknownDevices += 1;
        ex("installation_dates", sheet.sheet, list[0].row, imei, "Device not in the system");
      }
      continue;
    }
    const same = list.filter((x) => keyOf(x.assetNo) === keyOf(inst.asset_no));
    if (!same.length) {
      if (!inst.installed_on) {
        out.assetDiffers += 1;
        ex("installation_dates", sheet.sheet, list[0].row, imei, `Installed on ${inst.asset_no} in the system, the workbook says ${list[0].assetNo || "no asset"}: date not used`);
      } else out.otherDateKept += 1;
      continue;
    }
    const latest = same.map((x) => x.date).sort().pop();
    if (!inst.installed_on) {
      out.toFill.push({ installationId: inst.id, imei, assetNo: inst.asset_no, date: latest, row: same[0].row });
    } else if (same.some((x) => x.date === inst.installed_on)) {
      out.sameDate += 1;
    } else {
      out.conflicts += 1;
      ex("installation_dates", sheet.sheet, same[0].row, imei, `${inst.asset_no}: the system date ${inst.installed_on} is kept; the workbook says ${latest}`);
    }
  }
  return out;
}

function planRepeat(sheet, ctx, ex) {
  const out = { found: Boolean(sheet), assets: 0, toAdd: [], alreadyImported: 0, unknownAssets: 0, invalidDates: 0 };
  if (!sheet) return out;
  const data = sheet.data || [];
  const h = headerRowOf(data, (v) => /^asset no\.?$/.test(v));
  if (h === -1) {
    ex("repeat_installations", sheet.sheet, null, "", "No “Asset No.” header row found; the sheet was skipped");
    return out;
  }
  const header = data[h];
  const assetCol = colOf(header, (v) => /^asset no\.?$/.test(v));
  const dateCols = header
    .map((v, i) => {
      const m = norm(v).match(/^(\d+)(?:st|nd|rd|th) (gps|dashcam) installation date$/);
      return m ? { i, seq: Number(m[1]), type: m[2] } : null;
    })
    .filter(Boolean);
  data.slice(h + 1).forEach((row, i) => {
    if (!row) return;
    const rowNo = h + 2 + i;
    const assetNo = shown(row[assetCol]).slice(0, 40);
    if (!assetNo) return;
    out.assets += 1;
    const key = keyOf(assetNo);
    const assetId = ctx.assets.get(key) || null;
    if (!assetId) {
      out.unknownAssets += 1;
      ex("repeat_installations", sheet.sheet, rowNo, assetNo, "Asset not in the Assets module: dates kept by asset number");
    }
    for (const dc of dateCols) {
      const d = dayOf(row[dc.i]);
      if (d.error) {
        out.invalidDates += 1;
        ex("repeat_installations", sheet.sheet, rowNo, assetNo, `${shown(header[dc.i])}: ${d.error}`);
        continue;
      }
      if (!d.value) continue;
      if (ctx.legacyDates.has(`${key}:${dc.type}:${dc.seq}`)) {
        out.alreadyImported += 1;
        continue;
      }
      out.toAdd.push({ assetNo, key, assetId, type: dc.type, seq: dc.seq, date: d.value, row: rowNo });
    }
  });
  return out;
}

/** The weekly blocks side by side in "SIM Data Consumption": a label above, an ICCID / usage header below. */
function consumptionBlocks(sheet, fileSha, ctx) {
  if (!sheet) return [];
  const data = sheet.data || [];
  const h = headerRowOf(data, (v) => consumption.COLUMNS.iccid.includes(v));
  if (h < 1) return [];
  const labels = data[h - 1] || [];
  const starts = labels.map((v, i) => (v !== null && v !== undefined && String(v).trim() ? i : -1)).filter((i) => i !== -1);
  return starts.map((start, b) => {
    const end = b + 1 < starts.length ? starts[b + 1] : Math.max(labels.length, (data[h] || []).length);
    const label = String(labels[start]).trim().slice(0, 120);
    const sub = data.map((row) => (row || []).slice(start, end));
    const header = sub[h].map(norm);
    const usageAt = consumption.usageIndex(header);
    const hasIccid = header.some((v) => consumption.COLUMNS.iccid.includes(v));
    const sha = crypto.createHash("sha256").update(`${fileSha}|${start}|${label}`).digest("hex");
    const block = { index: start, label, importable: false, reason: null, proposedTill: null, rows: 0, invalid: 0, duplicates: 0, matched: 0, unmatched: 0, alreadyImported: ctx.importShas.has(sha), sha };
    if (!hasIccid) return { ...block, reason: "No ICCID column" };
    if (usageAt === -1) return { ...block, reason: "No usage (MB) column" };
    const parsed = consumption.parseData(sub, `${sheet.sheet} · ${label}`);
    const matched = parsed.rows.filter((r) => ctx.sims.has(r.iccid)).length;
    return {
      ...block, importable: true, parsed,
      proposedTill: proposeTill(label, String(sub[h][usageAt] || "")),
      rows: parsed.rows.length, invalid: parsed.invalid.length, duplicates: parsed.duplicates.length, matched, unmatched: parsed.rows.length - matched,
    };
  });
}

function planOldPrivate(sheet, ctx, ex) {
  const out = { found: Boolean(sheet), rows: 0, inInventory: 0, notInInventory: 0, invalid: 0, byStatus: {} };
  if (!sheet) return out;
  const data = sheet.data || [];
  const h = headerRowOf(data, (v) => v === "sim serial" || v === "iccid" || v === "sim card");
  if (h === -1) return out;
  const col = colOf(data[h], (v) => v === "sim serial" || v === "iccid" || v === "sim card");
  data.slice(h + 1).forEach((row, i) => {
    if (!row) return;
    const ic = digitCell(row[col], "ICCID");
    if (!ic.value && !ic.error) return;
    out.rows += 1;
    if (ic.error || !/^\d{18,20}$/.test(ic.value)) {
      out.invalid += 1;
      return void ex("old_private_sims", sheet.sheet, h + 2 + i, shown(row[col]), ic.error || "ICCID must be 18–20 digits");
    }
    const s = ctx.sims.get(ic.value);
    if (s) {
      out.inInventory += 1;
      const k = `${s.profile} / ${s.status}`;
      out.byStatus[k] = (out.byStatus[k] || 0) + 1;
    } else {
      out.notInInventory += 1;
      ex("old_private_sims", sheet.sheet, h + 2 + i, ic.value, "Not in the SIM inventory (report only: nothing is imported from this sheet)");
    }
  });
  return out;
}

async function buildPlan(c, buffer) {
  const wb = await readWorkbook(buffer);
  const ctx = await loadContext(c);
  const exceptions = [];
  const ex = (section, sheet, row, key, reason) => {
    if (exceptions.length < MAX_EXCEPTIONS) exceptions.push({ section, sheet, row, key: String(key || ""), reason });
  };
  const f = wb.found;
  return {
    sha: wb.sha,
    ctx,
    exceptions,
    cancelled: planCancelled(f.cancelled, ctx, ex),
    gpsDates: planDates(f.gpsRecord, "gps", ctx, ex),
    dashcamDates: planDates(f.dashcamRecord, "dashcam", ctx, ex),
    repeat: planRepeat(f.repetitive, ctx, ex),
    blocks: consumptionBlocks(f.consumption, wb.sha, ctx),
    oldPrivate: planOldPrivate(f.oldPrivate, ctx, ex),
    sheets: Object.fromEntries(Object.entries(f).map(([k, s]) => [k, s ? s.sheet : null])),
  };
}

const dateCounts = (d) => ({ found: d.found, rows: d.rows, toFill: d.toFill.length, sameDate: d.sameDate, conflicts: d.conflicts, unknownDevices: d.unknownDevices, notInstalledNow: d.notInstalledNow, assetDiffers: d.assetDiffers, otherDateKept: d.otherDateKept, invalidDates: d.invalidDates });
const blockDto = (b) => ({
  index: b.index, label: b.label, importable: b.importable, reason: b.reason, proposedTill: b.proposedTill,
  rows: b.rows, matched: b.matched, unmatched: b.unmatched, invalid: b.invalid, duplicates: b.duplicates, alreadyImported: b.alreadyImported,
});

function summaryOf(p) {
  const c = p.cancelled;
  const r = p.repeat;
  return {
    sheets: p.sheets,
    cancelled_sims: { found: c.found, rows: c.rows, toAdd: c.toAdd.length, byCategory: c.byCategory || { gps: 0, dashcam: 0 }, alreadyImported: c.alreadyImported, inInventory: c.inInventory, invalid: c.invalid, duplicates: c.duplicates },
    installation_dates: { gps: dateCounts(p.gpsDates), dashcam: dateCounts(p.dashcamDates) },
    repeat_installations: { found: r.found, assets: r.assets, toAdd: r.toAdd.length, alreadyImported: r.alreadyImported, unknownAssets: r.unknownAssets, invalidDates: r.invalidDates },
    consumption: { found: Boolean(p.sheets.consumption), blocks: p.blocks.map(blockDto) },
    old_private_sims: { ...p.oldPrivate },
  };
}

function countBySection(exceptions) {
  const out = {};
  for (const e of exceptions) out[e.section] = (out[e.section] || 0) + 1;
  return out;
}

/** Check the workbook against the system; nothing is written. */
async function preview({ buffer, fileName }) {
  const p = await buildPlan(db, buffer);
  const shownPer = {};
  const sample = p.exceptions.filter((e) => (shownPer[e.section] = (shownPer[e.section] || 0) + 1) <= 200);
  return { fileName: String(fileName || "").slice(0, 200), ...summaryOf(p), exceptionCounts: countBySection(p.exceptions), exceptions: sample, sections: SECTIONS, sectionLabels: SECTION_LABEL };
}

/** Full exception report of a check (no run yet) as an Excel file. */
async function previewReport({ buffer, fileName }) {
  const p = await buildPlan(db, buffer);
  return reportWorkbook({ fileName, at: new Date(), summary: summaryOf(p), exceptions: p.exceptions, applied: false });
}

function parseOptions(opts) {
  const o = opts || {};
  const sections = Array.isArray(o.sections) ? [...new Set(o.sections.map(String))].filter((s) => SECTIONS.includes(s)) : [];
  const blocks = Array.isArray(o.blocks)
    ? o.blocks.slice(0, 100).map((b) => ({ index: Number(b && b.index), usageTill: String((b && b.usageTill) || "").trim() }))
    : [];
  if (blocks.some((b) => !Number.isInteger(b.index) || b.index < 0)) throw AppError.validation([{ field: "blocks", message: "Unknown consumption block" }]);
  if (blocks.length && !sections.includes("consumption")) sections.push("consumption");
  if (sections.includes("consumption") && !blocks.length) throw AppError.validation([{ field: "blocks", message: "Choose at least one weekly consumption block, or untick Weekly consumption" }]);
  if (!sections.length) throw AppError.validation([{ field: "sections", message: "Choose at least one thing to import" }]);
  const tills = new Set();
  for (const b of blocks) {
    try {
      b.usageTill = consumption.checkUsageTill(b.usageTill);
    } catch {
      throw AppError.validation([{ field: "blocks", message: `Give a valid “usage till” date (YYYY-MM-DD) for every chosen consumption block` }]);
    }
    if (tills.has(b.usageTill)) throw AppError.validation([{ field: "blocks", message: `Two chosen blocks have the same “usage till” date (${b.usageTill})` }]);
    tills.add(b.usageTill);
  }
  return { sections, blocks };
}

async function insertChunks(c, rows, width, sqlHead, toParams, conflict = "") {
  for (let i = 0; i < rows.length; i += 400) {
    const part = rows.slice(i, i + 400);
    const params = [];
    const values = part.map((r, j) => {
      params.push(...toParams(r));
      return `(${Array.from({ length: width }, (_, k) => `$${j * width + k + 1}`).join(", ")})`;
    });
    await c.query(`${sqlHead} VALUES ${values.join(", ")} ${conflict}`, params);
  }
}

/** Import the chosen sections in one transaction, log the run and return it. */
async function apply(principal, { buffer, fileName, options }, requestId) {
  const { sections, blocks } = parseOptions(options);
  const name = String(fileName || "Legacy workbook.xlsx").replace(/[\\/\r\n]/g, "_").slice(0, 200);
  return db.withTransaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('legacy_import'))");
    const p = await buildPlan(c, buffer);
    const run = (await c.query(
      "INSERT INTO legacy_import_runs (file_name, file_sha256, sections, imported_by_user_id) VALUES ($1, $2, $3, $4) RETURNING id, imported_at",
      [name, p.sha, sections, principal.userId]
    )).rows[0];
    const done = {};
    const ex = (section, sheet, row, key, reason) => {
      if (p.exceptions.length < MAX_EXCEPTIONS) p.exceptions.push({ section, sheet, row, key: String(key || ""), reason });
    };

    if (sections.includes("cancelled_sims")) {
      const rows = p.cancelled.toAdd;
      await insertChunks(c, rows, 12,
        `INSERT INTO legacy_cancelled_sims (iccid, msisdn, sim_category, sim_type, service_profile, provider_status, activated_on, removal_note, comment, source_row, run_id, created_at)`,
        (r) => [r.iccid, r.msisdn, r.category, r.simType, r.profile, r.providerStatus, r.activatedOn, r.note, r.comment, r.row, run.id, run.imported_at],
        "ON CONFLICT (iccid) DO NOTHING");
      done.cancelled_sims = { added: rows.length, gps: p.cancelled.byCategory.gps, dashcam: p.cancelled.byCategory.dashcam };
    }

    if (sections.includes("installation_dates")) {
      const fills = [...p.gpsDates.toFill, ...p.dashcamDates.toFill];
      let filled = 0;
      if (fills.length) {
        const res = await c.query(
          `UPDATE installations i SET installed_on = x.d::date, updated_at = now()
             FROM unnest($1::uuid[], $2::text[]) AS x(id, d)
            WHERE i.id = x.id AND i.installed_on IS NULL AND i.removed_at IS NULL`,
          [fills.map((f) => f.installationId), fills.map((f) => f.date)]
        );
        filled = res.rowCount;
      }
      done.installation_dates = { filled, gps: p.gpsDates.toFill.length, dashcam: p.dashcamDates.toFill.length, items: fills.slice(0, 500).map((f) => ({ assetNo: f.assetNo, imei: f.imei, date: f.date })) };
    }

    if (sections.includes("repeat_installations")) {
      const rows = p.repeat.toAdd;
      await insertChunks(c, rows, 7,
        "INSERT INTO legacy_installation_dates (asset_no, asset_key, asset_id, device_type, seq, installed_on, run_id)",
        (r) => [r.assetNo, r.key, r.assetId, r.type, r.seq, r.date, run.id],
        "ON CONFLICT (asset_key, device_type, seq) DO NOTHING");
      done.repeat_installations = { added: rows.length, assets: new Set(rows.map((r) => r.key)).size };
    }

    if (sections.includes("consumption")) {
      const byIndex = new Map(p.blocks.map((b) => [b.index, b]));
      const results = [];
      for (const choice of [...blocks].sort((a, b) => (a.usageTill < b.usageTill ? -1 : 1))) {
        const b = byIndex.get(choice.index);
        const sheetName = p.sheets.consumption || "SIM Data Consumption";
        if (!b) throw AppError.validation([{ field: "blocks", message: "A chosen consumption block is not in this workbook" }]);
        const skip = (reason) => {
          ex("consumption", sheetName, null, b.label, reason);
          results.push({ label: b.label, usageTill: choice.usageTill, imported: false, reason });
        };
        if (!b.importable) { skip(`Not imported: ${b.reason}`); continue; }
        if (b.alreadyImported) { skip("Not imported: this block was already imported"); continue; }
        if (p.ctx.importTills.has(choice.usageTill)) { skip(`Not imported: a consumption file for usage till ${choice.usageTill} is already in the system`); continue; }
        if (!b.matched) { skip("Not imported: no ICCID in this block is in the SIM inventory"); continue; }
        const r = await consumption.importParsed(c, principal, {
          parsed: b.parsed, sha: b.sha, name: `Legacy workbook · ${b.label}`.slice(0, 200), till: choice.usageTill, notify: false, action: "consumption.legacy_imported",
        }, requestId);
        p.ctx.importTills.add(choice.usageTill);
        results.push({ label: b.label, usageTill: choice.usageTill, imported: true, importId: r.importId, matched: r.matched, unmatched: r.unmatched, week: r.week });
      }
      done.consumption = { blocks: results, imported: results.filter((x) => x.imported).length };
    }

    const summary = { ...summaryOf(p), applied: done };
    await c.query("UPDATE legacy_import_runs SET summary = $2, exceptions = $3 WHERE id = $1", [run.id, JSON.stringify(summary), JSON.stringify(p.exceptions)]);
    await audit.record(c, {
      actor: audit.actorOf(principal), action: "legacy.imported", entityType: "legacy_import_run", entityId: run.id, entityLabel: name,
      after: { sections, applied: done, exceptions: p.exceptions.length }, requestId,
    });
    return { id: run.id, fileName: name, importedAt: run.imported_at, sections, applied: done, exceptionCounts: countBySection(p.exceptions) };
  });
}

// ------------------------------------------------------------------ runs and reports
async function runs() {
  const { rows } = await db.query(
    `SELECT r.id, r.file_name, r.sections, r.summary -> 'applied' AS applied, jsonb_array_length(r.exceptions) AS exceptions, r.imported_at, u.display_name AS by_name
       FROM legacy_import_runs r LEFT JOIN users u ON u.id = r.imported_by_user_id ORDER BY r.imported_at DESC LIMIT 30`
  );
  const [cancelled, dates] = await Promise.all([
    db.query("SELECT sim_category, count(*)::int AS n FROM legacy_cancelled_sims GROUP BY 1"),
    db.query("SELECT count(*)::int AS n, count(DISTINCT asset_key)::int AS assets FROM legacy_installation_dates"),
  ]);
  const cat = Object.fromEntries(cancelled.rows.map((r) => [r.sim_category, r.n]));
  return {
    totals: { cancelledGps: cat.gps || 0, cancelledDashcam: cat.dashcam || 0, repeatDates: dates.rows[0].n, repeatAssets: dates.rows[0].assets },
    runs: rows.map((r) => ({ id: r.id, fileName: r.file_name, sections: r.sections, applied: r.applied || {}, exceptions: r.exceptions, importedAt: r.imported_at, by: r.by_name })),
  };
}

async function runReport(id) {
  const { rows } = await db.query(
    "SELECT r.file_name, r.summary, r.exceptions, r.imported_at FROM legacy_import_runs r WHERE r.id = $1",
    [id]
  );
  if (!rows[0]) throw AppError.notFound("Import not found");
  const r = rows[0];
  return reportWorkbook({ fileName: r.file_name, at: r.imported_at, summary: r.summary, exceptions: r.exceptions, applied: true });
}

function reportWorkbook({ fileName, at, summary, exceptions, applied }) {
  const s = summary || {};
  const a = s.applied || {};
  const line = (section, item, n) => [SECTION_LABEL[section] || section, item, n === undefined || n === null ? "" : n];
  const lines = [["File", String(fileName || ""), ""], [applied ? "Imported" : "Checked (nothing imported)", new Date(at).toISOString().replace("T", " ").slice(0, 16) + " UTC", ""]];
  const cs = s.cancelled_sims || {};
  lines.push(line("cancelled_sims", "Rows read", cs.rows), line("cancelled_sims", "To add (not in the inventory)", cs.toAdd), line("cancelled_sims", "Already imported", cs.alreadyImported), line("cancelled_sims", "In the SIM inventory (left as they are)", cs.inInventory), line("cancelled_sims", "Invalid / duplicate rows", (cs.invalid || 0) + (cs.duplicates || 0)));
  if (a.cancelled_sims) lines.push(line("cancelled_sims", "Added in this import", a.cancelled_sims.added));
  for (const t of ["gps", "dashcam"]) {
    const d = (s.installation_dates || {})[t] || {};
    const L = t === "gps" ? "GPS" : "Dashcam";
    lines.push(line("installation_dates", `${L}: rows with a date`, d.rows), line("installation_dates", `${L}: blank dates to fill`, d.toFill), line("installation_dates", `${L}: same date already`, d.sameDate), line("installation_dates", `${L}: different date in the system (kept)`, d.conflicts), line("installation_dates", `${L}: device not in the system`, d.unknownDevices), line("installation_dates", `${L}: device not installed now`, d.notInstalledNow));
  }
  if (a.installation_dates) lines.push(line("installation_dates", "Filled in this import", a.installation_dates.filled));
  const rp = s.repeat_installations || {};
  lines.push(line("repeat_installations", "Assets", rp.assets), line("repeat_installations", "Dates to add", rp.toAdd), line("repeat_installations", "Already imported", rp.alreadyImported), line("repeat_installations", "Assets not in the Assets module", rp.unknownAssets));
  if (a.repeat_installations) lines.push(line("repeat_installations", "Added in this import", a.repeat_installations.added));
  for (const b of (s.consumption || {}).blocks || []) {
    lines.push(line("consumption", `${b.label}${b.importable ? "" : ` (${b.reason})`}`, b.rows));
  }
  for (const b of (a.consumption || {}).blocks || []) {
    lines.push(line("consumption", `Imported: ${b.label} as usage till ${b.usageTill}`, b.imported ? b.matched : b.reason));
  }
  const op = s.old_private_sims || {};
  lines.push(line("old_private_sims", "Rows read", op.rows), line("old_private_sims", "In the SIM inventory", op.inInventory), line("old_private_sims", "Not in the SIM inventory (report only)", op.notInInventory));
  return buildWorkbook([
    { name: "Summary", columns: [{ header: "Section", width: 26 }, { header: "Item", width: 60 }, { header: "Count", width: 12 }], rows: lines },
    {
      name: "Exceptions",
      columns: [{ header: "Section", width: 24 }, { header: "Sheet", width: 24 }, { header: "Row", width: 8 }, { header: "ICCID / IMEI / Asset", width: 24, kind: "text" }, { header: "Reason", width: 90 }],
      rows: (exceptions || []).map((e) => [SECTION_LABEL[e.section] || e.section, e.sheet || "", e.row || "", e.key || "", e.reason]),
    },
  ]);
}

// ------------------------------------------------------------------ cancelled before 4S-OMS
async function cancelledSims({ q = null, category = null, page = 1, pageSize = 50, all = false } = {}) {
  const where = [];
  const params = [];
  if (q) {
    params.push(`%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`);
    where.push(`(iccid ILIKE $${params.length} OR msisdn ILIKE $${params.length} OR removal_note ILIKE $${params.length} OR comment ILIKE $${params.length})`);
  }
  if (category) {
    params.push(category);
    where.push(`sim_category = $${params.length}`);
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = (await db.query(`SELECT count(*)::int AS n FROM legacy_cancelled_sims ${w}`, params)).rows[0].n;
  const limit = all ? 50000 : pageSize;
  const offset = all ? 0 : (page - 1) * pageSize;
  const { rows } = await db.query(
    `SELECT iccid, msisdn, sim_category, sim_type, service_profile, provider_status, to_char(activated_on, 'YYYY-MM-DD') AS activated_on, removal_note, comment
       FROM legacy_cancelled_sims ${w} ORDER BY sim_category DESC, source_row LIMIT ${limit} OFFSET ${offset}`,
    params
  );
  return {
    total, page, pageSize,
    items: rows.map((r) => ({ iccid: r.iccid, msisdn: r.msisdn, category: r.sim_category, simType: r.sim_type, serviceProfile: r.service_profile, providerStatus: r.provider_status, activatedOn: r.activated_on, note: r.removal_note, comment: r.comment })),
  };
}

module.exports = { preview, previewReport, apply, runs, runReport, cancelledSims, proposeTill, dayOf, SECTIONS };
