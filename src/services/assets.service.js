"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const fms = require("./fms.service");
const tx = require("./transactions.service");
const consumption = require("./consumption.service");

/**
 * Assets. BQ FLEET fields are read-only here (they come from the sync); the
 * app manages only the department / project and the driver, both with history.
 *
 * The Assets module lists the assets that have a GPS installed (decision
 * 2 Dec 2026): an asset is brought in by its GPS installation (installation
 * sheet now, approved operations later). scope=all lists every asset on record.
 */

const EXPIRY_SOON_DAYS = 30;

function summaryDto(r) {
  return {
    id: r.id,
    assetNo: r.asset_no,
    origin: r.origin,
    maker: r.maker,
    description: r.description,
    use: r.use_text,
    plateNoAr: r.plate_no_ar,
    plateNoEn: r.plate_no_en,
    modelYear: r.model_year,
    chassisLast5: r.chassis_last5 || null,
    inBqFleet: r.source_present,
    department: r.department_id ? { id: r.department_id, name: r.department_name } : null,
    driver: r.driver_id ? { id: r.driver_id, badge: r.driver_badge, fullName: r.driver_name } : null,
    nextExpiry: r.next_expiry ? { type: r.next_expiry_type, date: r.next_expiry } : null,
    gpsInstalled: Boolean(r.gps_installed),
    dashcamInstalled: Boolean(r.dashcam_installed),
    weightSensor: Boolean(r.weight_sensor),
    pwasInstalled: Boolean(r.pwas_installed),
  };
}

const LIST_JOINS = `
    FROM assets a
    LEFT JOIN departments d ON d.id = a.department_id
    LEFT JOIN driver_assignments da ON da.asset_id = a.id AND da.ended_at IS NULL
    LEFT JOIN employees e ON e.id = da.employee_id
    LEFT JOIN LATERAL (SELECT expiry_date, document_type FROM asset_documents x
                        WHERE x.asset_id = a.id AND x.expiry_date IS NOT NULL ORDER BY x.expiry_date LIMIT 1) nx ON true`;

const LIST_SELECT = `
  SELECT a.*, d.name AS department_name,
         e.id AS driver_id, e.badge AS driver_badge, e.full_name AS driver_name,
         to_char(nx.expiry_date, 'YYYY-MM-DD') AS next_expiry, nx.document_type AS next_expiry_type,
         EXISTS (SELECT 1 FROM installations i WHERE i.asset_id = a.id AND i.device_type = 'gps' AND i.removed_at IS NULL) AS gps_installed,
         EXISTS (SELECT 1 FROM installations i WHERE i.asset_id = a.id AND i.device_type = 'dashcam' AND i.removed_at IS NULL) AS dashcam_installed,
         EXISTS (SELECT 1 FROM equipment_records w WHERE w.asset_id = a.id AND w.equipment_type = 'weight_sensor' AND w.removed_at IS NULL) AS weight_sensor,
         EXISTS (SELECT 1 FROM pwas_units p WHERE p.asset_no = upper(replace(a.asset_no, ' ', '')) AND p.removed_at IS NULL) AS pwas_installed
  ${LIST_JOINS}`;

