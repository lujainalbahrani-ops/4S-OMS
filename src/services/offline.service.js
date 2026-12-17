"use strict";

const crypto = require("node:crypto");
const readXlsxFile = require("read-excel-file/node").default;
const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const fileStore = require("./files.service");
const { shown } = require("./simImport.service");

/**
 * Offline GPS devices (CR-14, decisions 1 Dec 2026). A log of offline progress, not
 * linked to technician operations.
 *
 * Import of the offline report (15 Dec 2026): only Asset No. and Last Communication Date
 * (date and time, Riyadh) are read; other columns in the file are ignored. Department /
 * project, GPS IMEI, SIM ICCID, SIM No, SIM Type (Public / M2MLight) and Configuration
 * Status are filled from the asset's record (its installed GPS and that GPS's SIM).
 *  - A device already Offline is refreshed ("still offline"), not rejected; a device in
 *    Completed that comes back opens a new case marked "Offline again".
 *  - "Unknown asset" (not in the system) and "No GPS in the system" are flagged; flagged
 *    rows are still imported.
 *  - Devices Offline but missing from the new report are offered as "probably back
 *    online"; the ticked ones close as Back Online · Not in latest report.
 * Update status: Back Online (fixing operation + proof picture; a Public-SIM device
 * only with "SIM replaced") or GPS removed (no picture). Ageing: > 7 days amber,
 * > 14 days red.
 */

const COLUMNS = {
  asset: ["asset no.", "asset no", "asset number", "asset door no.", "door no"],
  lastComm: ["last communication date", "last communication date & time", "last communication date and time", "last communication", "offline since"],
};
const FILE_HEADERS = ["Asset No.", "Last Communication Date"];
const KEYS = ["asset", "lastComm"];
// Preview columns: the two read from the file, then what the system fills in.
const HEADERS = ["Asset No.", "Last Communication", "Department / Project", "GPS IMEI", "SIM ICCID", "SIM No", "SIM Type", "Configuration"];
const SIM_TYPE = { public: "public", m2mlight: "m2mlight" };
const CONFIG = { configured: "configured", requires_configuration: "pending" };
const FIX_LABEL = { gps_replaced: "GPS replaced", sim_replaced: "SIM replaced", configuration_done: "Configuration done", maintenance: "Maintenance", not_in_report: "Not in latest report" };
const MAX_BYTES = 15 * 1024 * 1024;
const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s_]+/g, " ");
const assetKey = (v) => String(v || "").replace(/\s+/g, "").toUpperCase();
/**
 * Asset numbers to look up for an Asset No. cell, the most exact first (17 Dec 2026): the
 * whole cell, then the cell without its trailing words ("002-02-229 BREAKDOWN",
 * "001-01-367 Battery Removed" → the asset number), then its first 10 characters, like
 * Excel's TRIM(LEFT(A2, 10)) ("002-02-229BREAKDOWN"). The first one that is in the system
 * wins, so longer asset numbers (006-01-1000, JEERA 2858-ZGB) are never cut short.
 */
function assetCandidates(text) {
  const out = [];
  const add = (v) => { v = v.trim(); if (v && !out.some((x) => assetKey(x) === assetKey(v))) out.push(v); };
  const words = text.split(" ");
  for (let n = words.length; n >= 1; n--) add(words.slice(0, n).join(" "));
  add(text.slice(0, 10));
  return out;
}
const RIYADH_TODAY = "(now() AT TIME ZONE 'Asia/Riyadh')::date";
const riyadhDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());

const isoDate = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
};
const pad = (n) => String(n).padStart(2, "0");
/** Wall-clock parts (Riyadh) -> { day: "YYYY-MM-DD", at: ISO with +03:00 }, or null when not a real date / time. */
function riyadhStamp(y, mo, d, h, mi, s) {
  const day = isoDate(y, mo, d);
  if (!day || h > 23 || mi > 59 || s > 59) return null;
  return { day, at: `${day}T${pad(h)}:${pad(mi)}:${pad(s)}+03:00` };
}
/**
 * Last Communication Date, as a date and time in Riyadh time: DD/MM/YYYY HH:MM[:SS] [AM/PM],
 * YYYY-MM-DD HH:MM[:SS], or an Excel date / time cell (a date cell without a time is midnight).
 */
