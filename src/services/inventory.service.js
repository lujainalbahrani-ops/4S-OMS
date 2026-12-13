"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const consumption = require("./consumption.service");
const cancellation = require("./cancellation.service");

/**
 * Inventory: devices (GPS, Dashcam, AI camera), SIM cards and PWAS records
 * (Sprint 2; approved mockup "Devices" and "SIM Cards"; CR-6, CR-10, CR-16).
 *
 * Installed / Reserved are set only by operations (Sprint 3-4). By hand a
 * device moves between Available stock, Maintenance, Defective and Retired,
 * always with a reason. Every change is written to the audit log.
 */

const DEVICE_TYPES = ["gps", "dashcam", "ai_camera"];
const MANUAL_DEVICE_STATUSES = ["available", "maintenance", "defective", "retired"];
const LABEL = {
  gps: "GPS", dashcam: "Dashcam", ai_camera: "AI camera",
  available: "Available stock", reserved: "Reserved", installed: "Installed", maintenance: "Maintenance", defective: "Defective", retired: "Retired",
  configured: "Configured", requires_configuration: "Requires configuration",
};

// ------------------------------------------------------------------ helpers
const cleanText = (v, max) => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
};
const digitsOnly = (v) => String(v ?? "").replace(/[\s-]/g, "");

function deviceDto(r) {
  return {
    id: r.id,
    deviceType: r.device_type,
    imei: r.imei,
    serialNumber: r.serial_number,
    serialNeedsReview: Boolean(r.serial_needs_review),
    configurationStatus: r.configuration_status,
    inventoryStatus: r.inventory_status,
    since: r.status_changed_at,
    // Installed: the asset's Department / Project (none shows "–"); otherwise where it is kept.
    location: r.inventory_status === "installed" ? r.department_name || null : r.location_text || null,
    locationFromAsset: r.inventory_status === "installed",
    notes: r.notes,
    // Filled by installations (installation sheet / Sprint 4).
    assetNo: r.asset_no || null,
    createdAt: r.created_at,
  };
}

function simDto(r) {
  return {
    id: r.id,
    iccid: r.iccid,
    msisdn: r.msisdn,
    imsi: r.imsi,
    category: r.sim_category,
    profile: r.profile,
    status: r.status,
    providerStatus: r.provider_status,
    activationDate: r.activation_date,
    since: r.status_changed_at,
    location: r.location_text,
    notes: r.notes,
    assetNo: r.asset_no || null,
    createdAt: r.created_at,
    // Latest weekly consumption (current billing month) and the cancellation batch (Public SIMs).
    usage: consumption.usageDto(r, r.sim_category),
    cancellation: r.batch_no ? { batchNo: r.batch_no, status: r.batch_status, statusLabel: cancellation.STATUS_LABEL[r.batch_status] } : null,
  };
}

// ----------------------------------------------------------------- devices
/**
 * The asset a device is installed on now, with its Department / Project: the location of an
 * installed device is its asset's (decision 13 Dec 2026). It is changed on the asset only and
 * shows on the device at once; devices.location_text is for devices that are not installed.
 */
const INSTALLED_ON = `LEFT JOIN LATERAL (SELECT a.asset_no, dep.name AS department_name FROM installations i JOIN assets a ON a.id = i.asset_id
                       LEFT JOIN departments dep ON dep.id = a.department_id
                      WHERE (i.device_id = d.id OR i.ai_camera_id = d.id) AND i.removed_at IS NULL LIMIT 1) inst ON true`;
const DEVICE_FILTERS = {
  installed: "d.inventory_status = 'installed'",
  stock: "d.inventory_status = 'available'",
  reserved: "d.inventory_status = 'reserved'",
  other: "d.inventory_status IN ('maintenance', 'defective', 'retired')",
  cfg: "d.configuration_status = 'requires_configuration'",
  review: "d.serial_needs_review",
};

