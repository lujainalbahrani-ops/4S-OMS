"use strict";

const crypto = require("node:crypto");
const readXlsxFile = require("read-excel-file/node").default;
const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");

/**
 * Installation sheet import (decisions 2 Dec 2026).
 *
 * One row per asset that has a GPS installed. Columns used (header row, any
 * order; the sheet's BQ FLEET, expiry and personal columns such as Iqama, name
 * and mobile are not read):
 *   Asset No. · Location/Dept · Badge No · Technician Name
 *   GPS Device · GPS Installation Date · GPS IMEI No · GPS SIM Serial · GPS SIM No
 *   Weight Sensor
 *   Dashcam · Dashcam Installation Date · Dashcam_IMEI No · Dashcam_Serial · A.I Camera No. · D_Sim ICCID · D_Sim MSISDN
 *
 * - The asset is found by its number; a number written with a suffix
 *   ("123-45-678 XYZ") is matched by the part before the space. Assets BQ FLEET
 *   does not have are added as "Not in BQ FLEET", as written.
 * - The GPS IMEI must be in the GPS inventory, otherwise the row is rejected (an
 *   asset is in the Assets module only with a GPS). Everything else that cannot
 *   be linked (SIM not in the SIM inventory, Dashcam not in inventory, a device or
 *   SIM listed on two assets) is left unlinked and listed, and the rest of the row
 *   is imported.
 * - Installed GPS units, Dashcams and AI cameras become Installed. A Dashcam whose
 *   serial was left for review gets the sheet's serial when it is unique.
 * - Department: the sheet's name, merged through department aliases; new names
 *   become departments. Driver: the badge, when it is an active BQ EMP employee.
 * - The import adds and updates; it never removes an installation, a weight
 *   sensor or a driver. A different GPS / Dashcam on an asset replaces the old one
 *   (kept as history; the old device goes back to Available stock).
 */

const COLUMNS = {
  assetNo: ["asset no.", "asset no", "asset number", "asset door no."],
  dept: ["location/dept", "department", "department / project", "location / dept"],
  badge: ["badge no", "badge no.", "badge", "bq-badge", "driver badge"],
  technician: ["technician name", "technician"],
  gpsDevice: ["gps device"],
  gpsDate: ["gps installation date"],
  gpsImei: ["gps imei no", "gps imei no.", "gps imei"],
  gpsIccid: ["gps sim serial", "gps sim iccid"],
  gpsMsisdn: ["gps sim no", "gps sim no.", "gps sim msisdn"],
  weight: ["weight sensor"],
  dashcam: ["dashcam"],
  dcDate: ["dashcam installation date"],
  dcImei: ["dashcam imei no", "dashcam imei no.", "dashcam imei", "d imei"],
  dcSerial: ["dashcam serial", "d serial"],
  ai: ["a.i camera no.", "a.i camera no", "ai camera no.", "ai camera no"],
  dcIccid: ["d sim iccid", "dashcam sim iccid"],
  dcMsisdn: ["d sim msisdn", "dashcam sim msisdn"],
};
// Shown in previews and the downloadable lists (identifiers only, never personal data).
const HEADERS = ["Asset No.", "GPS IMEI No", "GPS SIM Serial", "Dashcam_IMEI No", "A.I Camera No.", "D_Sim ICCID"];
const MAX_BYTES = 25 * 1024 * 1024;

const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s_]+/g, " ");
const shown = (v) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());
const yes = (v) => ["yes", "y", "installed", "true"].includes(norm(v));

/** Department key: lower case, single spaces, no spaces around "-". */
const deptKey = (v) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ").replace(/\s*-\s*/g, "-");
const deptDisplay = (v) => String(v ?? "").trim().replace(/\s+/g, " ").replace(/\s*-\s*/g, (m) => (/\s/.test(m) ? " - " : "-"));

function digits(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isSafeInteger(v) && v >= 0 ? String(v) : "LOST";
  const s = String(v).trim().replace(/[\s-]/g, "");
  return s || null;
}
const msisdnNorm = (d) => (d && /^8\d{11}$/.test(d) ? `966${d}` : d);

const iso = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
};
/** Installation date: date cell, Excel serial or DD/MM/YYYY / YYYY-MM-DD text. Bad or future -> null (noted). */
function dateCell(v) {
  if (v === null || v === undefined || shown(v) === "") return { value: null };
  let out = null;
  if (v instanceof Date) out = Number.isNaN(v.getTime()) || v.getUTCFullYear() < 2000 ? null : v.toISOString().slice(0, 10);
  else if (typeof v === "number") out = v > 36526 && v < 73051 ? new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000).toISOString().slice(0, 10) : null;
  else {
    const s = String(v).trim();
    let m;
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) out = iso(+m[1], +m[2], +m[3]);
    else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) out = iso(+m[3], +m[2], +m[1]);
  }
  if (!out || out > new Date().toISOString().slice(0, 10)) return { value: null, bad: true };
  return { value: out };
}

