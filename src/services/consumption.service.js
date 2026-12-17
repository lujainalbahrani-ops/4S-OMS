"use strict";

const crypto = require("node:crypto");
const readXlsxFile = require("read-excel-file/node").default;
const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const notifications = require("./notifications.service");
const { digitCell, shown, normalizeMsisdn } = require("./simImport.service");

/**
 * Weekly SIM consumption (CR-8; decisions 27-30 Nov 2026; columns from the real
 * weekly files kept in the legacy workbook).
 *
 * File columns (header row, any order, case and spacing ignored):
 *   IMSI · MSISDN · ICCID · Package (or Service Profile) · SIM Status ·
 *   Sum of Total Volume Data (MB). Other columns ("Usage", customer name…) are ignored.
 *
 * - The billing month runs from the 28th to the 27th. A file belongs to the month
 *   in which its "usage till" date falls (given when importing).
 * - The usage in a file is the total since the 28th (month-to-date). This week's
 *   usage = this file minus the previous file of the same month (the first file is
 *   its own week). A figure lower than the previous one is flagged for review
 *   instead of giving a negative week.
 * - Rows are matched by ICCID. Unmatched ICCIDs are kept (sim empty) and listed in
 *   the exception report with duplicate and invalid rows.
 * - Earlier files are never overwritten; importing a second file for the same
 *   "usage till" date replaces the first one explicitly (it stays as superseded).
 * - Allowance per month: GPS SIM 10 MB, Dashcam SIM 10 GB. Warnings: ≥ 100 %,
 *   ≥ 80 % (those reaching it in the first week first) and installed SIMs with 0 %.
 */

const ALLOWANCE_MB = { gps: 10, dashcam: 10 * 1024 };
const COLUMNS = {
  iccid: ["iccid", "sim iccid", "sim card"],
  msisdn: ["msisdn", "sim no", "sim no.", "sim number"],
  imsi: ["imsi"],
  package: ["package", "service profile", "sim package"],
  status: ["sim status", "staus sim", "status sim", "status"],
  usage: ["sum of total volume data (mb)", "total volume data (mb)", "usage (mb)", "usage mb", "data usage (mb)", "total volume (mb)"],
};
const HEADERS = ["ICCID", "MSISDN", "IMSI", "Package", "SIM Status", "Usage (MB)"];
const MAX_BYTES = 20 * 1024 * 1024;
const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s_]+/g, " ");
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

// --------------------------------------------------------------- dates
const isoDay = (d) => d.toISOString().slice(0, 10);
/** The 28th that starts the billing month of a date (YYYY-MM-DD). */
function billingStart(day) {
  const [y, m, d] = day.split("-").map(Number);
  const start = d >= 28 ? new Date(Date.UTC(y, m - 1, 28)) : new Date(Date.UTC(y, m - 2, 28));
  return isoDay(start);
}
function cycleOf(start) {
  const s = new Date(`${start}T00:00:00Z`);
  const end = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, 27));
  const label = end.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  return { start, end: isoDay(end), label: `${label} billing month` };
}
function checkUsageTill(v) {
  const s = String(v ?? "").trim();
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && isoDay(new Date(`${s}T00:00:00Z`)) === s;
  if (!ok) throw AppError.validation([{ field: "usageTill", message: "Give the “usage till” date of the file (YYYY-MM-DD)" }]);
  if (s > isoDay(new Date(Date.now() + 86400000))) throw AppError.validation([{ field: "usageTill", message: "The “usage till” date is in the future" }]);
  if (s < "2020-01-01") throw AppError.validation([{ field: "usageTill", message: "The “usage till” date is too old" }]);
  return s;
}

/**
 * The period in the provider's file name, e.g. "Bin Quraya - 28-10-2026 TO 14-11-2026.xlsx"
 * → { from: "2026-10-28", till: "2026-11-14" }. Null when the name has no period.
 */
