"use strict";

const crypto = require("node:crypto");
const readXlsxFile = require("read-excel-file/node").default;
const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");

/**
 * PWAS inventory (Sprint 2; built from the real PWAS inventory file, decisions
 * 2 Dec 2026).
 *
 * - A PWAS is an asset number and a model. One PWAS is installed per asset.
 * - Import columns: Asset Number · Model. When an asset appears more than once
 *   in a file, its last row is used (the latest update).
 * - Asset numbers BQ FLEET does not have are imported as written and shown as
 *   "Not in BQ FLEET"; they link to the asset as soon as BQ FLEET has it.
 * - An import only adds or updates: a new model on an asset replaces the
 *   installed PWAS (the old one moves to Removed with the reason). PWAS missing
 *   from the file are left alone.
 * - Removals are made on the PWAS page (Mark as removed) or, later, from the
 *   technician app. Removed PWAS are kept as history.
 */

const COLUMNS = {
  assetNo: ["asset number", "asset no", "asset no.", "asset door no.", "asset door no", "asset"],
  model: ["model", "pwas model"],
};
const HEADERS = ["Asset Number", "Model"];
const MAX_BYTES = 15 * 1024 * 1024;
const PREVIEW_SAMPLE = 10;

const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s_]+/g, " ");
const shown = (v) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());
/** Asset numbers are stored upper case without spaces (as BQ FLEET writes them). */
const assetKey = (v) => shown(v).replace(/\s+/g, "").toUpperCase();
const modelText = (v) => shown(v).replace(/\s+/g, " ").toUpperCase();
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// -------------------------------------------------------------------- list
async function list({ status = "installed", q, model, page = 1, pageSize = 50 } = {}) {
  const where = [status === "removed" ? "p.removed_at IS NOT NULL" : "p.removed_at IS NULL"];
  const params = [];
  if (model) {
    params.push(model);
    where.push(`p.model = $${params.length}`);
  }
  if (q) {
    params.push(`%${q.replace(/\s+/g, "")}%`, `%${q}%`);
    const a = params.length - 1;
    const b = params.length;
    where.push(`(p.asset_no ILIKE $${a} OR p.model ILIKE $${b} OR d.name ILIKE $${b} OR a.description ILIKE $${b} OR a.maker ILIKE $${b})`);
  }
  const from = `FROM pwas_units p
    LEFT JOIN assets a ON upper(replace(a.asset_no, ' ', '')) = p.asset_no
    LEFT JOIN departments d ON d.id = a.department_id
    LEFT JOIN users ru ON ru.id = p.removed_by_user_id
    LEFT JOIN import_batches b ON b.id = p.import_batch_id`;
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const total = await db.query(`SELECT count(*)::int AS n ${from} ${whereSql}`, params);
  params.push(pageSize, (page - 1) * pageSize);
  const order = status === "removed" ? "p.removed_at DESC, p.asset_no" : "p.asset_no";
  const { rows } = await db.query(
    `SELECT p.*, to_char(p.removal_date, 'YYYY-MM-DD') AS removal_day,
            a.id AS asset_id, a.source_present, a.maker, a.description, d.name AS department, ru.display_name AS removed_by, b.file_name
       ${from} ${whereSql} ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const counts = await db.query(
    `SELECT count(*) FILTER (WHERE removed_at IS NULL)::int AS installed, count(*) FILTER (WHERE removed_at IS NOT NULL)::int AS removed FROM pwas_units`
  );
  const models = await db.query("SELECT model, count(*)::int AS n FROM pwas_units WHERE removed_at IS NULL GROUP BY model ORDER BY model");
  return {
    total: total.rows[0].n,
    page,
    pageSize,
    counts: counts.rows[0],
    models: models.rows.map((m) => ({ model: m.model, installed: m.n })),
    items: rows.map((r) => ({
      id: r.id,
      assetNo: r.asset_no,
      assetId: r.asset_id,
      inFleet: Boolean(r.asset_id && r.source_present),
      vehicle: r.asset_id ? [r.maker, r.description].filter(Boolean).join(" · ") : null,
      department: r.department,
      model: r.model,
      installedAt: r.installed_at,
      installedSource: r.installed_source,
      fileName: r.file_name,
      status: r.removed_at ? "removed" : "installed",
      removalDate: r.removal_day,
      removedAt: r.removed_at,
      removedBy: r.removed_by,
      removalSource: r.removal_source,
      removalReason: r.removal_reason,
    })),
  };
}

// ------------------------------------------------------------ mark removed
async function markRemoved(principal, id, { removalDate, reason }, requestId) {
  const why = String(reason ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  const date = removalDate || todayIso();
  const errors = [];
  if (why.length < 3) errors.push({ field: "reason", message: "Give a reason for the removal (at least 3 characters)" });
  if (date > todayIso()) errors.push({ field: "removalDate", message: "The removal date cannot be in the future" });
  if (errors.length) throw AppError.validation(errors);
  return db.withTransaction(async (c) => {
    const cur = (await c.query("SELECT * FROM pwas_units WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!cur) throw AppError.notFound("PWAS not found");
    if (cur.removed_at) throw AppError.conflict("This PWAS is already marked as removed");
    const { rows } = await c.query(
      `UPDATE pwas_units SET removal_date = $2, removed_at = now(), removed_by_user_id = $3, removal_source = 'manual', removal_reason = $4, updated_at = now()
        WHERE id = $1 RETURNING id, asset_no, model, to_char(removal_date, 'YYYY-MM-DD') AS removal_day`,
      [id, date, principal.userId, why]
    );
    await audit.record(c, {
      actor: audit.actorOf(principal), action: "pwas.removed", entityType: "pwas", entityId: id,
      entityLabel: `PWAS ${cur.model} on ${cur.asset_no}`, reason: why,
      before: { status: "Installed", asset: cur.asset_no, model: cur.model },
      after: { status: "Removed", asset: cur.asset_no, model: cur.model, removalDate: rows[0].removal_day },
      requestId,
    });
    return { id, status: "removed", assetNo: cur.asset_no, model: cur.model, removalDate: rows[0].removal_day };
  });
}

// ------------------------------------------------------------------ import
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
    const headerIndex = data.slice(0, 20).findIndex((row) => (row || []).some((c) => COLUMNS.assetNo.includes(norm(c))));
    if (headerIndex === -1) continue;
    const header = data[headerIndex].map(norm);
    const idx = {};
    for (const [key, names] of Object.entries(COLUMNS)) idx[key] = header.findIndex((h) => names.includes(h));
    if (idx.model === -1) throw AppError.validation([{ field: "file", message: "Missing column: Model" }]);

    const rejected = [];
    const latest = new Map(); // asset -> row (last one wins)
    const superseded = [];
    data.slice(headerIndex + 1).forEach((row, i) => {
      const rowNo = headerIndex + 2 + i;
      if (!row) return;
      const values = [shown(row[idx.assetNo]), shown(row[idx.model])];
      if (!values[0] && !values[1]) return;
      const assetNo = assetKey(row[idx.assetNo]);
      const model = modelText(row[idx.model]);
      const reasons = [];
      if (!assetNo) reasons.push("Asset Number is empty");
      else if (assetNo.length > 40) reasons.push("Asset Number is longer than 40 characters");
      if (!model) reasons.push("Model is empty");
      else if (model.length > 40) reasons.push("Model is longer than 40 characters");
      if (reasons.length) return void rejected.push({ row: rowNo, values, reason: reasons.join("; ") });
      const earlier = latest.get(assetNo);
      if (earlier) superseded.push({ row: earlier.row, values: earlier.values, byRow: rowNo });
      latest.set(assetNo, { row: rowNo, values, assetNo, model });
    });
    return { sheet: sheet.sheet, rows: [...latest.values()].sort((a, b) => a.row - b.row), rejected, superseded: superseded.sort((a, b) => a.row - b.row) };
  }
  throw AppError.validation([{ field: "file", message: "No sheet has an Asset Number column" }]);
}

/** Compare the file with what is installed: add, replace (new model) or leave unchanged. */
async function plan(client, parsed) {
  const keys = parsed.rows.map((r) => r.assetNo);
  const installed = new Map(
    (await client.query("SELECT id, asset_no, model FROM pwas_units WHERE removed_at IS NULL AND asset_no = ANY($1::text[])", [keys])).rows.map((r) => [r.asset_no, r])
  );
  const hadRemoved = new Set(
    (await client.query("SELECT DISTINCT asset_no FROM pwas_units WHERE removed_at IS NOT NULL AND asset_no = ANY($1::text[])", [keys])).rows.map((r) => r.asset_no)
  );
  const inFleet = new Set(
    (await client.query("SELECT upper(asset_no) AS k FROM assets WHERE source_present AND upper(asset_no) = ANY($1::text[])", [keys])).rows.map((r) => r.k)
  );
  const out = { add: [], replace: [], unchanged: 0, reinstalled: 0, notInFleet: [] };
  for (const r of parsed.rows) {
    if (!inFleet.has(r.assetNo)) out.notInFleet.push({ row: r.row, values: r.values });
    const cur = installed.get(r.assetNo);
    if (!cur) {
      if (hadRemoved.has(r.assetNo)) out.reinstalled += 1;
      out.add.push(r);
    } else if (cur.model === r.model) out.unchanged += 1;
    else out.replace.push({ ...r, currentId: cur.id, currentModel: cur.model });
  }
  return out;
}

function summary(parsed, p) {
  return {
    sheet: parsed.sheet,
    rowsRead: parsed.rows.length + parsed.rejected.length + parsed.superseded.length,
    assets: parsed.rows.length,
    added: p.add.length,
    replaced: p.replace.length,
    unchanged: p.unchanged,
    reinstalled: p.reinstalled,
    notInFleet: p.notInFleet.length,
    superseded: parsed.superseded.length,
    rejected: parsed.rejected.length,
  };
}

function checkUpload(buffer) {
  if (!buffer || !buffer.length) throw AppError.validation([{ field: "file", message: "The file is empty" }]);
  if (buffer.length > MAX_BYTES) throw AppError.payloadTooLarge("The file is larger than 15 MB");
}

async function preview({ buffer }) {
  checkUpload(buffer);
  const parsed = await parseWorkbook(buffer);
  const p = await plan(db, parsed);
  const sample = [...p.add.map((r) => ({ ...r, action: "add" })), ...p.replace.map((r) => ({ ...r, action: "replace" }))]
    .sort((a, b) => a.row - b.row)
    .slice(0, PREVIEW_SAMPLE)
    .map((r) => ({ row: r.row, action: r.action, values: r.values, replaces: r.currentModel || null }));
  return {
    headers: HEADERS,
    ...summary(parsed, p),
    validSample: sample,
    rejectedRows: parsed.rejected,
    supersededRows: parsed.superseded,
    notInFleetRows: p.notInFleet,
  };
}

async function apply(principal, { buffer, fileName }, requestId) {
  checkUpload(buffer);
  const parsed = await parseWorkbook(buffer);
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const name = String(fileName || "PWAS import.xlsx").slice(0, 200);
  return db.withTransaction(async (c) => {
    await c.query("LOCK TABLE pwas_units IN SHARE ROW EXCLUSIVE MODE");
    const p = await plan(c, parsed);
    if (!p.add.length && !p.replace.length && !p.unchanged) throw AppError.validation([{ field: "file", message: "No valid PWAS rows were found" }]);
    const s = summary(parsed, p);
    const { rows: batch } = await c.query(
      `INSERT INTO import_batches (import_type, file_name, file_sha256, uploaded_by_user_id, rows_total, rows_valid, rows_rejected)
       VALUES ('pwas', $1, $2, $3, $4, $5, $6) RETURNING id`,
      [name, sha256, principal.userId, s.rowsRead, s.assets, s.rejected]
    );
    const batchId = batch[0].id;
    // A new model on an asset replaces the installed PWAS; the old one is kept as removed.
    for (const r of p.replace) {
      await c.query(
        `UPDATE pwas_units SET removal_date = CURRENT_DATE, removed_at = now(), removed_by_user_id = $2, removal_source = 'import',
                removal_reason = $3, updated_at = now() WHERE id = $1`,
        [r.currentId, principal.userId, `Replaced by ${r.model} (PWAS import ${name})`.slice(0, 300)]
      );
    }
    const toInsert = [...p.add, ...p.replace];
    for (let i = 0; i < toInsert.length; i += 500) {
      const part = toInsert.slice(i, i + 500);
      const values = [];
      const params = [];
      part.forEach((r, j) => {
        values.push(`($${j * 4 + 1}, $${j * 4 + 2}, 'import', $${j * 4 + 3}::uuid, $${j * 4 + 4}::uuid)`);
        params.push(r.assetNo, r.model, batchId, principal.userId);
      });
      await c.query(`INSERT INTO pwas_units (asset_no, model, installed_source, import_batch_id, created_by_user_id) VALUES ${values.join(",")}`, params);
    }
    const stored = { ...s, rejectedRows: parsed.rejected.map((r) => ({ row: r.row, reason: r.reason })) };
    await c.query("UPDATE import_batches SET summary = $2 WHERE id = $1", [batchId, stored]);
    await audit.record(c, { actor: audit.actorOf(principal), action: "pwas.imported", entityType: "import_batch", entityId: batchId, entityLabel: name, after: s, requestId });
    return { batchId, fileName: name, headers: HEADERS, ...s, rejectedRows: parsed.rejected };
  });
}

async function listImports(limit = 10) {
  const { rows } = await db.query(
    `SELECT b.id, b.file_name, b.uploaded_at, b.rows_rejected, b.summary, u.display_name AS uploaded_by
       FROM import_batches b LEFT JOIN users u ON u.id = b.uploaded_by_user_id
      WHERE b.import_type = 'pwas' ORDER BY b.uploaded_at DESC LIMIT $1`,
    [limit]
  );
  return rows.map((r) => ({
    id: r.id, fileName: r.file_name, uploadedAt: r.uploaded_at, uploadedBy: r.uploaded_by,
    added: r.summary.added || 0, replaced: r.summary.replaced || 0, rowsRejected: r.rows_rejected,
  }));
}

module.exports = { list, markRemoved, preview, apply, listImports, parseWorkbook, HEADERS };
