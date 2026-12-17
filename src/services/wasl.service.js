"use strict";

const crypto = require("node:crypto");
const readXlsxFile = require("read-excel-file/node").default;
const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const fileStore = require("./files.service");
const W = require("../utils/waslWorkbook");
const { buildWorkbook } = require("../utils/xlsxWriter");

/**
 * WASL & TGA (formerly Trucks Management; CR-9, decisions 30 Nov 2026; mockup tabs).
 * Trucks are assets numbered 007- with a GPS installed.
 *  - New GPS installations: approved GPS New installation / Device replacement on a truck,
 *    until a WASL form is exported for it after that approval.
 *  - Operation cards expiring: within 30 days or expired; trucks 20 years or older (by
 *    M.Year) do not need an operation card.
 *  - Create WASL form: the vendor template is filled exactly as the mockup (see
 *    utils/waslWorkbook.js); the Istimara picture is used for that form only (it is inside
 *    the exported file, which is kept privately for downloading again).
 *  - WASL forms log: Exported → Sent to IOT → Integration completed → OC Printed, with
 *    remarks, user and time for every change.
 *  - A WASL request is in progress while a truck's form is not yet OC Printed (15 Dec 2026):
 *    no new form can be created for it, unless a GPS installation / replacement was approved
 *    after that form (the truck is then back in New GPS installations).
 *  - WASL drivers: name, ID number (10 digits, 1 or 2 first), date of birth, mobile and
 *    the Iqama picture (personal data; the ID number is shown masked in lists).
 * Files (template, Iqama pictures, exported forms) are kept in the database (files.service).
 */

const STATUSES = ["Exported", "Sent to IOT", "Integration completed", "OC Printed"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TRUCK = "a.asset_no LIKE '007-%' AND EXISTS (SELECT 1 FROM installations gi WHERE gi.asset_id = a.id AND gi.device_type = 'gps' AND gi.removed_at IS NULL)";
const riyadhDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());
const dobText = (iso) => (iso ? `${iso.slice(8, 10)}, ${MON[+iso.slice(5, 7) - 1]}, ${iso.slice(0, 4)}` : "");
const maskId = (id) => `••••••${String(id).slice(-4)}`;