function periodFromName(name) {
  const m = String(name || "").match(/(\d{1,2})[-./](\d{1,2})[-./](\d{4})\s*(?:to|till|until|>|–|-)\s*(\d{1,2})[-./](\d{1,2})[-./](\d{4})/i);
  if (!m) return null;
  const day = (d, mo, y) => {
    const dt = new Date(Date.UTC(+y, +mo - 1, +d));
    return dt.getUTCDate() === +d && dt.getUTCMonth() === +mo - 1 ? isoDay(dt) : null;
  };
  const from = day(m[1], m[2], m[3]);
  const till = day(m[4], m[5], m[6]);
  return from && till && from <= till ? { from, till } : null;
}

// --------------------------------------------------------------- parsing
function usageCell(v) {
  if (v === null || v === undefined || shown(v) === "") return { value: 0, empty: true };
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? { value: v } : { error: "Usage must be a number of MB, 0 or more" };
  const s = String(v).trim().replace(/,/g, "");
  if (/^[-–—\s.]*$/.test(s)) return { value: 0, empty: true };
  // The provider writes "no data usage during the week" instead of 0.
  if (/\bno (data )?usage\b|\bno data\b/i.test(s)) return { value: 0, noUsage: true };
  if (!/^\d+(\.\d+)?$/.test(s)) return { error: "Usage must be a number of MB, 0 or more" };
  return { value: Number(s) };
}

async function parseWorkbook(buffer) {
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
  for (const sheet of sheets) {
    const parsed = parseData(sheet.data || [], sheet.sheet);
    if (parsed) return parsed;
  }
  throw AppError.validation([{ field: "file", message: "No sheet has an ICCID column" }]);
}

/** The usage column of a header row (normalised), or -1. */
function usageIndex(header) {
  const i = header.findIndex((h) => COLUMNS.usage.includes(h));
  return i !== -1 ? i : header.findIndex((h) => /volume/.test(h) && /\(?mb\)?/.test(h));
}

/**
 * Read one sheet's rows (an array of rows, as read-excel-file gives them). Null when no
 * header row with an ICCID column is found in the first 20 rows. Also used for the weekly
 * blocks of the legacy workbook (legacy.service).
 */
function parseData(data, sheetName) {
  const headerIndex = data.slice(0, 20).findIndex((row) => (row || []).some((c) => COLUMNS.iccid.includes(norm(c))));
  if (headerIndex === -1) return null;
  const header = data[headerIndex].map(norm);
  const idx = {};
  for (const [key, names] of Object.entries(COLUMNS)) idx[key] = header.findIndex((h) => names.includes(h));
  if (idx.usage === -1) idx.usage = usageIndex(header);
  if (idx.usage === -1) throw AppError.validation([{ field: "file", message: "Missing column: Sum of Total Volume Data (MB)" }]);
  const cell = (row, key) => (idx[key] === -1 ? null : row[idx[key]]);
  const mapping = Object.fromEntries(Object.entries(idx).map(([k, i]) => [k, i === -1 ? null : String(data[headerIndex][i]).trim()]));
  const rows = [];
  const invalid = [];
  const duplicates = [];
  const seen = new Map();
  let emptyUsage = 0;
  let noUsageText = 0;
  data.slice(headerIndex + 1).forEach((row, i) => {
    const rowNo = headerIndex + 2 + i;
    if (!row) return;
    const values = [shown(cell(row, "iccid")), shown(cell(row, "msisdn")), shown(cell(row, "imsi")), shown(cell(row, "package")), shown(cell(row, "status")), shown(cell(row, "usage"))];
    const ic = digitCell(cell(row, "iccid"), "ICCID");
    if (!ic.value && !ic.error && !values.slice(1).some(Boolean)) return; // blank filler rows
    const reasons = [];
    if (ic.error) reasons.push(ic.error);
    else if (!ic.value) reasons.push("ICCID is empty");
    else if (!/^\d{18,20}$/.test(ic.value)) reasons.push("ICCID must be 18–20 digits");
    const u = usageCell(cell(row, "usage"));
    if (u.error) reasons.push(u.error);
    if (reasons.length) return void invalid.push({ row: rowNo, values, reason: reasons.join("; ") });
    if (seen.has(ic.value)) return void duplicates.push({ row: rowNo, values, reason: `Duplicate of row ${seen.get(ic.value)}` });
    seen.set(ic.value, rowNo);
    if (u.empty) emptyUsage += 1;
    if (u.noUsage) noUsageText += 1;
    const ms = digitCell(cell(row, "msisdn"), "MSISDN");
    const im = digitCell(cell(row, "imsi"), "IMSI");
    rows.push({
      row: rowNo, values, iccid: ic.value, usage: u.value,
      msisdn: ms.value ? normalizeMsisdn(ms.value) : null, imsi: im.value || null,
      package: shown(cell(row, "package")).slice(0, 80) || null, providerStatus: shown(cell(row, "status")).slice(0, 30) || null,
    });
  });
  return { sheet: sheetName, mapping, rows, invalid, duplicates, emptyUsage, noUsageText };
}

