"use strict";

const crypto = require("node:crypto");
const readXlsxFile = require("read-excel-file/node").default;
const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const assets = require("./assets.service");
const { shown } = require("./simImport.service");
const { createMatcher } = require("../utils/deptMatch");

/**
 * AI Lookup (CR-13, confirmed 30 Nov 2026). Two lookups:
 *   Department Lookup  file: Asset No. · Department
 *   Driver Lookup      file: Asset No. · Driver Badge
 * The file is compared with the system; only assets in both the file and the
 * Assets module are compared (the others are counted, not listed). Each
 * difference (system value vs imported value) is confirmed one by one or all at
 * once, exactly like a change on the asset profile: history "by <user>" (source
 * AI Lookup), audit log, FMS Updates task.
 *  - Problems (not applied): department not in the list, badge not in the employee
 *    list (or inactive), asset listed twice in the file.
 *  - Empty Driver Badge rows are skipped.
 *  - A driver already on another asset: confirming one asks Cancel that assignment /
 *    Keep both; Confirm all keeps both and reports the duplicates created.
 * Unconfirmed differences stay listed for that import only.
 */

const KIND = {
  department: { label: "Department Lookup", value: ["department", "department / project", "project / department", "project", "dept"], header: "Department" },
  driver: { label: "Driver Lookup", value: ["driver badge", "badge", "driver badge no", "driver badge no.", "employee badge", "bq-badge"], header: "Driver Badge" },
};
const ASSET_COLS = ["asset no.", "asset no", "asset number", "asset door no.", "door no"];
const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s_]+/g, " ");
const key = (v) => String(v || "").replace(/\s+/g, "").toUpperCase();

async function parseWorkbook(kind, buffer) {
  if (!buffer || buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) throw AppError.validation([{ field: "file", message: "The file is not an Excel workbook (.xlsx)" }]);
  if (buffer.length > 10 * 1024 * 1024) throw AppError.payloadTooLarge("The file is larger than 10 MB");
  let sheets;
  try {
    sheets = await readXlsxFile(buffer);
  } catch {
    throw AppError.validation([{ field: "file", message: "The Excel file could not be read" }]);
  }
  for (const sheet of sheets) {
    const data = sheet.data || [];
    const hi = data.slice(0, 20).findIndex((row) => (row || []).some((c) => ASSET_COLS.includes(norm(c))));
    if (hi === -1) continue;
    const header = data[hi].map(norm);
    const ai = header.findIndex((h) => ASSET_COLS.includes(h));
    const vi = header.findIndex((h) => KIND[kind].value.includes(h));
    if (vi === -1) throw AppError.validation([{ field: "file", message: `Missing column: ${KIND[kind].header}` }]);
    const rows = [];
    data.slice(hi + 1).forEach((row, i) => {
      if (!row) return;
      const assetNo = shown(row[ai]).replace(/\s+/g, " ");
      let value = shown(row[vi]).replace(/\s+/g, " ");
      if (kind === "driver" && typeof row[vi] === "number") value = String(row[vi]);
      if (!assetNo && !value) return;
      rows.push({ row: hi + 2 + i, assetNo, value });
    });
    return { sheet: sheet.sheet, rows };
  }
  throw AppError.validation([{ field: "file", message: "No sheet has an Asset No. column" }]);
}

