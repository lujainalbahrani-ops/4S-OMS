"use strict";

const db = require("../config/db");
const { getConfig } = require("../config/env");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const { hijriToGregorian } = require("../utils/hijri");
const { toEnglishPlate } = require("../utils/plate");
const googleAuth = require("./googleAuth.service");
const bqLink = require("./bqLink.service");

/**
 * BQ FLEET sync: reads the "BQFLEET FULL" tab of the BQ FLEET Google Sheet
 * (read-only) and refreshes the BQ FLEET fields of assets.
 *
 * Mapping (decisions 1 Dec 2026):
 *   SN, Asset No., Maker, Description, Use, Chassis (Full), M.Year,
 *   Plate No. (Arabic), Color, Serial Reg. No., then three "M · Y · EXP. Date"
 *   groups = Registration, MVPI, Operation Card. The "Registration" column
 *   itself is ignored. The full date (DD/MM/YYYY) is authoritative.
 * Safety: an empty or much smaller read changes nothing (the run fails), so a
 * broken sheet can never flag the whole fleet as missing. Assets are never
 * deleted; assets no longer in BQ FLEET are flagged "not in BQ FLEET".
 */

const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const DOC_TYPES = ["registration", "mvpi", "operation_card"];
const MAX_PROBLEMS = 300;

function norm(v) {
  return String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function clean(v, max = 200) {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
}

/**
 * DD/MM/YYYY (or D/M/YYYY, YYYY/MM/DD, YYYY-MM-DD) -> "YYYY-MM-DD".
 * Dates with a Hijri year (before 1900) are recognised but not returned: BQ FLEET
 * holds the Hijri date next to the Gregorian one, and only the Gregorian is kept.
 */
function parseDate(v) {
  const s = clean(v, 40);
  if (!s) return { value: null, bad: false };
  let d;
  let m;
  let y;
  let match = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (match) [, d, m, y] = match;
  else if ((match = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/))) [, y, m, d] = match;
  else return { value: null, bad: true };
  if (Number(y) < 1900) {
    const converted = hijriToGregorian(Number(y), Number(m), Number(d));
    return converted
      ? { value: null, bad: false, hijri: `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`, hijriConverted: converted }
      : { value: null, bad: true };
  }
  const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (dt.getUTCFullYear() !== Number(y) || dt.getUTCMonth() !== Number(m) - 1 || dt.getUTCDate() !== Number(d)) return { value: null, bad: true };
  if (Number(y) > 2100) return { value: null, bad: true };
  return { value: dt.toISOString().slice(0, 10), bad: false };
}

/**
 * Find the expiry date of one "M · Y · EXP. Date" group. BQ FLEET is not
 * consistent per row (decision 2 Dec 2026, from the live sheet): the Gregorian
 * date may sit in the EXP, M or Y cell, next to Hijri dates, Hijri month / year
 * numbers, formula errors (#VALUE!, #N/A) or Arabic text. The Gregorian date is
 * authoritative; month and year are taken from it.
 */
function resolveGroup(row, g) {
  const out = { date: null, source: null, hijriText: null, hijriDate: null, formulaErrors: 0, unreadable: 0 };
  for (const idx of [g.date, g.month, g.year]) {
    const s = clean(row[idx], 40);
    if (!s) continue;
    if (s.startsWith("#")) {
      out.formulaErrors += 1;
      continue;
    }
    if (/^\d{1,4}$/.test(s) || /[؀-ۿ]/.test(s)) continue; // month / year numbers, Arabic notes
    const p = parseDate(s);
    if (p.hijri && !out.hijriText) {
      out.hijriText = p.hijri;
      out.hijriDate = p.hijriConverted;
    } else if (p.value && !out.date) {
      out.date = p.value;
      out.source = "gregorian";
    } else if (p.bad) out.unreadable += 1;
  }
  if (!out.date && out.hijriDate) {
    out.date = out.hijriDate;
    out.source = "hijri_converted";
  }
  return out;
}

function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 20); i += 1) {
    if ((rows[i] || []).some((c) => /^asset no/.test(norm(c)))) return i;
  }
  return -1;
}