/** Device list for the screen (one page) or, with all: true, every matching device for the export. */
async function listDevices({ type = "gps", filter, q, page = 1, pageSize = 50, all = false } = {}) {
  const where = ["d.device_type = $1"];
  const params = [type];
  if (filter && DEVICE_FILTERS[filter]) where.push(DEVICE_FILTERS[filter]);
  if (q) {
    params.push(`%${q.replace(/\s+/g, "")}%`);
    // The location searched is the one shown: the asset's Department / Project when installed.
    const p = `$${params.length}`;
    where.push(`(d.imei ILIKE ${p} OR d.serial_number ILIKE ${p} OR (d.inventory_status <> 'installed' AND d.location_text ILIKE ${p})
                 OR (d.inventory_status = 'installed' AND EXISTS (SELECT 1 FROM installations i JOIN assets a ON a.id = i.asset_id JOIN departments dep ON dep.id = a.department_id
                      WHERE (i.device_id = d.id OR i.ai_camera_id = d.id) AND i.removed_at IS NULL AND dep.name ILIKE ${p})))`);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  if (all) {
    const { rows } = await db.query(`SELECT d.*, inst.asset_no, inst.department_name FROM devices d ${INSTALLED_ON} ${whereSql} ORDER BY coalesce(d.imei, d.serial_number)`, params);
    return rows.map(deviceDto);
  }
  const total = await db.query(`SELECT count(*)::int AS n FROM devices d ${whereSql}`, params);
  params.push(pageSize, (page - 1) * pageSize);
  const { rows } = await db.query(
    `SELECT d.*, inst.asset_no, inst.department_name FROM devices d ${INSTALLED_ON} ${whereSql} ORDER BY d.created_at DESC, coalesce(d.imei, d.serial_number) LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const counts = await db.query(
    `SELECT device_type, count(*)::int AS total,
            count(*) FILTER (WHERE inventory_status = 'installed')::int AS installed,
            count(*) FILTER (WHERE inventory_status = 'available')::int AS stock,
            count(*) FILTER (WHERE inventory_status = 'reserved')::int AS reserved,
            count(*) FILTER (WHERE inventory_status IN ('maintenance', 'defective', 'retired'))::int AS other,
            count(*) FILTER (WHERE configuration_status = 'requires_configuration')::int AS cfg,
            count(*) FILTER (WHERE serial_needs_review)::int AS review
       FROM devices GROUP BY device_type`
  );
  const pwas = await db.query("SELECT count(*)::int AS n FROM pwas_units WHERE removed_at IS NULL");
  const empty = () => ({ total: 0, installed: 0, stock: 0, reserved: 0, other: 0, cfg: 0, review: 0 });
  const byType = { gps: empty(), dashcam: empty(), ai_camera: empty(), pwas: { total: pwas.rows[0].n } };
  for (const c of counts.rows) byType[c.device_type] = { total: c.total, installed: c.installed, stock: c.stock, reserved: c.reserved, other: c.other, cfg: c.cfg, review: c.review };
  return { total: total.rows[0].n, page, pageSize, counts: byType, items: rows.map(deviceDto) };
}

/** IMEI check digit (Luhn): catches most typos. */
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

function cleanSerial(v) {
  const s = String(v ?? "").replace(/\s+/g, "").toUpperCase();
  return s || null;
}

function validateNewDevice({ deviceType, imei, serialNumber, configurationStatus }) {
  const errors = [];
  const t = deviceType;
  const out = { deviceType: t, imei: null, serialNumber: null, configurationStatus: null };
  if (!DEVICE_TYPES.includes(t)) errors.push({ field: "deviceType", message: "Choose GPS, Dashcam or AI camera" });
  if (t === "gps" || t === "dashcam") {
    out.imei = digitsOnly(imei);
    if (!/^\d{15}$/.test(out.imei)) errors.push({ field: "imei", message: "IMEI must be 15 digits" });
    else if (!imeiCheckOk(out.imei)) errors.push({ field: "imei", message: "IMEI check digit is wrong — check the number on the device" });
    out.configurationStatus = configurationStatus === "configured" ? "configured" : "requires_configuration";
  }
  // GPS units are identified by IMEI only.
  out.serialNumber = t === "gps" ? null : cleanSerial(serialNumber);
  if (out.serialNumber && !/^[A-Z0-9-]{2,40}$/.test(out.serialNumber)) errors.push({ field: "serialNumber", message: "Serial may only contain letters, digits and “-” (2–40 characters)" });
  if (t === "ai_camera" && !out.serialNumber) errors.push({ field: "serialNumber", message: "AI camera number is required" });
  return { out, errors };
}

function deviceUniqueViolation(err) {
  if (!err || err.code !== "23505") return err;
  if (err.constraint === "devices_imei_uq") return AppError.conflict("This IMEI is already registered in inventory");
  return AppError.conflict("This serial number is already on another device of this type");
}

async function createDevice(principal, body, requestId) {
  const { out, errors } = validateNewDevice(body);
  if (errors.length) throw AppError.validation(errors);
  try {
    return await db.withTransaction(async (c) => {
      const { rows } = await c.query(
        `INSERT INTO devices (device_type, imei, serial_number, configuration_status, location_text, notes, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [out.deviceType, out.imei, out.serialNumber, out.configurationStatus, cleanText(body.location, 120), cleanText(body.notes, 500), principal.userId]
      );
      const d = deviceDto(rows[0]);
      await audit.record(c, {
        actor: audit.actorOf(principal), action: "device.created", entityType: "device", entityId: d.id,
        entityLabel: `${LABEL[d.deviceType]} ${d.imei || d.serialNumber}`,
        after: { type: LABEL[d.deviceType], imei: d.imei, serial: d.serialNumber, configuration: LABEL[d.configurationStatus] || null, inventory: LABEL.available, location: d.location }, requestId,
      });
      return d;
    });
  } catch (err) {
    throw deviceUniqueViolation(err);
  }
}

