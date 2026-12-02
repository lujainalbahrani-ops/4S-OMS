"use strict";

const crypto = require("node:crypto");
const readXlsxFile = require("read-excel-file/node").default;
const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const { digitCell, shown } = require("./simImport.service");
const { deptKey } = require("./installationImport.service");

/**
 * Offline GPS devices (CR-14, decisions 1 Dec 2026). A log of offline progress, not
 * linked to technician operations.
 *
 * Import of the offline report (template columns, matched by name): Asset No. ·
 * Project / Department · GPS IMEI · SIM ICCID · SIM No · SIM Type (Public / M2MLight) ·
 * Configuration Status (Configured / Pending) · Last Communication Date (= Offline since).
 *  - A device already Offline is refreshed ("still offline"), not rejected; a device in
 *    Completed that comes back opens a new case marked "Offline again".
 *  - Each row is compared with the system: "Unknown asset" or "Differs from system"
 *    (IMEI / SIM in the system shown); flagged rows are still imported.
 *  - Devices Offline but missing from the new report are offered as "probably back
 *    online"; the ticked ones close as Back Online · Not in latest report.
 * Update status: Back Online (fixing operation + proof picture; a Public-SIM device
 * only with "SIM replaced") or GPS removed (no picture). Ageing: > 7 days amber,
 * > 14 days red.
 */

const COLUMNS = {
  asset: ["asset no.", "asset no", "asset number", "asset door no.", "door no"],
  dept: ["project / department", "project/department", "department / project", "department", "project"],
  imei: ["gps imei", "imei"],
  iccid: ["sim iccid", "iccid"],
  simNo: ["sim no", "sim no.", "msisdn", "sim number"],
  simType: ["sim type"],
  config: ["configuration status", "configuration", "config status"],
  lastComm: ["last communication date", "last communication", "offline since"],
};
const HEADERS = ["Asset No.", "Project / Department", "GPS IMEI", "SIM ICCID", "SIM No", "SIM Type", "Configuration Status", "Last Communication Date"];
const KEYS = ["asset", "dept", "imei", "iccid", "simNo", "simType", "config", "lastComm"];
const FIX_LABEL = { gps_replaced: "GPS replaced", sim_replaced: "SIM replaced", configuration_done: "Configuration done", maintenance: "Maintenance", not_in_report: "Not in latest report" };
const MAX_BYTES = 15 * 1024 * 1024;
const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s_]+/g, " ");
const assetKey = (v) => String(v || "").replace(/\s+/g, "").toUpperCase();
const RIYADH_TODAY = "(now() AT TIME ZONE 'Asia/Riyadh')::date";
const riyadhDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());