const IS_EXP = /\bexp\b|\bexp\.|expiry/;
const IS_EXP_DATE_ONLY = /^exp\.? ?date$/;
const docTypeOf = (text) => (/mvpi|فحص/.test(text) ? "mvpi" : /operation|تشغيل/.test(text) ? "operation_card" : /registration|استمارة/.test(text) ? "registration" : null);

/**
 * The live sheet (15 Dec 2026) has two header rows: the document names
 * ("Registration Exp.", "MVPI EXP.", "Operation Card EXP") merged over
 * "M · Y · EXP. Date · EXP. Date", where the first EXP. Date is the Hijri date
 * and the second the Gregorian one. Older copies have one row and one
 * "EXP. Date" per document. The row holding bare "EXP. Date" cells is the
 * column row; the row above it, if any, holds the document names.
 */
function findSubHeader(rows, headerIndex) {
  for (const i of [headerIndex + 1, headerIndex]) {
    if ((rows[i] || []).some((c) => IS_EXP_DATE_ONLY.test(norm(c)))) return i;
  }
  return headerIndex;
}

/**
 * Locate the columns by header text and the expiry groups by their "EXP" cells.
 * A run of adjacent EXP columns is one document: the last of them holds the
 * Gregorian date (used), an earlier one the Hijri date; M and Y sit just before.
 */
function mapColumns(header, sub = header, labels = []) {
  const h = header.map(norm);
  const s = sub.map(norm);
  const l = labels.map(norm);
  const find = (re) => h.findIndex((x) => re.test(x));
  const cols = {
    sn: find(/^sn\b/),
    assetNo: find(/^asset no/),
    maker: find(/^maker\b/),
    description: find(/^description\b/),
    use: find(/^use\b/),
    chassis: find(/^chassis\b/),
    year: find(/^m\.? ?year\b|^model year\b/),
    plate: find(/^plate\b/),
    color: find(/^colou?r\b/),
    serialReg: find(/^serial\b/),
  };
  // Runs of adjacent EXP columns, e.g. [13, 14] for "EXP. Date · EXP. Date".
  const runs = [];
  s.forEach((x, i) => {
    if (i < 2 || !IS_EXP.test(x)) return;
    const last = runs[runs.length - 1];
    if (last && last[last.length - 1] === i - 1) last.push(i);
    else runs.push([i]);
  });
  const found = runs.map((run) => {
    const first = run[0];
    const date = run[run.length - 1];
    const g = { date, month: first - 2, year: first - 1 };
    if (run.length > 1) g.hijri = first;
    // The document name: in the EXP cells themselves, or in the merged name above the group.
    const text = [...run.map((i) => s[i]), ...l.slice(g.month, date + 1)].join(" ");
    return { g, type: docTypeOf(text) };
  });
  const groups = {};
  const unnamed = [];
  // Name the groups by their header text when it says which document it is; otherwise by order.
  for (const f of found) {
    if (f.type && !groups[f.type]) groups[f.type] = f.g;
    else unnamed.push(f.g);
  }
  for (const type of DOC_TYPES) if (!groups[type] && unnamed.length) groups[type] = unnamed.shift();
  return { cols, groups };
}