function lastCommCell(v) {
  if (v === null || v === undefined || shown(v) === "") return { error: "Last Communication Date is empty" };
  let out = null;
  if (v instanceof Date) {
    // read-excel-file gives the cell's wall-clock time in the UTC fields; rounded to the second,
    // since Excel's day fractions come back a hair short (14:40 reads as 14:39:59.999).
    const t = new Date(Math.round(v.getTime() / 1000) * 1000);
    if (!Number.isNaN(t.getTime())) out = riyadhStamp(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds());
  } else if (typeof v === "number") {
    if (v > 18264 && v < 73051) {
      const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v * 86400) * 1000);
      out = riyadhStamp(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds());
    }
  } else {
    const s = String(v).trim().replace(/\s+/g, " ");
    const time = "[ T](\\d{1,2}):(\\d{2})(?::(\\d{2}))?(?: ?([AaPp])\\.?[Mm]\\.?)?";
    let m;
    let parts = null;
    if ((m = s.match(new RegExp(`^(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{4})${time}$`)))) parts = [+m[3], +m[2], +m[1], m[4], m[5], m[6], m[7]];
    else if ((m = s.match(new RegExp(`^(\\d{4})-(\\d{1,2})-(\\d{1,2})${time}$`)))) parts = [+m[1], +m[2], +m[3], m[4], m[5], m[6], m[7]];
    if (parts) {
      let h = +parts[3];
      const ap = (parts[6] || "").toLowerCase();
      if (ap && (h < 1 || h > 12)) h = 99;
      else if (ap === "p" && h < 12) h += 12;
      else if (ap === "a" && h === 12) h = 0;
      out = riyadhStamp(parts[0], parts[1], parts[2], h, +parts[4], +(parts[5] || 0));
    }
  }
  if (!out) return { error: "Last Communication Date must be a date and time (DD/MM/YYYY HH:MM)" };
  if (Date.parse(out.at) > Date.now() + 5 * 60000) return { error: "Last Communication Date is in the future" };
  if (out.day < "2015-01-01") return { error: "Last Communication Date is too old" };
  return { value: out };
}

async function parseWorkbook(buffer) {
  if (!buffer || buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) throw AppError.validation([{ field: "file", message: "The file is not an Excel workbook (.xlsx)" }]);
  if (buffer.length > MAX_BYTES) throw AppError.payloadTooLarge("The file is larger than 15 MB");
  let sheets;
  try {
    sheets = await readXlsxFile(buffer);
  } catch {
    throw AppError.validation([{ field: "file", message: "The Excel file could not be read" }]);
  }
  for (const sheet of sheets) {
    const data = sheet.data || [];
    const headerIndex = data.slice(0, 20).findIndex((row) => (row || []).some((c) => COLUMNS.asset.includes(norm(c))));
    if (headerIndex === -1) continue;
    const header = data[headerIndex].map(norm);
    const idx = {};
    for (const [k, names] of Object.entries(COLUMNS)) idx[k] = header.findIndex((h) => names.includes(h));
    const cell = (row, k) => (idx[k] === -1 ? null : row[idx[k]]);
    const rows = [];
    const rejected = [];
    const seen = new Map();
    data.slice(headerIndex + 1).forEach((row, i) => {
      const rowNo = headerIndex + 2 + i;
      if (!row) return;
      const values = KEYS.map((k) => shown(cell(row, k)));
      if (!values.some(Boolean)) return;
      const reasons = [];
      const assetNo = shown(cell(row, "asset")).replace(/\s+/g, " ");
      if (!assetNo) reasons.push("Asset No. is empty");
      else if (assetNo.length > 40) reasons.push("Asset No. is too long");
      else if (seen.has(assetKey(assetNo))) reasons.push(`Asset listed twice (first on row ${seen.get(assetKey(assetNo))})`);
      const lc = lastCommCell(cell(row, "lastComm"));
      if (lc.error) reasons.push(lc.error);
      if (reasons.length) return void rejected.push({ row: rowNo, values: values.concat(["", "", "", "", "", ""]), reason: reasons.join("; ") });
      seen.set(assetKey(assetNo), rowNo);
      rows.push({ row: rowNo, assetNo, key: assetKey(assetNo), candidates: assetCandidates(assetNo), offlineSince: lc.value.day, lastCommAt: lc.value.at, lastCommText: `${lc.value.day.split("-").reverse().join("/")} ${lc.value.at.slice(11, 16)}` });
    });
    return { sheet: sheet.sheet, rows, rejected, columnsFound: Object.fromEntries(Object.entries(idx).map(([k, v]) => [k, v !== -1])) };
  }
  throw AppError.validation([{ field: "file", message: "No sheet has an Asset No. column" }]);
}

