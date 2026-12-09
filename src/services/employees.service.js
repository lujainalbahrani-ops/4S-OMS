"use strict";

const crypto = require("node:crypto");
const readXlsxFile = require("read-excel-file/node").default;
const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const { PERMISSIONS } = require("../auth/permissions");

/**
 * Employees from the BQ EMP Excel file (decision 1 Dec 2026).
 *
 * Columns (header row, any order, case/spacing ignored):
 *   BQ-Badge · ID · HR_CANDIDATE_FULL_NAME · PHONE NUMBER · POSITION
 * Re-importing applies only the differences, keyed by badge. Employees that are
 * no longer in the file are flagged (not in latest file, inactive) and never
 * deleted, so driver history stays intact. ID numbers and mobiles are personal
 * data: masked unless the user has employees.personal; never written to logs
 * or the audit log.
 */

const COLUMNS = {
  badge: ["bq-badge", "bq badge", "badge"],
  idNumber: ["id", "id number", "iqama"],
  fullName: ["hr_candidate_full_name", "full name", "name"],
  mobile: ["phone number", "mobile", "phone"],
  position: ["position"],
};
const MAX_BYTES = 15 * 1024 * 1024;

function norm(v) {
  return String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function text(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v);
  return String(v).trim();
}

/** Store mobiles as 9665XXXXXXXX when recognisable; otherwise keep the text and flag it. */
function normalizeMobile(raw) {
  const t = text(raw);
  if (!t) return { value: null, unusual: false };
  const d = t.replace(/\D/g, "");
  if (/^5\d{8}$/.test(d)) return { value: `966${d}`, unusual: false };
  if (/^05\d{8}$/.test(d)) return { value: `966${d.slice(1)}`, unusual: false };
  if (/^9665\d{8}$/.test(d)) return { value: d, unusual: false };
  if (/^009665\d{8}$/.test(d)) return { value: d.slice(2), unusual: false };
  return { value: t.slice(0, 40), unusual: true };
}

function mask(value, keep = 4) {
  if (!value) return null;
  const s = String(value);
  return s.length <= keep ? "•".repeat(s.length) : "•".repeat(Math.min(6, s.length - keep)) + s.slice(-keep);
}

function toDto(r, canSeePersonal) {
  return {
    id: r.id,
    badge: r.badge,
    fullName: r.full_name,
    position: r.position,
    idNumber: canSeePersonal ? r.id_number : mask(r.id_number),
    mobile: canSeePersonal ? r.mobile : mask(r.mobile),
    isActive: r.is_active,
    inLatestFile: r.source_present,
    addedInApp: !r.source_present && !!r.added_in_app_at,
    currentAssets: r.current_assets || [],
  };
}

