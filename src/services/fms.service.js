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

/** Create a task inside the caller's transaction. */
async function createTask(c, { type, assetId, transactionId = null, what, before = [], after = [], dispositions = [], actor, notify = true }) {
  const seq = (await c.query("SELECT nextval('fms_task_reference_seq') AS n")).rows[0].n;
  const reference = `FMS-${String(seq).padStart(6, "0")}`;
  const { rows } = await c.query(
    `INSERT INTO fms_tasks (reference, task_type, asset_id, transaction_id, what, before_rows, after_rows, dispositions, triggered_by_label, created_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [reference, type, assetId, transactionId, String(what).slice(0, 500), JSON.stringify(before), JSON.stringify(after), JSON.stringify(dispositions), actor.label, actor.userId]
  );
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
    // While returned: who sent it back and why (CR-5).
    returned: r.ret_at ? { by: r.ret_by, at: r.ret_at, reason: r.ret_reason } : null,
    // Approved GPS / Dashcam operations may be returned to the approver while waiting.
    returnable: r.status === "waiting" && Boolean(r.transaction_id) && /^(gps|dc)_/.test(r.task_type),
  };
}

const FROM = `FROM fms_tasks f JOIN assets a ON a.id = f.asset_id
  LEFT JOIN transactions t ON t.id = f.transaction_id LEFT JOIN users u ON u.id = f.confirmed_by_user_id
  LEFT JOIN users uc ON uc.id = f.cancelled_by_user_id
  LEFT JOIN LATERAL (SELECT r.returned_at AS ret_at, r.reason AS ret_reason, ur.display_name AS ret_by FROM operation_returns r
                       LEFT JOIN users ur ON ur.id = r.returned_by_user_id
                      WHERE r.fms_task_id = f.id AND r.decision IS NULL LIMIT 1) ret ON true`;
const COLS = "f.*, a.asset_no, t.reference AS tx_reference, u.display_name AS confirmed_by, uc.display_name AS cancelled_by, ret.*";

async function list({ status = "waiting", q, page = 1, pageSize = 50 } = {}) {
  const where = [];
  const params = [];
  // Waiting includes the ones returned to the approver (they are not in the FMS yet); All shows everything.
  if (status === "waiting") where.push("f.status IN ('waiting', 'returned')");
  else if (status === "confirmed") where.push("f.status = 'confirmed'");
  else where.push("true");
  if (q) {
    params.push(`%${q}%`);
    where.push(`(a.asset_no ILIKE $${params.length} OR f.what ILIKE $${params.length} OR f.triggered_by_label ILIKE $${params.length} OR u.display_name ILIKE $${params.length} OR f.reference ILIKE $${params.length} OR t.reference ILIKE $${params.length})`);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const total = await db.query(`SELECT count(*)::int AS n ${FROM} ${whereSql}`, params);
  params.push(pageSize, (page - 1) * pageSize);
  const { rows } = await db.query(
    `SELECT ${COLS} ${FROM} ${whereSql}
      ORDER BY ${status === "waiting" ? "f.created_at ASC" : "coalesce(f.confirmed_at, f.cancelled_at, f.created_at) DESC"} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const stats = (await db.query(
    `SELECT count(*) FILTER (WHERE status = 'waiting')::int AS waiting,
            min(created_at) FILTER (WHERE status = 'waiting') AS oldest_waiting,
            count(*) FILTER (WHERE status = 'returned')::int AS returned,
            count(*) FILTER (WHERE status = 'confirmed' AND confirmed_at >= date_trunc('month', now()))::int AS confirmed_this_month
       FROM fms_tasks`
  )).rows[0];
  return { total: total.rows[0].n, page, pageSize, stats, items: rows.map(dto) };
}

async function get(id) {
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
    after: r.after_rows,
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
      throw AppError.conflict({ confirmed: "This FMS update has already been confirmed", returned: "This operation was returned to the approver — wait for the decision", cancelled: "This operation was reversed — nothing to update in the FMS" }[cur.status]);
    }
    await c.query("UPDATE fms_tasks SET status = 'confirmed', confirmed_at = now(), confirmed_by_user_id = $2, confirm_note = $3 WHERE id = $1", [id, principal.userId, n]);
    await audit.record(c, {
      actor: audit.actorOf(principal), action: "fms.confirmed", entityType: "fms_task", entityId: id,
      entityLabel: `${cur.reference} · ${TYPE_LABEL[cur.task_type]} · ${cur.asset_no}`, after: { note: n }, requestId,
    });
  }).then(() => get(id));
}

module.exports = { createTask, list, get, confirm, TYPE_LABEL };