/** Match by ICCID and compare with the previous file of the same billing month. */
async function plan(c, parsed, usageTill, { replaceId = null } = {}) {
  const start = billingStart(usageTill);
  const sims = (await c.query("SELECT id, iccid, sim_category FROM sim_cards WHERE iccid = ANY($1::text[])", [parsed.rows.map((r) => r.iccid)])).rows;
  const byIccid = new Map(sims.map((s) => [s.iccid, s]));
  const prevImport = (await c.query(
    `SELECT id, usage_till::text FROM sim_consumption_imports
      WHERE status = 'active' AND billing_month_start = $1 AND usage_till < $2 AND id IS DISTINCT FROM $3 ORDER BY usage_till DESC LIMIT 1`,
    [start, usageTill, replaceId]
  )).rows[0];
  const prev = new Map();
  if (prevImport) {
    (await c.query("SELECT sim_id, usage_mb_to_date FROM sim_consumption_records WHERE import_id = $1 AND sim_id IS NOT NULL", [prevImport.id])).rows
      .forEach((r) => prev.set(r.sim_id, Number(r.usage_mb_to_date)));
  }
  const matched = [];
  const unmatched = [];
  for (const r of parsed.rows) {
    const s = byIccid.get(r.iccid);
    if (!s) {
      unmatched.push({ ...r, reason: "Unmatched — not in the SIM inventory" });
      continue;
    }
    const before = prev.get(s.id);
    // "10 MB" is the GPS package, "10 GB" the Dashcam one (information only; the inventory decides).
    const pkg = String(r.package || "").toLowerCase();
    const packageCategory = /\bgps\b|\b10\s*mb\b/.test(pkg) ? "gps" : /dash ?cam|\b10\s*gb\b/.test(pkg) ? "dashcam" : null;
    matched.push({ ...r, simId: s.id, category: s.sim_category, packageCategory, review: before !== undefined && r.usage < before, previous: before });
  }
  return { start, prevImport, matched, unmatched };
}

function summary(parsed, p, usageTill) {
  const cyc = cycleOf(p.start);
  const by = (cat) => p.matched.filter((m) => m.category === cat);
  const over = (list, pct) => list.filter((m) => (m.usage / ALLOWANCE_MB[m.category]) * 100 >= pct).length;
  return {
    sheet: parsed.sheet,
    mapping: parsed.mapping,
    usageTill,
    billingMonth: cyc,
    previousUsageTill: p.prevImport ? p.prevImport.usage_till : null,
    rowsRead: parsed.rows.length + parsed.invalid.length + parsed.duplicates.length,
    matched: p.matched.length,
    matchedGps: by("gps").length,
    matchedDashcam: by("dashcam").length,
    unmatched: p.unmatched.length,
    duplicates: parsed.duplicates.length,
    invalid: parsed.invalid.length,
    review: p.matched.filter((m) => m.review).length,
    packageDiffers: p.matched.filter((m) => m.packageCategory && m.packageCategory !== m.category).length,
    emptyUsageAsZero: parsed.emptyUsage,
    noUsageAsZero: parsed.noUsageText,
    over100: over(p.matched, 100),
    over80: over(p.matched, 80) - over(p.matched, 100),
  };
}

