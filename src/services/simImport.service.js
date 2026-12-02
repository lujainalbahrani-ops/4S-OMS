"use strict";

const crypto = require("node:crypto");
const readXlsxFile = require("read-excel-file/node").default;
const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");

/**
 * SIM inventory import (Sprint 2; template built from the real "Bin Quraya SIMs
 * Inventory" file, decisions 2 Dec 2026).
 *
 * Columns (header row, any order, case and spacing ignored):
 *   IMSI · MSISDN · ICCID · SIM TYPE · Package · SIM Status · Activation Date
 *
 * - Rows are matched by ICCID. New SIMs are added, existing ones updated. A file
 *   may hold only new SIMs, so SIMs missing from the file are left alone.
 * - GPS or Dashcam comes from Package ("10 MB - GPS" / "10 GB - Dashcam").
 * - IMSI and the activation date may be empty, even for Active SIMs: they come
 *   in a later file. An empty cell never erases a value already saved.
 * - SIM TYPE sets the profile and the starting status: M2MLight -> Available,
 *   Public -> Public, Private individual -> Private (must be converted to
 *   M2MLight before it can be installed). A later file showing M2MLight makes a
 *   Private SIM Available.
 * - The status set in the app (Available / Defective) is kept unless the type
 *   changes.
 *
 * preview() reads and checks the file without writing anything; apply() runs the
 * same checks again inside a transaction and writes. The audit log gets counts
 * only.
 */

const COLUMNS = {
  imsi: ["imsi"],
  msisdn: ["msisdn", "sim no", "sim no.", "sim number", "mobile number"],
  iccid: ["iccid", "sim iccid"],
  type: ["sim type", "type", "profile"],
  package: ["package", "sim package"],
  status: ["sim status", "status"],
  activationDate: ["activation date", "activated sim card date", "activated date"],
};
const HEADERS = ["IMSI", "MSISDN", "ICCID", "SIM TYPE", "Package", "SIM Status", "Activation Date"];
const MAX_BYTES = 15 * 1024 * 1024;
const PREVIEW_VALID_ROWS = 10;

const PROFILE_OF = { m2mlight: "m2mlight", public: "public", "private individual": "private_individual" };
const PROFILE_LABEL = { m2mlight: "M2MLight", public: "Public", private_individual: "Private individual" };
const STATUS_FOR_PROFILE = { m2mlight: "available", public: "public", private_individual: "private" };

const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s_]+/g, " ");

/** Text of a cell as the user sees it (for previews and the rejected-rows file). */
function shown(v) {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  return String(v).trim();
}

/**
 * Read an identifier cell as digits. A number cell longer than 15 digits has
 * already lost digits in Excel, so it is refused rather than guessed.
 */
function digitCell(v, label) {
  if (v === null || v === undefined) return { value: null };
  if (typeof v === "number") {
    if (!Number.isSafeInteger(v) || v < 0) return { error: `${label} was saved as a number in Excel and lost digits. Format the column as Text and type it again` };
    return { value: String(v) };
  }
  const s = String(v).trim();
  if (/^[-–—\s.]*$/.test(s)) return { value: null }; // empty, "-" and similar placeholders
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(s)) return { error: `${label} is in scientific notation (lost digits). Format the column as Text and type it again` };
  const d = s.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(d)) return { error: `${label} may only contain digits` };
  return { value: d };
}

/** Saudi M2M numbers are stored with the 966 country code; some files drop it. */
function normalizeMsisdn(d) {
  if (/^8\d{11}$/.test(d)) return `966${d}`;
  return d;
}

const iso = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
};

/** Activation date: a date cell, an Excel serial number, or text YYYY-MM-DD / DD/MM/YYYY. */
function dateCell(v) {
  if (v === null || v === undefined || shown(v) === "" || /^[-–—\s.]*$/.test(shown(v))) return { value: null };
  let out = null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return { error: "Activation Date is not a valid date" };
    // Excel's "zero" date (1899/1900) means no date.
    if (v.getUTCFullYear() < 1950) return { value: null };
    out = v.toISOString().slice(0, 10);
  } else if (typeof v === "number") {
    if (v < 1) return { value: null };
    if (v < 18264 || v > 73051) return { error: "Activation Date is not a valid date" };
    out = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000).toISOString().slice(0, 10);
  } else {
    const s = String(v).trim();
    let m;
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) out = iso(+m[1], +m[2], +m[3]);
    else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) out = iso(+m[3], +m[2], +m[1]);
    if (!out) return { error: "Activation Date is not a date (use the format YYYY-MM-DD)" };
  }
  if (out < "2000-01-01") return { error: "Activation Date is before the year 2000" };
  if (out > new Date().toISOString().slice(0, 10)) return { error: "Activation Date is in the future" };
  return { value: out };
}