// ------------------------------------------------------------------- parse
async function parseWorkbook(buffer) {
  if (!buffer || buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw AppError.validation([{ field: "file", message: "The file is not an Excel workbook (.xlsx)" }]);
  }
  let sheets;
  try {
    sheets = await readXlsxFile(buffer);
  } catch {
    throw AppError.validation([{ field: "file", message: "The Excel file could not be read" }]);
  }
  for (const sheet of sheets) {
    const data = sheet.data || [];
    const headerIndex = data.slice(0, 10).findIndex((row) => (row || []).some((c) => COLUMNS.assetNo.includes(norm(c))) && (row || []).some((c) => COLUMNS.gpsImei.includes(norm(c))));
    if (headerIndex === -1) continue;
    const header = data[headerIndex].map(norm);
    const idx = {};
    for (const [k, names] of Object.entries(COLUMNS)) idx[k] = header.findIndex((h) => names.includes(h));
    const cell = (row, k) => (idx[k] === -1 ? null : row[idx[k]]);

    const rows = [];
    const rejected = [];
    data.slice(headerIndex + 1).forEach((row, i) => {
      const rowNo = headerIndex + 2 + i;
      if (!row) return;
      const raw = {
        asset: shown(cell(row, "assetNo")), gpsImei: digits(cell(row, "gpsImei")), gpsIccid: digits(cell(row, "gpsIccid")),
        dcImei: digits(cell(row, "dcImei")), ai: shown(cell(row, "ai")).replace(/\s+/g, "").toUpperCase() || null, dcIccid: digits(cell(row, "dcIccid")),
      };
      const values = [raw.asset, raw.gpsImei || "", raw.gpsIccid || "", raw.dcImei || "", raw.ai || "", raw.dcIccid || ""];
      if (!raw.asset && !raw.gpsImei) return; // blank or numbering-only rows
      const assetNo = raw.asset.replace(/\s+/g, " ").toUpperCase();
      if (!assetNo) return void rejected.push({ row: rowNo, values, reason: "Asset No. is empty" });
      if (!/^[A-Z0-9][A-Z0-9 /-]{0,39}$/.test(assetNo)) return void rejected.push({ row: rowNo, values, reason: "Asset No. has an unexpected format" });
      if (!raw.gpsImei) return void rejected.push({ row: rowNo, values, reason: "GPS IMEI No is empty (every asset on the sheet must have a GPS)" });
      if (!/^\d{15}$/.test(raw.gpsImei)) return void rejected.push({ row: rowNo, values, reason: "GPS IMEI No must be 15 digits" });
      const notes = [];
      const r = { row: rowNo, values, assetNo, gpsImei: raw.gpsImei, notes };
      const gd = dateCell(cell(row, "gpsDate"));
      if (gd.bad) notes.push("GPS Installation Date is not a valid date (left empty)");
      r.gpsDate = gd.value;
      r.gpsIccid = raw.gpsIccid && /^\d{18,20}$/.test(raw.gpsIccid) ? raw.gpsIccid : null;
      if (raw.gpsIccid && !r.gpsIccid) notes.push("GPS SIM Serial must be 18–20 digits (GPS installed without SIM)");
      r.gpsMsisdn = msisdnNorm(digits(cell(row, "gpsMsisdn")));
      r.weight = yes(cell(row, "weight"));
      const dcCol = norm(cell(row, "dashcam"));
      r.dashcam = null;
      if (dcCol === "yes") {
        if (!raw.dcImei) notes.push("Dashcam is Yes but Dashcam_IMEI No is empty (no Dashcam recorded)");
        else if (!/^\d{15}$/.test(raw.dcImei)) notes.push("Dashcam_IMEI No must be 15 digits (no Dashcam recorded)");
        else {
          const dd = dateCell(cell(row, "dcDate"));
          if (dd.bad) notes.push("Dashcam Installation Date is not a valid date (left empty)");
          const serial = shown(cell(row, "dcSerial")).replace(/\s+/g, "").toUpperCase() || null;
          r.dashcam = {
            imei: raw.dcImei,
            date: dd.value,
            serial: serial && /^[A-Z0-9-]{2,40}$/.test(serial) ? serial : null,
            ai: raw.ai,
            iccid: raw.dcIccid && /^\d{18,20}$/.test(raw.dcIccid) ? raw.dcIccid : null,
            msisdn: msisdnNorm(digits(cell(row, "dcMsisdn"))),
          };
          if (raw.dcIccid && !r.dashcam.iccid) notes.push("D_Sim ICCID must be 18–20 digits (Dashcam installed without SIM)");
        }
      } else if (raw.dcImei || raw.ai) {
        notes.push(`Dashcam column is "${shown(cell(row, "dashcam")) || "empty"}", so the Dashcam / AI camera details on this row are not recorded`);
      }
      r.dept = deptDisplay(cell(row, "dept")) || null;
      r.badge = shown(cell(row, "badge")).replace(/\.0$/, "") || null;
      r.technician = shown(cell(row, "technician")).replace(/\s+/g, " ").slice(0, 80) || null;
      rows.push(r);
    });
    return { sheet: sheet.sheet, rows, rejected };
  }
  throw AppError.validation([{ field: "file", message: "No sheet has both an Asset No. and a GPS IMEI No column" }]);
}