async function existingFor(c, usageTill, sha) {
  const same = (await c.query("SELECT id, usage_till::text, file_name FROM sim_consumption_imports WHERE status = 'active' AND file_sha256 = $1", [sha])).rows[0];
  const date = (await c.query("SELECT id, usage_till::text, file_name, uploaded_at FROM sim_consumption_imports WHERE status = 'active' AND usage_till = $1", [usageTill])).rows[0];
  return { same, date };
}

/** Check the file; nothing is written. */
/** Notes about the period: the file name's dates against the "usage till" date used. */
function periodNotes(period, till) {
  const notes = [];
  if (!period) return notes;
  if (period.till !== till) notes.push(`The file name says the usage runs till ${period.till}, but ${till} is used.`);
  if (period.from !== billingStart(till)) notes.push(`The file name's period starts on ${period.from}, not on the 28th that starts this billing month (${billingStart(till)}).`);
  return notes;
}

async function preview({ buffer, usageTill, fileName }) {
  const period = periodFromName(fileName);
  const till = checkUsageTill(usageTill || (period && period.till));
  const parsed = await parseWorkbook(buffer);
  const sha = crypto.createHash("sha256").update(buffer).digest("hex");
  const ex = await existingFor(db, till, sha);
  const p = await plan(db, parsed, till, { replaceId: ex.date ? ex.date.id : null });
  const fmt = (r) => ({ row: r.row, values: r.values, reason: r.reason });
  return {
    headers: HEADERS,
    ...summary(parsed, p, till),
    fileNamePeriod: period,
    periodNotes: periodNotes(period, till),
    alreadyImported: ex.same ? { usageTill: ex.same.usage_till, fileName: ex.same.file_name } : null,
    replaces: ex.date && !ex.same ? { usageTill: ex.date.usage_till, fileName: ex.date.file_name, uploadedAt: ex.date.uploaded_at } : null,
    validSample: p.matched.slice(0, 10).map((r) => ({ row: r.row, values: r.values, category: r.category, review: r.review })),
    rejectedRows: [...parsed.invalid, ...parsed.duplicates].sort((a, b) => a.row - b.row).map(fmt),
    unmatchedRows: p.unmatched.map(fmt),
    reviewRows: p.matched.filter((m) => m.review).map((m) => ({ row: m.row, values: m.values, reason: `Lower than ${round(m.previous, 4)} MB in the previous file` })),
  };
}

/** Week numbers and review flags of a billing month, recomputed from its active files. */
async function renumber(c, start) {
  await c.query(
    `UPDATE sim_consumption_imports i SET week_no = x.n
       FROM (SELECT id, row_number() OVER (ORDER BY usage_till) AS n FROM sim_consumption_imports WHERE status = 'active' AND billing_month_start = $1) x
      WHERE i.id = x.id AND i.week_no IS DISTINCT FROM x.n`,
    [start]
  );
  await c.query(
    `WITH x AS (
       SELECT r.id, coalesce(r.usage_mb_to_date < lag(r.usage_mb_to_date) OVER (PARTITION BY r.sim_id ORDER BY i.usage_till), false) AS low
         FROM sim_consumption_records r JOIN sim_consumption_imports i ON i.id = r.import_id
        WHERE i.status = 'active' AND i.billing_month_start = $1 AND r.sim_id IS NOT NULL)
     UPDATE sim_consumption_records r SET review_flag = x.low FROM x WHERE x.id = r.id AND r.review_flag <> x.low`,
    [start]
  );
  await c.query(
    `UPDATE sim_consumption_imports i SET rows_review = (SELECT count(*) FROM sim_consumption_records r WHERE r.import_id = i.id AND r.review_flag)
      WHERE i.status = 'active' AND i.billing_month_start = $1`,
    [start]
  );
}

async function apply(principal, { buffer, fileName, usageTill, replace }, requestId) {
  const period = periodFromName(fileName);
  const till = checkUsageTill(usageTill || (period && period.till));
  const parsed = await parseWorkbook(buffer);
  const sha = crypto.createHash("sha256").update(buffer).digest("hex");
  const name = String(fileName || "Consumption.xlsx").slice(0, 200);
  return db.withTransaction((c) => importParsed(c, principal, { parsed, sha, name, till, replace }, requestId));
}