async function setting(key, fallback) {
  const r = (await db.query("SELECT value FROM app_settings WHERE key = $1", [key])).rows[0];
  const n = r ? Number(r.value) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

const readFile = async (key) => (await fileStore.read(key)).buffer;

// ------------------------------------------------------------------ trucks
const TRUCK_COLUMNS = `a.id, a.asset_no, a.maker, a.description, a.plate_no_en, a.model_year, a.use_text, a.serial_registration_no, a.department_id,
         gd.imei AS gps_imei,
         to_char(oc.expiry_date, 'YYYY-MM-DD') AS oc_date, to_char(rg.expiry_date, 'YYYY-MM-DD') AS reg_date, to_char(mv.expiry_date, 'YYYY-MM-DD') AS mvpi_date,
         lf.reference AS last_form, lf.status AS last_form_status, lf.exported_at AS last_form_at,
         af.reference AS active_form, af.status AS active_form_status`;
const TRUCK_FROM = `
    FROM assets a
    LEFT JOIN installations gi ON gi.asset_id = a.id AND gi.device_type = 'gps' AND gi.removed_at IS NULL
    LEFT JOIN devices gd ON gd.id = gi.device_id
    LEFT JOIN asset_documents oc ON oc.asset_id = a.id AND oc.document_type = 'operation_card'
    LEFT JOIN asset_documents rg ON rg.asset_id = a.id AND rg.document_type = 'registration'
    LEFT JOIN asset_documents mv ON mv.asset_id = a.id AND mv.document_type = 'mvpi'
    LEFT JOIN LATERAL (SELECT f.reference, f.status, f.exported_at FROM wasl_forms f WHERE f.asset_id = a.id ORDER BY f.exported_at DESC LIMIT 1) lf ON true
    LEFT JOIN LATERAL (SELECT f.reference, f.status FROM wasl_forms f
                        WHERE f.asset_id = a.id AND f.status <> 'OC Printed'
                          AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.asset_id = a.id AND t.status = 'approved' AND t.category = 'gps'
                                             AND t.operation IN ('new', 'dev') AND t.decided_at > f.exported_at)
                        ORDER BY f.exported_at DESC LIMIT 1) af ON true`;
const TRUCK_SELECT = `SELECT ${TRUCK_COLUMNS} ${TRUCK_FROM}`;

function daysUntil(iso) {
  if (!iso) return null;
  return Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${riyadhDay()}T00:00:00Z`)) / 86400000);
}
/** Operation card status (the mockup's ocInfo). */
function ocInfo(r, opts) {
  const year = +riyadhDay().slice(0, 4);
  if (r.model_year && year - r.model_year >= opts.exemptAge) return { tone: "neutral", text: `Not required (${opts.exemptAge}+ years)`, exempt: true, days: null, date: r.oc_date };
  if (!r.oc_date) return { tone: "neutral", text: "No date", days: null, date: null };
  const d = daysUntil(r.oc_date);
  return { date: r.oc_date, days: d, tone: d < 0 ? "danger" : d <= opts.warnDays ? "warning" : "success", text: d < 0 ? "Expired" : d <= opts.warnDays ? `Expires in ${d} day${d === 1 ? "" : "s"}` : "Valid" };
}
function docInfo(iso, warnDays) {
  if (!iso) return { tone: "neutral", text: "No date", date: null };
  const d = daysUntil(iso);
  return { date: iso, tone: d < 0 ? "danger" : d <= warnDays ? "warning" : "success", text: d < 0 ? "Expired" : d <= warnDays ? `Expires in ${d} day${d === 1 ? "" : "s"}` : "Valid" };
}
async function truckOpts() {
  return { warnDays: await setting("trucks.operation_card_warn_days", 30), exemptAge: await setting("trucks.no_operation_card_age", 20) };
}
function truckDto(r, opts) {
  return {
    id: r.id, assetNo: r.asset_no, model: r.description || null, brand: r.maker || null, plate: r.plate_no_en || null, modelYear: r.model_year,
    use: r.use_text || null, serialReg: r.serial_registration_no || null, gpsImei: r.gps_imei || null,
    operationCard: ocInfo(r, opts), registration: docInfo(r.reg_date, opts.warnDays), mvpi: docInfo(r.mvpi_date, opts.warnDays),
    lastForm: r.last_form ? { reference: r.last_form, status: r.last_form_status, at: r.last_form_at } : null,
    // A WASL request in progress (form not yet OC Printed): no new form until it is completed.
    activeForm: r.active_form ? { reference: r.active_form, status: r.active_form_status } : null,
  };
}

/** Search box of the tabs: every word must appear in one of the given texts (case ignored). */
function matches(q, texts) {
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = texts.filter(Boolean).join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}
const truckTexts = (t) => [t.assetNo, t.model, t.brand, t.plate, t.modelYear && String(t.modelYear)];

/** Approved GPS installations / replacements on trucks that have no WASL form exported since. */
async function newInstallations({ departmentId = null, q = null } = {}) {
  const opts = await truckOpts();
  const { rows } = await db.query(
    `SELECT ${TRUCK_COLUMNS}, ap.reference AS ap_ref, ap.operation AS ap_op, ap.technician_name AS ap_tech, ap.decided_at AS ap_at
       ${TRUCK_FROM}
       JOIN LATERAL (SELECT t.reference, t.operation, t.technician_name, t.decided_at
                       FROM transactions t WHERE t.asset_id = a.id AND t.status = 'approved' AND t.category = 'gps' AND t.operation IN ('new', 'dev')
                      ORDER BY t.decided_at DESC LIMIT 1) ap ON true
      WHERE ${TRUCK} AND ($1::uuid IS NULL OR a.department_id = $1)
        AND NOT EXISTS (SELECT 1 FROM wasl_forms f WHERE f.asset_id = a.id AND f.exported_at > ap.decided_at)
      ORDER BY ap.decided_at DESC`,
    [departmentId]
  );
  return rows
    .map((r) => ({ ...truckDto(r, opts), approval: { reference: r.ap_ref, operation: r.ap_op === "new" ? "New installation" : "Device replacement", technician: r.ap_tech, at: r.ap_at } }))
    .filter((t) => matches(q, [...truckTexts(t), t.approval.technician, t.approval.operation]));
}
async function trucks({ q = null, departmentId = null } = {}) {
  const opts = await truckOpts();
  const params = [departmentId];
  let where = `${TRUCK} AND ($1::uuid IS NULL OR a.department_id = $1)`;
  if (q) {
    params.push(`%${q}%`);
    where += ` AND (a.asset_no ILIKE $2 OR a.description ILIKE $2 OR a.maker ILIKE $2 OR a.plate_no_en ILIKE $2)`;
  }
  const { rows } = await db.query(`${TRUCK_SELECT} WHERE ${where} ORDER BY a.asset_no`, params);
  const total = q ? (await db.query(`SELECT count(*)::int AS n FROM assets a WHERE ${TRUCK} AND ($1::uuid IS NULL OR a.department_id = $1)`, [departmentId])).rows[0].n : rows.length;
  return { total, items: rows.map((r) => truckDto(r, opts)) };
}

/**
 * Operation cards expiring within the warning window, and expired ones (exempt trucks left out).
 * filters (header filters of the tab, 15 Dec 2026): { oc, reg, mvpi }, each a list of statuses
 * (expired · soon · valid · none); an empty list keeps every status of that document.
 * status (older links): "expired" or "soon" narrows the operation card.
 */
const STATUS_OF_TONE = { danger: "expired", warning: "soon", success: "valid", neutral: "none" };
const DOC_STATUSES = ["expired", "soon", "valid", "none"];
const docStatus = (info) => STATUS_OF_TONE[info.tone] || "none";
function parseDocFilters(query = {}) {
  const list = (v) => [...new Set(String(v || "").split(",").map((x) => x.trim()).filter((x) => DOC_STATUSES.includes(x)))];
  return { oc: list(query.oc), reg: list(query.reg), mvpi: list(query.mvpi) };
}
async function expiring({ departmentId = null, q = null, status = null, filters = null } = {}) {
  const all = await trucks({ departmentId });
  const f = filters || { oc: [], reg: [], mvpi: [] };
  // The tab lists only expired and expiring-soon cards, so only those two narrow the operation card.
  const ocF = (f.oc || []).filter((x) => x === "expired" || x === "soon");
  const oc = ocF.length ? ocF : ["expired", "soon"].includes(status) ? [status] : [];
  const keep = (list, info) => !list || !list.length || list.includes(docStatus(info));
  return all.items
    .filter((t) => !t.operationCard.exempt && ["warning", "danger"].includes(t.operationCard.tone) && matches(q, truckTexts(t)))
    .filter((t) => keep(oc, t.operationCard) && keep(f.reg, t.registration) && keep(f.mvpi, t.mvpi))
    .sort((a, b) => a.operationCard.days - b.operationCard.days);
}

/** Dashboard: operation cards of trucks (total · valid · expiring · expired, exempt left out) and new forms to create. */
async function dashboardFigures(departmentId = null) {
  const all = await trucks({ departmentId });
  const cards = all.items.filter((t) => !t.operationCard.exempt);
  const n = (tone) => cards.filter((t) => t.operationCard.tone === tone).length;
  return {
    operationCards: { total: cards.length, valid: n("success"), expiring: n("warning"), expired: n("danger"), noDate: cards.filter((t) => t.operationCard.days === null).length },
    newForms: (await newInstallations({ departmentId })).length,
  };
}

// ---------------------------------------------------------------- template
async function currentTemplate() {
  const r = (await db.query(
    "SELECT t.*, u.display_name AS by FROM wasl_templates t LEFT JOIN users u ON u.id = t.uploaded_by_user_id WHERE t.in_use"
  )).rows[0];
  if (!r) return null;
  return { id: r.id, fileName: r.file_name, sheet: r.sheet_name, customer: r.customer, uploadedAt: r.uploaded_at, uploadedBy: r.by, storageKey: r.storage_key };
}

async function replaceTemplate(principal, { buffer, fileName }, requestId) {
  if (!buffer || !buffer.length) throw AppError.validation([{ field: "file", message: "Choose the WASL template (.xlsx)" }]);
  if (buffer.length > 10 * 1024 * 1024) throw AppError.payloadTooLarge("The template is larger than 10 MB");
  let info;
  try {
    info = W.readTemplate(buffer);
  } catch (err) {
    throw AppError.validation([{ field: "file", message: `Template not accepted: ${err.message}` }]);
  }
  const sha = crypto.createHash("sha256").update(buffer).digest("hex");
  const name = String(fileName || "WASL Form.xlsx").replace(/[\\/\r\n]/g, "_").slice(0, 200);
  await db.withTransaction(async (c) => {
    const key = await fileStore.saveNew("wasl-templates", ".xlsx", buffer, c);
    await c.query("UPDATE wasl_templates SET in_use = false WHERE in_use");
    await c.query(
      "INSERT INTO wasl_templates (file_name, storage_key, sha256, sheet_name, customer, uploaded_by_user_id) VALUES ($1, $2, $3, $4, $5, $6)",
      [name, key, sha, info.sheet, JSON.stringify(info.customer), principal.userId]
    );
    // Counts only: the customer block holds a contact's details.
    await audit.record(c, { actor: audit.actorOf(principal), action: "wasl.template_replaced", entityType: "wasl_template", entityLabel: name, after: { sheet: info.sheet }, requestId });
  });
  return currentTemplate();
}

async function templateFile() {
  const t = await currentTemplate();
  if (!t) throw AppError.notFound("No WASL template has been uploaded yet");
  return { fileName: t.fileName, buffer: await readFile(t.storageKey) };
}

// ----------------------------------------------------------------- drivers
function driverDto(r, full = false) {
  return {
    id: r.id, name: r.full_name, idNumber: full ? r.id_number : maskId(r.id_number), idLast4: String(r.id_number).slice(-4),
    dob: dobText(r.dob), dobIso: r.dob, mobile: r.mobile, iqama: Boolean(r.iqama_storage_key),
  };
}
const DRIVER_SELECT = "SELECT *, to_char(date_of_birth, 'YYYY-MM-DD') AS dob FROM wasl_drivers";
async function drivers() {
  const { rows } = await db.query(`${DRIVER_SELECT} WHERE removed_at IS NULL ORDER BY full_name`);
  return rows.map((r) => driverDto(r));
}
async function driver(id, full = false) {
  const r = (await db.query(`${DRIVER_SELECT} WHERE id = $1 AND removed_at IS NULL`, [id])).rows[0];
  if (!r) throw AppError.notFound("WASL driver not found");
  return driverDto(r, full);
}

/** The mockup's checks for a WASL driver. Returns { value } or { errors }. */
function checkDriver({ name, idNumber, dob, mobile }) {
  const n = String(name ?? "").trim().replace(/\s+/g, " ");
  const id = String(idNumber ?? "").trim();
  const d = String(dob ?? "").trim();
  const m = String(mobile ?? "").trim().replace(/\s/g, "");
  if (n.length < 3) return { error: { field: "name", message: "Enter the driver name." } };
  if (!/^[12]\d{9}$/.test(id)) return { error: { field: "idNumber", message: "Driver ID number must be 10 digits starting with 1 or 2." } };
  if (!d) return { error: { field: "dob", message: "Enter the date of birth." } };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) return { error: { field: "dob", message: "Date of birth is not a real date." } };
  if (d >= riyadhDay()) return { error: { field: "dob", message: "Date of birth must be in the past." } };
  if (m && !/^0?5\d{8}$/.test(m)) return { error: { field: "mobile", message: "Mobile must look like 05XXXXXXXX." } };
  return { value: { name: n.slice(0, 120), idNumber: id, dob: d, mobile: m || null } };
}

async function storeIqama(file) {
  if (!file) return null;
  if (file.mimeType !== "image/jpeg") throw AppError.validation([{ field: "iqama", message: "The picture could not be read — use JPG or PNG" }]);
  const buf = await readFile(file.storageKey);
  const size = W.jpegSize(buf);
  if (!size || !size.w || !size.h) throw AppError.validation([{ field: "iqama", message: "The picture could not be read — use JPG or PNG" }]);
  return { key: file.storageKey, w: size.w, h: size.h };
}

async function saveDriver(principal, id, fields, iqamaFile, requestId) {
  const chk = checkDriver(fields);
  if (chk.error) throw AppError.validation([chk.error]);
  const v = chk.value;
  const pic = await storeIqama(iqamaFile);
  if (!id && !pic) throw AppError.validation([{ field: "iqama", message: "Add the Iqama picture." }]);
  return db.withTransaction(async (c) => {
    const dup = (await c.query("SELECT id FROM wasl_drivers WHERE id_number = $1 AND removed_at IS NULL AND id IS DISTINCT FROM $2", [v.idNumber, id])).rows[0];
    if (dup) throw AppError.validation([{ field: "idNumber", message: "A WASL driver with this ID number already exists." }]);
    let driverId = id;
    if (id) {
      const cur = (await c.query("SELECT id, iqama_storage_key FROM wasl_drivers WHERE id = $1 AND removed_at IS NULL FOR UPDATE", [id])).rows[0];
      if (!cur) throw AppError.notFound("WASL driver not found");
      await c.query(
        `UPDATE wasl_drivers SET full_name = $2, id_number = $3, date_of_birth = $4, mobile = $5, updated_by_user_id = $6, updated_at = now(),
                iqama_storage_key = coalesce($7, iqama_storage_key), iqama_width = coalesce($8, iqama_width), iqama_height = coalesce($9, iqama_height)
          WHERE id = $1`,
        [id, v.name, v.idNumber, v.dob, v.mobile, principal.userId, pic && pic.key, pic && pic.w, pic && pic.h]
      );
      // A replaced Iqama picture is deleted with the change, so no file is left without a record.
      if (pic && cur.iqama_storage_key && cur.iqama_storage_key !== pic.key) await fileStore.discard(c, [cur.iqama_storage_key]);
    } else {
      driverId = (await c.query(
        `INSERT INTO wasl_drivers (full_name, id_number, date_of_birth, mobile, iqama_storage_key, iqama_width, iqama_height, created_by_user_id, updated_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING id`,
        [v.name, v.idNumber, v.dob, v.mobile, pic.key, pic.w, pic.h, principal.userId]
      )).rows[0].id;
    }
    // Personal data stays out of the audit log: name and the last 4 digits only.
    await audit.record(c, { actor: audit.actorOf(principal), action: id ? "wasl.driver_updated" : "wasl.driver_added", entityType: "wasl_driver", entityId: driverId, entityLabel: `${v.name} (${maskId(v.idNumber)})`, after: { iqama: Boolean(pic) }, requestId });
    return driverId;
  }).then((driverId) => driver(driverId));
}

async function removeDriver(principal, id, requestId) {
  await db.withTransaction(async (c) => {
    const r = (await c.query("UPDATE wasl_drivers SET removed_at = now(), removed_by_user_id = $2 WHERE id = $1 AND removed_at IS NULL RETURNING full_name, id_number", [id, principal.userId])).rows[0];
    if (!r) throw AppError.notFound("WASL driver not found");
    await audit.record(c, { actor: audit.actorOf(principal), action: "wasl.driver_removed", entityType: "wasl_driver", entityId: id, entityLabel: `${r.full_name} (${maskId(r.id_number)})`, requestId });
  });
  return { removed: true };
}

async function iqamaPicture(id) {
  const r = (await db.query("SELECT iqama_storage_key FROM wasl_drivers WHERE id = $1 AND removed_at IS NULL", [id])).rows[0];
  if (!r || !r.iqama_storage_key) throw AppError.notFound("Iqama picture not found");
  return fileStore.read(r.iqama_storage_key, "Iqama picture not found");
}

const DRIVER_HEADERS = ["Driver Name", "Driver ID Number", "Date of Birth", "Mobile Number"];
const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
function cellText(v) {
  if (v === null || v === undefined) return { s: "", num: false };
  if (v instanceof Date) return { s: v.toISOString().slice(0, 10), date: true };
  return { s: String(v).replace(/\u00a0/g, " ").trim(), num: typeof v === "number" };
}
function digitsOf(c) {
  let s = c.s;
  if (c.num && /e/i.test(s)) return { err: "was saved as a number in Excel and lost its last digits — format the column as Text and type it again" };
  if (c.num) s = s.replace(/\.0+$/, "");
  return { v: s.replace(/[\s-]/g, "") };
}
function dateOf(c) {
  const s = c.s;
  if (!s) return { v: "" };
  if (c.date) return { v: s };
  const ok = (y, mo, d) => {
    const iso = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const t = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(t.getTime()) || t.getUTCDate() !== +d ? { err: "not a real date" } : { v: iso };
  };
  if (c.num && /^\d+(\.\d+)?$/.test(s)) return { v: new Date(Math.round((+s - 25569) * 864e5)).toISOString().slice(0, 10) };
  let m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})(?:[ T].*)?$/.exec(s);
  if (m) return ok(m[3], m[2], m[1]);
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return ok(m[1], m[2], m[3]);
  return { err: "date not understood — use DD/MM/YYYY" };
}

/**
 * Import WASL DRIVERS TEMPLATE.xlsx (Driver Name · Driver ID Number · Date of Birth · Mobile
 * Number). New ID numbers are added, known ones updated. The Iqama pictures (named with the
 * ID number) are attached afterwards by the page.
 */
async function importDrivers(principal, { buffer, fileName }, requestId) {
  if (!buffer || buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) throw AppError.validation([{ field: "file", message: "This is not an Excel .xlsx file." }]);
  let sheets;
  try {
    sheets = await readXlsxFile(buffer);
  } catch {
    throw AppError.validation([{ field: "file", message: "The Excel file could not be read" }]);
  }
  const sheet = sheets.find((s) => (s.data[0] || []).slice(0, 4).map(norm).join("|") === DRIVER_HEADERS.map(norm).join("|"));
  if (!sheet) {
    const got = ((sheets[0] && sheets[0].data[0]) || []).filter((x) => x !== null).map(String);
    throw AppError.validation([{ field: "file", message: `This file does not match WASL DRIVERS TEMPLATE.xlsx. Expected columns: ${DRIVER_HEADERS.join(" · ")}${got.length ? ` — found: ${got.join(" · ")}` : ""}` }]);
  }
  const results = [];
  await db.withTransaction(async (c) => {
    const seen = new Set();
    for (let i = 1; i < sheet.data.length; i++) {
      const row = sheet.data[i] || [];
      const cells = [0, 1, 2, 3].map((k) => cellText(row[k]));
      if (!cells.some((x) => x.s !== "")) continue;
      const name = cells[0].s.replace(/\s+/g, " ");
      const I = digitsOf(cells[1]);
      const dt = dateOf(cells[2]);
      const M = digitsOf(cells[3]);
      let why = "";
      if (name.length < 3) why = "Driver Name is empty";
      else if (I.err) why = `Driver ID Number ${I.err}`;
      else if (!/^[12]\d{9}$/.test(I.v)) why = "Driver ID Number must be 10 digits";
      else if (dt.err || !dt.v) why = `Date of Birth: ${dt.err || "empty"}`;
      else if (dt.v >= riyadhDay()) why = "Date of Birth must be in the past";
      else if (M.v && !/^0?5\d{8}$/.test(M.v)) why = "Mobile Number must look like 05XXXXXXXX";
      else if (seen.has(I.v)) why = "ID number repeated in the file";
      if (why) {
        results.push({ row: i + 1, name: name || "—", result: why, tone: "bad" });
        continue;
      }
      seen.add(I.v);
      const cur = (await c.query("SELECT id, iqama_storage_key FROM wasl_drivers WHERE id_number = $1 AND removed_at IS NULL", [I.v])).rows[0];
      let driverId;
      if (cur) {
        await c.query("UPDATE wasl_drivers SET full_name = $2, date_of_birth = $3, mobile = $4, updated_by_user_id = $5, updated_at = now() WHERE id = $1", [cur.id, name.slice(0, 120), dt.v, M.v || null, principal.userId]);
        driverId = cur.id;
      } else {
        driverId = (await c.query(
          "INSERT INTO wasl_drivers (full_name, id_number, date_of_birth, mobile, created_by_user_id, updated_by_user_id) VALUES ($1, $2, $3, $4, $5, $5) RETURNING id",
          [name.slice(0, 120), I.v, dt.v, M.v || null, principal.userId]
        )).rows[0].id;
      }
      results.push({ row: i + 1, name, idNumber: I.v, driverId, added: !cur, hasIqama: Boolean(cur && cur.iqama_storage_key), tone: "ok" });
    }
    await audit.record(c, {
      actor: audit.actorOf(principal), action: "wasl.drivers_imported", entityType: "wasl_driver", entityLabel: String(fileName || "WASL drivers").slice(0, 200),
      after: { added: results.filter((r) => r.added).length, updated: results.filter((r) => r.tone === "ok" && !r.added).length, rejected: results.filter((r) => r.tone === "bad").length }, requestId,
    });
  });
  return { results };
}

/** Attach / replace a driver's Iqama picture (used by the import, pictures named with the ID number). */
async function setIqama(principal, id, file, requestId) {
  const pic = await storeIqama(file);
  if (!pic) throw AppError.validation([{ field: "iqama", message: "Add the Iqama picture." }]);
  await db.withTransaction(async (c) => {
    const old = (await c.query("SELECT iqama_storage_key FROM wasl_drivers WHERE id = $1 AND removed_at IS NULL FOR UPDATE", [id])).rows[0];
    const r = (await c.query("UPDATE wasl_drivers SET iqama_storage_key = $2, iqama_width = $3, iqama_height = $4, updated_by_user_id = $5, updated_at = now() WHERE id = $1 AND removed_at IS NULL RETURNING full_name, id_number", [id, pic.key, pic.w, pic.h, principal.userId])).rows[0];
    if (!r) throw AppError.notFound("WASL driver not found");
    if (old && old.iqama_storage_key && old.iqama_storage_key !== pic.key) await fileStore.discard(c, [old.iqama_storage_key]);
    await audit.record(c, { actor: audit.actorOf(principal), action: "wasl.driver_iqama", entityType: "wasl_driver", entityId: id, entityLabel: `${r.full_name} (${maskId(r.id_number)})`, requestId });
  });
  return driver(id);
}

// ------------------------------------------------------------------- forms
/** What the Create WASL form screen shows for a truck (vehicle details and the template's customer block). */
async function formPreview(assetId) {
  const opts = await truckOpts();
  const r = (await db.query(`${TRUCK_SELECT} WHERE a.id = $1 AND ${TRUCK}`, [assetId])).rows[0];
  if (!r) throw AppError.notFound("This asset is not a 007- truck with a GPS installed");
  const tpl = await currentTemplate();
  const day = riyadhDay();
  return {
    truck: truckDto(r, opts),
    template: tpl ? { fileName: tpl.fileName, customer: tpl.customer } : null,
    date: W.titleDate(day),
    fileName: `WASL Form - ${r.asset_no} - ${day}.xlsx`,
    drivers: await drivers(),
  };
}

/**
 * Check one form's truck, driver and Istimara and build its file. prefix names the truck in
 * the messages of a batch ("007-12-345: …"). Returns what saveForm and the batch file need.
 */
async function prepareForm(tpl, tplBuf, { assetId, driverId }, istimaraFile, day, prefix = "") {
  const err = (field, message) => AppError.validation([{ field, message: prefix + message }]);
  const errors = [];
  if (!driverId) errors.push({ field: "driverId", message: `${prefix}choose the driver` });
  if (!istimaraFile) errors.push({ field: "istimara", message: `${prefix}upload the truck Istimara` });
  if (errors.length) throw AppError.validation(errors);
  if (istimaraFile.mimeType !== "image/jpeg") throw err("istimara", "The picture could not be read — use JPG or PNG");
  const t = (await db.query(`${TRUCK_SELECT} WHERE a.id = $1 AND ${TRUCK}`, [assetId])).rows[0];
  if (!t) throw AppError.notFound(`${prefix}This asset is not a 007- truck with a GPS installed`);
  if (t.active_form) throw AppError.conflict(`${prefix || `${t.asset_no}: `}WASL request in progress (${t.active_form} · ${t.active_form_status}). A new form can be created once it is OC Printed.`);
  const d = (await db.query(`${DRIVER_SELECT} WHERE id = $1 AND removed_at IS NULL`, [driverId])).rows[0];
  if (!d) throw AppError.notFound(`${prefix}WASL driver not found`);
  if (!d.iqama_storage_key) throw err("driverId", "add the driver's Iqama picture in WASL drivers");
  const istBuf = await readFile(istimaraFile.storageKey);
  const ist = W.jpegSize(istBuf);
  if (!ist) throw err("istimara", "The picture could not be read — use JPG or PNG");
  const iqBuf = await readFile(d.iqama_storage_key);
  const input = {
    day, assetNo: t.asset_no, serialReg: t.serial_registration_no || "", plateEn: t.plate_no_en || "", imei: t.gps_imei || "", use: t.use_text || "",
    driver: { name: d.full_name, id: d.id_number, dob: dobText(d.dob), mobile: d.mobile || "" },
    istimara: { jpeg: istBuf, w: ist.w, h: ist.h }, iqama: { jpeg: iqBuf, w: d.iqama_width, h: d.iqama_height },
  };
  return { t, d, input, built: W.buildWasl(tplBuf, input), fileName: `WASL Form - ${t.asset_no} - ${day}.xlsx` };
}

/** Save a prepared form in the WASL forms log (its own file, its own WF number), inside the caller's transaction. */
async function saveForm(c, principal, tpl, p, requestId, extra = {}) {
  const key = await fileStore.saveNew("wasl-forms", ".xlsx", p.built.buffer, c);
  const seq = (await c.query("SELECT nextval('wasl_form_seq') AS n")).rows[0].n;
  const reference = `WF-${String(seq).padStart(4, "0")}`;
  // The filled values without the driver's ID number and birth date (they are in the file).
  const values = { ...p.built.values, C26: maskId(p.d.id_number), C27: "••" };
  const { rows } = await c.query(
    `INSERT INTO wasl_forms (reference, asset_id, asset_no, wasl_driver_id, driver_name, template_id, file_name, storage_key, filled_values, exported_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [reference, p.t.id, p.t.asset_no, p.d.id, p.d.full_name, tpl.id, p.fileName, key, JSON.stringify(values), principal.userId]
  );
  await c.query("INSERT INTO wasl_form_status_history (form_id, status, changed_by_user_id) VALUES ($1, 'Exported', $2)", [rows[0].id, principal.userId]);
  await audit.record(c, { actor: audit.actorOf(principal), action: "wasl.form_exported", entityType: "wasl_form", entityId: rows[0].id, entityLabel: `${reference} · ${p.t.asset_no}`, after: { file: p.fileName, driver: p.d.full_name, ...extra }, requestId });
  return { id: rows[0].id, reference, assetNo: p.t.asset_no, fileName: p.fileName };
}

async function exportForm(principal, { assetId, driverId }, istimaraFile, requestId) {
  const tpl = await currentTemplate();
  if (!tpl) throw AppError.conflict("Upload the WASL template first (WASL template tab).");
  const p = await prepareForm(tpl, await readFile(tpl.storageKey), { assetId, driverId }, istimaraFile, riyadhDay());
  return db.withTransaction((c) => saveForm(c, principal, tpl, p, requestId));
}

const MAX_BATCH = 20;
/**
 * Create several WASL forms at once. Every truck is checked first; if one fails nothing is
 * saved. Each form is logged with its own WF number and its own file (downloadable again from
 * the log); the result is one Excel file with a tab per truck, named with its door number.
 * items: [{ assetId, driverId }]; istimaraFiles: the uploaded Istimara of each item, in order.
 */
async function exportForms(principal, items, istimaraFiles, requestId) {
  if (!Array.isArray(items) || items.length < 1) throw AppError.validation([{ field: "items", message: "Choose the trucks" }]);
  if (items.length > MAX_BATCH) throw AppError.validation([{ field: "items", message: `At most ${MAX_BATCH} trucks at once` }]);
  const ids = items.map((i) => i && i.assetId);
  if (new Set(ids).size !== ids.length) throw AppError.validation([{ field: "items", message: "A truck is chosen twice" }]);
  const tpl = await currentTemplate();
  if (!tpl) throw AppError.conflict("Upload the WASL template first (WASL template tab).");
  const tplBuf = await readFile(tpl.storageKey);
  const day = riyadhDay();
  const prepared = [];
  for (let i = 0; i < items.length; i++) {
    const asset = (await db.query("SELECT asset_no FROM assets WHERE id = $1", [items[i].assetId]).catch(() => ({ rows: [] }))).rows[0];
    prepared.push(await prepareForm(tpl, tplBuf, items[i], istimaraFiles[i] || null, day, `${asset ? asset.asset_no : `Truck ${i + 1}`}: `));
  }
  const book = W.buildWaslBook(tplBuf, prepared.map((p) => p.input));
  const forms = await db.withTransaction(async (c) => {
    const out = [];
    for (const p of prepared) out.push(await saveForm(c, principal, tpl, p, requestId, { batch: prepared.length }));
    return out;
  });
  return { forms, fileName: `WASL Forms - ${forms.length} trucks - ${day}.xlsx`, buffer: book.buffer };
}

const FORM_SELECT = `
  SELECT f.*, u.display_name AS exported_by,
         (SELECT h.remarks FROM wasl_form_status_history h WHERE h.form_id = f.id AND h.remarks IS NOT NULL AND h.remarks <> '' ORDER BY h.changed_at DESC LIMIT 1) AS last_remark
    FROM wasl_forms f LEFT JOIN users u ON u.id = f.exported_by_user_id`;
function formDto(r) {
  return {
    id: r.id, reference: r.reference, assetId: r.asset_id, assetNo: r.asset_no, driver: r.driver_name, fileName: r.file_name,
    exportedAt: r.exported_at, exportedBy: r.exported_by, status: r.status, lastRemark: r.last_remark,
  };
}
async function forms({ q = null, status = null } = {}) {
  const { rows } = await db.query(`${FORM_SELECT} ORDER BY f.exported_at DESC LIMIT 1000`);
  return rows.map(formDto).filter((f) => (!STATUSES.includes(status) || f.status === status) && matches(q, [f.reference, f.assetNo, f.driver, f.status, f.exportedBy, f.lastRemark]));
}
async function form(id) {
  const r = (await db.query(`${FORM_SELECT} WHERE f.id = $1`, [id])).rows[0];
  if (!r) throw AppError.notFound("WASL form not found");
  const hist = (await db.query(
    "SELECT h.status, h.remarks, h.changed_at, u.display_name AS by FROM wasl_form_status_history h LEFT JOIN users u ON u.id = h.changed_by_user_id WHERE h.form_id = $1 ORDER BY h.changed_at, h.id",
    [id]
  )).rows;
  // A row with the same status as the one before it is a remarks update, not a status change.
  return { ...formDto(r), history: hist.map((h, i) => ({ status: h.status, remarks: h.remarks, at: h.changed_at, by: h.by, remarksOnly: i > 0 && hist[i - 1].status === h.status })) };
}
async function formFile(id) {
  const r = (await db.query("SELECT file_name, storage_key FROM wasl_forms WHERE id = $1", [id])).rows[0];
  if (!r) throw AppError.notFound("WASL form not found");
  return { fileName: r.file_name, file: await fileStore.read(r.storage_key) };
}

async function setStatus(principal, id, { status, remarks }, requestId) {
  if (!STATUSES.includes(status)) throw AppError.validation([{ field: "status", message: "Choose a status" }]);
  const rem = String(remarks ?? "").trim().slice(0, 500) || null;
  await db.withTransaction(async (c) => {
    const f = (await c.query("SELECT id, reference, status FROM wasl_forms WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!f) throw AppError.notFound("WASL form not found");
    // Same status: only the remarks are updated (e.g. still Sent to IOT, with news from IOT support).
    if (f.status === status) {
      if (!rem) throw AppError.validation([{ field: "remarks", message: `The form is already ${status}: type the new remarks, or choose another status.` }]);
      const last = (await c.query("SELECT remarks FROM wasl_form_status_history WHERE form_id = $1 AND remarks IS NOT NULL AND remarks <> '' ORDER BY changed_at DESC, id DESC LIMIT 1", [id])).rows[0];
      await c.query("INSERT INTO wasl_form_status_history (form_id, status, remarks, changed_by_user_id) VALUES ($1, $2, $3, $4)", [id, status, rem, principal.userId]);
      await audit.record(c, { actor: audit.actorOf(principal), action: "wasl.form_remarks", entityType: "wasl_form", entityId: id, entityLabel: f.reference, before: { status: f.status, remarks: last ? last.remarks : null }, after: { status, remarks: rem }, requestId });
      return;
    }
    await c.query("UPDATE wasl_forms SET status = $2 WHERE id = $1", [id, status]);
    await c.query("INSERT INTO wasl_form_status_history (form_id, status, remarks, changed_by_user_id) VALUES ($1, $2, $3, $4)", [id, status, rem, principal.userId]);
    await audit.record(c, { actor: audit.actorOf(principal), action: "wasl.form_status", entityType: "wasl_form", entityId: id, entityLabel: f.reference, before: { status: f.status }, after: { status, remarks: rem }, requestId });
  });
  return form(id);
}

/**
 * Delete a WASL form made by mistake or for testing (System Administrator only, checked by the
 * route). The form, its status history and its exported file go; the audit log keeps
 * wasl.form_deleted. The truck shows again under New GPS installations if it needs a form.
 * The reference number is not reused.
 */
async function deleteForm(principal, id, requestId) {
  await db.withTransaction(async (c) => {
    const f = (await c.query("SELECT id, reference, asset_no, driver_name, status, file_name, storage_key FROM wasl_forms WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!f) throw AppError.notFound("WASL form not found");
    await c.query("DELETE FROM wasl_form_status_history WHERE form_id = $1", [id]);
    await c.query("DELETE FROM wasl_forms WHERE id = $1", [id]);
    await fileStore.discard(c, [f.storage_key]);
    await audit.record(c, {
      actor: audit.actorOf(principal), action: "wasl.form_deleted", entityType: "wasl_form", entityId: id, entityLabel: `${f.reference} · ${f.asset_no}`,
      before: { status: f.status, driver: f.driver_name, file: f.file_name }, requestId,
    });
  });
  return { deleted: true };
}

// ----------------------------------------------------------------- exports
/** Riyadh calendar day of a timestamp, "YYYY-MM-DD" (Excel date). */
const riyadhDate = (t) => (t ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date(t)) : null);
const docCols = (title, pick) => [
  { col: { header: `${title} Status`, width: 22 }, value: (t) => pick(t).text },
  { col: { header: `${title} Expiry`, width: 14, kind: "date" }, value: (t) => pick(t).date },
];
const TRUCK_EXPORT = [
  { col: { header: "SN", width: 6 }, value: (t, i) => i + 1 },
  { col: { header: "Door No.", width: 14, kind: "text" }, value: (t) => t.assetNo },
  { col: { header: "Maker", width: 14 }, value: (t) => t.brand },
  { col: { header: "Model", width: 24 }, value: (t) => t.model },
  { col: { header: "Plate No.", width: 14, kind: "text" }, value: (t) => t.plate },
  { col: { header: "M. Year", width: 8 }, value: (t) => t.modelYear },
  ...docCols("Operation Card", (t) => t.operationCard),
  ...docCols("Registration", (t) => t.registration),
  ...docCols("MVPI", (t) => t.mvpi),
];
const LAST_FORM_COLS = [
  { col: { header: "Last WASL Form", width: 14, kind: "text" }, value: (t) => t.lastForm && t.lastForm.reference },
  { col: { header: "Last WASL Form Status", width: 22 }, value: (t) => t.lastForm && t.lastForm.status },
];
const FORM_EXPORT = [
  { col: { header: "SN", width: 6 }, value: (f, i) => i + 1 },
  { col: { header: "Form", width: 10, kind: "text" }, value: (f) => f.reference },
  { col: { header: "Door No.", width: 14, kind: "text" }, value: (f) => f.assetNo },
  { col: { header: "Driver", width: 26 }, value: (f) => f.driver },
  { col: { header: "Exported On", width: 13, kind: "date" }, value: (f) => riyadhDate(f.exportedAt) },
  { col: { header: "Exported By", width: 22 }, value: (f) => f.exportedBy },
  { col: { header: "Status", width: 22 }, value: (f) => f.status },
  { col: { header: "Latest Remark", width: 40 }, value: (f) => f.lastRemark },
];
function sheet(name, cols, items) {
  return buildWorkbook([{ name, columns: cols.map((c) => c.col), rows: items.map((x, i) => cols.map((c) => c.value(x, i) ?? "")) }]);
}
/**
 * Excel exports of the tabs, following the tab's search (SN numbers the exported rows from 1).
 * ids (Expiring and All trucks): only the ticked trucks among the rows of the tab.
 */
async function exportFile(kind, { q = null, status = null, ids = null, filters = null } = {}) {
  const day = riyadhDay();
  const picked = (items) => (ids && ids.length ? items.filter((t) => ids.includes(t.id)) : items);
  const part = ids && ids.length ? " (ticked)" : "";
  if (kind === "expiring") {
    const oc = filters && filters.oc.length ? filters.oc : ["expired", "soon"].includes(status) ? [status] : [];
    const title = oc.length === 1 && oc[0] === "expired" ? "Operation cards expired" : oc.length === 1 && oc[0] === "soon" ? "Operation cards expiring soon" : "Operation cards expiring";
    const narrowed = filters && (filters.reg.length || filters.mvpi.length) ? " (filtered)" : "";
    const items = picked(await expiring({ q, status, filters }));
    return { title: `WASL - ${title}`, rows: items.length, fileName: `WASL - ${title}${narrowed}${part} - ${day}.xlsx`, buffer: sheet(title, TRUCK_EXPORT, items) };
  }
  if (kind === "trucks") {
    const items = picked((await trucks({ q })).items);
    return { title: "WASL - All trucks", rows: items.length, fileName: `WASL - All trucks${part} - ${day}.xlsx`, buffer: sheet("All trucks", [...TRUCK_EXPORT, ...LAST_FORM_COLS], items) };
  }
  if (kind === "forms") {
    const st = STATUSES.includes(status) ? status : null;
    const items = await forms({ q, status: st });
    return { title: "WASL - Forms log", rows: items.length, fileName: `WASL - Forms log${st ? ` - ${st}` : ""} - ${day}.xlsx`, buffer: sheet("WASL forms log", FORM_EXPORT, items) };
  }
  throw AppError.notFound("Export not found");
}

async function overview() {
  const all = await trucks();
  const exp = all.items.filter((t) => !t.operationCard.exempt && ["warning", "danger"].includes(t.operationCard.tone));
  const open = (await db.query("SELECT count(*)::int AS n FROM wasl_forms WHERE status <> 'OC Printed'")).rows[0].n;
  return { counts: { newInstallations: (await newInstallations()).length, expiring: exp.length, trucks: all.total, openForms: open, drivers: (await drivers()).length } };
}

module.exports = {
  STATUSES, newInstallations, trucks, expiring, parseDocFilters, dashboardFigures, overview,
  currentTemplate, replaceTemplate, templateFile,
  drivers, driver, saveDriver, removeDriver, iqamaPicture, importDrivers, setIqama,
  formPreview, exportForm, exportForms, MAX_BATCH, forms, form, formFile, setStatus, deleteForm, exportFile, DRIVER_HEADERS,
};