// -------------------------------------------------------------------- plan
async function plan(c, parsed) {
  const q = async (sql, p) => (await c.query(sql, p)).rows;
  const rows = parsed.rows.map((r) => ({ ...r, notes: [...r.notes] }));
  const rejected = [...parsed.rejected];

  // Repeats inside the file.
  const count = (f) => rows.reduce((m, r) => { const k = f(r); if (k) m.set(k, (m.get(k) || 0) + 1); return m; }, new Map());
  const assetSeen = new Map();
  const kept = [];
  for (const r of rows) {
    if (assetSeen.has(r.assetNo)) { rejected.push({ row: r.row, values: r.values, reason: `Asset No. repeated (first on row ${assetSeen.get(r.assetNo)})` }); continue; }
    assetSeen.set(r.assetNo, r.row);
    kept.push(r);
  }
  const gpsImeiCount = count((r) => r.gpsImei);
  const final = [];
  for (const r of kept) {
    if (gpsImeiCount.get(r.gpsImei) > 1) { rejected.push({ row: r.row, values: r.values, reason: "GPS IMEI No is on more than one asset in this sheet" }); continue; }
    final.push(r);
  }
  const gpsSimCount = count((r) => r.gpsIccid);
  const dcImeiCount = count((r) => r.dashcam && r.dashcam.imei);
  const aiCount = count((r) => r.dashcam && r.dashcam.ai);
  const dcSimCount = count((r) => r.dashcam && r.dashcam.iccid);
  const dcSerialCount = count((r) => r.dashcam && r.dashcam.serial);

  // What the system has.
  const assetNos = final.map((r) => r.assetNo);
  const firstTokens = final.map((r) => r.assetNo.split(" ")[0]);
  const assets = new Map((await q("SELECT id, asset_no, source_present, department_id FROM assets WHERE upper(asset_no) = ANY($1::text[])", [[...assetNos, ...firstTokens]])).map((a) => [a.asset_no.toUpperCase(), a]));
  const imeis = final.flatMap((r) => [r.gpsImei, r.dashcam && r.dashcam.imei]).filter(Boolean);
  const devByImei = new Map((await q("SELECT id, device_type, imei, serial_number, serial_needs_review FROM devices WHERE imei = ANY($1::text[])", [imeis])).map((d) => [d.imei, d]));
  const aiSerials = final.map((r) => r.dashcam && r.dashcam.ai).filter(Boolean);
  const aiBySerial = new Map((await q("SELECT id, serial_number FROM devices WHERE device_type = 'ai_camera' AND serial_number = ANY($1::text[])", [aiSerials])).map((d) => [d.serial_number, d]));
  const dcSerials = final.map((r) => r.dashcam && r.dashcam.serial).filter(Boolean);
  const dcBySerial = new Map((await q("SELECT id, imei, serial_number FROM devices WHERE device_type = 'dashcam' AND serial_number = ANY($1::text[])", [dcSerials])).map((d) => [d.serial_number, d]));
  const iccids = final.flatMap((r) => [r.gpsIccid, r.dashcam && r.dashcam.iccid]).filter(Boolean);
  const simByIccid = new Map((await q("SELECT id, iccid, msisdn, sim_category FROM sim_cards WHERE iccid = ANY($1::text[])", [iccids])).map((s) => [s.iccid, s]));
  const current = await q(
    `SELECT i.id, i.asset_id, i.device_type, i.device_id, i.sim_card_id, i.ai_camera_id, to_char(i.installed_on, 'YYYY-MM-DD') AS installed_on, i.technician_name, a.asset_no
       FROM installations i JOIN assets a ON a.id = i.asset_id WHERE i.removed_at IS NULL`
  );
  const curByAsset = new Map(current.map((i) => [`${i.asset_id}:${i.device_type}`, i]));
  const curByDevice = new Map(current.map((i) => [i.device_id, i]));
  const curBySim = new Map(current.filter((i) => i.sim_card_id).map((i) => [i.sim_card_id, i]));
  const curByAi = new Map(current.filter((i) => i.ai_camera_id).map((i) => [i.ai_camera_id, i]));
  const weights = new Set((await q("SELECT asset_id FROM equipment_records WHERE equipment_type = 'weight_sensor' AND removed_at IS NULL")).map((w) => w.asset_id));
  const departments = new Map((await q("SELECT id, name, is_active FROM departments")).map((d) => [deptKey(d.name), d]));
  const aliases = new Map((await q("SELECT alias_key, canonical_name FROM department_aliases")).map((a) => [a.alias_key, a.canonical_name]));
  const badges = final.map((r) => r.badge).filter(Boolean);
  const employees = new Map((await q("SELECT id, badge, is_active FROM employees WHERE badge = ANY($1::text[])", [badges])).map((e) => [e.badge, e]));
  const drivers = new Map((await q("SELECT asset_id, employee_id FROM driver_assignments WHERE ended_at IS NULL")).map((d) => [d.asset_id, d.employee_id]));

  // Department names: the most common spelling in the file wins for a new department.
  const spellings = new Map();
  final.forEach((r) => {
    if (!r.dept) return;
    const k = deptKey(r.dept);
    const m = spellings.get(k) || new Map();
    m.set(r.dept, (m.get(r.dept) || 0) + 1);
    spellings.set(k, m);
  });
  const newDepartments = new Map();
  const resolveDept = (name) => {
    const k = deptKey(name);
    const canonical = aliases.get(k) || [...spellings.get(k).entries()].sort((a, b) => b[1] - a[1] || (b[0].match(/[A-Z]/g) || []).length - (a[0].match(/[A-Z]/g) || []).length)[0][0];
    const existing = departments.get(deptKey(canonical));
    if (existing) return { id: existing.id, name: existing.name };
    newDepartments.set(deptKey(canonical), canonical.slice(0, 80));
    return { id: null, key: deptKey(canonical), name: canonical.slice(0, 80) };
  };

  const out = {
    rows: [], rejected, notes: [], newAssets: [], suffixMatches: [],
    gps: { add: 0, update: 0, unchanged: 0, replace: 0 }, dashcam: { add: 0, update: 0, unchanged: 0, replace: 0 },
    aiLinked: 0, gpsSims: 0, dcSims: 0, weightAdd: 0, deptChanges: 0, driversSet: 0, serialsFilled: 0,
  };
  for (const r of final) {
    // Asset
    let asset = assets.get(r.assetNo);
    let assetNote = null;
    if (!asset && r.assetNo.includes(" ")) {
      const base = assets.get(r.assetNo.split(" ")[0]);
      if (base) {
        asset = base;
        assetNote = `Matched to BQ FLEET asset ${base.asset_no} (number before the suffix)`;
        out.suffixMatches.push({ row: r.row, values: r.values, reason: assetNote });
      }
    }
    if (asset && !asset.source_present) r.notes.push("Asset is not in the latest BQ FLEET read");
    const act = { row: r.row, values: r.values, assetId: asset ? asset.id : null, newAsset: asset ? null : r.assetNo };
    if (!asset) out.newAssets.push({ row: r.row, values: r.values, reason: "Not in BQ FLEET — added as written" });

    // GPS (required)
    const gps = devByImei.get(r.gpsImei);
    if (!gps) { rejected.push({ row: r.row, values: r.values, reason: "GPS IMEI No is not in the GPS inventory (import it in Devices first)" }); continue; }
    if (gps.device_type !== "gps") { rejected.push({ row: r.row, values: r.values, reason: `GPS IMEI No is registered as a ${gps.device_type === "dashcam" ? "Dashcam" : "AI camera"}` }); continue; }
    const curGps = asset ? curByAsset.get(`${asset.id}:gps`) : null;
    const gpsElsewhere = curByDevice.get(gps.id);
    if (gpsElsewhere && (!asset || gpsElsewhere.asset_id !== asset.id)) { rejected.push({ row: r.row, values: r.values, reason: `This GPS is installed on asset ${gpsElsewhere.asset_no}` }); continue; }

    let gpsSim = null;
    if (r.gpsIccid) {
      const s = simByIccid.get(r.gpsIccid);
      if (gpsSimCount.get(r.gpsIccid) > 1) r.notes.push("GPS SIM is on more than one asset in this sheet (left unlinked)");
      else if (!s) r.notes.push("GPS SIM is not in the SIM inventory (GPS installed without SIM)");
      else if (s.sim_category !== "gps") r.notes.push("GPS SIM is a Dashcam SIM in the SIM inventory (left unlinked)");
      else if (curBySim.get(s.id) && (!asset || curBySim.get(s.id).asset_id !== asset.id)) r.notes.push(`GPS SIM is installed on asset ${curBySim.get(s.id).asset_no} (left unlinked)`);
      else {
        gpsSim = s;
        if (r.gpsMsisdn && s.msisdn && r.gpsMsisdn !== s.msisdn) r.notes.push("GPS SIM No differs from the SIM inventory (the SIM inventory is kept)");
      }
    }
    act.gps = { deviceId: gps.id, simId: gpsSim ? gpsSim.id : null, date: r.gpsDate, technician: r.technician };
    if (!curGps) { act.gps.action = "add"; out.gps.add += 1; }
    else if (curGps.device_id !== gps.id) { act.gps.action = "replace"; act.gps.oldId = curGps.id; act.gps.oldDeviceId = curGps.device_id; out.gps.replace += 1; }
    else {
      const next = { sim: gpsSim ? gpsSim.id : curGps.sim_card_id, date: r.gpsDate || curGps.installed_on, tech: r.technician || curGps.technician_name };
      if (next.sim === curGps.sim_card_id && next.date === curGps.installed_on && next.tech === curGps.technician_name) { act.gps.action = "unchanged"; out.gps.unchanged += 1; }
      else { act.gps.action = "update"; act.gps.id = curGps.id; Object.assign(act.gps, { simId: next.sim, date: next.date, technician: next.tech }); out.gps.update += 1; }
    }
    if (act.gps.simId && act.gps.action !== "unchanged") out.gpsSims += 1;

    // Dashcam (optional)
    if (r.dashcam) {
      const d = r.dashcam;
      const dev = devByImei.get(d.imei);
      const dcElsewhere = dev ? curByDevice.get(dev.id) : null;
      if (dcImeiCount.get(d.imei) > 1) r.notes.push("Dashcam_IMEI No is on more than one asset in this sheet (no Dashcam recorded)");
      else if (!dev) r.notes.push("Dashcam_IMEI No is not in the Dashcam inventory (no Dashcam recorded)");
      else if (dev.device_type !== "dashcam") r.notes.push("Dashcam_IMEI No is registered as a GPS (no Dashcam recorded)");
      else if (dcElsewhere && (!asset || dcElsewhere.asset_id !== asset.id)) r.notes.push(`This Dashcam is installed on asset ${dcElsewhere.asset_no} (no Dashcam recorded)`);
      else {
        let ai = null;
        if (d.ai) {
          const cam = aiBySerial.get(d.ai);
          if (aiCount.get(d.ai) > 1) r.notes.push("A.I Camera No. is on more than one asset in this sheet (left unlinked)");
          else if (!cam) r.notes.push("A.I Camera No. is not in the AI camera inventory (left unlinked)");
          else if (curByAi.get(cam.id) && (!asset || curByAi.get(cam.id).asset_id !== asset.id)) r.notes.push(`AI camera is installed on asset ${curByAi.get(cam.id).asset_no} (left unlinked)`);
          else ai = cam;
        }
        let sim = null;
        if (d.iccid) {
          const s = simByIccid.get(d.iccid);
          if (dcSimCount.get(d.iccid) > 1) r.notes.push("Dashcam SIM is on more than one asset in this sheet (left unlinked)");
          else if (!s) r.notes.push("Dashcam SIM is not in the SIM inventory (Dashcam installed without SIM)");
          else if (s.sim_category !== "dashcam") r.notes.push("Dashcam SIM is a GPS SIM in the SIM inventory (left unlinked)");
          else if (curBySim.get(s.id) && (!asset || curBySim.get(s.id).asset_id !== asset.id)) r.notes.push(`Dashcam SIM is installed on asset ${curBySim.get(s.id).asset_no} (left unlinked)`);
          else {
            sim = s;
            if (d.msisdn && s.msisdn && d.msisdn !== s.msisdn) r.notes.push("D_Sim MSISDN differs from the SIM inventory (the SIM inventory is kept)");
          }
        }
        // Serial: fill a serial left for review when the sheet's serial is unique; report other differences.
        let fillSerial = null;
        if (d.serial && dev.serial_number && dev.serial_number !== d.serial) r.notes.push("Dashcam_Serial differs from the Dashcam inventory (the inventory is kept)");
        if (d.serial && !dev.serial_number) {
          const other = dcBySerial.get(d.serial);
          if (dcSerialCount.get(d.serial) > 1 || (other && other.id !== dev.id)) r.notes.push("Dashcam_Serial is on another Dashcam too (serial still to review)");
          else { fillSerial = d.serial; out.serialsFilled += 1; }
        }
        const cur = asset ? curByAsset.get(`${asset.id}:dashcam`) : null;
        act.dashcam = { deviceId: dev.id, simId: sim ? sim.id : null, aiId: ai ? ai.id : null, date: d.date, technician: r.technician, fillSerial };
        if (!cur) { act.dashcam.action = "add"; out.dashcam.add += 1; }
        else if (cur.device_id !== dev.id) { act.dashcam.action = "replace"; act.dashcam.oldId = cur.id; act.dashcam.oldDeviceId = cur.device_id; act.dashcam.oldAiId = cur.ai_camera_id; out.dashcam.replace += 1; }
        else {
          const next = { sim: sim ? sim.id : cur.sim_card_id, ai: ai ? ai.id : cur.ai_camera_id, date: d.date || cur.installed_on, tech: r.technician || cur.technician_name };
          if (next.sim === cur.sim_card_id && next.ai === cur.ai_camera_id && next.date === cur.installed_on && next.tech === cur.technician_name && !fillSerial) { act.dashcam.action = "unchanged"; out.dashcam.unchanged += 1; }
          else { act.dashcam.action = "update"; act.dashcam.id = cur.id; Object.assign(act.dashcam, { simId: next.sim, aiId: next.ai, date: next.date, technician: next.tech }); out.dashcam.update += 1; }
        }
        if (act.dashcam.action !== "unchanged") {
          if (act.dashcam.aiId) out.aiLinked += 1;
          if (act.dashcam.simId) out.dcSims += 1;
        }
      }
    }

    // Weight sensor (added only; the import never removes one).
    act.weight = r.weight && !(asset && weights.has(asset.id));
    if (act.weight) { act.weightTechnician = r.technician; out.weightAdd += 1; }

    // Department
    if (r.dept) {
      const dept = resolveDept(r.dept);
      if (!asset || !dept.id || asset.department_id !== dept.id) { act.dept = dept; out.deptChanges += 1; }
    }

    // Driver
    if (r.badge) {
      const e = employees.get(r.badge);
      if (!e) r.notes.push("Badge No is not in BQ EMP (driver not set)");
      else if (!e.is_active) r.notes.push("Badge No is inactive in BQ EMP (driver not set)");
      else if (!asset || drivers.get(asset.id) !== e.id) { act.driverId = e.id; out.driversSet += 1; }
    }

    if (assetNote) r.notes.push(assetNote);
    r.notes.forEach((n) => out.notes.push({ row: r.row, values: r.values, reason: n }));
    out.rows.push(act);
  }
  out.newDepartments = [...newDepartments.values()].sort((a, b) => a.localeCompare(b));
  out.rejected.sort((a, b) => a.row - b.row);
  out.notes.sort((a, b) => a.row - b.row);
  return out;
}