/** Compare the rows with the open / closed cases and with the system. */
async function plan(c, parsed) {
  const tryKeys = [...new Set(parsed.rows.flatMap((r) => r.candidates.map(assetKey)))];
  // The asset's record: department / project, installed GPS (IMEI, configuration) and that GPS's SIM.
  const sys = new Map((await c.query(
    `SELECT DISTINCT ON (upper(replace(a.asset_no, ' ', ''))) upper(replace(a.asset_no, ' ', '')) AS k, a.id, a.department_id, dp.name AS department,
            d.imei, d.configuration_status, s.iccid, s.msisdn, s.profile
       FROM assets a
       LEFT JOIN departments dp ON dp.id = a.department_id
       LEFT JOIN installations i ON i.asset_id = a.id AND i.device_type = 'gps' AND i.removed_at IS NULL
       LEFT JOIN devices d ON d.id = i.device_id LEFT JOIN sim_cards s ON s.id = i.sim_card_id
      WHERE upper(replace(a.asset_no, ' ', '')) = ANY($1::text[])
      ORDER BY upper(replace(a.asset_no, ' ', '')), i.created_at DESC NULLS LAST`,
    [tryKeys]
  )).rows.map((x) => [x.k, x]));
  // Each row takes the asset number found in the system ("002-02-229 BREAKDOWN" → 002-02-229);
  // two rows that come to the same asset: the second is rejected as listed twice.
  const seen = new Map();
  const resolved = [];
  for (const r of parsed.rows) {
    const hit = r.candidates.find((v) => sys.has(assetKey(v)));
    const assetNo = hit || r.assetNo;
    const key = assetKey(assetNo);
    if (seen.has(key)) {
      parsed.rejected.push({ row: r.row, values: [r.assetNo, r.lastCommText, "", "", "", "", "", ""], reason: `Asset listed twice (first on row ${seen.get(key)})` });
      continue;
    }
    seen.set(key, r.row);
    resolved.push({ ...r, assetNo, key, fileKey: r.key });
  }
  parsed.rejected.sort((a, b) => a.row - b.row);
  parsed.rows = resolved;
  const keys = resolved.map((r) => r.key);
  const open = new Map((await c.query("SELECT id, asset_key FROM offline_gps_cases WHERE status = 'offline'")).rows.map((x) => [x.asset_key, x.id]));
  const closed = new Set((await c.query("SELECT DISTINCT asset_key FROM offline_gps_cases WHERE status <> 'offline' AND asset_key = ANY($1::text[])", [keys])).rows.map((x) => x.asset_key));
  const rows = resolved.map((r) => {
    const s = sys.get(r.key);
    // A case opened before 17 Dec 2026 may still be under the whole cell ("002-02-229BREAKDOWN"):
    // it is the same device, refreshed and moved to the asset number.
    const caseId = open.get(r.key) || open.get(r.fileKey) || null;
    const flag = !s ? "unknown_asset" : !s.imei ? "no_gps" : null;
    const note = !s ? "Asset not in the system" : !s.imei ? "No GPS installed in the system" : null;
    const filled = {
      assetId: s ? s.id : null, departmentId: s ? s.department_id : null, department: s ? s.department : null,
      imei: (s && s.imei) || null, configuration: (s && CONFIG[s.configuration_status]) || null,
      iccid: (s && s.iccid) || null, simNo: (s && s.msisdn) || null, simType: (s && SIM_TYPE[s.profile]) || null,
    };
    const action = caseId ? "still" : closed.has(r.key) ? "again" : "new";
    const values = [r.assetNo, r.lastCommText, filled.department || "", filled.imei || "", filled.iccid || "", filled.simNo || "",
      filled.simType === "public" ? "Public" : filled.simType === "m2mlight" ? "M2MLight" : "", filled.configuration === "configured" ? "Configured" : filled.configuration === "pending" ? "Pending" : ""];
    return { ...r, ...filled, values, action, caseId, flag, note };
  });
  const inFile = new Set(rows.flatMap((r) => (r.caseId && r.caseId === open.get(r.fileKey) ? [r.key, r.fileKey] : [r.key])));
  const missing = (await c.query(
    `SELECT o.id, o.asset_no, o.asset_key, o.sim_type, o.offline_since::text AS offline_since FROM offline_gps_cases o WHERE o.status = 'offline' ORDER BY o.asset_no`
  )).rows.filter((x) => !inFile.has(x.asset_key)).map((x) => ({ caseId: x.id, assetNo: x.asset_no, simType: x.sim_type, offlineSince: x.offline_since, tick: x.sim_type !== "public" }));
  return { rows, missing };
}

