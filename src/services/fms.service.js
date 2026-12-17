"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");

/**
 * FMS Updates (mockup): approved changes that must also be entered in the
 * external FMS. Tasks come from approved GPS / Dashcam installations,
 * replacements and removals, and from driver and department changes. An
 * Operator confirms each one after updating the FMS; the log keeps who and when.
 */

const TYPE_LABEL = {
  gps_new: "GPS installation", gps_rep: "GPS replacement", gps_rem: "GPS removal",
  dc_new: "Dashcam installation", dc_rep: "Dashcam replacement", dc_rem: "Dashcam removal",
  driver: "Driver change", dept: "Department / project change", asset_linked: "New asset linked to BQ FLEET",
};

/**
 * Driver changes (17 Dec 2026): only the latest one of an asset waits. Earlier waiting driver updates
 * are superseded, and the new one keeps the Before of the oldest of them (what the FMS still shows).
 * When that Before equals the new After, the changes cancel out: all are superseded and no task is made.
 * Returns the new Before and What, or null when nothing is left to enter in the FMS.
 */
async function supersedeWaitingDriver(c, assetId, { what, before, after }) {
  const waiting = (await c.query(
    "SELECT id, before_rows FROM fms_tasks WHERE asset_id = $1 AND task_type = 'driver' AND status = 'waiting' ORDER BY created_at, reference FOR UPDATE",
    [assetId]
  )).rows;
  if (!waiting.length) return { what, before, replaced: [] };
  const first = waiting[0].before_rows;
  const firstValue = first && first[0] ? first[0][1] : null;
  const newValue = after && after[0] ? after[0][1] : null;
  const ids = waiting.map((w) => w.id);
  if (firstValue !== null && firstValue === newValue) {
    await c.query("UPDATE fms_tasks SET status = 'superseded', superseded_at = now() WHERE id = ANY($1::uuid[])", [ids]);
    return null;
  }
  const arrow = String(what).indexOf(" → ");
  return { what: firstValue !== null && arrow !== -1 ? firstValue + String(what).slice(arrow) : what, before: firstValue !== null ? first : before, replaced: ids };
}