/**
 * Update device status (mockup "Update device status"): configuration, inventory
 * status (Available stock / Maintenance / Defective / Retired; Installed and
 * Reserved change only through operations), location, and the serial number of
 * a Dashcam or AI camera (e.g. a Dashcam whose serial was left for review).
 * A reason is required and everything goes to the audit log.
 */
/**
 * Move devices to another location (transport to Yanbu, MGS or another project): only the
 * location changes, the status stays. Installed devices are skipped (their place is the asset).
 * One audit entry per device.
 */
async function moveDevices(principal, { ids, location, note }, requestId) {
  const where = cleanText(location, 120);
  if (!where || where.length < 2) throw AppError.validation([{ field: "location", message: "Give the new location" }]);
  const why = cleanText(note, 300) || `Moved to ${where}`;
  return db.withTransaction(async (c) => {
    const rows = (await c.query("SELECT * FROM devices WHERE id = ANY($1::uuid[]) ORDER BY coalesce(imei, serial_number) FOR UPDATE", [ids])).rows;
    if (!rows.length) throw AppError.notFound("Device not found");
    const moved = [];
    const skipped = [];
    for (const cur of rows) {
      const label = `${LABEL[cur.device_type]} ${cur.imei || cur.serial_number}`;
      if (cur.inventory_status === "installed") {
        skipped.push({ label, reason: "Installed on an asset: its location is the asset" });
        continue;
      }
      if ((cur.location_text || "") === where) {
        skipped.push({ label, reason: "Already at this location" });
        continue;
      }
      await c.query("UPDATE devices SET location_text = $2, updated_at = now() WHERE id = $1", [cur.id, where]);
      await audit.record(c, {
        actor: audit.actorOf(principal), action: "device.location_changed", entityType: "device", entityId: cur.id, entityLabel: label,
        reason: why, before: { location: cur.location_text || null }, after: { location: where }, requestId,
      });
      moved.push(label);
    }
    return { location: where, moved: moved.length, skipped };
  });
}

/** Locations already used for devices and SIMs, and the department / project names, as suggestions. */
async function deviceLocations() {
  const { rows } = await db.query(
    `SELECT v FROM (
       SELECT location_text AS v, count(*) AS n FROM devices WHERE location_text IS NOT NULL AND location_text <> '' GROUP BY 1
       UNION ALL SELECT location_text, count(*) FROM sim_cards WHERE location_text IS NOT NULL AND location_text <> '' GROUP BY 1
       UNION ALL SELECT name, 0 FROM departments WHERE is_active
     ) x GROUP BY v ORDER BY sum(n) DESC, v LIMIT 60`
  );
  return rows.map((r) => r.v);
}