async function list(principal, { q, active, page = 1, pageSize = 50 } = {}) {
  const canSeePersonal = principal.permissions.includes(PERMISSIONS.EMPLOYEES_PERSONAL);
  const where = [];
  const params = [];
  if (q) {
    params.push(`%${q}%`);
    where.push(`(e.badge ILIKE $${params.length} OR e.full_name ILIKE $${params.length} OR e.position ILIKE $${params.length})`);
  }
  if (active !== undefined) {
    params.push(active);
    where.push(`e.is_active = $${params.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = await db.query(`SELECT count(*)::int AS n FROM employees e ${whereSql}`, params);
  params.push(pageSize, (page - 1) * pageSize);
  const { rows } = await db.query(
    `SELECT e.*,
            COALESCE((SELECT array_agg(a.asset_no ORDER BY a.asset_no) FROM driver_assignments da JOIN assets a ON a.id = da.asset_id
                       WHERE da.employee_id = e.id AND da.ended_at IS NULL), '{}') AS current_assets
       FROM employees e ${whereSql}
      ORDER BY lower(e.full_name), e.badge
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const counts = await db.query(
    "SELECT count(*)::int AS total, count(*) FILTER (WHERE is_active AND source_present)::int AS active, count(*) FILTER (WHERE NOT source_present AND added_in_app_at IS NULL)::int AS missing, count(*) FILTER (WHERE NOT source_present AND added_in_app_at IS NOT NULL)::int AS added_in_app FROM employees"
  );
  const lastImport = await db.query(
    `SELECT b.file_name, b.uploaded_at, u.display_name AS uploaded_by FROM import_batches b LEFT JOIN users u ON u.id = b.uploaded_by_user_id
      WHERE b.import_type = 'employees' AND b.status = 'completed' ORDER BY b.uploaded_at DESC LIMIT 1`
  );
  return {
    total: total.rows[0].n,
    page,
    pageSize,
    canSeePersonal,
    stats: counts.rows[0],
    lastImport: lastImport.rows[0] || null,
    items: rows.map((r) => toDto(r, canSeePersonal)),
  };
}

/** Short search for pickers (driver assignment). Personal data is never returned here. */
async function search(q, limit = 20) {
  const { rows } = await db.query(
    `SELECT id, badge, full_name, position, is_active FROM employees
      WHERE is_active AND (badge ILIKE $1 OR full_name ILIKE $2)
      ORDER BY (badge = $3) DESC, lower(full_name) LIMIT $4`,
    [`${q}%`, `%${q}%`, q, limit]
  );
  return rows.map((r) => ({ id: r.id, badge: r.badge, fullName: r.full_name, position: r.position }));
}

/**
 * Add a driver whose badge is not in BQ EMP (asset profile, assets.manage).
 * Saved as not in the BQ EMP file (source_present false), so an import never marks
 * them inactive; a later file with the same badge takes them over. ID number and
 * mobile are personal data: never written to the audit log.
 */
async function addDriver(principal, input, requestId) {
  const badge = text(input.badge).toUpperCase();
  const fullName = text(input.fullName).replace(/\s+/g, " ");
  const errors = [];
  if (!/^[0-9A-Za-z-]{1,20}$/.test(badge)) errors.push({ field: "badge", message: badge ? "Badge No. may have letters, digits and - only (up to 20)" : "Badge No. is required" });
  if (!fullName) errors.push({ field: "fullName", message: "Name is required" });
  const idNumber = text(input.idNumber).slice(0, 40) || null;
  if (!idNumber) errors.push({ field: "idNumber", message: "Iqama is required" });
  else if (!/^\d{10}$/.test(idNumber)) errors.push({ field: "idNumber", message: "Iqama is 10 digits" });
  const m = normalizeMobile(input.mobile);
  if (!m.value) errors.push({ field: "mobile", message: "Mobile No. is required" });
  else if (m.unusual) errors.push({ field: "mobile", message: "Mobile should look like 5XXXXXXXX" });
  if (errors.length) throw AppError.validation(errors);
  const position = text(input.position).slice(0, 120) || null;

  return db.withTransaction(async (c) => {
    const existing = await c.query("SELECT id, full_name, is_active FROM employees WHERE upper(badge) = $1", [badge]);
    if (existing.rows[0]) {
      const e = existing.rows[0];
      throw AppError.validation([{ field: "badge", message: e.is_active
        ? `Badge ${badge} is already in the list (${e.full_name}). Search for it instead.`
        : `Badge ${badge} is already on record (${e.full_name}) but is no longer in the BQ EMP file.` }]);
    }
    const { rows } = await c.query(
      `INSERT INTO employees (badge, full_name, id_number, mobile, position, is_active, source_present, added_in_app_at, added_in_app_by_user_id)
       VALUES ($1, $2, $3, $4, $5, true, false, now(), $6) RETURNING id, badge, full_name, position`,
      [badge, fullName.slice(0, 200), idNumber, m.value, position, principal.userId]
    );
    const r = rows[0];
    await audit.record(c, { actor: audit.actorOf(principal), action: "employees.driver_added", entityType: "employee", entityId: r.id, entityLabel: `${r.badge} ${r.full_name}`, after: { badge: r.badge, name: r.full_name, position: r.position, notInBqEmp: true }, requestId });
    return { id: r.id, badge: r.badge, fullName: r.full_name, position: r.position };
  });
}

/** Parse the workbook into validated rows (no database access). */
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
    const headerIndex = data.findIndex((row) => row.some((c) => COLUMNS.badge.includes(norm(c))));
    if (headerIndex === -1) continue;
    const header = data[headerIndex].map(norm);
    const idx = {};
    for (const [key, names] of Object.entries(COLUMNS)) idx[key] = header.findIndex((h) => names.includes(h));
    const missing = ["badge", "fullName"].filter((k) => idx[k] === -1);
    if (missing.length) throw AppError.validation([{ field: "file", message: "Missing column(s): BQ-Badge and HR_CANDIDATE_FULL_NAME are required" }]);

    const rows = [];
    const rejected = [];
    const seen = new Map();
    let unusualMobiles = 0;
    data.slice(headerIndex + 1).forEach((row, i) => {
      const rowNo = headerIndex + 2 + i;
      if (!row || row.every((c) => c === null || text(c) === "")) return;
      const badge = text(row[idx.badge]).replace(/\.0$/, "");
      const fullName = text(row[idx.fullName]).replace(/\s+/g, " ");
      if (!/^[0-9A-Za-z-]{1,20}$/.test(badge)) return void rejected.push({ row: rowNo, reason: badge ? "BQ-Badge has an unexpected format" : "BQ-Badge is empty" });
      if (!fullName) return void rejected.push({ row: rowNo, badge, reason: "Name is empty" });
      if (seen.has(badge)) return void rejected.push({ row: rowNo, badge, reason: `Badge repeated (first on row ${seen.get(badge)})` });
      seen.set(badge, rowNo);
      const m = idx.mobile === -1 ? { value: null, unusual: false } : normalizeMobile(row[idx.mobile]);
      if (m.unusual) unusualMobiles += 1;
      rows.push({
        badge,
        fullName: fullName.slice(0, 200),
        idNumber: idx.idNumber === -1 ? null : text(row[idx.idNumber]).replace(/\.0$/, "").slice(0, 40) || null,
        mobile: m.value,
        position: idx.position === -1 ? null : text(row[idx.position]).slice(0, 120) || null,
      });
    });
    return { sheet: sheet.sheet, rows, rejected, unusualMobiles };
  }
  throw AppError.validation([{ field: "file", message: "No sheet has a BQ-Badge column" }]);
}