/** Create a task inside the caller's transaction. A driver task may replace waiting ones (null: nothing to enter). */
async function createTask(c, { type, assetId, transactionId = null, what, before = [], after = [], dispositions = [], actor, notify = true }) {
  let superseded = [];
  if (type === "driver") {
    const merged = await supersedeWaitingDriver(c, assetId, { what, before, after });
    if (!merged) return null;
    ({ what, before } = merged);
    superseded = merged.replaced;
  }
  const seq = (await c.query("SELECT nextval('fms_task_reference_seq') AS n")).rows[0].n;
  const reference = `FMS-${String(seq).padStart(6, "0")}`;
  const { rows } = await c.query(
    `INSERT INTO fms_tasks (reference, task_type, asset_id, transaction_id, what, before_rows, after_rows, dispositions, triggered_by_label, created_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [reference, type, assetId, transactionId, String(what).slice(0, 500), JSON.stringify(before), JSON.stringify(after), JSON.stringify(dispositions), actor.label, actor.userId]
  );
  if (superseded.length) {
    await c.query("UPDATE fms_tasks SET status = 'superseded', superseded_at = now(), superseded_by_task_id = $2 WHERE id = ANY($1::uuid[])", [superseded, rows[0].id]);
  }
  // Bell: Operators (fms.confirm) have an FMS update to enter.
  if (notify) {
    const assetNo = (await c.query("SELECT asset_no FROM assets WHERE id = $1", [assetId])).rows[0].asset_no;
    await require("./alerts.service").fmsTask(c, { id: rows[0].id, reference, assetNo, typeLabel: TYPE_LABEL[type] || type, what: String(what).slice(0, 300) });
  }
  return { id: rows[0].id, reference };
}

function dto(r) {
  return {
    id: r.id,
    reference: r.reference,
    type: r.task_type,
    typeLabel: TYPE_LABEL[r.task_type],
    category: /^gps/.test(r.task_type) ? "gps" : /^dc/.test(r.task_type) ? "dashcam" : "asset",
    assetId: r.asset_id,
    assetNo: r.asset_no,
    transactionId: r.transaction_id,
    transactionReference: r.tx_reference,
    what: r.what,
    triggeredBy: r.triggered_by_label,
    createdAt: r.created_at,
    status: r.status,
    confirmedAt: r.confirmed_at,
    confirmedBy: r.confirmed_by,
    confirmNote: r.confirm_note,
    cancelledAt: r.cancelled_at,
    cancelledBy: r.cancelled_by,
    // Superseded: a newer driver change replaced it (supersededBy, its reference) or undid it (null).
    supersededAt: r.superseded_at,
    supersededBy: r.superseded_by_ref || null,
    // While returned: who sent it back and why (CR-5).
    returned: r.ret_at ? { by: r.ret_by, at: r.ret_at, reason: r.ret_reason } : null,
    // Approved GPS / Dashcam operations may be returned to the approver while waiting.
    returnable: r.status === "waiting" && Boolean(r.transaction_id) && /^(gps|dc)_/.test(r.task_type),
  };
}

const FROM = `FROM fms_tasks f JOIN assets a ON a.id = f.asset_id
  LEFT JOIN transactions t ON t.id = f.transaction_id LEFT JOIN users u ON u.id = f.confirmed_by_user_id
  LEFT JOIN users uc ON uc.id = f.cancelled_by_user_id
  LEFT JOIN fms_tasks fs ON fs.id = f.superseded_by_task_id
  LEFT JOIN LATERAL (SELECT r.returned_at AS ret_at, r.reason AS ret_reason, ur.display_name AS ret_by FROM operation_returns r
                       LEFT JOIN users ur ON ur.id = r.returned_by_user_id
                      WHERE r.fms_task_id = f.id AND r.decision IS NULL LIMIT 1) ret ON true`;
const COLS = "f.*, a.asset_no, t.reference AS tx_reference, u.display_name AS confirmed_by, uc.display_name AS cancelled_by, fs.reference AS superseded_by_ref, ret.*";

// Filter by kind (13 Dec 2026): installations are the GPS / Dashcam operations approved in Approvals.
const KIND_SQL = {
  installation: "f.task_type IN ('gps_new', 'gps_rep', 'gps_rem', 'dc_new', 'dc_rep', 'dc_rem')",
  driver: "f.task_type = 'driver'",
  department: "f.task_type = 'dept'",
};

async function list({ status = "waiting", kind = null, q, page = 1, pageSize = 50 } = {}) {
  const where = [];
  const params = [];
  // Waiting includes the ones returned to the approver (they are not in the FMS yet); All shows everything.
  if (status === "waiting") where.push("f.status IN ('waiting', 'returned')");
  else if (status === "confirmed") where.push("f.status = 'confirmed'");
  else where.push("true");
  if (KIND_SQL[kind]) where.push(KIND_SQL[kind]);
  if (q) {
    params.push(`%${q}%`);
    where.push(`(a.asset_no ILIKE $${params.length} OR f.what ILIKE $${params.length} OR f.triggered_by_label ILIKE $${params.length} OR u.display_name ILIKE $${params.length} OR f.reference ILIKE $${params.length} OR t.reference ILIKE $${params.length})`);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const total = await db.query(`SELECT count(*)::int AS n ${FROM} ${whereSql}`, params);
  params.push(pageSize, (page - 1) * pageSize);
  const { rows } = await db.query(
    `SELECT ${COLS} ${FROM} ${whereSql}
      ORDER BY coalesce(f.confirmed_at, f.cancelled_at, f.superseded_at, f.created_at) DESC, f.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const stats = (await db.query(
    `SELECT count(*) FILTER (WHERE status = 'waiting')::int AS waiting,
            min(created_at) FILTER (WHERE status = 'waiting') AS oldest_waiting,
            count(*) FILTER (WHERE status = 'returned')::int AS returned,
            count(*) FILTER (WHERE status = 'confirmed' AND confirmed_at >= date_trunc('month', now()))::int AS confirmed_this_month,
            count(*) FILTER (WHERE status IN ('waiting', 'returned') AND ${KIND_SQL.installation})::int AS waiting_installation,
            count(*) FILTER (WHERE status IN ('waiting', 'returned') AND ${KIND_SQL.driver})::int AS waiting_driver,
            count(*) FILTER (WHERE status IN ('waiting', 'returned') AND ${KIND_SQL.department})::int AS waiting_department
       FROM fms_tasks f`
  )).rows[0];
  return { total: total.rows[0].n, page, pageSize, stats, items: rows.map(dto) };
}

const maskTail = (v, keep = 4) => (v ? `${"•".repeat(Math.max(0, String(v).length - keep))}${String(v).slice(-keep)}` : "");

/**
 * Driver change: the new driver's full details to enter in the FMS (13 Dec 2026): Badge, Name, ID and
 * Phone, looked up from the employee list by the badge in "Name (BADGE)". ID and phone are personal data:
 * shown in full to those who enter it in the FMS (fms.confirm) or may see it anyway (employees.personal),
 * masked to the others.
 */
async function driverRows(rows, principal) {
  const perms = (principal && principal.permissions) || [];
  const full = perms.includes("fms.confirm") || perms.includes("employees.personal");
  const out = [];
  for (const row of rows || []) {
    const m = row[0] === "Driver" && /^(.*) \(([0-9A-Za-z-]{1,20})\)$/.exec(String(row[1] || ""));
    const e = m && (await db.query("SELECT badge, full_name, id_number, mobile FROM employees WHERE badge = $1", [m[2]])).rows[0];
    if (!e) {
      out.push(row);
      continue;
    }
    out.push(["Badge", e.badge], ["Name", e.full_name], ["ID number", (full ? e.id_number : maskTail(e.id_number)) || "—"], ["Phone", (full ? e.mobile : maskTail(e.mobile)) || "—"]);
  }
  return out;
}

async function get(id, principal) {
  const { rows } = await db.query(
    `SELECT ${COLS}, t.technician_name, t.performed_at, t.notes,
            (SELECT count(*)::int FROM attachments x WHERE x.transaction_id = f.transaction_id) AS photo_count
       ${FROM} WHERE f.id = $1`,
    [id]
  );
  const r = rows[0];
  if (!r) throw AppError.notFound("FMS task not found");
  return {
    ...dto(r),
    before: r.before_rows,
    after: r.task_type === "driver" ? await driverRows(r.after_rows, principal) : r.after_rows,
    dispositions: r.dispositions,
    technician: r.technician_name || null,
    performedAt: r.performed_at || null,
    notes: r.notes || null,
    photos: r.photo_count || 0,
  };
}

async function confirm(principal, id, { note }, requestId) {
  const n = String(note ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || null;
  return db.withTransaction(async (c) => {
    const cur = (await c.query("SELECT f.id, f.status, f.reference, f.task_type, a.asset_no FROM fms_tasks f JOIN assets a ON a.id = f.asset_id WHERE f.id = $1 FOR UPDATE OF f", [id])).rows[0];
    if (!cur) throw AppError.notFound("FMS task not found");
    if (cur.status !== "waiting") {
      throw AppError.conflict({ confirmed: "This FMS update has already been confirmed", returned: "This operation was returned to the approver — wait for the decision", cancelled: "This operation was reversed — nothing to update in the FMS", superseded: "A newer driver change replaced this FMS update — confirm the newest one" }[cur.status]);
    }
    await c.query("UPDATE fms_tasks SET status = 'confirmed', confirmed_at = now(), confirmed_by_user_id = $2, confirm_note = $3 WHERE id = $1", [id, principal.userId, n]);
    await audit.record(c, {
      actor: audit.actorOf(principal), action: "fms.confirmed", entityType: "fms_task", entityId: id,
      entityLabel: `${cur.reference} · ${TYPE_LABEL[cur.task_type]} · ${cur.asset_no}`, after: { note: n }, requestId,
    });
  }).then(() => get(id));
}

module.exports = { createTask, list, get, confirm, TYPE_LABEL };