function summary(parsed, p) {
  return {
    sheet: parsed.sheet,
    rowsRead: parsed.rows.length + parsed.rejected.length,
    assets: p.rows.length,
    newAssets: p.newAssets.length,
    suffixMatches: p.suffixMatches.length,
    gps: p.gps,
    dashcam: p.dashcam,
    aiLinked: p.aiLinked,
    gpsSimsLinked: p.gpsSims,
    dashcamSimsLinked: p.dcSims,
    weightSensorsAdded: p.weightAdd,
    departmentChanges: p.deptChanges,
    newDepartments: p.newDepartments,
    driversSet: p.driversSet,
    dashcamSerialsFilled: p.serialsFilled,
    notes: p.notes.length,
    rejected: p.rejected.length,
  };
}

const writes = (s) => s.gps.add + s.gps.update + s.gps.replace + s.dashcam.add + s.dashcam.update + s.dashcam.replace + s.weightSensorsAdded + s.departmentChanges + s.driversSet;

function check(buffer) {
  if (!buffer || !buffer.length) throw AppError.validation([{ field: "file", message: "The file is empty" }]);
  if (buffer.length > MAX_BYTES) throw AppError.payloadTooLarge("The file is larger than 25 MB");
}

async function preview({ buffer }) {
  check(buffer);
  const parsed = await parseWorkbook(buffer);
  const p = await plan(db, parsed);
  const s = summary(parsed, p);
  return {
    headers: HEADERS, ...s, toImport: writes(s),
    validSample: p.rows.filter((r) => (r.gps && r.gps.action !== "unchanged") || r.dashcam).slice(0, 10).map((r) => ({ row: r.row, values: r.values, action: r.gps.action })),
    rejectedRows: p.rejected, noteRows: p.notes, newAssetRows: p.newAssets,
  };
}