/** Parse and check the workbook (no database access). */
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
    const headerIndex = data.slice(0, 20).findIndex((row) => (row || []).some((c) => COLUMNS.iccid.includes(norm(c))));
    if (headerIndex === -1) continue;
    const header = data[headerIndex].map(norm);
    const idx = {};
    for (const [key, names] of Object.entries(COLUMNS)) idx[key] = header.findIndex((h) => names.includes(h));
    const missing = ["iccid", "type", "package", "status"].filter((k) => idx[k] === -1);
    if (missing.length) {
      const names = { iccid: "ICCID", type: "SIM TYPE", package: "Package", status: "SIM Status" };
      throw AppError.validation([{ field: "file", message: `Missing column(s): ${missing.map((k) => names[k]).join(", ")}` }]);
    }
    const cell = (row, key) => (idx[key] === -1 ? null : row[idx[key]]);

    const rows = [];
    const rejected = [];
    const seen = { iccid: new Map(), msisdn: new Map(), imsi: new Map() };
    let msisdnFixed = 0;
    data.slice(headerIndex + 1).forEach((row, i) => {
      const rowNo = headerIndex + 2 + i;
      if (!row) return;
      const values = HEADERS.map((_, k) => shown(cell(row, ["imsi", "msisdn", "iccid", "type", "package", "status", "activationDate"][k])));
      const iccidCell = digitCell(cell(row, "iccid"), "ICCID");
      const imsiCell = digitCell(cell(row, "imsi"), "IMSI");
      const msisdnCell = digitCell(cell(row, "msisdn"), "MSISDN");
      // Rows with no ICCID, IMSI or MSISDN are filler (blank or "0" rows below the data).
      if (!iccidCell.value && !iccidCell.error && !imsiCell.value && !msisdnCell.value) return;

      const reasons = [];
      const bad = (m) => reasons.push(m);
      const iccid = iccidCell.value;
      if (iccidCell.error) bad(iccidCell.error);
      else if (!iccid) bad("ICCID is empty");
      else if (!/^\d{18,20}$/.test(iccid)) bad("ICCID must be 18–20 digits");
      else if (seen.iccid.has(iccid)) bad(`ICCID repeated (first on row ${seen.iccid.get(iccid)})`);

      let msisdn = null;
      if (msisdnCell.error) bad(msisdnCell.error);
      else if (msisdnCell.value) {
        msisdn = normalizeMsisdn(msisdnCell.value);
        if (msisdn !== msisdnCell.value) msisdnFixed += 1;
        if (!/^\d{9,15}$/.test(msisdn)) bad("MSISDN must be 9–15 digits");
        else if (seen.msisdn.has(msisdn)) bad(`MSISDN repeated (first on row ${seen.msisdn.get(msisdn)})`);
      }

      const imsi = imsiCell.value;
      if (imsiCell.error) bad(imsiCell.error);
      else if (imsi && !/^\d{15}$/.test(imsi)) bad("IMSI must be 15 digits");
      else if (imsi && seen.imsi.has(imsi)) bad(`IMSI repeated (first on row ${seen.imsi.get(imsi)})`);

      const typeText = norm(cell(row, "type"));
      const profile = PROFILE_OF[typeText];
      if (!profile) bad(typeText && typeText !== "0" ? "SIM TYPE must be M2MLight, Public or Private individual" : "SIM TYPE is empty");

      const pkg = norm(cell(row, "package"));
      const category = /\bgps\b/.test(pkg) ? "gps" : /dash ?cam/.test(pkg) ? "dashcam" : null;
      if (!category) bad(pkg ? "Package must say GPS or Dashcam (for example 10 MB - GPS)" : "Package is empty");

      const st = norm(cell(row, "status"));
      const providerStatus = st === "active" ? "active" : st === "inactive" ? "inactive" : null;
      if (!providerStatus) bad(st ? "SIM Status must be ACTIVE or INACTIVE" : "SIM Status is empty");

      const date = dateCell(cell(row, "activationDate"));
      if (date.error) bad(date.error);

      if (reasons.length) return void rejected.push({ row: rowNo, values, reason: reasons.join("; ") });
      seen.iccid.set(iccid, rowNo);
      if (msisdn) seen.msisdn.set(msisdn, rowNo);
      if (imsi) seen.imsi.set(imsi, rowNo);
      rows.push({ row: rowNo, values, iccid, msisdn, imsi, profile, category, providerStatus, activationDate: date.value });
    });
    return { sheet: sheet.sheet, rows, rejected, msisdnFixed };
  }
  throw AppError.validation([{ field: "file", message: "No sheet has an ICCID column" }]);
}

