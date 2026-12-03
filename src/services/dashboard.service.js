"use strict";

const db = require("../config/db");
const consumption = require("./consumption.service");
const cancellation = require("./cancellation.service");
const offline = require("./offline.service");
const wasl = require("./wasl.service");

/**
 * Dashboard (CR-12, confirmed 30 Nov 2026). One summary for an optional
 * department / project. Asset-based figures follow the filter; stock and Public
 * SIMs are company-wide. Approved installations only: pending submissions do not
 * change the installed figures. The technician ranking counts approved operations
 * in the chosen period (performed date, Riyadh).
 */

const RIYADH_TODAY = "(now() AT TIME ZONE 'Asia/Riyadh')::date";
const PERIOD_START = {
  today: RIYADH_TODAY,
  week: `${RIYADH_TODAY} - ((extract(dow FROM ${RIYADH_TODAY})::int + 1) % 7)`, // weeks start on Saturday
  month: `date_trunc('month', ${RIYADH_TODAY})::date`,
  all: "DATE '2000-01-01'",
};
const TYPE_LIMIT = 12;

async function setting(key, fallback) {
  const r = (await db.query("SELECT value FROM app_settings WHERE key = $1", [key])).rows[0];
  const n = r ? Number(r.value) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

async function summary({ departmentId = null, period = "month", canWasl = false } = {}) {
  const dep = departmentId || null;
  const DEP = "($1::uuid IS NULL OR a.department_id = $1)";
  const one = async (sql, params = [dep]) => (await db.query(sql, params)).rows[0];

  const installed = await one(
    `SELECT count(DISTINCT i.asset_id) FILTER (WHERE i.device_type = 'gps')::int AS assets,
            count(*) FILTER (WHERE i.device_type = 'gps')::int AS gps,
            count(*) FILTER (WHERE i.device_type = 'dashcam')::int AS dashcam,
            count(*) FILTER (WHERE i.device_type = 'dashcam' AND i.ai_camera_id IS NOT NULL)::int AS ai_cameras,
            (SELECT count(*)::int FROM equipment_records w JOIN assets a ON a.id = w.asset_id WHERE w.equipment_type = 'weight_sensor' AND w.removed_at IS NULL AND ${DEP}) AS weight_sensors,
            (SELECT count(*)::int FROM pwas_units p JOIN assets a ON upper(replace(a.asset_no, ' ', '')) = p.asset_no WHERE p.removed_at IS NULL AND ${DEP}) AS pwas
       FROM installations i JOIN assets a ON a.id = i.asset_id WHERE i.removed_at IS NULL AND ${DEP}`
  );

  // ---- pending work
  const pending = await one(
    `SELECT (SELECT count(*)::int FROM transactions t LEFT JOIN assets a ON a.id = t.asset_id WHERE t.status = 'pending' AND ($1::uuid IS NULL OR a.department_id = $1)) AS approvals,
            (SELECT count(*)::int FROM operation_returns r JOIN transactions t ON t.id = r.transaction_id JOIN assets a ON a.id = t.asset_id WHERE r.decision IS NULL AND ${DEP}) AS returned,
            (SELECT count(*)::int FROM fms_tasks f JOIN assets a ON a.id = f.asset_id WHERE f.status = 'waiting' AND ${DEP}) AS fms_waiting,
            (SELECT min(f.created_at) FROM fms_tasks f JOIN assets a ON a.id = f.asset_id WHERE f.status = 'waiting' AND ${DEP}) AS fms_oldest,
            (SELECT count(*)::int FROM (SELECT da.employee_id FROM driver_assignments da JOIN assets a ON a.id = da.asset_id WHERE da.ended_at IS NULL
                                          GROUP BY da.employee_id HAVING count(*) > 1 AND bool_or(${DEP})) x) AS duplicate_drivers`
  );

  // ---- needs attention
  const config = dep
    ? await one(
      `SELECT count(*) FILTER (WHERE d.device_type = 'gps')::int AS gps, count(*) FILTER (WHERE d.device_type = 'dashcam')::int AS dashcam
         FROM installations i JOIN assets a ON a.id = i.asset_id JOIN devices d ON d.id = i.device_id
        WHERE i.removed_at IS NULL AND d.configuration_status = 'requires_configuration' AND ${DEP}`
    )
    : await one(
      `SELECT count(*) FILTER (WHERE device_type = 'gps')::int AS gps, count(*) FILTER (WHERE device_type = 'dashcam')::int AS dashcam
         FROM devices WHERE configuration_status = 'requires_configuration' AND inventory_status <> 'retired' AND $1::uuid IS NULL`
    );
  const noDriver = await one(
    `SELECT count(*)::int AS n FROM assets a
      WHERE EXISTS (SELECT 1 FROM installations i WHERE i.asset_id = a.id AND i.device_type = 'gps' AND i.removed_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM driver_assignments x WHERE x.asset_id = a.id AND x.ended_at IS NULL) AND ${DEP}`
  );
  let usage = null;
  const an = await consumption.analysis({});
  if (an.month) {
    let keep = () => true;
    if (dep) {
      const ids = new Set((await db.query("SELECT id FROM assets WHERE department_id = $1", [dep])).rows.map((r) => r.id));
      keep = (w) => w.installed && ids.has(w.installed.assetId);
    }
    usage = {
      month: an.month.label,
      usageTill: an.month.usageTill,
      over100: an.warnings.over100.filter(keep).length,
      over80: an.warnings.over80.filter(keep).length,
      installedZero: an.warnings.installedZero.filter(keep).length,
      installedOnly: Boolean(dep),
    };
  }

  // ---- offline GPS devices per department / project (CR-14 O8), split by age
  const offlineByDept = await offline.perDepartment(dep);
  const offlineTotals = offlineByDept.reduce((t, x) => ({ total: t.total + x.total, over14: t.over14 + x.over14, d8to14: t.d8to14 + x.d8to14, upto7: t.upto7 + x.upto7 }), { total: 0, over14: 0, d8to14: 0, upto7: 0 });

  // ---- asset types (BQ FLEET model, or the type a technician typed) and departments
  const typeRows = (await db.query(
    `SELECT coalesce(nullif(btrim(a.description), ''), nullif(btrim(a.added_asset_type), ''), 'Not in BQ FLEET') AS type,
            count(*)::int AS total,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM installations d WHERE d.asset_id = a.id AND d.device_type = 'dashcam' AND d.removed_at IS NULL))::int AS with_dashcam
       FROM assets a
      WHERE EXISTS (SELECT 1 FROM installations i WHERE i.asset_id = a.id AND i.device_type = 'gps' AND i.removed_at IS NULL) AND ${DEP}
      GROUP BY 1 ORDER BY 2 DESC, 1`,
    [dep]
  )).rows;
  const types = typeRows.slice(0, TYPE_LIMIT).map((t) => ({ type: t.type, total: t.total, withDashcam: t.with_dashcam }));
  if (typeRows.length > TYPE_LIMIT) {
    const rest = typeRows.slice(TYPE_LIMIT);
    types.push({ type: `Other (${rest.length} types)`, total: rest.reduce((s, t) => s + t.total, 0), withDashcam: rest.reduce((s, t) => s + t.with_dashcam, 0), other: true });
  }
  const departments = dep ? [] : (await db.query(
    `SELECT coalesce(d.name, 'No department / project') AS name, d.id,
            count(*) FILTER (WHERE i.device_type = 'gps')::int AS gps, count(*) FILTER (WHERE i.device_type = 'dashcam')::int AS dashcam
       FROM installations i JOIN assets a ON a.id = i.asset_id LEFT JOIN departments d ON d.id = a.department_id
      WHERE i.removed_at IS NULL GROUP BY d.name, d.id ORDER BY 3 DESC, 1`
  )).rows.map((r) => ({ id: r.id, name: r.name, gps: r.gps, dashcam: r.dashcam }));

  // ---- company-wide: stock available for installation, Public SIMs
  const threshold = await setting("inventory.low_stock_threshold", 80);
  const stockRow = (await db.query(
    `SELECT
       (SELECT count(*)::int FROM devices d WHERE d.device_type = 'gps' AND ${FREE_DEVICE}) AS gps,
       (SELECT count(*)::int FROM devices d WHERE d.device_type = 'dashcam' AND ${FREE_DEVICE}) AS dashcam,
       (SELECT count(*)::int FROM devices d WHERE d.device_type = 'ai_camera' AND ${FREE_DEVICE}) AS ai_camera,
       (SELECT count(*)::int FROM sim_cards s WHERE s.sim_category = 'gps' AND ${FREE_SIM}) AS gps_sims,
       (SELECT count(*)::int FROM sim_cards s WHERE s.sim_category = 'dashcam' AND ${FREE_SIM}) AS dashcam_sims`
  )).rows[0];
  const stock = [
    ["GPS devices", stockRow.gps], ["Dashcams", stockRow.dashcam], ["AI cameras", stockRow.ai_camera],
    ["GPS SIMs (M2MLight)", stockRow.gps_sims], ["Dashcam SIMs (M2MLight)", stockRow.dashcam_sims],
  ].map(([label, n]) => ({ label, available: n, low: n < threshold }));
  const pub = (await cancellation.overview()).stats;

  // ---- technician ranking (approved operations in the period)
  const p = PERIOD_START[period] ? period : "month";
  const ranking = (await db.query(
    `SELECT t.technician_name AS name, count(*)::int AS n
       FROM transactions t LEFT JOIN assets a ON a.id = t.asset_id
      WHERE t.status = 'approved' AND (t.performed_at AT TIME ZONE 'Asia/Riyadh')::date >= ${PERIOD_START[p]}
        AND ($1::uuid IS NULL OR a.department_id = $1)
      GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10`,
    [dep]
  )).rows;

  return {
    departmentId: dep,
    period: p,
    installed: { assets: installed.assets, gps: installed.gps, dashcam: installed.dashcam, aiCameras: installed.ai_cameras, weightSensors: installed.weight_sensors, pwas: installed.pwas },
    pending: { approvals: pending.approvals, returned: pending.returned, fmsWaiting: pending.fms_waiting, fmsOldest: pending.fms_oldest, duplicateDrivers: pending.duplicate_drivers },
    attention: { configuration: { gps: config.gps, dashcam: config.dashcam, installedOnly: Boolean(dep) }, withoutDriver: noDriver.n, usage, offline: offlineTotals },
    offlineByDept,
    // WASL & TGA users only (CR-12 D1): operation cards of 007- trucks and new WASL forms to create.
    wasl: canWasl ? await wasl.dashboardFigures(dep) : null,
    types,
    departments,
    stock: { threshold, items: stock },
    publicSims: {
      stillInstalled: pub.still_installed, waiting: pub.waiting, inPreparation: pub.in_preparation, sent: pub.sent, confirmed: pub.confirmed,
    },
    ranking,
  };
}

// Same rules as the technician form: available, not reserved, not installed.
const FREE_DEVICE = `d.inventory_status = 'available'
  AND NOT EXISTS (SELECT 1 FROM inventory_reservations r WHERE r.device_id = d.id AND r.released_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM installations i WHERE (i.device_id = d.id OR i.ai_camera_id = d.id) AND i.removed_at IS NULL)`;
const FREE_SIM = `s.profile = 'm2mlight' AND s.status = 'available'
  AND NOT EXISTS (SELECT 1 FROM inventory_reservations r WHERE r.sim_card_id = s.id AND r.released_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM installations i WHERE i.sim_card_id = s.id AND i.removed_at IS NULL)`;

/** Sidebar counts, only for what the user may open. */
async function navCounts(principal) {
  const can = (p) => (principal.permissions || []).includes(p);
  const out = {};
  if (can("operations.approve")) {
    out.approvals = (await db.query("SELECT (SELECT count(*) FROM transactions WHERE status = 'pending') + (SELECT count(*) FROM operation_returns WHERE decision IS NULL) AS n")).rows[0].n * 1;
  }
  if (can("fms.confirm")) out.fms = (await db.query("SELECT count(*)::int AS n FROM fms_tasks WHERE status = 'waiting'")).rows[0].n;
  if (can("assets.view")) {
    out.drivers = (await db.query("SELECT count(*)::int AS n FROM (SELECT employee_id FROM driver_assignments WHERE ended_at IS NULL GROUP BY employee_id HAVING count(*) > 1) x")).rows[0].n;
  }
  if (can("inventory.view")) out.offline = await offline.openCount();
  return out;
}

module.exports = { summary, navCounts };