/** Pure parser: sheet rows (arrays of strings) -> validated assets + problems. */
function parseFleet(values) {
  const rows = Array.isArray(values) ? values : [];
  const headerIndex = findHeader(rows);
  if (headerIndex === -1) throw new AppError(422, "BQ_FLEET_FORMAT", "The BQ FLEET tab has no \"Asset No.\" header. Check the sheet and tab name.");
  const { cols, groups } = mapColumns(rows[headerIndex]);
  const problems = [];
  const note = (p) => {
    if (problems.length < MAX_PROBLEMS) problems.push(p);
  };
  const assets = [];
  const seen = new Map();
  let rejected = 0;
  let badDates = 0;
  let formulaErrors = 0;
  let hijriConverted = 0;
  let platesNotConverted = 0;
  let snOnlyRows = 0;

  rows.slice(headerIndex + 1).forEach((row, i) => {
    const rowNo = headerIndex + 2 + i;
    if (!row || row.every((c) => !clean(c))) return;
    const assetNo = clean(row[cols.assetNo], 40);
    // Rows that hold only an SN (numbered but unused lines) are skipped quietly.
    if (!assetNo && row.every((c, j) => j === cols.sn || !clean(c))) {
      snOnlyRows += 1;
      return;
    }
    if (!assetNo) {
      rejected += 1;
      return void note({ row: rowNo, issue: "Asset No. is empty" });
    }
    if (!/^[A-Za-z0-9-]{1,20}$/.test(assetNo)) {
      rejected += 1;
      return void note({ row: rowNo, assetNo, issue: "Asset No. has an unexpected format" });
    }
    if (seen.has(assetNo)) {
      rejected += 1;
      return void note({ row: rowNo, assetNo, issue: `Asset No. repeated (first on row ${seen.get(assetNo)})` });
    }
    seen.set(assetNo, rowNo);
    const yearText = clean(row[cols.year], 10);
    const year = yearText && /^\d{4}$/.test(yearText) && +yearText >= 1950 && +yearText <= 2100 ? +yearText : null;
    if (yearText && year === null) note({ row: rowNo, assetNo, issue: "M.Year is not a valid year" });
    const snText = clean(row[cols.sn], 12);
    const documents = [];
    for (const type of DOC_TYPES) {
      const g = groups[type];
      if (!g) continue;
      const r = resolveGroup(row, g);
      formulaErrors += r.formulaErrors;
      if (r.source === "hijri_converted") hijriConverted += 1;
      if (!r.date && r.unreadable) {
        badDates += 1;
        note({ row: rowNo, assetNo, issue: `${type.replace("_", " ")} expiry date could not be read` });
      }
      if (r.date) {
        documents.push({ type, month: String(Number(r.date.slice(5, 7))), year: r.date.slice(0, 4), date: r.date, hijri: r.hijriText, source: r.source });
      }
    }
    // Cells holding only "ـــــ" (Arabic tatweel) are placeholders, i.e. no plate.
    const plateRaw = clean(row[cols.plate], 40);
    const plate = plateRaw && plateRaw.replace(/ـ/g, "").trim() ? plateRaw : null;
    const plateEn = toEnglishPlate(plate);
    if (plate && !plateEn.value && plateEn.reason) {
      platesNotConverted += 1;
      note({ row: rowNo, assetNo, issue: `Plate No. ${plateEn.reason}, so no English plate` });
    }
    assets.push({
      assetNo,
      plateEn: plateEn.value,
      sn: snText && /^\d{1,9}$/.test(snText) ? +snText : null,
      maker: clean(row[cols.maker]),
      description: clean(row[cols.description]),
      use: clean(row[cols.use]),
      chassis: clean(row[cols.chassis], 60),
      year,
      plate,
      color: clean(row[cols.color], 60),
      serialReg: clean(row[cols.serialReg], 40),
      documents,
    });
  });
  return { assets, problems, rejected, badDates, formulaErrors, hijriConverted, platesNotConverted, snOnlyRows, columnsFound: Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, v >= 0])), documentGroups: Object.keys(groups) };
}