async function apply(principal, { buffer, fileName }, requestId) {
  check(buffer);
  const parsed = await parseWorkbook(buffer);
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const name = String(fileName || "Installation sheet.xlsx").slice(0, 200);
  return db.withTransaction(async (c) => {
    await c.query("LOCK TABLE installations, devices, assets, equipment_records, driver_assignments IN SHARE ROW EXCLUSIVE MODE");
    const p = await plan(c, parsed);
    const s = summary(parsed, p);
    if (!writes(s) && !p.rows.length) throw AppError.validation([{ field: "file", message: "No valid installation rows were found" }]);
    const { rows: batch } = await c.query(
      `INSERT INTO import_batches (import_type, file_name, file_sha256, uploaded_by_user_id, rows_total, rows_valid, rows_rejected)
       VALUES ('installations', $1, $2, $3, $4, $5, $6) RETURNING id`,
      [name, sha256, principal.userId, s.rowsRead, s.assets, s.rejected]
    );
    const batchId = batch[0].id;
    const uid = principal.userId;

    // New departments.
    const deptIds = new Map((await c.query("SELECT id, name FROM departments")).rows.map((d) => [deptKey(d.name), d.id]));
    for (const n of p.newDepartments) {
      const { rows } = await c.query("INSERT INTO departments (name) VALUES ($1) RETURNING id", [n]);
      deptIds.set(deptKey(n), rows[0].id);
    }

    for (const r of p.rows) {
      // Asset (new ones are added as Not in BQ FLEET).
      let assetId = r.assetId;
      if (!assetId) {
        const { rows } = await c.query(
          `INSERT INTO assets (asset_no, origin, source_present, bq_link_status) VALUES ($1, 'installation_sheet', false, 'awaiting') RETURNING id`,
          [r.newAsset]
        );
        assetId = rows[0].id;
      }
      // GPS
      const g = r.gps;
      if (g.action === "replace") {
        await c.query("UPDATE installations SET removed_at = now(), removed_on = CURRENT_DATE, removed_by_user_id = $2, removal_source = 'import', removal_reason = $3, updated_at = now() WHERE id = $1", [g.oldId, uid, `Replaced by another GPS (installation sheet ${name})`.slice(0, 300)]);
        await c.query("UPDATE devices SET inventory_status = 'available', status_changed_at = now(), updated_at = now() WHERE id = $1", [g.oldDeviceId]);
      }
      if (g.action === "add" || g.action === "replace") {
        await c.query(
          `INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, installed_on, technician_name, source, import_batch_id, created_by_user_id)
           VALUES ($1, 'gps', $2, $3, $4, $5, 'import', $6, $7)`,
          [assetId, g.deviceId, g.simId, g.date, g.technician, batchId, uid]
        );
      } else if (g.action === "update") {
        await c.query("UPDATE installations SET sim_card_id = $2, installed_on = $3, technician_name = $4, updated_at = now() WHERE id = $1", [g.id, g.simId, g.date, g.technician]);
      }
      if (g.action !== "unchanged") {
        await c.query("UPDATE devices SET inventory_status = 'installed', status_changed_at = CASE WHEN inventory_status <> 'installed' THEN now() ELSE status_changed_at END, updated_at = now() WHERE id = $1", [g.deviceId]);
      }
      // Dashcam (+ AI camera)
      const d = r.dashcam;
      if (d) {
        if (d.action === "replace") {
          await c.query("UPDATE installations SET removed_at = now(), removed_on = CURRENT_DATE, removed_by_user_id = $2, removal_source = 'import', removal_reason = $3, updated_at = now() WHERE id = $1", [d.oldId, uid, `Replaced by another Dashcam (installation sheet ${name})`.slice(0, 300)]);
          await c.query("UPDATE devices SET inventory_status = 'available', status_changed_at = now(), updated_at = now() WHERE id = ANY($1::uuid[])", [[d.oldDeviceId, d.oldAiId].filter(Boolean)]);
        }
        if (d.action === "add" || d.action === "replace") {
          await c.query(
            `INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, ai_camera_id, installed_on, technician_name, source, import_batch_id, created_by_user_id)
             VALUES ($1, 'dashcam', $2, $3, $4, $5, $6, 'import', $7, $8)`,
            [assetId, d.deviceId, d.simId, d.aiId, d.date, d.technician, batchId, uid]
          );
        } else if (d.action === "update") {
          await c.query("UPDATE installations SET sim_card_id = $2, ai_camera_id = $3, installed_on = $4, technician_name = $5, updated_at = now() WHERE id = $1", [d.id, d.simId, d.aiId, d.date, d.technician]);
        }
        if (d.fillSerial) await c.query("UPDATE devices SET serial_number = $2, serial_needs_review = false, updated_at = now() WHERE id = $1", [d.deviceId, d.fillSerial]);
        if (d.action !== "unchanged") {
          await c.query(
            "UPDATE devices SET inventory_status = 'installed', status_changed_at = CASE WHEN inventory_status <> 'installed' THEN now() ELSE status_changed_at END, updated_at = now() WHERE id = ANY($1::uuid[])",
            [[d.deviceId, d.aiId].filter(Boolean)]
          );
        }
      }
      // Weight sensor
      if (r.weight) {
        await c.query("INSERT INTO equipment_records (asset_id, equipment_type, source, import_batch_id, technician_name) VALUES ($1, 'weight_sensor', 'import', $2, $3)", [assetId, batchId, r.weightTechnician || null]);
      }
      // Department (with history)
      if (r.dept) {
        const deptId = r.dept.id || deptIds.get(r.dept.key);
        await c.query("UPDATE asset_department_history SET valid_to = now() WHERE asset_id = $1 AND valid_to IS NULL", [assetId]);
        await c.query("INSERT INTO asset_department_history (asset_id, department_id, assigned_by_user_id, source) VALUES ($1, $2, $3, 'import')", [assetId, deptId, uid]);
        await c.query("UPDATE assets SET department_id = $2, department_assigned_at = now(), department_assigned_by_user_id = $3, updated_at = now() WHERE id = $1", [assetId, deptId, uid]);
      }
      // Driver (the employee may drive other assets as well)
      if (r.driverId) {
        await c.query("UPDATE driver_assignments SET ended_at = now(), ended_by_user_id = $2, end_reason = 'import' WHERE asset_id = $1 AND ended_at IS NULL", [assetId, uid]);
        await c.query("INSERT INTO driver_assignments (asset_id, employee_id, assigned_by_user_id, source) VALUES ($1, $2, $3, 'import')", [assetId, r.driverId, uid]);
      }
    }
    const stored = { ...s, rejectedRows: p.rejected.map((x) => ({ row: x.row, reason: x.reason })), noteRows: p.notes.map((x) => ({ row: x.row, reason: x.reason })).slice(0, 2000) };
    await c.query("UPDATE import_batches SET summary = $2 WHERE id = $1", [batchId, stored]);
    // Counts only in the audit log (no IMEIs, badges or names).
    const { newDepartments, ...counts } = s;
    await audit.record(c, { actor: audit.actorOf(principal), action: "installations.imported", entityType: "import_batch", entityId: batchId, entityLabel: name, after: { ...counts, newDepartments: newDepartments.length }, requestId });
    return { batchId, fileName: name, headers: HEADERS, ...s, rejectedRows: p.rejected, noteRows: p.notes };
  });
}

async function listImports(limit = 10) {
  const { rows } = await db.query(
    `SELECT b.id, b.file_name, b.uploaded_at, b.rows_rejected, b.summary, u.display_name AS uploaded_by
       FROM import_batches b LEFT JOIN users u ON u.id = b.uploaded_by_user_id
      WHERE b.import_type = 'installations' ORDER BY b.uploaded_at DESC LIMIT $1`,
    [limit]
  );
  return rows.map((r) => ({ id: r.id, fileName: r.file_name, uploadedAt: r.uploaded_at, uploadedBy: r.uploaded_by, assets: r.summary.assets || 0, rowsRejected: r.rows_rejected, notes: r.summary.notes || 0 }));
}

module.exports = { preview, apply, listImports, parseWorkbook, deptKey };