function counts(parsed, p) {
  const n = (f) => p.rows.filter(f).length;
  return {
    sheet: parsed.sheet,
    rowsRead: parsed.rows.length + parsed.rejected.length,
    newOffline: n((r) => r.action === "new"),
    stillOffline: n((r) => r.action === "still"),
    offlineAgain: n((r) => r.action === "again"),
    rejected: parsed.rejected.length,
    noGps: n((r) => r.flag === "no_gps"),
    unknownAsset: n((r) => r.flag === "unknown_asset"),
    probablyBackOnline: p.missing.length,
    missingColumns: Object.entries(parsed.columnsFound).filter(([, v]) => !v).map(([k]) => FILE_HEADERS[KEYS.indexOf(k)]),
  };
}

const ACTION_LABEL = { new: "New offline", still: "Still offline", again: "Offline again" };
function sampleOf(p) {
  return p.rows.slice(0, 200).map((r) => ({ row: r.row, values: r.values, action: ACTION_LABEL[r.action], flag: r.flag, note: r.note }));
}

async function preview({ buffer }) {
  const parsed = await parseWorkbook(buffer);
  const p = await plan(db, parsed);
  return { headers: HEADERS, ...counts(parsed, p), validSample: sampleOf(p), rejectedRows: parsed.rejected, flaggedRows: p.rows.filter((r) => r.flag).map((r) => ({ row: r.row, values: r.values, reason: r.note })), missing: p.missing };
}

