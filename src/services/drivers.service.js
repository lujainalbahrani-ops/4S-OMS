"use strict";

const db = require("../config/db");
const AppError = require("./../utils/AppError");
const assets = require("./assets.service");

/**
 * Duplicate Drivers · No Driver (CR-11, confirmed 30 Nov 2026).
 *  - Duplicate drivers: employees (badge) currently assigned to more than one asset.
 *    Inspect lists the assets with since / by; Cancel assignment (confirmed, no
 *    reason) ends it there and creates an FMS Updates task. A driver leaves the list
 *    once only one asset remains. Cancel all ends every one of them (one FMS task each).
 *  - No Driver: assets with a GPS installed and no driver, with the last driver
 *    and who removed them.
 */

async function duplicates() {
  const { rows } = await db.query(
    `SELECT e.id AS employee_id, e.badge, e.full_name, a.id AS asset_id, a.asset_no, a.description, a.maker, d.name AS department,
            da.assigned_at, u.display_name AS assigned_by
       FROM driver_assignments da
       JOIN employees e ON e.id = da.employee_id
       JOIN assets a ON a.id = da.asset_id
       LEFT JOIN departments d ON d.id = a.department_id
       LEFT JOIN users u ON u.id = da.assigned_by_user_id
      WHERE da.ended_at IS NULL
        AND da.employee_id IN (SELECT employee_id FROM driver_assignments WHERE ended_at IS NULL GROUP BY employee_id HAVING count(*) > 1)
      ORDER BY e.full_name, e.badge, da.assigned_at`
  );
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.employee_id)) by.set(r.employee_id, { employeeId: r.employee_id, badge: r.badge, fullName: r.full_name, assets: [] });
    by.get(r.employee_id).assets.push({
      assetId: r.asset_id, assetNo: r.asset_no, model: [r.maker, r.description].filter(Boolean).join(" · ") || null,
      department: r.department, since: r.assigned_at, by: r.assigned_by,
    });
  }
  const items = [...by.values()].sort((x, y) => y.assets.length - x.assets.length || x.fullName.localeCompare(y.fullName));
  return { total: items.length, items };
}

async function noDriver({ q, departmentId } = {}) {
  const params = [];
  const where = [
    "EXISTS (SELECT 1 FROM installations i WHERE i.asset_id = a.id AND i.device_type = 'gps' AND i.removed_at IS NULL)",
    "NOT EXISTS (SELECT 1 FROM driver_assignments x WHERE x.asset_id = a.id AND x.ended_at IS NULL)",
  ];
  if (q) {
    params.push(`%${q}%`);
    where.push(`(a.asset_no ILIKE $${params.length} OR a.description ILIKE $${params.length} OR a.maker ILIKE $${params.length} OR d.name ILIKE $${params.length})`);
  }
  if (departmentId) {
    params.push(departmentId);
    where.push(`a.department_id = $${params.length}`);
  }
  const { rows } = await db.query(
    `SELECT a.id, a.asset_no, a.description, a.maker, d.name AS department,
            last.full_name, last.badge, last.ended_at, last.end_reason, last.ended_by
       FROM assets a LEFT JOIN departments d ON d.id = a.department_id
       LEFT JOIN LATERAL (SELECT e.full_name, e.badge, x.ended_at, x.end_reason, u.display_name AS ended_by
                            FROM driver_assignments x JOIN employees e ON e.id = x.employee_id LEFT JOIN users u ON u.id = x.ended_by_user_id
                           WHERE x.asset_id = a.id ORDER BY x.ended_at DESC NULLS LAST LIMIT 1) last ON true
      WHERE ${where.join(" AND ")}
      ORDER BY a.asset_no LIMIT 2000`,
    params
  );
  return {
    total: rows.length,
    items: rows.map((r) => ({
      assetId: r.id, assetNo: r.asset_no, model: [r.maker, r.description].filter(Boolean).join(" · ") || null, department: r.department,
      lastDriver: r.badge ? { fullName: r.full_name, badge: r.badge, endedAt: r.ended_at, endReason: r.end_reason, endedBy: r.ended_by } : null,
    })),
  };
}

/** Cancel one assignment of a duplicate driver (asset → No driver, FMS task created). */
async function cancelAssignment(principal, assetId, requestId) {
  const cur = (await db.query(
    `SELECT e.id, e.full_name, (SELECT count(*)::int FROM driver_assignments y WHERE y.employee_id = e.id AND y.ended_at IS NULL) AS n
       FROM driver_assignments x JOIN employees e ON e.id = x.employee_id WHERE x.asset_id = $1 AND x.ended_at IS NULL`,
    [assetId]
  )).rows[0];
  if (!cur) throw AppError.conflict("This asset has no driver any more.");
  if (cur.n < 2) throw AppError.conflict(`${cur.full_name} is no longer assigned to more than one asset.`);
  await assets.unassignDriver(principal, assetId, requestId, { endReason: "duplicate_cancelled", note: " (duplicate drivers clean-up)" });
  return duplicates();
}

/**
 * Cancel every current assignment of a duplicate driver (each asset → No driver, one FMS task each).
 * assetIds are the assets the user saw in Inspect.
 *
 * All or nothing: one transaction locks the driver, the assets (in id order, so concurrent requests
 * cannot deadlock on them) and the driver's current assignments, checks them against
 * assetIds, then ends each assignment with its audit entry and FMS update. If the assignments changed
 * (before or while this runs) or any step fails, everything is rolled back.
 */
async function cancelAllAssignments(principal, employeeId, assetIds, requestId) {
  await db.withTransaction(async (c) => {
    // Two Cancel all requests for the same driver run one after the other.
    const emp = (await c.query("SELECT full_name FROM employees WHERE id = $1 FOR UPDATE", [employeeId])).rows[0];
    if (!emp) throw AppError.notFound("Driver not found");
    const changed = () => AppError.conflict(`${emp.full_name}'s assignments have changed since you opened this. Close it and inspect again.`);
    const wanted = [...new Set(assetIds)];
    const locked = (await c.query("SELECT id FROM assets WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE", [wanted])).rows.map((r) => r.id);
    if (locked.length !== wanted.length) throw changed();
    // Read after the asset locks: an assignment ended or moved meanwhile is seen here, not missed.
    const current = (await c.query(
      "SELECT asset_id FROM driver_assignments WHERE employee_id = $1 AND ended_at IS NULL ORDER BY asset_id FOR UPDATE",
      [employeeId]
    )).rows.map((r) => r.asset_id);
    if (current.length < 2) throw AppError.conflict(`${emp.full_name} is no longer assigned to more than one asset.`);
    const seen = new Set(wanted);
    if (current.length !== seen.size || current.some((id) => !seen.has(id))) throw changed();
    for (const assetId of current) {
      const ended = await assets.endDriverAssignment(c, principal, assetId, requestId, { endReason: "duplicate_cancelled", note: " (duplicate drivers clean-up)", employeeId });
      if (!ended) throw changed();
    }
  });
  return duplicates();
}

async function counts() {
  const dup = (await db.query("SELECT count(*)::int AS n FROM (SELECT employee_id FROM driver_assignments WHERE ended_at IS NULL GROUP BY employee_id HAVING count(*) > 1) x")).rows[0].n;
  return { duplicates: dup };
}

module.exports = { duplicates, noDriver, cancelAssignment, cancelAllAssignments, counts };
