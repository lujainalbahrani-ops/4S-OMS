"use strict";

const crypto = require("node:crypto");
const readXlsxFile = require("read-excel-file/node").default;
const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");

/**
 * GPS / Dashcam / AI camera imports (Sprint 2; built from the real inventory
 * files, decisions 2 Dec 2026).
 *
 *   GPS        IMEI · Reconfiguration Status (Done / Pending)
 *   Dashcam    D_IMEI · D_Serial · Configuration Status (Done / Pending)
 *   AI camera  A.I Camera No.
 *
 * - New devices start as Available stock. The installation sheet (later) links
 *   installed devices to their assets.
 * - Done -> Configured, Pending (or empty) -> Requires configuration.
 * - IMEIs must be 15 digits with a valid check digit; others are rejected.
 * - A repeated row with the same data counts once. An AI camera serial listed
 *   twice counts once.
 * - A Dashcam serial shared by different IMEIs (in the file or with a Dashcam
 *   already saved) is left empty and flagged "serial to review"; the device is
 *   still imported with its IMEI.
 * - Existing devices (same IMEI / AI serial) get the configuration status and
 *   serial from the file; the inventory status is never changed by an import,
 *   and an empty cell never erases a saved value.
 */

const TYPES = {
  gps: {
    label: "GPS",
    headers: ["IMEI", "Reconfiguration Status"],
    columns: { imei: ["imei", "gps imei"], config: ["reconfiguration status", "configuration status", "configuration", "configured"] },
    key: "imei",
  },
  dashcam: {
    label: "Dashcam",
    headers: ["D_IMEI", "D_Serial", "Configuration Status"],
    columns: { imei: ["d imei", "d_imei", "imei", "dashcam imei"], serial: ["d serial", "d_serial", "serial", "dashcam serial", "serial number"], config: ["configuration status", "reconfiguration status", "configuration", "configured"] },
    key: "imei",
  },
  ai_camera: {
    label: "AI camera",
    headers: ["A.I Camera No."],
    columns: { serial: ["a.i camera no.", "a.i camera no", "ai camera no.", "ai camera no", "ai camera serial", "serial", "serial number"] },
    key: "serial",
  },
};
const MAX_BYTES = 15 * 1024 * 1024;
const PREVIEW_SAMPLE = 10;

const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s_]+/g, " ");
const shown = (v) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

/** IMEI check digit (Luhn). */
function imeiCheckOk(imei) {
  let sum = 0;
  [...imei].reverse().forEach((c, i) => {
    let d = Number(c);
    if (i % 2) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  });
  return sum % 10 === 0;
}

function imeiCell(v, label) {
  if (v === null || v === undefined || shown(v) === "") return { value: null };
  if (typeof v === "number") {
    if (!Number.isSafeInteger(v) || v < 0) return { error: `${label} lost digits in Excel. Format the column as Text and type it again` };
    v = String(v);
  }
  const d = String(v).trim().replace(/[\s-]/g, "");
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(d)) return { error: `${label} is in scientific notation (lost digits). Format the column as Text and type it again` };
  if (!/^\d+$/.test(d)) return { error: `${label} may only contain digits` };
  if (d.length !== 15) return { error: `${label} must be 15 digits (${d.length} found)` };
  if (!imeiCheckOk(d)) return { error: `${label} check digit is wrong — check the number on the device` };
  return { value: d };
}

function serialCell(v, label) {
  const s = shown(v).replace(/\s+/g, "").toUpperCase();
  if (!s || /^[-–—.]+$/.test(s)) return { value: null };
  if (!/^[A-Z0-9-]{2,40}$/.test(s)) return { error: `${label} may only contain letters, digits and "-" (2–40 characters)` };
  return { value: s };
}

function configCell(v) {
  const s = norm(v);
  if (!s) return { value: "requires_configuration", empty: true };
  if (["done", "configured", "yes", "y"].includes(s)) return { value: "configured" };
  if (["pending", "requires configuration", "not configured", "no", "n"].includes(s)) return { value: "requires_configuration" };
  return { error: "Configuration Status must be Done or Pending" };
}