async function apply(principal, { buffer, fileName }, requestId) {
  const parsed = await parseWorkbook(buffer);
  const sha = crypto.createHash("sha256").update(buffer).digest("hex");
  const name = String(fileName || "Offline report.xlsx").slice(0, 200);
  return db.withTransaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('offline_gps_import'))");
    const p = await plan(c, parsed);
    if (!p.rows.length) throw AppError.validation([{ field: "file", message: "No valid row was found, so nothing was imported" }]);
    const summary = counts(parsed, p);
    const imp = (await c.query("INSERT INTO offline_imports (file_name, file_sha256, uploaded_by_user_id, summary) VALUES ($1, $2, $3, $4) RETURNING id", [name, sha, principal.userId, JSON.stringify(summary)])).rows[0].id;
    for (const r of p.rows) {
      if (r.action === "still") {
        await c.query(
          `UPDATE offline_gps_cases SET asset_no = $2, asset_key = $15, asset_id = $3, department_text = NULL, department_id = $4, gps_imei = $5, sim_iccid = $6, sim_no = $7,
                  sim_type = $8, configuration = $9, offline_since = $10, last_communication_at = $11, system_flag = $12, system_note = $13, last_import_id = $14, updated_at = now()
            WHERE id = $1`,
          [r.caseId, r.assetNo, r.assetId, r.departmentId, r.imei, r.iccid, r.simNo, r.simType, r.configuration, r.offlineSince, r.lastCommAt, r.flag, r.note, imp, r.key]
        );
      } else {
        await c.query(
          `INSERT INTO offline_gps_cases (asset_no, asset_key, asset_id, department_id, gps_imei, sim_iccid, sim_no, sim_type, configuration,
                                          offline_since, last_communication_at, offline_again, system_flag, system_note, first_import_id, last_import_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15)`,
          [r.assetNo, r.key, r.assetId, r.departmentId, r.imei, r.iccid, r.simNo, r.simType, r.configuration, r.offlineSince, r.lastCommAt, r.action === "again", r.flag, r.note, imp]
        );
      }
    }
    await audit.record(c, { actor: audit.actorOf(principal), action: "offline.imported", entityType: "offline_import", entityId: imp, entityLabel: name, after: summary, requestId });
    return { importId: imp, fileName: name, headers: HEADERS, ...summary, rejectedRows: parsed.rejected, missing: p.missing };
  });
}

/** Close the ticked "probably back online" cases of an import (Back online · Not in latest report). */
async function closeMissing(principal, importId, caseIds, requestId) {
  const ids = (Array.isArray(caseIds) ? caseIds : []).filter((x) => /^[0-9a-f-]{36}$/i.test(String(x)));
  return db.withTransaction(async (c) => {
    const imp = (await c.query("SELECT id, file_name, (uploaded_at AT TIME ZONE 'Asia/Riyadh')::date::text AS day FROM offline_imports WHERE id = $1", [importId])).rows[0];
    if (!imp) throw AppError.notFound("Import not found");
    const { rows } = await c.query(
      `UPDATE offline_gps_cases SET status = 'back_online', closed_fix = 'not_in_report', closed_on = $3::date, closed_notes = $4, closed_by_user_id = $5, closed_at = now(), updated_at = now()
        WHERE id = ANY($1::uuid[]) AND status = 'offline' AND last_import_id <> $2 RETURNING asset_no`,
      [ids, importId, imp.day, `Not in latest report (${imp.file_name})`.slice(0, 500), principal.userId]
    );
    if (rows.length) await audit.record(c, { actor: audit.actorOf(principal), action: "offline.closed_not_in_report", entityType: "offline_import", entityId: importId, entityLabel: imp.file_name, after: { closed: rows.length }, requestId });
    return { closed: rows.length };
  });
}

/**
 * Deleting an import (System Administrator only, 17 Dec 2026), to start again from a clean
 * list. Only the latest report can be deleted, so imports are undone newest first. It removes
 * the cases the report opened (still offline or already completed, with their proof pictures),
 * reopens the devices its "probably back online" step closed, and leaves the devices that were
 * already offline from an earlier report open, with the details from this report.
 */