/**
 * Store one parsed consumption dataset inside the caller's transaction. Also used by the
 * legacy import for the weekly blocks of the old workbook ({ notify: false, action }).
 */
async function importParsed(c, principal, { parsed, sha, name, till, replace = false, notify = true, action = "consumption.imported" }, requestId) {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('sim_consumption_import'))");
  const ex = await existingFor(c, till, sha);
  if (ex.same) throw AppError.conflict(`This file was already imported (usage till ${ex.same.usage_till}).`);
  if (ex.date && !replace) {
    throw AppError.conflict(`A file for usage till ${till} was already imported (${ex.date.file_name}). Confirm to replace it.`);
  }
  const p = await plan(c, parsed, till, { replaceId: ex.date ? ex.date.id : null });
  if (!p.matched.length) throw AppError.validation([{ field: "file", message: "No row matches a SIM in the inventory, so nothing was imported" }]);
  const s = summary(parsed, p, till);
  if (ex.date) await c.query("UPDATE sim_consumption_imports SET status = 'superseded', superseded_at = now() WHERE id = $1", [ex.date.id]);
  const exceptions = [...parsed.invalid, ...parsed.duplicates, ...p.unmatched].sort((a, b) => a.row - b.row).slice(0, 5000).map((r) => ({ row: r.row, values: r.values, reason: r.reason }));
  const { rows } = await c.query(
    `INSERT INTO sim_consumption_imports (billing_month_start, usage_till, week_no, file_name, file_sha256, uploaded_by_user_id,
                                          rows_total, rows_matched, rows_unmatched, rows_duplicate, rows_invalid, supersedes_import_id, exceptions)
     VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
    [p.start, till, name, sha, principal.userId, s.rowsRead, s.matched, s.unmatched, s.duplicates, s.invalid, ex.date ? ex.date.id : null, JSON.stringify(exceptions)]
  );
  const importId = rows[0].id;
  const all = [...p.matched, ...p.unmatched];
  const CHUNK = 500;
  for (let i = 0; i < all.length; i += CHUNK) {
    const part = all.slice(i, i + CHUNK);
    const values = [];
    const params = [];
    part.forEach((r, j) => {
      const b = j * 9;
      values.push(`($${b + 1}::uuid, $${b + 2}::uuid, $${b + 3}::int, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}::numeric)`);
      params.push(importId, r.simId || null, r.row, r.iccid, r.msisdn, r.imsi, r.package, r.providerStatus, r.usage);
    });
    await c.query(
      `INSERT INTO sim_consumption_records (import_id, sim_id, row_no, iccid_raw, msisdn_raw, imsi_raw, package_raw, provider_status_raw, usage_mb_to_date)
       VALUES ${values.join(",")}`,
      params
    );
  }
  await renumber(c, p.start);
  const week = (await c.query("SELECT week_no FROM sim_consumption_imports WHERE id = $1", [importId])).rows[0].week_no;
  if (notify && (s.over100 || s.over80)) {
    await notifications.create(c, {
      type: "consumption.warnings", permission: "consumption.view", link: "/admin/consumption.html", entityType: "consumption_import", entityId: importId,
      title: `SIM consumption ${s.billingMonth.label}, week ${week}: ${s.over100} SIM${s.over100 === 1 ? "" : "s"} at 100 % or more, ${s.over80} at 80 % or more`,
      body: `Usage till ${new Date(`${till}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}.${s.unmatched ? ` ${s.unmatched} ICCID${s.unmatched === 1 ? " is" : "s are"} not in the inventory.` : ""}`,
    });
  }
  await audit.record(c, {
    actor: audit.actorOf(principal), action, entityType: "consumption_import", entityId: importId, entityLabel: name,
    after: { usageTill: till, week, matched: s.matched, unmatched: s.unmatched, duplicates: s.duplicates, invalid: s.invalid, review: s.review, replaced: Boolean(ex.date) }, requestId,
  });
  return { importId, fileName: name, week, ...s, replaced: Boolean(ex.date) };
}