async function parseWorkbook(type, buffer) {
  const t = TYPES[type];
  if (!buffer || buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw AppError.validation([{ field: "file", message: "The file is not an Excel workbook (.xlsx)" }]);
  }
  let sheets;
  try {
    sheets = await readXlsxFile(buffer);
  } catch {
    throw AppError.validation([{ field: "file", message: "The Excel file could not be read" }]);
  }
  const keyNames = t.columns[t.key];
  for (const sheet of sheets) {
    const data = sheet.data || [];
    const headerIndex = data.slice(0, 20).findIndex((row) => (row || []).some((c) => keyNames.includes(norm(c))));
    if (headerIndex === -1) continue;
    const header = data[headerIndex].map(norm);
    const idx = {};
    for (const [k, names] of Object.entries(t.columns)) idx[k] = header.findIndex((h) => names.includes(h));
    if (type === "dashcam" && idx.serial === -1) throw AppError.validation([{ field: "file", message: "Missing column: D_Serial" }]);
    const cell = (row, k) => (idx[k] === undefined || idx[k] === -1 ? null : row[idx[k]]);

    const rows = [];
    const rejected = [];
    const seen = new Map();
    let repeats = 0;
    let configEmpty = 0;
    data.slice(headerIndex + 1).forEach((row, i) => {
      const rowNo = headerIndex + 2 + i;
      if (!row) return;
      const values = t.headers.map((_, k) => shown(cell(row, ["imei", "serial", "config"].filter((x) => t.columns[x])[k])));
      if (values.every((v) => !v)) return;
      const reasons = [];
      let imei = null;
      let serial = null;
      let config = null;
      if (t.columns.imei) {
        const c = imeiCell(cell(row, "imei"), t.headers[0]);
        if (c.error) reasons.push(c.error);
        else if (!c.value) reasons.push(`${t.headers[0]} is empty`);
        imei = c.value;
      }
      if (t.columns.serial) {
        const c = serialCell(cell(row, "serial"), type === "dashcam" ? "D_Serial" : "Serial");
        if (c.error) reasons.push(c.error);
        else if (!c.value && type === "ai_camera") reasons.push("A.I Camera No. is empty");
        serial = c.value;
      }
      if (t.columns.config) {
        const c = configCell(cell(row, "config"));
        if (c.error) reasons.push(c.error);
        config = c.value;
        if (c.empty && !reasons.length) configEmpty += 1;
      }
      if (reasons.length) return void rejected.push({ row: rowNo, values, reason: reasons.join("; ") });
      const key = t.key === "imei" ? imei : serial;
      const earlier = seen.get(key);
      if (earlier) {
        if (earlier.serial === serial && earlier.config === config) {
          repeats += 1;
          return;
        }
        return void rejected.push({ row: rowNo, values, reason: `${t.key === "imei" ? t.headers[0] : "Serial"} repeated with different details (first on row ${earlier.row})` });
      }
      const r = { row: rowNo, values, imei, serial, config, review: false };
      seen.set(key, r);
      rows.push(r);
    });
    return { sheet: sheet.sheet, rows, rejected, repeats, configEmpty };
  }
  throw AppError.validation([{ field: "file", message: `No sheet has a ${t.headers[0]} column` }]);
}

/** Compare with the saved devices: add, update (configuration / serial) or unchanged; flag Dashcam serial clashes. */
async function plan(client, type, parsed) {
  const t = TYPES[type];
  const rows = parsed.rows.map((r) => ({ ...r }));
  const imeis = rows.map((r) => r.imei).filter(Boolean);
  const serials = rows.map((r) => r.serial).filter(Boolean);
  const { rows: saved } = await client.query(
    `SELECT id, device_type, imei, serial_number, configuration_status, serial_needs_review FROM devices
      WHERE imei = ANY($1::text[]) OR (serial_number = ANY($2::text[]) AND device_type = $3)`,
    [imeis, serials, type]
  );
  const byImei = new Map(saved.filter((d) => d.imei).map((d) => [d.imei, d]));
  const bySerial = new Map(saved.filter((d) => d.device_type === type && d.serial_number).map((d) => [d.serial_number, d]));
  const rejected = [...parsed.rejected];
  const clashes = [];

  if (type === "dashcam") {
    // A serial on more than one IMEI in the file, or already on another saved Dashcam: keep the IMEI, leave the serial for review.
    const count = new Map();
    rows.forEach((r) => r.serial && count.set(r.serial, (count.get(r.serial) || 0) + 1));
    rows.forEach((r) => {
      if (!r.serial) return;
      const other = bySerial.get(r.serial);
      const inFile = count.get(r.serial) > 1;
      if (inFile || (other && other.imei !== r.imei)) {
        clashes.push({ row: r.row, values: r.values, reason: inFile ? "D_Serial is on more than one D_IMEI in this file" : "D_Serial is already on another Dashcam" });
        r.serial = null;
        r.review = true;
      }
    });
  }

  const add = [];
  const update = [];
  let unchanged = 0;
  for (const r of rows) {
    const cur = t.key === "imei" ? byImei.get(r.imei) : bySerial.get(r.serial);
    if (cur && cur.device_type !== type) {
      rejected.push({ row: r.row, values: r.values, reason: `This IMEI is already registered as a ${TYPES[cur.device_type].label}` });
      continue;
    }
    if (!cur) {
      add.push(r);
      continue;
    }
    if (type === "ai_camera") {
      unchanged += 1;
      continue;
    }
    const next = {
      config: r.config || cur.configuration_status,
      serial: type === "dashcam" ? r.serial || cur.serial_number : null,
      // A saved Dashcam keeps its serial; it is flagged only if it has none and the file's serial clashed.
      review: type === "dashcam" ? !(r.serial || cur.serial_number) && (r.review || cur.serial_needs_review) : false,
    };
    if (next.config === cur.configuration_status && next.serial === cur.serial_number && next.review === cur.serial_needs_review) unchanged += 1;
    else update.push({ id: cur.id, row: r.row, values: r.values, ...next });
  }
  rejected.sort((a, b) => a.row - b.row);
  return { add, update, unchanged, rejected, clashes };
}