async function deleteImpact(c, id, lock = false) {
  const imp = (await c.query(
    `SELECT i.id, i.file_name, i.uploaded_at, u.display_name AS by FROM offline_imports i LEFT JOIN users u ON u.id = i.uploaded_by_user_id WHERE i.id = $1${lock ? " FOR UPDATE OF i" : ""}`,
    [id]
  )).rows[0];
  if (!imp) throw AppError.notFound("Import not found");
  const latest = (await c.query("SELECT id FROM offline_imports ORDER BY uploaded_at DESC, id DESC LIMIT 1")).rows[0];
  if (latest.id !== imp.id) throw AppError.conflict("Only the latest offline report can be deleted: delete the newer reports first");
  const n = (await c.query(
    `SELECT count(*) FILTER (WHERE first_import_id = $1)::int AS opened,
            count(*) FILTER (WHERE first_import_id = $1 AND status = 'offline')::int AS still_offline,
            count(*) FILTER (WHERE first_import_id = $1 AND status <> 'offline')::int AS completed,
            count(*) FILTER (WHERE first_import_id = $1 AND proof_storage_key IS NOT NULL)::int AS pictures,
            count(*) FILTER (WHERE first_import_id <> $1 AND last_import_id = $1)::int AS refreshed,
            count(*) FILTER (WHERE first_import_id <> $1 AND status = 'back_online' AND closed_fix = 'not_in_report' AND closed_at >= $2 AND closed_notes = $3)::int AS reopened
       FROM offline_gps_cases`,
    [imp.id, imp.uploaded_at, `Not in latest report (${imp.file_name})`.slice(0, 500)]
  )).rows[0];
  const previous = (await c.query("SELECT file_name, uploaded_at FROM offline_imports WHERE id <> $1 ORDER BY uploaded_at DESC, id DESC LIMIT 1", [imp.id])).rows[0] || null;
  return {
    importId: imp.id, fileName: imp.file_name, uploadedAt: imp.uploaded_at, by: imp.by,
    opened: n.opened, stillOffline: n.still_offline, completed: n.completed, pictures: n.pictures, refreshed: n.refreshed, reopened: n.reopened,
    previous: previous ? { fileName: previous.file_name, uploadedAt: previous.uploaded_at } : null,
  };
}

/** What deleting the import would do, for the confirmation. */
async function importToDelete(id) {
  return deleteImpact(db, id);
}

async function deleteImport(principal, id, requestId) {
  return db.withTransaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('offline_gps_import'))");
    const d = await deleteImpact(c, id, true);
    const pictures = (await c.query("SELECT proof_storage_key AS k FROM offline_gps_cases WHERE first_import_id = $1 AND proof_storage_key IS NOT NULL", [id])).rows.map((x) => x.k);
    await c.query("DELETE FROM offline_gps_cases WHERE first_import_id = $1", [id]);
    await c.query(
      `UPDATE offline_gps_cases SET status = 'offline', closed_fix = NULL, closed_on = NULL, closed_notes = NULL, closed_by_user_id = NULL, closed_at = NULL, updated_at = now()
        WHERE status = 'back_online' AND closed_fix = 'not_in_report' AND closed_at >= $1 AND closed_notes = $2`,
      [d.uploadedAt, `Not in latest report (${d.fileName})`.slice(0, 500)]
    );
    await c.query("UPDATE offline_gps_cases SET last_import_id = first_import_id WHERE last_import_id = $1", [id]);
    await c.query("DELETE FROM offline_imports WHERE id = $1", [id]);
    await fileStore.discard(c, pictures);
    const before = { fileName: d.fileName, uploadedAt: d.uploadedAt, by: d.by, opened: d.opened, stillOffline: d.stillOffline, completed: d.completed, pictures: d.pictures, refreshed: d.refreshed, reopened: d.reopened };
    await audit.record(c, { actor: audit.actorOf(principal), action: "offline.import_deleted", entityType: "offline_import", entityId: d.importId, entityLabel: d.fileName, before, requestId });
    return { deleted: true, ...d };
  });
}

/**
 * Update status of an Offline case: Back Online (date, fixing operation, proof picture;
 * Public SIM → only "SIM replaced") or GPS removed (date, optional notes).
 */