/** "gps" or "dashcam" for the GPS / Dashcam filter of the module; anything else is no filter. */
const categoryOf = (v) => (v === "gps" || v === "dashcam" ? v : null);

/**
 * The import history. With a category, the matched and "to review" counts are that
 * type's only; unmatched, duplicate and invalid rows have no SIM, so no type, and stay
 * the file's totals.
 */
async function listImports({ limit = 30, category = null } = {}) {
  const cat = categoryOf(category);
  const { rows } = await db.query(
    `SELECT i.*, i.usage_till::text AS till, i.billing_month_start::text AS start, u.display_name AS uploaded_by, c.matched AS cat_matched, c.review AS cat_review
       FROM sim_consumption_imports i LEFT JOIN users u ON u.id = i.uploaded_by_user_id
       LEFT JOIN LATERAL (
         SELECT count(*)::int AS matched, count(*) FILTER (WHERE r.review_flag)::int AS review
           FROM sim_consumption_records r JOIN sim_cards s ON s.id = r.sim_id
          WHERE r.import_id = i.id AND s.sim_category = $2) c ON $2::text IS NOT NULL
      ORDER BY i.usage_till DESC, i.uploaded_at DESC LIMIT $1`,
    [limit, cat]
  );
  return rows.map((r) => ({
    id: r.id, usageTill: r.till, billingMonth: cycleOf(r.start), week: r.week_no, fileName: r.file_name, uploadedBy: r.uploaded_by, uploadedAt: r.uploaded_at,
    rowsTotal: r.rows_total, matched: cat ? r.cat_matched : r.rows_matched, unmatched: r.rows_unmatched, duplicates: r.rows_duplicate, invalid: r.rows_invalid,
    review: cat ? r.cat_review : r.rows_review, status: r.status, exceptions: r.exceptions.length, category: cat,
  }));
}

async function exceptions(importId) {
  const r = (await db.query("SELECT file_name, usage_till::text AS till, exceptions FROM sim_consumption_imports WHERE id = $1", [importId])).rows[0];
  if (!r) throw AppError.notFound("Import not found");
  return { fileName: r.file_name, usageTill: r.till, headers: HEADERS, rows: r.exceptions };
}

// --------------------------------------------------------------- analysis
const pctOf = (usage, cat) => (usage / ALLOWANCE_MB[cat]) * 100;
function band(p) {
  if (p <= 0) return "zero";
  if (p < 80) return "low";
  if (p < 100) return "high";
  return "over";
}

/**
 * The Analysis view of one billing month (default: the latest one with a file):
 * week by week, the latest figures per SIM, warnings, usage bands, top consumers,
 * and the previous billing months. With a category ("gps" or "dashcam") every figure
 * counts that type of SIM only.
 */