/** Compare the file with the system: differences, problems and counts. */
async function compare(c, kind, parsed) {
  const keys = parsed.rows.map((r) => key(r.assetNo));
  const sys = new Map((await c.query(
    `SELECT upper(replace(a.asset_no, ' ', '')) AS k, a.id, a.asset_no, a.department_id, d.name AS department, e.id AS employee_id, e.badge, e.full_name
       FROM assets a LEFT JOIN departments d ON d.id = a.department_id
       LEFT JOIN driver_assignments da ON da.asset_id = a.id AND da.ended_at IS NULL LEFT JOIN employees e ON e.id = da.employee_id
      WHERE upper(replace(a.asset_no, ' ', '')) = ANY($1::text[])
        AND EXISTS (SELECT 1 FROM installations i WHERE i.asset_id = a.id AND i.device_type = 'gps' AND i.removed_at IS NULL)`,
    [keys]
  )).rows.map((x) => [x.k, x]));
  const inAssetsModule = (await c.query("SELECT count(*)::int AS n FROM assets a WHERE EXISTS (SELECT 1 FROM installations i WHERE i.asset_id = a.id AND i.device_type = 'gps' AND i.removed_at IS NULL)")).rows[0].n;
  // Smart matching: aliases, the exact name, the name without "Project", and typos (utils/deptMatch).
  const matchDept = createMatcher(
    (await c.query("SELECT id, name, is_active FROM departments")).rows,
    (await c.query("SELECT alias_key, canonical_name FROM department_aliases")).rows.map((a) => [a.alias_key, a.canonical_name])
  );
  const badges = parsed.rows.map((r) => r.value).filter(Boolean);
  const employees = new Map((await c.query("SELECT id, badge, full_name, is_active FROM employees WHERE badge = ANY($1::text[])", [badges])).rows.map((e) => [e.badge, e]));

  const count = new Map();
  parsed.rows.forEach((r) => count.set(key(r.assetNo), (count.get(key(r.assetNo)) || 0) + 1));
  const differences = [];
  const problems = [];
  const out = { rowsRead: parsed.rows.length, matching: 0, onlyInFile: 0, skippedEmpty: 0 };
  for (const r of parsed.rows) {
    const k = key(r.assetNo);
    if (!r.assetNo) {
      problems.push({ row: r.row, assetNo: "", value: r.value, reason: "Asset No. is empty" });
      continue;
    }
    if (count.get(k) > 1) {
      problems.push({ row: r.row, assetNo: r.assetNo, value: r.value, reason: "Asset listed twice in the file" });
      continue;
    }
    const a = sys.get(k);
    if (kind === "driver" && !r.value) {
      out.skippedEmpty += 1;
      continue;
    }
    if (!a) {
      out.onlyInFile += 1;
      continue;
    }
    if (kind === "department") {
      if (!r.value) {
        problems.push({ row: r.row, assetNo: a.asset_no, value: "", reason: "Department is empty" });
        continue;
      }
      const m = matchDept(r.value);
      if (m && m.ambiguous) {
        problems.push({ row: r.row, assetNo: a.asset_no, value: r.value, reason: `Could be ${m.ambiguous.join(" or ")}: write the full name` });
        continue;
      }
      const d = m && m.department;
      if (!d) {
        problems.push({ row: r.row, assetNo: a.asset_no, value: r.value, reason: "Department / project not in the list" });
        continue;
      }
      if (!d.is_active) {
        problems.push({ row: r.row, assetNo: a.asset_no, value: r.value, reason: "Department / project is inactive" });
        continue;
      }
      if (a.department_id === d.id) {
        out.matching += 1;
        continue;
      }
      differences.push({ row: r.row, assetId: a.id, assetNo: a.asset_no, systemValue: a.department || null, importedValue: d.name, departmentId: d.id, fileValue: m.how === "exact" ? null : r.value });
    } else {
      const badge = r.value.replace(/\s+/g, "");
      const e = employees.get(badge);
      if (!e) {
        problems.push({ row: r.row, assetNo: a.asset_no, value: r.value, reason: "Badge not in the employee list" });
        continue;
      }
      if (!e.is_active) {
        problems.push({ row: r.row, assetNo: a.asset_no, value: r.value, reason: "Employee is inactive (not in the latest BQ EMP file)" });
        continue;
      }
      if (a.employee_id === e.id) {
        out.matching += 1;
        continue;
      }
      differences.push({ row: r.row, assetId: a.id, assetNo: a.asset_no, systemValue: a.badge ? `${a.badge} · ${a.full_name}` : null, importedValue: `${e.badge} · ${e.full_name}`, employeeId: e.id });
    }
  }
  const compared = new Set(parsed.rows.map((r) => key(r.assetNo)));
  out.onlyInSystem = Math.max(0, inAssetsModule - [...compared].filter((k) => sys.has(k)).length);
  out.differences = differences.length;
  out.problems = problems.length;
  return { counts: out, differences, problems };
}