async function updateStatus(principal, id, { status, closedOn, fix, notes }, proof, requestId) {
  const day = String(closedOn || "").trim() || riyadhDay();
  const errors = [];
  if (!["back_online", "gps_removed"].includes(status)) errors.push({ field: "status", message: "Choose Back Online or GPS removed" });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isoDate(+day.slice(0, 4), +day.slice(5, 7), +day.slice(8, 10))) errors.push({ field: "closedOn", message: "Use a date (YYYY-MM-DD)" });
  else if (day > riyadhDay()) errors.push({ field: "closedOn", message: "The date is in the future" });
  if (status === "back_online" && !FIX_LABEL[fix]) errors.push({ field: "fix", message: "Choose the fixing operation" });
  if (status === "back_online" && fix === "not_in_report") errors.push({ field: "fix", message: "Choose the fixing operation" });
  if (status === "back_online" && !proof) errors.push({ field: "proof", message: "Attach the proof picture (for example an FMS screenshot)" });
  if (errors.length) throw AppError.validation(errors);
  const n = String(notes ?? "").replace(/\s+/g, " ").trim().slice(0, 500) || null;
  await db.withTransaction(async (c) => {
    const k = (await c.query("SELECT id, asset_no, status, sim_type, offline_since::text AS since FROM offline_gps_cases WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!k) throw AppError.notFound("Offline case not found");
    if (k.status !== "offline") throw AppError.conflict("This device is no longer in Offline.");
    if (status === "back_online" && k.sim_type === "public" && fix !== "sim_replaced") {
      throw AppError.validation([{ field: "fix", message: "This device has a Public SIM: it can come back online only with “SIM replaced”" }]);
    }
    if (k.since && day < k.since) throw AppError.validation([{ field: "closedOn", message: `The date is before the device went offline (${k.since})` }]);
    await c.query(
      `UPDATE offline_gps_cases SET status = $2, closed_on = $3, closed_fix = $4, closed_notes = $5, closed_by_user_id = $6, closed_at = now(),
              proof_storage_key = $7, proof_mime_type = $8, updated_at = now() WHERE id = $1`,
      [id, status, day, status === "back_online" ? fix : null, n, principal.userId, proof ? proof.storageKey : null, proof ? proof.mimeType : null]
    );
    await audit.record(c, { actor: audit.actorOf(principal), action: `offline.${status}`, entityType: "offline_case", entityId: id, entityLabel: k.asset_no, after: { on: day, fix: status === "back_online" ? FIX_LABEL[fix] : null, notes: n }, requestId });
  });
  return get(id);
}

const AGE = `(${RIYADH_TODAY} - o.offline_since)`;
const SELECT = `
  SELECT o.*, o.offline_since::text AS since, o.closed_on::text AS closed_day, ${AGE} AS age_days,
         to_char(o.last_communication_at AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI:SS') AS last_comm_riyadh,
         coalesce(d.name, o.department_text) AS department, u.display_name AS closed_by
    FROM offline_gps_cases o LEFT JOIN departments d ON d.id = o.department_id LEFT JOIN users u ON u.id = o.closed_by_user_id`;

function dto(r) {
  return {
    id: r.id, assetNo: r.asset_no, assetId: r.asset_id, department: r.department, departmentId: r.department_id,
    gpsImei: r.gps_imei, simIccid: r.sim_iccid, simNo: r.sim_no, simType: r.sim_type, configuration: r.configuration,
    offlineSince: r.since, lastCommunicationAt: r.last_communication_at, lastCommRiyadh: r.last_comm_riyadh, ageDays: r.age_days, status: r.status, offlineAgain: r.offline_again, systemFlag: r.system_flag, systemNote: r.system_note,
    closedOn: r.closed_day, fix: r.closed_fix, fixLabel: r.closed_fix ? FIX_LABEL[r.closed_fix] : null, closedNotes: r.closed_notes, closedBy: r.closed_by, closedAt: r.closed_at,
    hasProof: Boolean(r.proof_storage_key),
  };
}

function filters({ tab = "offline", q, departmentId, simType } = {}) {
  const where = [tab === "completed" ? "o.status <> 'offline'" : "o.status = 'offline'"];
  const params = [];
  if (q) {
    params.push(`%${q}%`);
    where.push(`(o.asset_no ILIKE $${params.length} OR o.gps_imei ILIKE $${params.length} OR o.sim_iccid ILIKE $${params.length} OR o.sim_no ILIKE $${params.length})`);
  }
  if (departmentId) {
    params.push(departmentId);
    where.push(`o.department_id = $${params.length}`);
  }
  if (simType === "public" || simType === "m2mlight") {
    params.push(simType);
    where.push(`o.sim_type = $${params.length}`);
  }
  return { where: `WHERE ${where.join(" AND ")}`, params };
}

async function list(opts = {}) {
  const f = filters(opts);
  const order = opts.tab === "completed" ? "o.closed_at DESC" : "o.offline_since ASC NULLS LAST, o.asset_no";
  const { rows } = await db.query(`${SELECT} ${f.where} ORDER BY ${order} LIMIT ${opts.all ? 100000 : 500}`, f.params);
  const total = (await db.query(`SELECT count(*)::int AS n FROM offline_gps_cases o ${f.where}`, f.params)).rows[0].n;
  const stats = (await db.query(
    `SELECT count(*) FILTER (WHERE o.status = 'offline')::int AS offline,
            count(*) FILTER (WHERE o.status = 'offline' AND ${AGE} > 7)::int AS over7,
            count(*) FILTER (WHERE o.status = 'offline' AND ${AGE} > 14)::int AS over14,
            count(*) FILTER (WHERE o.status = 'offline' AND o.sim_type = 'public')::int AS public,
            count(*) FILTER (WHERE o.status = 'offline' AND o.sim_type = 'm2mlight')::int AS m2mlight,
            count(*) FILTER (WHERE o.status <> 'offline')::int AS completed,
            count(*) FILTER (WHERE o.status = 'back_online')::int AS back_online,
            count(*) FILTER (WHERE o.status = 'gps_removed')::int AS gps_removed
       FROM offline_gps_cases o`
  )).rows[0];
  const lastImport = (await db.query("SELECT i.id, i.file_name, i.uploaded_at, u.display_name AS by FROM offline_imports i LEFT JOIN users u ON u.id = i.uploaded_by_user_id ORDER BY i.uploaded_at DESC, i.id DESC LIMIT 1")).rows[0] || null;
  return { total, stats, lastImport, items: rows.map(dto) };
}

async function get(id) {
  const r = (await db.query(`${SELECT} WHERE o.id = $1`, [id])).rows[0];
  if (!r) throw AppError.notFound("Offline case not found");
  return dto(r);
}

async function proof(id) {
  const r = (await db.query("SELECT proof_storage_key, proof_mime_type FROM offline_gps_cases WHERE id = $1", [id])).rows[0];
  if (!r || !r.proof_storage_key) throw AppError.notFound("Picture not found");
  return { storageKey: r.proof_storage_key, mimeType: r.proof_mime_type };
}

/** Dashboard: offline devices per department / project, split by age. */
async function perDepartment(departmentId = null) {
  const { rows } = await db.query(
    `SELECT o.department_id AS id, coalesce(d.name, o.department_text, 'No department / project') AS name,
            count(*) FILTER (WHERE ${AGE} > 14)::int AS over14,
            count(*) FILTER (WHERE ${AGE} BETWEEN 8 AND 14)::int AS d8to14,
            count(*) FILTER (WHERE ${AGE} <= 7 OR o.offline_since IS NULL)::int AS upto7,
            count(*)::int AS total
       FROM offline_gps_cases o LEFT JOIN departments d ON d.id = o.department_id
      WHERE o.status = 'offline' AND ($1::uuid IS NULL OR o.department_id = $1)
      GROUP BY 1, 2 ORDER BY total DESC, name`,
    [departmentId]
  );
  return rows.map((r) => ({ id: r.id, name: r.name, over14: r.over14, d8to14: r.d8to14, upto7: r.upto7, total: r.total }));
}

async function openCount() {
  return (await db.query("SELECT count(*)::int AS n FROM offline_gps_cases WHERE status = 'offline'")).rows[0].n;
}

module.exports = { preview, apply, closeMissing, importToDelete, deleteImport, updateStatus, list, get, proof, perDepartment, openCount, parseWorkbook, HEADERS, FIX_LABEL };