async function importFile(principal, { buffer, fileName }, requestId) {
  if (!buffer || !buffer.length) throw AppError.validation([{ field: "file", message: "The file is empty" }]);
  if (buffer.length > MAX_BYTES) throw AppError.payloadTooLarge("The file is larger than 15 MB");
  const parsed = await parseWorkbook(buffer);
  if (!parsed.rows.length) throw AppError.validation([{ field: "file", message: "No valid employee rows were found" }]);
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");

  return db.withTransaction(async (c) => {
    const { rows: batchRows } = await c.query(
      "INSERT INTO import_batches (import_type, file_name, file_sha256, uploaded_by_user_id, rows_total) VALUES ('employees', $1, $2, $3, $4) RETURNING id",
      [String(fileName || "BQ EMP.xlsx").slice(0, 200), sha256, principal.userId, parsed.rows.length + parsed.rejected.length]
    );
    const batchId = batchRows[0].id;
    await c.query("CREATE TEMP TABLE emp_in (badge text PRIMARY KEY, full_name text, id_number text, mobile text, position text) ON COMMIT DROP");
    const CHUNK = 1000;
    for (let i = 0; i < parsed.rows.length; i += CHUNK) {
      const part = parsed.rows.slice(i, i + CHUNK);
      const values = [];
      const params = [];
      part.forEach((r, j) => {
        const b = j * 5;
        values.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5})`);
        params.push(r.badge, r.fullName, r.idNumber, r.mobile, r.position);
      });
      await c.query(`INSERT INTO emp_in (badge, full_name, id_number, mobile, position) VALUES ${values.join(",")}`, params);
    }
    const inserted = await c.query(
      `INSERT INTO employees (badge, full_name, id_number, mobile, position, last_import_id)
       SELECT i.badge, i.full_name, i.id_number, i.mobile, i.position, $1 FROM emp_in i
        WHERE NOT EXISTS (SELECT 1 FROM employees e WHERE e.badge = i.badge)`,
      [batchId]
    );
    const updated = await c.query(
      `UPDATE employees e SET full_name = i.full_name, id_number = i.id_number, mobile = i.mobile, position = i.position,
              is_active = true, source_present = true, last_import_id = $1, updated_at = now()
         FROM emp_in i
        WHERE e.badge = i.badge
          AND (e.full_name, e.id_number, e.mobile, e.position, e.is_active, e.source_present)
              IS DISTINCT FROM (i.full_name, i.id_number, i.mobile, i.position, true, true)`,
      [batchId]
    );
    const flagged = await c.query(
      `UPDATE employees e SET source_present = false, is_active = false, updated_at = now()
        WHERE e.source_present AND NOT EXISTS (SELECT 1 FROM emp_in i WHERE i.badge = e.badge)`
    );
    const summary = {
      sheet: parsed.sheet,
      inserted: inserted.rowCount,
      updated: updated.rowCount,
      unchanged: parsed.rows.length - inserted.rowCount - updated.rowCount,
      notInFile: flagged.rowCount,
      rejected: parsed.rejected.length,
      unusualMobiles: parsed.unusualMobiles,
      rejectedRows: parsed.rejected.slice(0, 200),
    };
    await c.query("UPDATE import_batches SET rows_valid = $2, rows_rejected = $3, summary = $4 WHERE id = $1", [batchId, parsed.rows.length, parsed.rejected.length, summary]);
    // Counts only: no names, ID numbers or mobiles in the audit log.
    const { rejectedRows, ...counts } = summary;
    await audit.record(c, { actor: audit.actorOf(principal), action: "employees.imported", entityType: "import_batch", entityId: batchId, entityLabel: String(fileName || ""), after: counts, requestId });
    void rejectedRows;
    return { batchId, fileName, ...summary };
  });
}

module.exports = { list, search, addDriver, importFile, parseWorkbook, normalizeMobile };