/**
 * Compare the parsed rows with the SIMs already saved and decide, per row, to
 * add, update or leave it. Rows whose MSISDN or IMSI is already on another SIM
 * are moved to the rejected list.
 */
async function plan(client, parsed) {
  const iccids = parsed.rows.map((r) => r.iccid);
  const msisdns = parsed.rows.map((r) => r.msisdn).filter(Boolean);
  const imsis = parsed.rows.map((r) => r.imsi).filter(Boolean);
  const { rows: existing } = await client.query(
    `SELECT id, iccid, msisdn, imsi, sim_category, profile, status, provider_status, to_char(activation_date, 'YYYY-MM-DD') AS activation_date
       FROM sim_cards WHERE iccid = ANY($1::text[]) OR msisdn = ANY($2::text[]) OR imsi = ANY($3::text[])`,
    [iccids, msisdns, imsis]
  );
  const byIccid = new Map(existing.map((s) => [s.iccid, s]));
  const byMsisdn = new Map(existing.filter((s) => s.msisdn).map((s) => [s.msisdn, s]));
  const byImsi = new Map(existing.filter((s) => s.imsi).map((s) => [s.imsi, s]));

  const inserts = [];
  const updates = [];
  const rejected = [...parsed.rejected];
  let unchanged = 0;
  let converted = 0;
  for (const r of parsed.rows) {
    const cur = byIccid.get(r.iccid);
    const otherM = r.msisdn && byMsisdn.get(r.msisdn);
    const otherI = r.imsi && byImsi.get(r.imsi);
    if (otherM && otherM.iccid !== r.iccid) {
      rejected.push({ row: r.row, values: r.values, reason: `MSISDN is already on SIM ${otherM.iccid}` });
      continue;
    }
    if (otherI && otherI.iccid !== r.iccid) {
      rejected.push({ row: r.row, values: r.values, reason: `IMSI is already on SIM ${otherI.iccid}` });
      continue;
    }
    if (!cur) {
      inserts.push({ ...r, status: STATUS_FOR_PROFILE[r.profile] });
      continue;
    }
    const next = {
      msisdn: r.msisdn || cur.msisdn,
      imsi: r.imsi || cur.imsi,
      activationDate: r.activationDate || cur.activation_date,
      category: r.category,
      profile: r.profile,
      providerStatus: r.providerStatus,
      // Keep Available / Defective set in the app unless the type changed.
      status: r.profile === cur.profile ? cur.status : STATUS_FOR_PROFILE[r.profile],
    };
    const same =
      next.msisdn === cur.msisdn && next.imsi === cur.imsi && next.activationDate === cur.activation_date && next.category === cur.sim_category &&
      next.profile === cur.profile && next.providerStatus === cur.provider_status && next.status === cur.status;
    if (same) {
      unchanged += 1;
      continue;
    }
    if (cur.profile === "private_individual" && r.profile === "m2mlight") converted += 1;
    updates.push({ id: cur.id, row: r.row, ...next });
  }
  rejected.sort((a, b) => a.row - b.row);
  return { inserts, updates, unchanged, converted, rejected };
}

function counts(parsed, p) {
  const by = (list, k) => list.reduce((m, r) => ((m[r[k]] = (m[r[k]] || 0) + 1), m), {});
  const valid = [...p.inserts, ...p.updates];
  return {
    sheet: parsed.sheet,
    rowsRead: parsed.rows.length + parsed.rejected.length,
    added: p.inserts.length,
    updated: p.updates.length,
    unchanged: p.unchanged,
    rejected: p.rejected.length,
    convertedToM2MLight: p.converted,
    msisdnCountryCodeAdded: parsed.msisdnFixed,
    addedByCategory: by(p.inserts, "category"),
    addedByProfile: by(p.inserts, "profile"),
    withoutImsi: valid.filter((r) => !r.imsi).length,
    withoutActivationDate: valid.filter((r) => !r.activationDate).length,
  };
}

function checkUpload(buffer) {
  if (!buffer || !buffer.length) throw AppError.validation([{ field: "file", message: "The file is empty" }]);
  if (buffer.length > MAX_BYTES) throw AppError.payloadTooLarge("The file is larger than 15 MB");
}

/** Read and check the file; nothing is written. */
async function preview({ buffer }) {
  checkUpload(buffer);
  const parsed = await parseWorkbook(buffer);
  const p = await plan(db, parsed);
  const sample = [...p.inserts.map((r) => ({ ...r, action: "add" })), ...p.updates.map((u) => ({ ...parsed.rows.find((r) => r.row === u.row), action: "update" }))]
    .sort((a, b) => a.row - b.row)
    .slice(0, PREVIEW_VALID_ROWS)
    .map((r) => ({ row: r.row, action: r.action, values: r.values }));
  return { headers: HEADERS, ...counts(parsed, p), validSample: sample, rejectedRows: p.rejected };
}