const isoDate = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
};
/** DD/MM/YYYY (a time after the date is accepted), YYYY-MM-DD, a date cell or an Excel serial. */
function lastCommCell(v) {
  if (v === null || v === undefined || shown(v) === "") return { value: null };
  let out = null;
  if (v instanceof Date) out = Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  else if (typeof v === "number") out = v > 18264 && v < 73051 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10) : null;
  else {
    const s = String(v).trim();
    let m;
    if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T]+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AaPp][Mm])?)?$/))) out = isoDate(+m[3], +m[2], +m[1]);
    else if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?$/))) out = isoDate(+m[1], +m[2], +m[3]);
  }
  if (!out) return { error: "Last Communication Date is not a date (use DD/MM/YYYY)" };
  if (out > riyadhDay()) return { error: "Last Communication Date is in the future" };
  if (out < "2015-01-01") return { error: "Last Communication Date is too old" };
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
      const im = digitCell(cell(row, "imei"), "GPS IMEI");
      if (im.error) reasons.push(im.error);
      else if (im.value && !/^\d{15}$/.test(im.value)) reasons.push("GPS IMEI must be 15 digits");
      const ic = digitCell(cell(row, "iccid"), "SIM ICCID");
      if (ic.error) reasons.push(ic.error);
      else if (ic.value && !/^\d{18,20}$/.test(ic.value)) reasons.push("SIM ICCID must be 18–20 digits");
      const sn = digitCell(cell(row, "simNo"), "SIM No");
      let simNo = sn.value;
      if (sn.error) reasons.push(sn.error);
      else if (simNo) {
        if (/^8\d{11}$/.test(simNo)) simNo = `966${simNo}`;
        if (!/^\d{9,15}$/.test(simNo)) reasons.push("SIM No must be 9–15 digits");
      }
      const st = norm(cell(row, "simType")).replace(/\s/g, "");
      const simType = st === "public" ? "public" : st === "m2mlight" ? "m2mlight" : null;
      if (st && !simType) reasons.push("SIM Type must be Public or M2MLight");
      const cf = norm(cell(row, "config"));
      const configuration = cf === "configured" ? "configured" : ["pending", "requires configuration", "not configured"].includes(cf) ? "pending" : null;
      if (cf && !configuration) reasons.push("Configuration Status must be Configured or Pending");
      const lc = lastCommCell(cell(row, "lastComm"));
      if (lc.error) reasons.push(lc.error);
      if (reasons.length) return void rejected.push({ row: rowNo, values, reason: reasons.join("; ") });
      seen.set(assetKey(assetNo), rowNo);
      rows.push({
        row: rowNo, values, assetNo, key: assetKey(assetNo), dept: shown(cell(row, "dept")).replace(/\s+/g, " ").slice(0, 120) || null,
        imei: im.value || null, iccid: ic.value || null, simNo: simNo || null, simType, configuration, offlineSince: lc.value,
      });
    });
    return { sheet: sheet.sheet, rows, rejected, columnsFound: Object.fromEntries(Object.entries(idx).map(([k, v]) => [k, v !== -1])) };
  }
  throw AppError.validation([{ field: "file", message: "No sheet has an Asset No. column" }]);
}

/** Compare the rows with the open / closed cases and with the system. */
async function plan(c, parsed) {
  const keys = parsed.rows.map((r) => r.key);
  const open = new Map((await c.query("SELECT id, asset_key FROM offline_gps_cases WHERE status = 'offline'")).rows.map((x) => [x.asset_key, x.id]));
  const closed = new Set((await c.query("SELECT DISTINCT asset_key FROM offline_gps_cases WHERE status <> 'offline' AND asset_key = ANY($1::text[])", [keys])).rows.map((x) => x.asset_key));
  const sys = new Map((await c.query(
    `SELECT upper(replace(a.asset_no, ' ', '')) AS k, a.id, a.department_id, d.imei, s.iccid
       FROM assets a
       LEFT JOIN installations i ON i.asset_id = a.id AND i.device_type = 'gps' AND i.removed_at IS NULL
       LEFT JOIN devices d ON d.id = i.device_id LEFT JOIN sim_cards s ON s.id = i.sim_card_id
      WHERE upper(replace(a.asset_no, ' ', '')) = ANY($1::text[])`,
    [keys]
  )).rows.map((x) => [x.k, x]));
  const departments = new Map((await c.query("SELECT id, name FROM departments")).rows.map((d) => [deptKey(d.name), d.id]));
  const aliases = new Map((await c.query("SELECT alias_key, canonical_name FROM department_aliases")).rows.map((a) => [a.alias_key, a.canonical_name]));
  const deptOf = (name) => {
    if (!name) return null;
    const k = deptKey(name);
    return departments.get(k) || (aliases.has(k) ? departments.get(deptKey(aliases.get(k))) : null) || null;
  };
  const rows = parsed.rows.map((r) => {
    const s = sys.get(r.key);
    let flag = null;
    let note = null;
    if (!s) {
      flag = "unknown_asset";
      note = "Asset not in the system";
    } else {
      const diffs = [];
      if (!s.imei) diffs.push("no GPS installed in the system");
      else if (r.imei && r.imei !== s.imei) diffs.push(`GPS in the system: ${s.imei}`);
      if (s.imei && r.iccid && r.iccid !== s.iccid) diffs.push(`SIM in the system: ${s.iccid || "none"}`);
      if (diffs.length) {
        flag = "differs";
        note = diffs.join(" · ");
      }
    }
    const action = open.has(r.key) ? "still" : closed.has(r.key) ? "again" : "new";
    return { ...r, action, caseId: open.get(r.key) || null, assetId: s ? s.id : null, departmentId: deptOf(r.dept) || (s ? s.department_id : null), flag, note };
  });
  const inFile = new Set(keys);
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
    differs: n((r) => r.flag === "differs"),
    unknownAsset: n((r) => r.flag === "unknown_asset"),
    probablyBackOnline: p.missing.length,
    missingColumns: Object.entries(parsed.columnsFound).filter(([, v]) => !v).map(([k]) => HEADERS[KEYS.indexOf(k)]),
  };
}