// The Excel export: every asset detail, with what is installed now. Each join gives at most one
// row (one current driver, GPS, Dashcam, weight sensor and PWAS per asset; one document per type).
// Weight sensor / PWAS date: the day of the technician's operation; the installation sheet and the
// PWAS file have no such date (their record date is the import), so imported ones stay empty.
const DOC_EXPIRY = (alias) => `coalesce(to_char(${alias}.expiry_date, 'YYYY-MM-DD'), nullif(concat_ws('/', ${alias}.exp_month, ${alias}.exp_year), ''))`;
const RIYADH_DAY = (col) => `to_char(${col} AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD')`;
const EXPORT_SELECT = `
  SELECT a.source_sn, a.asset_no, a.maker, a.description, a.use_text, a.chassis_full, a.model_year, a.color, a.serial_registration_no,
         a.plate_no_ar, a.plate_no_en,
         ${DOC_EXPIRY("reg")} AS registration_expiry, ${DOC_EXPIRY("mv")} AS mvpi_expiry, ${DOC_EXPIRY("oc")} AS operation_card_expiry,
         d.name AS department_name,
         e.badge AS driver_badge, e.full_name AS driver_name, e.position AS driver_position, e.id_number AS driver_id_number, e.mobile AS driver_mobile,
         (g.id IS NOT NULL) AS gps_installed, to_char(g.installed_on, 'YYYY-MM-DD') AS gps_installed_on, gd.imei AS gps_imei,
         gd.configuration_status AS gps_configuration, gs.iccid AS gps_iccid, gs.msisdn AS gps_msisdn, gs.profile AS gps_sim_profile,
         g.technician_name AS gps_technician,
         (w.id IS NOT NULL) AS weight_installed, w.technician_name AS weight_technician,
         CASE WHEN w.source = 'technician' THEN ${RIYADH_DAY("coalesce(tw.performed_at, w.installed_at)")} END AS weight_installed_on,
         (p.id IS NOT NULL) AS pwas_installed, p.model AS pwas_model, p.technician_name AS pwas_technician,
         CASE WHEN p.installed_source = 'technician' THEN ${RIYADH_DAY("coalesce(tp.performed_at, p.installed_at)")} END AS pwas_installed_on,
         (dc.id IS NOT NULL) AS dashcam_installed, to_char(dc.installed_on, 'YYYY-MM-DD') AS dashcam_installed_on, dd.imei AS dashcam_imei,
         dd.serial_number AS dashcam_serial, dd.configuration_status AS dashcam_configuration, ai.serial_number AS ai_camera_no,
         ds.iccid AS dashcam_iccid, ds.msisdn AS dashcam_msisdn, dc.technician_name AS dashcam_technician
  ${LIST_JOINS}
    LEFT JOIN asset_documents reg ON reg.asset_id = a.id AND reg.document_type = 'registration'
    LEFT JOIN asset_documents mv ON mv.asset_id = a.id AND mv.document_type = 'mvpi'
    LEFT JOIN asset_documents oc ON oc.asset_id = a.id AND oc.document_type = 'operation_card'
    LEFT JOIN installations g ON g.asset_id = a.id AND g.device_type = 'gps' AND g.removed_at IS NULL
    LEFT JOIN devices gd ON gd.id = g.device_id
    LEFT JOIN sim_cards gs ON gs.id = g.sim_card_id
    LEFT JOIN equipment_records w ON w.asset_id = a.id AND w.equipment_type = 'weight_sensor' AND w.removed_at IS NULL
    LEFT JOIN transactions tw ON tw.id = w.installed_by_transaction_id
    LEFT JOIN pwas_units p ON p.asset_no = upper(replace(a.asset_no, ' ', '')) AND p.removed_at IS NULL
    LEFT JOIN transactions tp ON tp.id = p.transaction_id
    LEFT JOIN installations dc ON dc.asset_id = a.id AND dc.device_type = 'dashcam' AND dc.removed_at IS NULL
    LEFT JOIN devices dd ON dd.id = dc.device_id
    LEFT JOIN devices ai ON ai.id = dc.ai_camera_id
    LEFT JOIN sim_cards ds ON ds.id = dc.sim_card_id`;

/** Every matching asset with all its details, for the Excel export (the fleet is a few thousand rows). */
async function exportRows(filters = {}) {
  const { whereSql, params } = filterSql(filters);
  const { rows } = await db.query(`${EXPORT_SELECT} ${whereSql} ORDER BY a.asset_no LIMIT 20000`, params);
  return rows;
}

const INSTALLED = (type) => `EXISTS (SELECT 1 FROM installations i WHERE i.asset_id = a.id AND i.device_type = '${type}' AND i.removed_at IS NULL)`;

/** The list filters as a WHERE clause over LIST_JOINS (aliases a, d, e, nx). */
function filterSql({ q, departmentId, noDepartment, scope = "installed", presence, dashcam, expiry } = {}) {
  const where = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replaceAll("?", `$${params.length}`));
  };
  if (scope === "installed") where.push(INSTALLED("gps"));
  if (dashcam === "yes") where.push(INSTALLED("dashcam"));
  if (dashcam === "no") where.push(`NOT ${INSTALLED("dashcam")}`);
  // The search looks at the door number only, anywhere in it: "235" finds 007-01-235.
  if (q) add("a.asset_no ILIKE ?", `%${q}%`);
  if (departmentId) add("a.department_id = ?", departmentId);
  if (noDepartment) where.push("a.department_id IS NULL");
  if (presence === "present") where.push("a.source_present");
  if (presence === "missing") where.push("NOT a.source_present");
  if (expiry === "expired") where.push("nx.expiry_date < current_date");
  if (expiry === "soon") where.push(`nx.expiry_date BETWEEN current_date AND current_date + ${EXPIRY_SOON_DAYS}`);
  return { whereSql: where.length ? `WHERE ${where.join(" AND ")}` : "", params };
}