async function analysis({ month, category } = {}) {
  const cat = categoryOf(category);
  const months = (await db.query(
    `SELECT billing_month_start::text AS start, max(usage_till)::text AS till, count(*)::int AS files
       FROM sim_consumption_imports WHERE status = 'active' GROUP BY billing_month_start ORDER BY billing_month_start DESC`
  )).rows;
  if (!months.length) return { months: [], month: null };
  const cur = months.find((m) => m.start === month) || months[0];
  const imports = (await db.query(
    "SELECT id, usage_till::text AS till, week_no, file_name FROM sim_consumption_imports WHERE status = 'active' AND billing_month_start = $1 ORDER BY usage_till",
    [cur.start]
  )).rows;
  const recs = (await db.query(
    `SELECT r.import_id, r.sim_id, r.usage_mb_to_date::float8 AS usage, r.review_flag, s.iccid, s.msisdn, s.sim_category AS cat, s.profile
       FROM sim_consumption_records r JOIN sim_cards s ON s.id = r.sim_id
      WHERE r.import_id = ANY($1::uuid[]) AND ($2::text IS NULL OR s.sim_category = $2)`,
    [imports.map((i) => i.id), cat]
  )).rows;
  const weekOf = new Map(imports.map((i, k) => [i.id, k]));
  // Per SIM: to-date usage in each file of the month.
  const sims = new Map();
  for (const r of recs) {
    if (!sims.has(r.sim_id)) sims.set(r.sim_id, { simId: r.sim_id, iccid: r.iccid, msisdn: r.msisdn, category: r.cat, profile: r.profile, byWeek: new Array(imports.length).fill(null), review: false });
    const s = sims.get(r.sim_id);
    s.byWeek[weekOf.get(r.import_id)] = r.usage;
    if (r.review_flag) s.review = true;
  }
  // Week by week: usage of the week (difference with the previous file; never negative) and SIMs over 80 / 100 %.
  const weeks = imports.map((imp, k) => {
    const w = { week: k + 1, usageTill: imp.till, fileName: imp.file_name, sims: 0, gpsMb: 0, dashcamMb: 0, over80: 0, over100: 0, review: 0 };
    for (const s of sims.values()) {
      const v = s.byWeek[k];
      if (v === null) continue;
      let before = null;
      for (let j = k - 1; j >= 0 && before === null; j--) before = s.byWeek[j];
      const delta = Math.max(0, v - (before === null ? 0 : before));
      w.sims += 1;
      w[s.category === "gps" ? "gpsMb" : "dashcamMb"] += delta;
      const p = pctOf(v, s.category);
      if (p >= 100) w.over100 += 1;
      else if (p >= 80) w.over80 += 1;
      if (before !== null && v < before) w.review += 1;
    }
    w.gpsMb = round(w.gpsMb);
    w.dashcamMb = round(w.dashcamMb);
    return w;
  });

  // Latest figure per SIM (the last file of the month that has it).
  const last = imports.length - 1;
  const latest = [];
  for (const s of sims.values()) {
    let k = last;
    while (k >= 0 && s.byWeek[k] === null) k -= 1;
    if (k < 0) continue;
    const usage = s.byWeek[k];
    const p = pctOf(usage, s.category);
    let prevVal = null;
    for (let j = k - 1; j >= 0 && prevVal === null; j--) prevVal = s.byWeek[j];
    const first = (limit) => { const i = s.byWeek.findIndex((v) => v !== null && pctOf(v, s.category) >= limit); return i === -1 ? null : i + 1; };
    latest.push({
      simId: s.simId, iccid: s.iccid, msisdn: s.msisdn, category: s.category, profile: s.profile, usageMb: round(usage, 4), pct: round(p, 1),
      weekMb: round(Math.max(0, usage - (prevVal === null ? 0 : prevVal)), 4), inLatestFile: k === last, review: s.review,
      reached100InWeek: first(100), reached80InWeek: first(80),
    });
  }
  // Where each SIM is installed now.
  const inst = (await db.query(
    `SELECT i.sim_card_id, a.id AS asset_id, a.asset_no, d.imei, i.device_type FROM installations i JOIN assets a ON a.id = i.asset_id JOIN devices d ON d.id = i.device_id
      WHERE i.removed_at IS NULL AND i.sim_card_id = ANY($1::uuid[])`,
    [latest.map((l) => l.simId)]
  )).rows;
  const instBy = new Map(inst.map((i) => [i.sim_card_id, { assetId: i.asset_id, assetNo: i.asset_no, imei: i.imei }]));
  latest.forEach((l) => { l.installed = instBy.get(l.simId) || null; });

  const inLatest = latest.filter((l) => l.inLatestFile);
  const byFirst = (key) => (a, b) => (a[key] || 99) - (b[key] || 99) || b.pct - a.pct;
  const warnings = {
    over100: inLatest.filter((l) => l.pct >= 100).sort(byFirst("reached100InWeek")),
    over80: inLatest.filter((l) => l.pct >= 80 && l.pct < 100).sort(byFirst("reached80InWeek")),
    installedZero: inLatest.filter((l) => l.usageMb === 0 && l.installed).sort((a, b) => (a.installed.assetNo < b.installed.assetNo ? -1 : 1)),
    review: latest.filter((l) => l.review),
  };
  const bands = { gps: { zero: 0, low: 0, high: 0, over: 0 }, dashcam: { zero: 0, low: 0, high: 0, over: 0 } };
  inLatest.forEach((l) => { bands[l.category][band(l.pct)] += 1; });
  const top = [...inLatest].sort((a, b) => b.pct - a.pct).slice(0, 10);

  // Previous billing months: totals from their last file.
  const history = [];
  for (const m of months.slice(0, 7)) {
    const lastImp = (await db.query("SELECT id FROM sim_consumption_imports WHERE status = 'active' AND billing_month_start = $1 ORDER BY usage_till DESC LIMIT 1", [m.start])).rows[0];
    const t = (await db.query(
      `SELECT s.sim_category AS cat, count(*)::int AS n, sum(r.usage_mb_to_date)::float8 AS mb,
              count(*) FILTER (WHERE r.usage_mb_to_date >= CASE WHEN s.sim_category = 'gps' THEN $2::numeric ELSE $3::numeric END)::int AS over100
         FROM sim_consumption_records r JOIN sim_cards s ON s.id = r.sim_id
        WHERE r.import_id = $1 AND ($4::text IS NULL OR s.sim_category = $4) GROUP BY s.sim_category`,
      [lastImp.id, ALLOWANCE_MB.gps, ALLOWANCE_MB.dashcam, cat]
    )).rows;
    const g = t.find((x) => x.cat === "gps") || { n: 0, mb: 0, over100: 0 };
    const d = t.find((x) => x.cat === "dashcam") || { n: 0, mb: 0, over100: 0 };
    const cyc = cycleOf(m.start);
    history.push({ ...cyc, usageTill: m.till, files: m.files, complete: m.till >= cyc.end, gpsSims: g.n, gpsMb: round(g.mb || 0), dashcamSims: d.n, dashcamMb: round(d.mb || 0), over100: g.over100 + d.over100 });
  }

  return {
    months: months.map((m) => ({ ...cycleOf(m.start), usageTill: m.till, files: m.files })),
    month: { ...cycleOf(cur.start), usageTill: cur.till, files: imports.length },
    category: cat,
    allowanceMb: ALLOWANCE_MB,
    kpis: {
      sims: inLatest.length,
      over100: warnings.over100.length,
      over100FirstWeek: warnings.over100.filter((l) => l.reached100InWeek === 1).length,
      over80: warnings.over80.length,
      installedZero: warnings.installedZero.length,
      review: warnings.review.length,
      gpsMb: round(inLatest.filter((l) => l.category === "gps").reduce((a, l) => a + l.usageMb, 0)),
      dashcamMb: round(inLatest.filter((l) => l.category === "dashcam").reduce((a, l) => a + l.usageMb, 0)),
    },
    weeks,
    warnings,
    bands,
    top,
    history: history.reverse(),
  };
}

/** Latest usage per SIM (latest active file overall), for the SIM list and the asset profile. */
const LATEST_USAGE_SQL = `
  LEFT JOIN LATERAL (
    SELECT r.usage_mb_to_date::float8 AS usage_mb, ci.usage_till::text AS usage_till
      FROM sim_consumption_records r JOIN sim_consumption_imports ci ON ci.id = r.import_id
     WHERE r.sim_id = s.id AND ci.status = 'active'
       AND ci.billing_month_start = (SELECT max(billing_month_start) FROM sim_consumption_imports WHERE status = 'active')
     ORDER BY ci.usage_till DESC LIMIT 1) cu ON true`;
function usageDto(row, category) {
  if (row.usage_mb === null || row.usage_mb === undefined) return null;
  return { mb: round(row.usage_mb, 4), pct: round(pctOf(row.usage_mb, category), 1), usageTill: row.usage_till };
}

module.exports = { preview, apply, importParsed, parseData, usageIndex, checkUsageTill, COLUMNS, listImports, exceptions, analysis, billingStart, cycleOf, periodFromName, parseWorkbook, LATEST_USAGE_SQL, usageDto, ALLOWANCE_MB, HEADERS };