function summary(type, parsed, p) {
  const valid = [...p.add, ...p.update];
  return {
    type,
    sheet: parsed.sheet,
    rowsRead: parsed.rows.length + parsed.rejected.length + parsed.repeats,
    added: p.add.length,
    updated: p.update.length,
    unchanged: p.unchanged,
    rejected: p.rejected.length,
    repeats: parsed.repeats,
    configured: valid.filter((r) => r.config === "configured").length,
    requiresConfiguration: valid.filter((r) => r.config === "requires_configuration").length,
    configEmpty: parsed.configEmpty,
    serialToReview: p.clashes.length,
  };
}

function check(type, buffer) {
  if (!TYPES[type]) throw AppError.notFound("Unknown device type");
  if (!buffer || !buffer.length) throw AppError.validation([{ field: "file", message: "The file is empty" }]);
  if (buffer.length > MAX_BYTES) throw AppError.payloadTooLarge("The file is larger than 15 MB");
}

async function preview(type, { buffer }) {
  check(type, buffer);
  const parsed = await parseWorkbook(type, buffer);
  const p = await plan(db, type, parsed);
  const sample = [...p.add.map((r) => ({ ...r, action: "add" })), ...p.update.map((r) => ({ ...r, action: "update" }))]
    .sort((a, b) => a.row - b.row)
    .slice(0, PREVIEW_SAMPLE)
    .map((r) => ({ row: r.row, action: r.action, values: r.values }));
  return { headers: TYPES[type].headers, ...summary(type, parsed, p), validSample: sample, rejectedRows: p.rejected, serialReviewRows: p.clashes };
}

async function apply(principal, type, { buffer, fileName }, requestId) {
  check(type, buffer);
  const parsed = await parseWorkbook(type, buffer);
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const name = String(fileName || `${TYPES[type].label} import.xlsx`).slice(0, 200);
  return db.withTransaction(async (c) => {
    await c.query("LOCK TABLE devices IN SHARE ROW EXCLUSIVE MODE");
    const p = await plan(c, type, parsed);
    if (!p.add.length && !p.update.length && !p.unchanged) throw AppError.validation([{ field: "file", message: "No valid device rows were found" }]);
    const s = summary(type, parsed, p);
    const { rows: batch } = await c.query(
      `INSERT INTO import_batches (import_type, file_name, file_sha256, uploaded_by_user_id, rows_total, rows_valid, rows_rejected)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [type, name, sha256, principal.userId, s.rowsRead, s.rowsRead - s.rejected, s.rejected]
    );
    const batchId = batch[0].id;
    for (let i = 0; i < p.add.length; i += 500) {
      const part = p.add.slice(i, i + 500);
      const values = [];
      const params = [];
      part.forEach((r, j) => {
        const b = j * 7;
        values.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}::boolean, $${b + 6}::uuid, $${b + 7}::uuid)`);
        params.push(type, r.imei, r.serial, type === "ai_camera" ? null : r.config, r.review, batchId, principal.userId);
      });
      await c.query(
        `INSERT INTO devices (device_type, imei, serial_number, configuration_status, serial_needs_review, import_batch_id, created_by_user_id)
         VALUES ${values.join(",")}`,
        params
      );
    }
    for (const u of p.update) {
      await c.query(
        "UPDATE devices SET configuration_status = $2, serial_number = $3, serial_needs_review = $4, updated_at = now() WHERE id = $1",
        [u.id, u.config, u.serial, u.review]
      );
    }
    const stored = { ...s, rejectedRows: p.rejected.map((r) => ({ row: r.row, reason: r.reason })), serialReviewRows: p.clashes.map((r) => ({ row: r.row, reason: r.reason })) };
    await c.query("UPDATE import_batches SET summary = $2 WHERE id = $1", [batchId, stored]);
    // Counts only in the audit log.
    await audit.record(c, { actor: audit.actorOf(principal), action: "devices.imported", entityType: "import_batch", entityId: batchId, entityLabel: name, after: s, requestId });
    return { batchId, fileName: name, headers: TYPES[type].headers, ...s, rejectedRows: p.rejected, serialReviewRows: p.clashes };
  });
}

async function listImports(type, limit = 10) {
  const { rows } = await db.query(
    `SELECT b.id, b.file_name, b.uploaded_at, b.rows_rejected, b.summary, u.display_name AS uploaded_by
       FROM import_batches b LEFT JOIN users u ON u.id = b.uploaded_by_user_id
      WHERE b.import_type = $1 ORDER BY b.uploaded_at DESC LIMIT $2`,
    [type, limit]
  );
  return rows.map((r) => ({
    id: r.id, fileName: r.file_name, uploadedAt: r.uploaded_at, uploadedBy: r.uploaded_by,
    added: r.summary.added || 0, updated: r.summary.updated || 0, rowsRejected: r.rows_rejected, serialToReview: r.summary.serialToReview || 0,
  }));
}

module.exports = { preview, apply, listImports, parseWorkbook, imeiCheckOk, TYPES };