async function list({ page = 1, pageSize = 50, all = false, ...filters } = {}) {
  const { whereSql, params } = filterSql(filters);
  if (all) {
    // Export: every matching asset (the fleet is a few thousand rows).
    const { rows } = await db.query(`${LIST_SELECT} ${whereSql} ORDER BY a.asset_no LIMIT 20000`, params);
    return rows.map(summaryDto);
  }
  const total = await db.query(`SELECT count(*)::int AS n FROM (${LIST_SELECT} ${whereSql}) t`, params);
  params.push(pageSize, (page - 1) * pageSize);
  const { rows } = await db.query(`${LIST_SELECT} ${whereSql} ORDER BY a.asset_no LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  const stats = await db.query(
    `SELECT count(*) FILTER (WHERE source_present)::int AS in_bq_fleet,
            count(*) FILTER (WHERE NOT source_present)::int AS not_in_bq_fleet,
            count(*) FILTER (WHERE department_id IS NULL AND source_present)::int AS without_department,
            (SELECT count(DISTINCT asset_id)::int FROM installations WHERE device_type = 'gps' AND removed_at IS NULL) AS with_gps,
            (SELECT count(DISTINCT asset_id)::int FROM installations WHERE device_type = 'dashcam' AND removed_at IS NULL) AS with_dashcam,
            (SELECT count(DISTINCT asset_id)::int FROM asset_documents WHERE expiry_date < current_date) AS with_expired,
            (SELECT count(DISTINCT asset_id)::int FROM asset_documents WHERE expiry_date BETWEEN current_date AND current_date + ${EXPIRY_SOON_DAYS}) AS expiring_soon,
            (SELECT max(completed_at) FROM sync_runs WHERE source = 'bq_fleet' AND status IN ('succeeded', 'partial')) AS last_sync
       FROM assets`
  );
  return { total: total.rows[0].n, page, pageSize, stats: stats.rows[0], items: rows.map(summaryDto) };
}

const maskTail = (v, keep = 4) => (v ? `${"•".repeat(Math.max(0, String(v).length - keep))}${String(v).slice(-keep)}` : null);

/** The asset profile. principal: to show the driver's ID / mobile (employees.personal), masked otherwise. */
async function get(id, principal = null) {
  const { rows } = await db.query(`${LIST_SELECT} WHERE a.id = $1`, [id]);
  const r = rows[0];
  if (!r) throw AppError.notFound("Asset not found");
  const [docs, deptHistory, drivers, numberChanges] = await Promise.all([
    db.query("SELECT document_type, exp_month, exp_year, to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date, expiry_hijri, date_source FROM asset_documents WHERE asset_id = $1", [id]),
    db.query(
      `SELECT h.valid_from, h.valid_to, h.source, d.name, u.display_name AS by_name FROM asset_department_history h
         JOIN departments d ON d.id = h.department_id LEFT JOIN users u ON u.id = h.assigned_by_user_id
        WHERE h.asset_id = $1 ORDER BY h.valid_from DESC`,
      [id]
    ),
    db.query(
      `SELECT da.assigned_at, da.ended_at, da.end_reason, da.source, e.badge, e.full_name, u.display_name AS by_name, ue.display_name AS ended_by_name
         FROM driver_assignments da JOIN employees e ON e.id = da.employee_id
         LEFT JOIN users u ON u.id = da.assigned_by_user_id LEFT JOIN users ue ON ue.id = da.ended_by_user_id
        WHERE da.asset_id = $1 ORDER BY da.assigned_at DESC`,
      [id]
    ),
    db.query("SELECT old_asset_no, new_asset_no, changed_at, reason FROM asset_number_changes WHERE asset_id = $1 ORDER BY changed_at DESC", [id]),
  ]);
  // The current driver's details for the Driver card (personal data masked without employees.personal).
  const personal = Boolean(principal && (principal.permissions || []).includes("employees.personal"));
  const drv = (await db.query(
    `SELECT e.id AS employee_id, e.position, e.mobile, e.id_number, e.source_present, (e.added_in_app_at IS NOT NULL) AS added_in_app FROM driver_assignments da JOIN employees e ON e.id = da.employee_id
      WHERE da.asset_id = $1 AND da.ended_at IS NULL`,
    [id]
  )).rows[0];
  // Every asset this driver is assigned to now (mockup: "Assigned assets", each a link to its profile).
  const drvAssets = drv
    ? (await db.query(
        `SELECT a.id, a.asset_no FROM driver_assignments da JOIN assets a ON a.id = da.asset_id
          WHERE da.employee_id = $1 AND da.ended_at IS NULL ORDER BY a.asset_no`,
        [drv.employee_id]
      )).rows
    : [];
  const [installs, weight, pwas, ops, legacyDates] = await Promise.all([
    db.query(
      `SELECT i.id, i.device_type, to_char(i.installed_on, 'YYYY-MM-DD') AS installed_on, i.technician_name, i.source, i.removed_at, to_char(i.removed_on, 'YYYY-MM-DD') AS removed_on, i.removal_reason,
              v.imei, v.serial_number, v.configuration_status, ai.serial_number AS ai_serial,
              s.iccid, s.msisdn, s.profile, s.status AS sim_status, s.provider_status, s.sim_category, cu.usage_mb, cu.usage_till,
              itx.reference AS installed_tx
         FROM installations i JOIN devices v ON v.id = i.device_id
         LEFT JOIN devices ai ON ai.id = i.ai_camera_id LEFT JOIN sim_cards s ON s.id = i.sim_card_id
         LEFT JOIN transactions itx ON itx.id = i.installed_by_transaction_id
         ${consumption.LATEST_USAGE_SQL}
        WHERE i.asset_id = $1 ORDER BY i.removed_at IS NULL DESC, i.created_at DESC`,
      [id]
    ),
    db.query("SELECT installed_at, removed_at, source FROM equipment_records WHERE asset_id = $1 AND equipment_type = 'weight_sensor' ORDER BY installed_at DESC", [id]),
    db.query("SELECT model, installed_at, removed_at, to_char(removal_date, 'YYYY-MM-DD') AS removal_date FROM pwas_units WHERE asset_no = upper(replace($1, ' ', '')) ORDER BY removed_at IS NULL DESC, installed_at DESC", [r.asset_no]),
    // Operations history (technician's name shown, decision 29 Nov 2026), newest first.
    db.query(
      `SELECT t.id, t.reference, t.status, t.category, t.operation, t.technician_name, t.performed_at, t.decided_at, t.decision_reason, t.removal_reason, t.removal_reason_other, u.display_name AS decided_by,
              EXISTS (SELECT 1 FROM operation_returns x WHERE x.transaction_id = t.id AND x.decision IS NULL) AS is_returned,
              EXISTS (SELECT 1 FROM operation_returns x WHERE x.transaction_id = t.id AND x.decision = 'reversed') AS was_reversed
         FROM transactions t LEFT JOIN users u ON u.id = t.decided_by_user_id
        WHERE t.asset_id = $1 ORDER BY t.performed_at DESC, t.submitted_at DESC LIMIT 200`,
      [id]
    ),
    // Earlier GPS installation dates kept in the old workbook (Sprint 8 legacy import).
    db.query("SELECT device_type, seq, to_char(installed_on, 'YYYY-MM-DD') AS installed_on FROM legacy_installation_dates WHERE asset_id = $1 OR asset_key = upper(replace($2, ' ', '')) ORDER BY device_type, seq", [id, r.asset_no]),
  ]);
  const installDto = (x) => ({
    id: x.id,
    type: x.device_type,
    imei: x.imei,
    serialNumber: x.serial_number,
    configurationStatus: x.configuration_status,
    aiCamera: x.ai_serial,
    sim: x.iccid ? { iccid: x.iccid, msisdn: x.msisdn, profile: x.profile, status: x.sim_status, providerStatus: x.provider_status, usage: consumption.usageDto(x, x.sim_category) } : null,
    installedOn: x.installed_on,
    installedBy: x.installed_tx || null,
    technician: x.technician_name,
    source: x.source,
    removedOn: x.removed_on,
    removalReason: x.removal_reason,
  });
  const currentOf = (type) => installs.rows.filter((x) => x.device_type === type && !x.removed_at).map(installDto)[0] || null;
  const equipment = {
    gps: currentOf("gps"),
    dashcam: currentOf("dashcam"),
    weightSensor: weight.rows.some((w) => !w.removed_at),
    pwas: pwas.rows.filter((p) => !p.removed_at).map((p) => ({ model: p.model, installedAt: p.installed_at }))[0] || null,
    history: installs.rows.filter((x) => x.removed_at).map(installDto),
    legacyDates: legacyDates.rows.map((x) => ({ type: x.device_type, seq: x.seq, installedOn: x.installed_on })),
  };
  const order = { registration: 1, mvpi: 2, operation_card: 3 };
  return {
    ...summaryDto(r),
    chassisFull: r.chassis_full,
    color: r.color,
    serialRegistrationNo: r.serial_registration_no,
    sourceSn: r.source_sn,
    ownership: r.ownership,
    bqLinkStatus: r.bq_link_status,
    syncedAt: r.source_synced_at,
    departmentAssignedAt: r.department_assigned_at,
    documents: docs.rows
      .sort((x, y) => order[x.document_type] - order[y.document_type])
      .map((d) => ({ type: d.document_type, month: d.exp_month, year: d.exp_year, expiryDate: d.expiry_date, expiryHijri: d.expiry_hijri, dateSource: d.date_source })),
    departmentHistory: deptHistory.rows.map((h) => ({ name: h.name, from: h.valid_from, to: h.valid_to, source: h.source, by: h.by_name })),
    driverDetails: drv ? { position: drv.position || null, mobile: personal ? drv.mobile : maskTail(drv.mobile), idNumber: personal ? drv.id_number : maskTail(drv.id_number), personal, fromBqEmp: drv.source_present, addedInApp: !drv.source_present && drv.added_in_app, assignedAssets: drvAssets.map((x) => ({ id: x.id, assetNo: x.asset_no, current: x.id === id })) } : null,
    driverHistory: drivers.rows.map((d) => ({ badge: d.badge, fullName: d.full_name, from: d.assigned_at, to: d.ended_at, endReason: d.end_reason, source: d.source, by: d.by_name, endedBy: d.ended_by_name })),
    assetNoChanges: numberChanges.rows.map((n) => ({ from: n.old_asset_no, to: n.new_asset_no, at: n.changed_at, reason: n.reason })),
    equipment,
    operations: ops.rows.map((o) => ({
      id: o.id,
      reference: o.reference,
      status: o.status,
      category: o.category,
      categoryLabel: tx.CAT_LABEL[o.category],
      operationLabel: tx.opLabel(o.category, o.operation),
      technician: o.technician_name,
      performedAt: o.performed_at,
      decidedAt: o.decided_at,
      decidedBy: o.decided_by,
      decisionReason: o.decision_reason,
      returned: o.is_returned,
      reversed: o.was_reversed,
      recordedWithoutApproval: o.status === "approved" && !o.decided_by && (o.operation === "mnt" || (o.category === "pwas" && o.operation === "new")),
      removalReason: tx.removalReasonText(o),
    })),
  };
}

async function lockAsset(c, id) {
  const { rows } = await c.query("SELECT a.id, a.asset_no, a.department_id, d.name AS department_name FROM assets a LEFT JOIN departments d ON d.id = a.department_id WHERE a.id = $1 FOR UPDATE OF a", [id]);
  if (!rows[0]) throw AppError.notFound("Asset not found");
  return rows[0];
}

/** opts.source: "manual" (asset profile) or "ai_lookup" (AI Lookup, CR-13). */
async function setDepartment(principal, id, { departmentId }, requestId, opts = {}) {
  const source = opts.source === "ai_lookup" ? "ai_lookup" : "manual";
  const how = source === "ai_lookup" ? " (AI Lookup)" : "";
  return db.withTransaction(async (c) => {
    const asset = await lockAsset(c, id);
    if ((asset.department_id || null) === (departmentId || null)) return null;
    let dept = null;
    if (departmentId) {
      const d = await c.query("SELECT id, name, is_active FROM departments WHERE id = $1", [departmentId]);
      if (!d.rows[0]) throw AppError.validation([{ field: "departmentId", message: "Department / project not found" }]);
      if (!d.rows[0].is_active) throw AppError.validation([{ field: "departmentId", message: "This department / project is inactive" }]);
      dept = d.rows[0];
    }
    await c.query("UPDATE asset_department_history SET valid_to = now() WHERE asset_id = $1 AND valid_to IS NULL", [id]);
    if (dept) {
      await c.query("INSERT INTO asset_department_history (asset_id, department_id, assigned_by_user_id, source) VALUES ($1, $2, $3, $4)", [id, dept.id, principal.userId, source]);
    }
    await c.query(
      "UPDATE assets SET department_id = $2, department_assigned_at = CASE WHEN $2::uuid IS NULL THEN NULL ELSE now() END, department_assigned_by_user_id = $3, updated_at = now() WHERE id = $1",
      [id, dept ? dept.id : null, dept ? principal.userId : null]
    );
    await audit.record(c, { actor: audit.actorOf(principal), action: "asset.department_changed", entityType: "asset", entityId: id, entityLabel: asset.asset_no, before: { department: asset.department_name || null }, after: { department: dept ? dept.name : null, source }, requestId });
    // FMS Updates: department / project changes must also be entered in the FMS (Sprint 4).
    const actor = audit.actorOf(principal);
    await fms.createTask(c, {
      type: "dept", assetId: id, what: `${asset.department_name || "No department"} → ${dept ? dept.name : "No department"}`,
      before: [["Department / project", asset.department_name || "None"]], after: [["Department / project", dept ? dept.name : "None"]],
      actor: { userId: principal.userId, label: `Changed by ${actor.label}${how}` }, notify: opts.notify !== false,
    });
    return null;
  }).then(() => get(id, principal));
}

/**
 * Assign a driver. One current driver per asset. If the employee already drives
 * other assets the caller must decide (CR-11): cancelOthers true ends those
 * assignments, false keeps them (the employee then drives several assets).
 */
/** opts.source: "manual" (asset profile) or "ai_lookup" (AI Lookup, CR-13). */
async function assignDriver(principal, id, { employeeId, cancelOthers }, requestId, opts = {}) {
  const source = opts.source === "ai_lookup" ? "ai_lookup" : "manual";
  const how = source === "ai_lookup" ? " (AI Lookup)" : "";
  const result = await db.withTransaction(async (c) => {
    const asset = await lockAsset(c, id);
    const emp = await c.query("SELECT id, badge, full_name, is_active FROM employees WHERE id = $1", [employeeId]);
    if (!emp.rows[0]) throw AppError.validation([{ field: "employeeId", message: "Employee not found" }]);
    if (!emp.rows[0].is_active) throw AppError.validation([{ field: "employeeId", message: "This employee is inactive (not in the latest BQ EMP file)" }]);
    const e = emp.rows[0];
    const current = await c.query(
      "SELECT da.id, da.employee_id, x.badge, x.full_name FROM driver_assignments da JOIN employees x ON x.id = da.employee_id WHERE da.asset_id = $1 AND da.ended_at IS NULL",
      [id]
    );
    if (current.rows[0] && current.rows[0].employee_id === e.id) return { unchanged: true };

    const others = await c.query(
      `SELECT da.id, a.asset_no FROM driver_assignments da JOIN assets a ON a.id = da.asset_id
        WHERE da.employee_id = $1 AND da.ended_at IS NULL AND da.asset_id <> $2 ORDER BY a.asset_no FOR UPDATE OF da`,
      [e.id, id]
    );
    if (others.rows.length && cancelOthers === undefined) {
      throw new AppError(409, "DRIVER_ON_OTHER_ASSETS", `${e.full_name} is already the driver of ${others.rows.map((o) => o.asset_no).join(", ")}`, {
        details: { assets: others.rows.map((o) => o.asset_no) },
      });
    }
    if (others.rows.length && cancelOthers) {
      await c.query(
        "UPDATE driver_assignments SET ended_at = now(), ended_by_user_id = $2, end_reason = 'duplicate_cancelled' WHERE id = ANY($1::uuid[])",
        [others.rows.map((o) => o.id), principal.userId]
      );
    }
    if (current.rows[0]) {
      await c.query("UPDATE driver_assignments SET ended_at = now(), ended_by_user_id = $2, end_reason = 'replaced' WHERE id = $1", [current.rows[0].id, principal.userId]);
    }
    await c.query("INSERT INTO driver_assignments (asset_id, employee_id, assigned_by_user_id, source) VALUES ($1, $2, $3, $4)", [id, e.id, principal.userId, source]);
    // FMS Updates: the driver change, and the assets the driver was moved away from.
    const by = { userId: principal.userId, label: `Changed by ${audit.actorOf(principal).label}${how}` };
    const prev = current.rows[0] ? `${current.rows[0].full_name} (${current.rows[0].badge})` : "No driver";
    const notify = opts.notify !== false;
    await fms.createTask(c, { type: "driver", assetId: id, what: `${prev} → ${e.full_name} (${e.badge})`, before: [["Driver", prev]], after: [["Driver", `${e.full_name} (${e.badge})`]], actor: by, notify });
    // Bell: the employee is kept as the driver of several assets.
    if (others.rows.length && cancelOthers === false && notify) {
      await require("./alerts.service").duplicateDriver(c, { assetId: id, assetNo: asset.asset_no, driver: `${e.full_name} (${e.badge})`, others: others.rows.map((o) => o.asset_no), by: audit.actorOf(principal).label + how });
    }
    if (others.rows.length && cancelOthers) {
      const otherIds = (await c.query("SELECT id, asset_no FROM assets WHERE asset_no = ANY($1::text[])", [others.rows.map((o) => o.asset_no)])).rows;
      for (const o of otherIds) {
        await fms.createTask(c, { type: "driver", assetId: o.id, what: `${e.full_name} (${e.badge}) → No driver (moved to ${asset.asset_no})`, before: [["Driver", `${e.full_name} (${e.badge})`]], after: [["Driver", "No driver"]], actor: by, notify });
      }
    }
    await audit.record(c, {
      actor: audit.actorOf(principal),
      action: "asset.driver_assigned",
      entityType: "asset",
      entityId: id,
      entityLabel: asset.asset_no,
      before: { driver: current.rows[0] ? `${current.rows[0].badge} ${current.rows[0].full_name}` : null },
      after: { driver: `${e.badge} ${e.full_name}`, cancelledOnAssets: cancelOthers ? others.rows.map((o) => o.asset_no) : [], source },
      requestId,
    });
    return { unchanged: false };
  });
  void result;
  return get(id, principal);
}

/**
 * End the current driver assignment inside the caller's transaction: the assignment, its audit entry and
 * its FMS update are written with client c. With employeeId, only when that employee is still the asset's
 * driver. Returns true when an assignment was ended.
 */
async function endDriverAssignment(c, principal, id, requestId, { endReason = "unassigned", note = "", employeeId = null } = {}) {
  const asset = await lockAsset(c, id);
  const cur = await c.query(
    "SELECT da.id, da.employee_id, e.badge, e.full_name FROM driver_assignments da JOIN employees e ON e.id = da.employee_id WHERE da.asset_id = $1 AND da.ended_at IS NULL FOR UPDATE OF da",
    [id]
  );
  if (!cur.rows[0]) return false;
  if (employeeId && cur.rows[0].employee_id !== employeeId) return false;
  await c.query("UPDATE driver_assignments SET ended_at = now(), ended_by_user_id = $2, end_reason = $3 WHERE id = $1", [cur.rows[0].id, principal.userId, endReason]);
  await audit.record(c, { actor: audit.actorOf(principal), action: "asset.driver_unassigned", entityType: "asset", entityId: id, entityLabel: asset.asset_no, before: { driver: `${cur.rows[0].badge} ${cur.rows[0].full_name}` }, after: { driver: null }, requestId });
  const prev = `${cur.rows[0].full_name} (${cur.rows[0].badge})`;
  await fms.createTask(c, { type: "driver", assetId: id, what: `${prev} → No driver${note}`, before: [["Driver", prev]], after: [["Driver", "No driver"]], actor: { userId: principal.userId, label: `Changed by ${audit.actorOf(principal).label}` } });
  return true;
}

/** End the current driver assignment. endReason "duplicate_cancelled" when done from Duplicate Drivers (CR-11). */
async function unassignDriver(principal, id, requestId, opts = {}) {
  await db.withTransaction((c) => endDriverAssignment(c, principal, id, requestId, opts));
  return get(id, principal);
}

module.exports = { list, exportRows, get, setDepartment, assignDriver, unassignDriver, endDriverAssignment };