async function apply(principal, { buffer, fileName }, requestId) {
  checkUpload(buffer);
  const parsed = await parseWorkbook(buffer);
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const name = String(fileName || "SIM import.xlsx").slice(0, 200);

  return db.withTransaction(async (c) => {
    // One SIM import at a time; the checks are repeated on the locked table.
    await c.query("LOCK TABLE sim_cards IN SHARE ROW EXCLUSIVE MODE");
    const p = await plan(c, parsed);
    if (!p.inserts.length && !p.updates.length && !p.unchanged) {
      throw AppError.validation([{ field: "file", message: "No valid SIM rows were found" }]);
    }
    const summary = counts(parsed, p);
    const { rows: batchRows } = await c.query(
      `INSERT INTO import_batches (import_type, file_name, file_sha256, uploaded_by_user_id, rows_total, rows_valid, rows_rejected)
       VALUES ('sim', $1, $2, $3, $4, $5, $6) RETURNING id`,
      [name, sha256, principal.userId, summary.rowsRead, summary.rowsRead - summary.rejected, summary.rejected]
    );
    const batchId = batchRows[0].id;

    const CHUNK = 500;
    for (let i = 0; i < p.inserts.length; i += CHUNK) {
      const part = p.inserts.slice(i, i + CHUNK);
      const values = [];
      const params = [];
      part.forEach((r, j) => {
        const b = j * 10;
        values.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}::date, $${b + 9}::uuid, $${b + 10}::uuid)`);
        params.push(r.iccid, r.msisdn, r.imsi, r.category, r.profile, r.status, r.providerStatus, r.activationDate, batchId, principal.userId);
      });
      await c.query(
        `INSERT INTO sim_cards (iccid, msisdn, imsi, sim_category, profile, status, provider_status, activation_date, import_batch_id, created_by_user_id)
         VALUES ${values.join(",")}`,
        params
      );
    }
    for (let i = 0; i < p.updates.length; i += CHUNK) {
      const part = p.updates.slice(i, i + CHUNK);
      const values = [];
      const params = [];
      part.forEach((u, j) => {
        const b = j * 8;
        values.push(`($${b + 1}::uuid, $${b + 2}, $${b + 3}, $${b + 4}::date, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8})`);
        params.push(u.id, u.msisdn, u.imsi, u.activationDate, u.category, u.profile, u.providerStatus, u.status);
      });
      await c.query(
        `UPDATE sim_cards s SET msisdn = v.msisdn, imsi = v.imsi, activation_date = v.activation_date, sim_category = v.sim_category,
                profile = v.profile, provider_status = v.provider_status,
                status_changed_at = CASE WHEN v.status <> s.status THEN now() ELSE s.status_changed_at END,
                status = v.status, updated_at = now()
           FROM (VALUES ${values.join(",")}) AS v (id, msisdn, imsi, activation_date, sim_category, profile, provider_status, status)
          WHERE s.id = v.id`,
        params
      );
    }

    const stored = { ...summary, rejectedRows: p.rejected.slice(0, 500).map((r) => ({ row: r.row, reason: r.reason })) };
    await c.query("UPDATE import_batches SET summary = $2 WHERE id = $1", [batchId, stored]);
    // Counts only in the audit log.
    await audit.record(c, { actor: audit.actorOf(principal), action: "sims.imported", entityType: "import_batch", entityId: batchId, entityLabel: name, after: summary, requestId });
    return { batchId, fileName: name, headers: HEADERS, ...summary, rejectedRows: p.rejected };
  });
}

async function listImports(limit = 10) {
  const { rows } = await db.query(
    `SELECT b.id, b.file_name, b.uploaded_at, b.rows_total, b.rows_valid, b.rows_rejected, b.summary, u.display_name AS uploaded_by
       FROM import_batches b LEFT JOIN users u ON u.id = b.uploaded_by_user_id
      WHERE b.import_type = 'sim' ORDER BY b.uploaded_at DESC LIMIT $1`,
    [limit]
  );
  return rows.map((r) => ({
    id: r.id, fileName: r.file_name, uploadedAt: r.uploaded_at, uploadedBy: r.uploaded_by,
    rowsTotal: r.rows_total, rowsValid: r.rows_valid, rowsRejected: r.rows_rejected,
    added: r.summary.added || 0, updated: r.summary.updated || 0,
  }));
}

module.exports = { preview, apply, listImports, parseWorkbook, HEADERS, PROFILE_LABEL, digitCell, shown, normalizeMsisdn };