async function updateDeviceStatus(principal, id, { configurationStatus, inventoryStatus, location, serialNumber, reason }, requestId) {
  try {
    return await db.withTransaction(async (c) => {
      const cur = (await c.query("SELECT * FROM devices WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!cur) throw AppError.notFound("Device not found");
      const locked = cur.inventory_status === "installed" || cur.inventory_status === "reserved";
      // The location of an installed device is its asset's Department / Project: changed on the asset only.
      if (cur.inventory_status === "installed" && location !== undefined && (cleanText(location, 120) || null) !== (cur.location_text || null)) {
        throw AppError.validation([{ field: "location", message: "This device is installed: its location is the asset's Department / Project. Change it on the asset." }]);
      }
      const next = {
        configuration_status: cur.device_type === "ai_camera" ? null : configurationStatus || cur.configuration_status,
        inventory_status: inventoryStatus || cur.inventory_status,
        // The location of an installed device is the asset; a reserved one can still be moved.
        location_text: location === undefined || cur.inventory_status === "installed" ? cur.location_text : cleanText(location, 120),
        serial_number: serialNumber === undefined || cur.device_type === "gps" ? cur.serial_number : cleanSerial(serialNumber),
      };
      if (next.serial_number && !/^[A-Z0-9-]{2,40}$/.test(next.serial_number)) {
        throw AppError.validation([{ field: "serialNumber", message: "Serial may only contain letters, digits and “-” (2–40 characters)" }]);
      }
      if (cur.device_type === "ai_camera" && !next.serial_number) throw AppError.validation([{ field: "serialNumber", message: "AI camera number is required" }]);
      next.serial_needs_review = cur.serial_needs_review && !next.serial_number;
      if (next.inventory_status !== cur.inventory_status) {
        if (locked) {
          throw AppError.conflict(
            cur.inventory_status === "installed"
              ? "This device is installed. Its inventory status changes only through an approved Removal or Device replacement."
              : "This device is reserved by a pending operation. It is released when that operation is approved or rejected."
          );
        }
        if (!MANUAL_DEVICE_STATUSES.includes(next.inventory_status)) {
          throw AppError.validation([{ field: "inventoryStatus", message: "Choose Available stock, Maintenance, Defective or Retired" }]);
        }
      }
      const changes = [];
      if (next.configuration_status !== cur.configuration_status) changes.push("configuration");
      if (next.inventory_status !== cur.inventory_status) changes.push("inventory");
      if ((next.location_text || null) !== (cur.location_text || null)) changes.push("location");
      if ((next.serial_number || null) !== (cur.serial_number || null)) changes.push("serial");
      if (!changes.length) return deviceDto(cur);
      const why = cleanText(reason, 300);
      if (!why || why.length < 3) throw AppError.validation([{ field: "reason", message: "Give a reason for the change (at least 3 characters)" }]);

      const { rows } = await c.query(
        `UPDATE devices SET configuration_status = $2, inventory_status = $3, location_text = $4, serial_number = $5, serial_needs_review = $6,
                status_changed_at = CASE WHEN $3 <> inventory_status THEN now() ELSE status_changed_at END, updated_at = now()
          WHERE id = $1 RETURNING *`,
        [id, next.configuration_status, next.inventory_status, next.location_text, next.serial_number, next.serial_needs_review]
      );
      const view = (r) => ({
        configuration: LABEL[r.configuration_status] || null, inventory: LABEL[r.inventory_status], location: r.location_text || null,
        serial: r.serial_number || (r.serial_needs_review ? "(to review)" : null),
      });
      await audit.record(c, {
        actor: audit.actorOf(principal), action: "device.status_updated", entityType: "device", entityId: id,
        entityLabel: `${LABEL[cur.device_type]} ${cur.imei || cur.serial_number}`, reason: why, before: view(cur), after: view(rows[0]), requestId,
      });
      return deviceDto(rows[0]);
    });
  } catch (err) {
    throw deviceUniqueViolation(err);
  }
}

// --------------------------------------------------------------- SIM cards
const SIM_STATUSES = ["available", "public", "private", "defective"];

/**
 * SIM list for the screen (one page) or, with all: true, every matching SIM for
 * the export. category "all" covers GPS and Dashcam SIMs.
 */
async function listSims({ category = "gps", status, provider, q, page = 1, pageSize = 50, all = false } = {}) {
  const where = [];
  const params = [];
  if (category === "gps" || category === "dashcam") {
    params.push(category);
    where.push(`s.sim_category = $${params.length}`);
  }
  if (status && SIM_STATUSES.includes(status)) {
    params.push(status);
    where.push(`s.status = $${params.length}`);
  }
  if (provider === "active" || provider === "inactive") {
    params.push(provider);
    where.push(`s.provider_status = $${params.length}`);
  }
  if (q) {
    params.push(`%${digitsOnly(q) || q}%`);
    where.push(`(s.iccid ILIKE $${params.length} OR s.msisdn ILIKE $${params.length} OR s.imsi ILIKE $${params.length} OR s.location_text ILIKE $${params.length})`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const select = `SELECT s.*, to_char(s.activation_date, 'YYYY-MM-DD') AS activation_date, inst.asset_no, cu.usage_mb, cu.usage_till, cb.batch_no, cb.status AS batch_status FROM sim_cards s LEFT JOIN LATERAL (SELECT a.asset_no FROM installations i JOIN assets a ON a.id = i.asset_id WHERE i.sim_card_id = s.id AND i.removed_at IS NULL LIMIT 1) inst ON true ${consumption.LATEST_USAGE_SQL} ${cancellation.SIM_BATCH_SQL} ${whereSql}`;
  if (all) {
    const { rows } = await db.query(`${select} ORDER BY s.sim_category DESC, s.iccid`, params);
    return rows.map(simDto);
  }
  const total = await db.query(`SELECT count(*)::int AS n FROM sim_cards s ${whereSql}`, params);
  params.push(pageSize, (page - 1) * pageSize);
  const { rows } = await db.query(`${select} ORDER BY s.created_at DESC, s.iccid LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  const counts = await db.query(
    `SELECT sim_category, status, provider_status, count(*)::int AS n FROM sim_cards GROUP BY sim_category, status, provider_status`
  );
  const empty = () => ({ total: 0, available: 0, public: 0, private: 0, defective: 0, active: 0, inactive: 0 });
  const byCategory = { gps: empty(), dashcam: empty() };
  for (const r of counts.rows) {
    const c = byCategory[r.sim_category];
    c.total += r.n;
    c[r.status] += r.n;
    c[r.provider_status] += r.n;
  }
  return { total: total.rows[0].n, page, pageSize, counts: byCategory, items: rows.map(simDto) };
}

const SIM_PROFILE_STATUS = { m2mlight: "available", public: "public", private_individual: "private" };

function validateNewSim({ category, iccid, msisdn, imsi, profile, providerStatus, activationDate }) {
  const errors = [];
  const out = {
    category,
    iccid: digitsOnly(iccid),
    msisdn: digitsOnly(msisdn) || null,
    imsi: digitsOnly(imsi) || null,
    profile: SIM_PROFILE_STATUS[profile] ? profile : "m2mlight",
    activationDate: activationDate || null,
  };
  if (out.msisdn && /^8\d{11}$/.test(out.msisdn)) out.msisdn = `966${out.msisdn}`;
  if (!["gps", "dashcam"].includes(category)) errors.push({ field: "category", message: "Choose GPS SIM or Dashcam SIM" });
  if (!/^\d{18,20}$/.test(out.iccid)) errors.push({ field: "iccid", message: "ICCID must be 18–20 digits" });
  if (out.msisdn && !/^\d{9,15}$/.test(out.msisdn)) errors.push({ field: "msisdn", message: "MSISDN must be 9–15 digits" });
  if (out.imsi && !/^\d{15}$/.test(out.imsi)) errors.push({ field: "imsi", message: "IMSI must be 15 digits" });
  if (out.activationDate && out.activationDate > new Date().toISOString().slice(0, 10)) errors.push({ field: "activationDate", message: "The activation date cannot be in the future" });
  out.status = SIM_PROFILE_STATUS[out.profile];
  // IMSI and activation date may arrive later, even for an Active SIM (decision 2 Dec 2026).
  out.providerStatus = providerStatus === "active" || (!providerStatus && out.activationDate) ? "active" : "inactive";
  return { out, errors };
}

const simView = (r) => ({
  profile: { m2mlight: "M2MLight", public: "Public", private_individual: "Private individual" }[r.profile],
  status: { available: "Available", public: "Public", private: "Private", defective: "Defective" }[r.status],
  activation: r.provider_status === "active"
    ? `Active${r.activation_date ? ` (${String(r.activation_date instanceof Date ? r.activation_date.toISOString().slice(0, 10) : r.activation_date)})` : ""}`
    : "Inactive",
  location: r.location_text || null,
});

async function createSim(principal, body, requestId) {
  const { out, errors } = validateNewSim(body);
  if (errors.length) throw AppError.validation(errors);
  try {
    return await db.withTransaction(async (c) => {
      const { rows } = await c.query(
        `INSERT INTO sim_cards (iccid, msisdn, imsi, sim_category, profile, status, provider_status, activation_date, location_text, notes, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *, to_char(activation_date, 'YYYY-MM-DD') AS activation_date`,
        [out.iccid, out.msisdn, out.imsi, out.category, out.profile, out.status, out.providerStatus, out.activationDate, cleanText(body.location, 120), cleanText(body.notes, 500), principal.userId]
      );
      await audit.record(c, {
        actor: audit.actorOf(principal), action: "sim.created", entityType: "sim_card", entityId: rows[0].id,
        entityLabel: `${out.category === "gps" ? "GPS" : "Dashcam"} SIM ${out.iccid}`, after: simView(rows[0]), requestId,
      });
      return simDto(rows[0]);
    });
  } catch (err) {
    throw simUniqueViolation(err);
  }
}

/** Name the identifier that is already registered (ICCID, MSISDN or IMSI). */
function simUniqueViolation(err) {
  if (!err || err.code !== "23505") return err;
  if (err.constraint === "sim_cards_msisdn_uq") return AppError.conflict("This MSISDN is already on another SIM card");
  if (err.constraint === "sim_cards_imsi_uq") return AppError.conflict("This IMSI is already on another SIM card");
  return AppError.conflict("This ICCID is already registered in inventory");
}

/**
 * Update SIM status (CR-10, decisions 2 Dec 2026):
 * - activation Active / Inactive and the activation date (optional, never in the future);
 * - SIM type: changing it resets the status from the type (M2MLight -> Available,
 *   Public -> Public, Private individual -> Private), e.g. a Private individual SIM
 *   converted to M2MLight becomes Available;
 * - Available / Defective for an M2MLight SIM that is not installed or reserved;
 * - location.
 * Every change is written to the audit log.
 */
async function updateSimStatus(principal, id, { providerStatus, activationDate, profile, status, location }, requestId) {
  return db.withTransaction(async (c) => {
    const cur = (await c.query("SELECT *, to_char(activation_date, 'YYYY-MM-DD') AS activation_iso FROM sim_cards WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!cur) throw AppError.notFound("SIM card not found");
    // Installed / reserved SIMs (Sprint 4) change status only through operations.
    const inUse = false;
    const nextProfile = profile && SIM_PROFILE_STATUS[profile] ? profile : cur.profile;
    const next = {
      provider_status: providerStatus || cur.provider_status,
      activation_date: activationDate === undefined ? cur.activation_iso : activationDate || null,
      profile: nextProfile,
      status: nextProfile !== cur.profile ? SIM_PROFILE_STATUS[nextProfile] : status || cur.status,
      location_text: location === undefined ? cur.location_text : cleanText(location, 120),
    };
    // An Inactive SIM keeps the date it was activated on, if any.
    if (next.provider_status === "inactive" && activationDate === undefined) next.activation_date = cur.activation_iso;
    if (next.activation_date && next.activation_date > new Date().toISOString().slice(0, 10)) {
      throw AppError.validation([{ field: "activationDate", message: "The activation date cannot be in the future" }]);
    }
    if (inUse && (next.status !== cur.status || next.profile !== cur.profile)) {
      throw AppError.conflict("This SIM is installed or reserved; its status changes through a SIM replacement or removal");
    }
    if (next.profile === cur.profile && next.status !== cur.status) {
      if (cur.profile === "public") throw AppError.validation([{ field: "status", message: "A Public SIM is always Public (fixed by its type)" }]);
      if (cur.profile === "private_individual") throw AppError.validation([{ field: "status", message: "A Private individual SIM must be converted to M2MLight before it can be used" }]);
      if (!["available", "defective"].includes(next.status)) throw AppError.validation([{ field: "status", message: "An M2MLight SIM can only be Available or Defective" }]);
    }
    const changed =
      next.provider_status !== cur.provider_status || (next.activation_date || null) !== (cur.activation_iso || null) || next.profile !== cur.profile ||
      next.status !== cur.status || (next.location_text || null) !== (cur.location_text || null);
    if (!changed) return simDto({ ...cur, activation_date: cur.activation_iso });
    const { rows } = await c.query(
      `UPDATE sim_cards SET provider_status = $2, activation_date = $3, profile = $6, status = $4, location_text = $5,
              status_changed_at = CASE WHEN $4 <> status THEN now() ELSE status_changed_at END, updated_at = now()
        WHERE id = $1 RETURNING *, to_char(activation_date, 'YYYY-MM-DD') AS activation_date`,
      [id, next.provider_status, next.activation_date, next.status, next.location_text, next.profile]
    );
    await audit.record(c, {
      actor: audit.actorOf(principal), action: "sim.status_updated", entityType: "sim_card", entityId: id,
      entityLabel: `${cur.sim_category === "gps" ? "GPS" : "Dashcam"} SIM ${cur.iccid}`,
      before: simView({ ...cur, activation_date: cur.activation_iso }), after: simView(rows[0]), requestId,
    });
    return simDto(rows[0]);
  });
}

module.exports = {
  moveDevices,
  deviceLocations, listDevices, createDevice, updateDeviceStatus, listSims, createSim, updateSimStatus, LABEL, DEVICE_TYPES };