async function importFile(principal, kind, { buffer, fileName }, requestId) {
  if (!KIND[kind]) throw AppError.notFound("Unknown lookup");
  const parsed = await parseWorkbook(kind, buffer);
  const sha = crypto.createHash("sha256").update(buffer).digest("hex");
  const name = String(fileName || `${KIND[kind].label}.xlsx`).slice(0, 200);
  const runId = await db.withTransaction(async (c) => {
    const cmp = await compare(c, kind, parsed);
    const { rows } = await c.query(
      "INSERT INTO lookup_runs (kind, file_name, file_sha256, uploaded_by_user_id, summary, problems) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
      [kind, name, sha, principal.userId, JSON.stringify(cmp.counts), JSON.stringify(cmp.problems.slice(0, 2000))]
    );
    for (const d of cmp.differences) {
      await c.query(
        `INSERT INTO lookup_differences (run_id, row_no, asset_id, asset_no, system_value, imported_value, target_department_id, target_employee_id, file_value)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [rows[0].id, d.row, d.assetId, d.assetNo, d.systemValue, d.importedValue, d.departmentId || null, d.employeeId || null, d.fileValue || null]
      );
    }
    await audit.record(c, { actor: audit.actorOf(principal), action: `lookup.${kind}_imported`, entityType: "lookup_run", entityId: rows[0].id, entityLabel: name, after: cmp.counts, requestId });
    return rows[0].id;
  });
  return get(runId);
}

async function runs(kind) {
  const { rows } = await db.query(
    `SELECT r.id, r.file_name, r.uploaded_at, r.summary, u.display_name AS by,
            (SELECT count(*)::int FROM lookup_differences d WHERE d.run_id = r.id AND d.status = 'open') AS open,
            (SELECT count(*)::int FROM lookup_differences d WHERE d.run_id = r.id AND d.status = 'applied') AS applied
       FROM lookup_runs r LEFT JOIN users u ON u.id = r.uploaded_by_user_id WHERE r.kind = $1 ORDER BY r.uploaded_at DESC LIMIT 20`,
    [kind]
  );
  return rows.map((r) => ({ id: r.id, fileName: r.file_name, uploadedAt: r.uploaded_at, uploadedBy: r.by, counts: r.summary, open: r.open, applied: r.applied }));
}

async function get(runId) {
  const r = (await db.query("SELECT r.*, u.display_name AS by FROM lookup_runs r LEFT JOIN users u ON u.id = r.uploaded_by_user_id WHERE r.id = $1", [runId])).rows[0];
  if (!r) throw AppError.notFound("Lookup not found");
  const diffs = (await db.query(
    `SELECT d.*, u.display_name AS applied_by FROM lookup_differences d LEFT JOIN users u ON u.id = d.applied_by_user_id WHERE d.run_id = $1 ORDER BY d.status = 'applied', d.asset_no`,
    [runId]
  )).rows;
  return {
    id: r.id, kind: r.kind, label: KIND[r.kind].label, fileName: r.file_name, uploadedAt: r.uploaded_at, uploadedBy: r.by, counts: r.summary, problems: r.problems,
    differences: diffs.map((d) => ({
      id: d.id, row: d.row_no, assetId: d.asset_id, assetNo: d.asset_no, systemValue: d.system_value, importedValue: d.imported_value, fileValue: d.file_value || null,
      status: d.status, appliedAt: d.applied_at, appliedBy: d.applied_by, note: d.applied_note,
    })),
  };
}

/** quiet: no bell notification per change ("Confirm all" sends one summary instead). */
async function applyOne(principal, d, { cancelOthers, quiet = false }, requestId) {
  if (d.target_department_id) {
    await assets.setDepartment(principal, d.asset_id, { departmentId: d.target_department_id }, requestId, { source: "ai_lookup", notify: !quiet });
    return null;
  }
  let note = null;
  await assets.assignDriver(principal, d.asset_id, { employeeId: d.target_employee_id, cancelOthers }, requestId, { source: "ai_lookup", notify: !quiet });
  if (cancelOthers === false) {
    const others = (await db.query(
      "SELECT a.asset_no FROM driver_assignments x JOIN assets a ON a.id = x.asset_id WHERE x.employee_id = $1 AND x.ended_at IS NULL AND x.asset_id <> $2",
      [d.target_employee_id, d.asset_id]
    )).rows.map((x) => x.asset_no);
    if (others.length) note = `Also driver of ${others.join(", ")} (kept)`;
  }
  return note;
}

async function markApplied(id, principal, note) {
  await db.query("UPDATE lookup_differences SET status = 'applied', applied_at = now(), applied_by_user_id = $2, applied_note = $3 WHERE id = $1", [id, principal.userId, note]);
}

/**
 * Confirm one difference. For a driver already on other assets the first call
 * answers 409 DRIVER_ON_OTHER_ASSETS; the caller asks and sends cancelOthers.
 */
async function confirm(principal, diffId, { cancelOthers } = {}, requestId) {
  const d = (await db.query("SELECT * FROM lookup_differences WHERE id = $1", [diffId])).rows[0];
  if (!d) throw AppError.notFound("Difference not found");
  if (d.status === "applied") throw AppError.conflict("This difference was already confirmed.");
  const note = await applyOne(principal, d, { cancelOthers: cancelOthers === undefined ? undefined : Boolean(cancelOthers) }, requestId);
  await markApplied(diffId, principal, note);
  return get(d.run_id);
}

/** Confirm every open difference of a run; drivers on other assets are kept (duplicates reported). */
async function confirmAll(principal, runId, requestId) {
  const open = (await db.query("SELECT * FROM lookup_differences WHERE run_id = $1 AND status = 'open' ORDER BY asset_no", [runId])).rows;
  if (!open.length) throw AppError.conflict("There is no open difference in this lookup.");
  let applied = 0;
  let duplicates = 0;
  const failed = [];
  for (const d of open) {
    try {
      const note = await applyOne(principal, d, { cancelOthers: d.target_employee_id ? false : undefined, quiet: true }, requestId);
      await markApplied(d.id, principal, note);
      applied += 1;
      if (note) duplicates += 1;
    } catch (err) {
      failed.push({ assetNo: d.asset_no, reason: err.message });
    }
  }
  // Bell: one summary for the FMS updates (one per change) and the duplicate drivers created.
  if (applied || duplicates) {
    await db.withTransaction(async (c) => {
      const alerts = require("./alerts.service");
      await alerts.fmsTasks(c, applied, "AI Lookup, Confirm all");
      await alerts.duplicateDrivers(c, duplicates, "AI Lookup, Confirm all");
    });
  }
  const run = await get(runId);
  return {
    ...run,
    result: {
      applied, failed,
      message: duplicates ? "This change created duplicate drivers, please review the Duplicate Drivers tab." : null,
      duplicates,
    },
  };
}

module.exports = { importFile, runs, get, confirm, confirmAll, KIND };