async function fetchSheet() {
  const { google } = getConfig();
  if (!google.spreadsheetId || /CHANGE_ME/i.test(google.spreadsheetId)) {
    throw AppError.serviceUnavailable("BQ_FLEET_SPREADSHEET_ID is not set in .env", "BQ_FLEET_NOT_CONFIGURED");
  }
  const accessToken = await googleAuth.getAccessToken();
  const range = encodeURIComponent(`'${google.sheetName.replace(/'/g, "''")}'`);
  const url = `${SHEETS_API}/${encodeURIComponent(google.spreadsheetId)}/values/${range}?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE`;
  const res = await googleAuth.fetcher()(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (res.status === 403 || res.status === 404) {
    throw new AppError(502, "BQ_FLEET_NO_ACCESS", "The connected Google account cannot open the BQ FLEET sheet or the tab name is wrong.");
  }
  if (!res.ok) throw new AppError(502, "BQ_FLEET_READ_FAILED", `Google Sheets returned an error (${res.status}). Try again later.`);
  const body = await res.json();
  return body.values || [];
}

async function applyAssets(c, runId, assets) {
  await c.query(
    `CREATE TEMP TABLE fleet_in (asset_no text PRIMARY KEY, source_sn integer, maker text, description text, use_text text,
       chassis_full text, model_year smallint, plate_no_ar text, color text, serial_registration_no text, plate_no_en text) ON COMMIT DROP`
  );
  await c.query("CREATE TEMP TABLE fleet_docs (asset_no text, document_type text, exp_month text, exp_year text, expiry_date date, expiry_hijri text, date_source text) ON COMMIT DROP");
  const CHUNK = 500;
  for (let i = 0; i < assets.length; i += CHUNK) {
    const part = assets.slice(i, i + CHUNK);
    const values = [];
    const params = [];
    part.forEach((a, j) => {
      const b = j * 11;
      values.push(`(${Array.from({ length: 11 }, (_, k) => `$${b + k + 1}`).join(",")})`);
      params.push(a.assetNo, a.sn, a.maker, a.description, a.use, a.chassis, a.year, a.plate, a.color, a.serialReg, a.plateEn);
    });
    await c.query(`INSERT INTO fleet_in VALUES ${values.join(",")}`, params);
    const docValues = [];
    const docParams = [];
    for (const a of part) {
      for (const d of a.documents) {
        const b = docParams.length;
        docValues.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}::date, $${b + 6}, $${b + 7})`);
        docParams.push(a.assetNo, d.type, d.month, d.year, d.date, d.hijri || null, d.source || null);
      }
    }
    if (docValues.length) await c.query(`INSERT INTO fleet_docs VALUES ${docValues.join(",")}`, docParams);
  }

  const fields = "source_sn, maker, description, use_text, chassis_full, model_year, plate_no_ar, color, serial_registration_no, plate_no_en";
  const inserted = await c.query(
    `INSERT INTO assets (asset_no, origin, ${fields}, source_present, source_synced_at, last_sync_run_id)
     SELECT f.asset_no, 'bq_fleet', ${fields.split(", ").map((x) => `f.${x}`).join(", ")}, true, now(), $1
       FROM fleet_in f WHERE NOT EXISTS (SELECT 1 FROM assets a WHERE a.asset_no = f.asset_no)`,
    [runId]
  );
  const updated = await c.query(
    `UPDATE assets a SET ${fields.split(", ").map((x) => `${x} = f.${x}`).join(", ")},
            source_present = true, updated_at = now(),
            bq_link_status = CASE WHEN a.origin = 'installation_sheet' THEN 'linked' ELSE a.bq_link_status END,
            linked_at = CASE WHEN a.origin = 'installation_sheet' AND a.linked_at IS NULL THEN now() ELSE a.linked_at END
       FROM fleet_in f
      WHERE a.asset_no = f.asset_no
        AND ((${fields.split(", ").map((x) => `a.${x}`).join(", ")}, a.source_present)
             IS DISTINCT FROM (${fields.split(", ").map((x) => `f.${x}`).join(", ")}, true))`
  );
  await c.query("UPDATE assets a SET source_synced_at = now(), last_sync_run_id = $1 FROM fleet_in f WHERE a.asset_no = f.asset_no", [runId]);
  const missing = await c.query(
    `UPDATE assets a SET source_present = false, updated_at = now()
      WHERE a.origin = 'bq_fleet' AND a.source_present AND NOT EXISTS (SELECT 1 FROM fleet_in f WHERE f.asset_no = a.asset_no)`
  );
  // Expiry dates: BQ FLEET is the source, so replace them for every asset in the read.
  await c.query("DELETE FROM asset_documents d USING assets a, fleet_in f WHERE d.asset_id = a.id AND a.asset_no = f.asset_no");
  await c.query(
    `INSERT INTO asset_documents (asset_id, document_type, exp_month, exp_year, expiry_date, expiry_hijri, date_source, source_synced_at)
     SELECT a.id, d.document_type, d.exp_month, d.exp_year, d.expiry_date, d.expiry_hijri, d.date_source, now() FROM fleet_docs d JOIN assets a ON a.asset_no = d.asset_no`
  );
  return { inserted: inserted.rowCount, updated: updated.rowCount, missingFlagged: missing.rowCount };
}

/** Run a sync now. Every attempt is recorded in sync_runs, including failures. */
async function runSync(principal, requestId) {
  const running = await db.query("SELECT 1 FROM sync_runs WHERE source = 'bq_fleet' AND status = 'running' AND started_at > now() - interval '10 minutes'");
  if (running.rowCount) throw AppError.conflict("A BQ FLEET sync is already running");
  const { rows } = await db.query("INSERT INTO sync_runs (source, started_by_user_id) VALUES ('bq_fleet', $1) RETURNING id", [principal ? principal.userId : null]);
  const runId = rows[0].id;

  try {
    const values = await fetchSheet();
    const parsed = parseFleet(values);
    if (!parsed.assets.length) throw new AppError(422, "BQ_FLEET_EMPTY", "BQ FLEET returned no assets, so nothing was changed.");
    const present = await db.query("SELECT count(*)::int AS n FROM assets WHERE origin = 'bq_fleet' AND source_present");
    if (present.rows[0].n >= 100 && parsed.assets.length < present.rows[0].n * 0.5) {
      throw new AppError(422, "BQ_FLEET_TOO_SMALL", `BQ FLEET returned ${parsed.assets.length} assets but ${present.rows[0].n} are on record, so nothing was changed. Check the sheet.`);
    }

    return await db.withTransaction(async (c) => {
      const lock = await c.query("SELECT pg_try_advisory_xact_lock(hashtext('bq_fleet_sync')) AS ok");
      if (!lock.rows[0].ok) throw AppError.conflict("A BQ FLEET sync is already running");
      const counts = await applyAssets(c, runId, parsed.assets);
      const unchanged = parsed.assets.length - counts.inserted - counts.updated;
      // Technician-added New assets: link by Asset No. or chassis last 5 (CR-3), FMS task per link (CR-4).
      const links = await bqLink.matchAfterSync(c, runId, principal);
      const status = parsed.rejected ? "partial" : "succeeded";
      await c.query(
        `UPDATE sync_runs SET status = $2, completed_at = now(), rows_read = $3, inserted = $4, updated = $5, unchanged = $6,
                missing_flagged = $7, problems = $8 WHERE id = $1`,
        [runId, status, parsed.assets.length + parsed.rejected, counts.inserted, counts.updated, unchanged, counts.missingFlagged, JSON.stringify(parsed.problems)]
      );
      const summary = {
        rowsRead: parsed.assets.length + parsed.rejected,
        ...counts,
        unchanged,
        rejected: parsed.rejected,
        badDates: parsed.badDates,
        formulaErrorsInSheet: parsed.formulaErrors,
        hijriDatesConverted: parsed.hijriConverted,
        platesNotConverted: parsed.platesNotConverted,
        emptyNumberedRows: parsed.snOnlyRows,
        newAssetsLinked: links.linkedByNumber + links.linkedByChassis,
        newAssetsNeedDecision: links.needsDecision,
      };
      await audit.record(c, { actor: audit.actorOf(principal), action: "bq_fleet.synced", entityType: "sync_run", entityId: runId, entityLabel: "BQ FLEET", after: summary, requestId });
      return { runId, status, ...summary, problems: parsed.problems.slice(0, 50) };
    });
  } catch (err) {
    const message = err instanceof AppError ? err.message : "Unexpected error during the sync";
    await db.query("UPDATE sync_runs SET status = 'failed', completed_at = now(), error_summary = $2 WHERE id = $1", [runId, message.slice(0, 500)]);
    await require("./alerts.service").fleetSyncFailed(message).catch(() => {});
    throw err;
  }
}

async function listRuns(limit = 20) {
  const { rows } = await db.query(
    `SELECT r.*, u.display_name AS started_by FROM sync_runs r LEFT JOIN users u ON u.id = r.started_by_user_id
      WHERE r.source = 'bq_fleet' ORDER BY r.started_at DESC LIMIT $1`,
    [limit]
  );
  return rows.map((r) => ({
    id: r.id,
    startedAt: r.started_at,
    completedAt: r.completed_at,
    status: r.status,
    startedBy: r.started_by,
    rowsRead: r.rows_read,
    inserted: r.inserted,
    updated: r.updated,
    unchanged: r.unchanged,
    missingFlagged: r.missing_flagged,
    problemCount: Array.isArray(r.problems) ? r.problems.length : 0,
    problems: r.problems,
    error: r.error_summary,
  }));
}

module.exports = { runSync, listRuns, parseFleet, parseDate };