const ACTION_LABEL = { new: "New offline", still: "Still offline", again: "Offline again" };
function sampleOf(p) {
  return p.rows.slice(0, 200).map((r) => ({ row: r.row, values: r.values, action: ACTION_LABEL[r.action], flag: r.flag, note: r.note }));
}

async function preview({ buffer }) {
  const parsed = await parseWorkbook(buffer);
  const p = await plan(db, parsed);
  return { headers: HEADERS, ...counts(parsed, p), validSample: sampleOf(p), rejectedRows: parsed.rejected, flaggedRows: p.rows.filter((r) => r.flag).map((r) => ({ row: r.row, values: r.values, reason: r.flag === "differs" ? `Differs from system: ${r.note}` : "Unknown asset" })), missing: p.missing };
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
          `UPDATE offline_gps_cases SET asset_no = $2, asset_id = $3, department_text = $4, department_id = $5, gps_imei = $6, sim_iccid = $7, sim_no = $8,
                  sim_type = $9, configuration = $10, offline_since = coalesce($11, offline_since), system_flag = $12, system_note = $13, last_import_id = $14, updated_at = now()
            WHERE id = $1`,
          [r.caseId, r.assetNo, r.assetId, r.dept, r.departmentId, r.imei, r.iccid, r.simNo, r.simType, r.configuration, r.offlineSince, r.flag, r.note, imp]
        );
      } else {
        await c.query(
          `INSERT INTO offline_gps_cases (asset_no, asset_key, asset_id, department_text, department_id, gps_imei, sim_iccid, sim_no, sim_type, configuration,
                                          offline_since, offline_again, system_flag, system_note, first_import_id, last_import_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, coalesce($11, ${RIYADH_TODAY}), $12, $13, $14, $15, $15)`,
          [r.assetNo, r.key, r.assetId, r.dept, r.departmentId, r.imei, r.iccid, r.simNo, r.simType, r.configuration, r.offlineSince, r.action === "again", r.flag, r.note, imp]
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
         coalesce(d.name, o.department_text) AS department, u.display_name AS closed_by
    FROM offline_gps_cases o LEFT JOIN departments d ON d.id = o.department_id LEFT JOIN users u ON u.id = o.closed_by_user_id`;

function dto(r) {
  return {
    id: r.id, assetNo: r.asset_no, assetId: r.asset_id, department: r.department, departmentId: r.department_id,
    gpsImei: r.gps_imei, simIccid: r.sim_iccid, simNo: r.sim_no, simType: r.sim_type, configuration: r.configuration,
    offlineSince: r.since, ageDays: r.age_days, status: r.status, offlineAgain: r.offline_again, systemFlag: r.system_flag, systemNote: r.system_note,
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
  const lastImport = (await db.query("SELECT i.file_name, i.uploaded_at, u.display_name AS by FROM offline_imports i LEFT JOIN users u ON u.id = i.uploaded_by_user_id ORDER BY i.uploaded_at DESC LIMIT 1")).rows[0] || null;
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

module.exports = { preview, apply, closeMissing, updateStatus, list, get, proof, perDepartment, openCount, parseWorkbook, HEADERS, FIX_LABEL };
