"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const notifications = require("./notifications.service");
const fms = require("./fms.service");
const tx = require("./transactions.service");

/**
 * Return to Approval (CR-5, design approved 30 Nov 2026).
 *
 * 1. In FMS Updates an Operator returns an approved GPS / Dashcam installation,
 *    replacement or removal with a reason, while its FMS task is still Waiting.
 *    Nothing changes on the asset; the FMS task shows "Returned to approver".
 * 2. On Approvals → Returned by Operator the approver either:
 *    - reverses it: only when nothing newer has used the asset, devices or SIMs.
 *      In one step the rows the approval opened are closed, the rows it closed are
 *      restored as new rows, device and SIM statuses go back, the selected items are
 *      reserved again, the FMS task is cancelled and the operation is back in
 *      Waiting for review (approve it again, corrected, or reject it);
 *    - keeps it: the request is closed with a note and the FMS task waits again.
 * Nothing is deleted: the history shows approved → returned → reversed / kept.
 */

const RETURNABLE = new Set(["gps_new", "gps_rep", "gps_rem", "dc_new", "dc_rep", "dc_rem"]);
const DEVICE_STATUS = { available: "Available stock", reserved: "Reserved", installed: "Installed", maintenance: "Maintenance", defective: "Defective", retired: "Retired" };
const SIM_STATUS = { available: "Available", defective: "Defective", public: "Public", private: "Private" };

function cleanText(v, max = 300) {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Operator: send an approved operation back to the approver (FMS Updates → Return to Approval). */
async function returnTask(principal, fmsTaskId, { reason }, requestId) {
  const why = cleanText(reason);
  if (why.length < 3) throw AppError.validation([{ field: "reason", message: "Say what is wrong (at least 3 characters)." }]);
  await db.withTransaction(async (c) => {
    const f = (await c.query("SELECT f.*, a.asset_no FROM fms_tasks f JOIN assets a ON a.id = f.asset_id WHERE f.id = $1 FOR UPDATE OF f", [fmsTaskId])).rows[0];
    if (!f) throw AppError.notFound("FMS task not found");
    if (!RETURNABLE.has(f.task_type) || !f.transaction_id) {
      throw AppError.conflict("Only approved GPS / Dashcam installations, replacements and removals can be returned to approval. Correct driver and department changes on the asset profile.");
    }
    if (f.status !== "waiting") throw AppError.conflict(f.status === "returned" ? "This operation was already returned to the approver." : `This FMS update is ${f.status} — it can no longer be returned.`);
    const t = (await c.query("SELECT id, reference, status, decided_at, decided_by_user_id FROM transactions WHERE id = $1 FOR UPDATE", [f.transaction_id])).rows[0];
    if (!t || t.status !== "approved") throw AppError.conflict("The operation is no longer approved.");
    const { rows } = await c.query(
      `INSERT INTO operation_returns (transaction_id, fms_task_id, returned_by_user_id, reason, approved_at, approved_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [t.id, f.id, principal.userId, why, t.decided_at, t.decided_by_user_id]
    );
    await c.query("UPDATE fms_tasks SET status = 'returned' WHERE id = $1", [f.id]);
    await audit.record(c, {
      actor: audit.actorOf(principal), action: "operation.returned", entityType: "transaction", entityId: t.id, entityLabel: t.reference,
      reason: why, after: { fmsTask: f.reference, asset: f.asset_no, returnId: rows[0].id }, requestId,
    });
    await notifications.create(c, {
      type: "operation.returned", permission: "operations.approve", link: "/admin/approvals.html?tab=returned", entityType: "transaction", entityId: t.id,
      title: `Returned to approval: ${t.reference} · ${f.asset_no}`, body: `${audit.actorOf(principal).label}: “${why}”`,
    });
  });
  return fms.get(fmsTaskId);
}

const RETURN_SELECT = `
  SELECT r.*, f.reference AS fms_reference, f.task_type, f.what, f.before_rows, f.after_rows, f.dispositions,
         t.reference AS tx_reference, t.technician_name, t.performed_at, t.notes, t.asset_id, a.asset_no,
         ur.display_name AS returned_by, ua.display_name AS approved_by, ud.display_name AS decided_by
    FROM operation_returns r
    JOIN fms_tasks f ON f.id = r.fms_task_id
    JOIN transactions t ON t.id = r.transaction_id
    LEFT JOIN assets a ON a.id = t.asset_id
    LEFT JOIN users ur ON ur.id = r.returned_by_user_id
    LEFT JOIN users ua ON ua.id = r.approved_by_user_id
    LEFT JOIN users ud ON ud.id = r.decided_by_user_id`;

function returnDto(r) {
  return {
    id: r.id,
    transactionId: r.transaction_id,
    transactionReference: r.tx_reference,
    fmsTaskId: r.fms_task_id,
    fmsReference: r.fms_reference,
    type: r.task_type,
    typeLabel: fms.TYPE_LABEL[r.task_type],
    category: /^gps/.test(r.task_type) ? "gps" : "dashcam",
    assetId: r.asset_id,
    assetNo: r.asset_no,
    what: r.what,
    before: r.before_rows,
    after: r.after_rows,
    dispositions: r.dispositions,
    technician: r.technician_name,
    performedAt: r.performed_at,
    notes: r.notes,
    approvedAt: r.approved_at,
    approvedBy: r.approved_by,
    returnedBy: r.returned_by,
    returnedAt: r.returned_at,
    reason: r.reason,
    decision: r.decision,
    decidedBy: r.decided_by,
    decidedAt: r.decided_at,
    decisionNote: r.decision_note,
  };
}

/** Open return requests (Approvals → Returned by Operator), oldest first. */
async function listOpen() {
  const { rows } = await db.query(`${RETURN_SELECT} WHERE r.decision IS NULL ORDER BY r.returned_at ASC`);
  return { total: rows.length, items: rows.map(returnDto) };
}

async function lockOpen(c, id) {
  const r = (await c.query("SELECT * FROM operation_returns WHERE id = $1 FOR UPDATE", [id])).rows[0];
  if (!r) throw AppError.notFound("Return request not found");
  if (r.decision) throw AppError.conflict(`This return request was already ${r.decision === "kept" ? "closed (kept as approved)" : "reversed"}.`);
  return r;
}

/** Approver: keep the operation as approved; the FMS task waits again. */
async function keep(principal, id, { note }, requestId) {
  const n = cleanText(note) || null;
  await db.withTransaction(async (c) => {
    const r = await lockOpen(c, id);
    const t = (await c.query("SELECT reference FROM transactions WHERE id = $1", [r.transaction_id])).rows[0];
    await c.query("UPDATE operation_returns SET decision = 'kept', decided_by_user_id = $2, decided_at = now(), decision_note = $3 WHERE id = $1", [id, principal.userId, n]);
    await c.query("UPDATE fms_tasks SET status = 'waiting' WHERE id = $1 AND status = 'returned'", [r.fms_task_id]);
    await audit.record(c, {
      actor: audit.actorOf(principal), action: "operation.return_kept", entityType: "transaction", entityId: r.transaction_id, entityLabel: t.reference,
      reason: n, after: { returnedReason: r.reason }, requestId,
    });
  });
  return returnDto((await db.query(`${RETURN_SELECT} WHERE r.id = $1`, [id])).rows[0]);
}

/** What stops a reversal, in words; empty when it can go ahead. */
async function blockers(c, t, applied) {
  const out = [];
  const later = (await c.query(
    `SELECT reference, status, category, operation FROM transactions
      WHERE asset_id = $1 AND id <> $2 AND (status = 'pending' OR (status = 'approved' AND decided_at > $3))
      ORDER BY submitted_at LIMIT 3`,
    [t.asset_id, t.id, t.decided_at]
  )).rows;
  later.forEach((o) => out.push(`A newer operation exists for this asset: ${o.reference} · ${tx.opLabel(o.category, o.operation)} (${tx.CAT_LABEL[o.category]}, ${o.status === "pending" ? "waiting for review" : "approved"}).`));

  const opened = (await c.query("SELECT i.id, i.removed_at, d.imei FROM installations i JOIN devices d ON d.id = i.device_id WHERE i.id = ANY($1::uuid[])", [applied.opened])).rows;
  opened.filter((i) => i.removed_at).forEach((i) => out.push(`The installation of ${i.imei} made by this approval has since been closed.`));

  const devs = (await c.query("SELECT id, device_type, imei, serial_number, inventory_status FROM devices WHERE id = ANY($1::uuid[])", [applied.devices.map((d) => d.id)])).rows;
  const devById = new Map(devs.map((d) => [d.id, d]));
  applied.devices.forEach((ch) => {
    const d = devById.get(ch.id);
    if (d && d.inventory_status !== ch.to) {
      out.push(`${d.device_type === "ai_camera" ? `AI camera ${d.serial_number}` : `${d.device_type === "gps" ? "GPS" : "Dashcam"} ${d.imei}`} is now ${DEVICE_STATUS[d.inventory_status]} (the approval set it to ${DEVICE_STATUS[ch.to]}).`);
    }
  });
  const sims = (await c.query("SELECT id, iccid, status FROM sim_cards WHERE id = ANY($1::uuid[])", [applied.sims.map((s) => s.id)])).rows;
  const simById = new Map(sims.map((s) => [s.id, s]));
  applied.sims.forEach((ch) => {
    const s = simById.get(ch.id);
    if (s && s.status !== ch.to) out.push(`SIM ${s.iccid} is now ${SIM_STATUS[s.status]} (the approval set it to ${SIM_STATUS[ch.to]}).`);
  });

  // The items of the installations to restore must not be installed or reserved anywhere else now.
  const restore = (await c.query("SELECT device_id, sim_card_id, ai_camera_id FROM installations WHERE id = ANY($1::uuid[])", [applied.closed])).rows;
  const devIds = restore.flatMap((r) => [r.device_id, r.ai_camera_id]).filter(Boolean);
  const simIds = restore.map((r) => r.sim_card_id).filter(Boolean);
  if (devIds.length || simIds.length) {
    const busy = (await c.query(
      `SELECT a.asset_no, coalesce(d.imei, d.serial_number) AS device, s.iccid
         FROM installations i JOIN assets a ON a.id = i.asset_id
         LEFT JOIN devices d ON d.id = ANY($1::uuid[]) AND (d.id = i.device_id OR d.id = i.ai_camera_id)
         LEFT JOIN sim_cards s ON s.id = ANY($2::uuid[]) AND s.id = i.sim_card_id
        WHERE i.removed_at IS NULL AND NOT (i.id = ANY($3::uuid[])) AND (d.id IS NOT NULL OR s.id IS NOT NULL)`,
      [devIds, simIds, applied.opened]
    )).rows;
    busy.forEach((b) => out.push(`${b.device ? `Device ${b.device}` : `SIM ${b.iccid}`} is installed on ${b.asset_no} now.`));
    const held = (await c.query(
      `SELECT x.reference, coalesce(d.imei, d.serial_number) AS device, s.iccid FROM inventory_reservations r JOIN transactions x ON x.id = r.transaction_id
         LEFT JOIN devices d ON d.id = r.device_id LEFT JOIN sim_cards s ON s.id = r.sim_card_id
        WHERE r.released_at IS NULL AND (r.device_id = ANY($1::uuid[]) OR r.sim_card_id = ANY($2::uuid[]))`,
      [devIds, simIds]
    )).rows;
    held.forEach((h) => out.push(`${h.device ? `Device ${h.device}` : `SIM ${h.iccid}`} is reserved by ${h.reference}.`));
  }
  return [...new Set(out)];
}

/** Approver: reverse the approval; the operation goes back to Waiting for review. */
async function reverse(principal, id, { note }, requestId) {
  const n = cleanText(note) || null;
  await db.withTransaction(async (c) => {
    const r = await lockOpen(c, id);
    const t = (await c.query("SELECT * FROM transactions WHERE id = $1 FOR UPDATE", [r.transaction_id])).rows[0];
    if (t.status !== "approved") throw AppError.conflict("The operation is no longer approved.");
    const applied = t.applied_changes;
    if (!applied) throw AppError.conflict("This operation was approved before reversals were recorded, so it cannot be reversed. Correct it with a new operation.");
    await c.query("SELECT id FROM assets WHERE id = $1 FOR UPDATE", [t.asset_id]);
    const blocks = await blockers(c, t, applied);
    if (blocks.length) {
      throw new AppError(409, "REVERSAL_BLOCKED", "Cannot reverse: something newer has used this asset or its items. Correct the mistake with a new operation instead.", { details: blocks.map((message) => ({ field: "reversal", message })) });
    }
    const today = (await c.query("SELECT (now() AT TIME ZONE 'Asia/Riyadh')::date AS d")).rows[0].d;

    // 1. Close what the approval installed; restore what it removed (as new rows: history is never rewritten).
    if (applied.opened.length) {
      await c.query(
        `UPDATE installations SET removed_at = now(), removed_on = $2, removed_by_user_id = $3, removal_source = 'reversal', removal_reason = $4, updated_at = now()
          WHERE id = ANY($1::uuid[]) AND removed_at IS NULL`,
        [applied.opened, today, principal.userId, `Approval of ${t.reference} reversed`]
      );
    }
    if (applied.closed.length) {
      await c.query(
        `INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, ai_camera_id, installed_on, technician_name, source, import_batch_id,
                                    installed_by_transaction_id, created_by_user_id, restored_from_id)
         SELECT asset_id, device_type, device_id, sim_card_id, ai_camera_id, installed_on, technician_name, source, import_batch_id,
                installed_by_transaction_id, $2, id
           FROM installations WHERE id = ANY($1::uuid[])`,
        [applied.closed, principal.userId]
      );
    }
    // 2. Statuses back to what they were (newest change first).
    for (const ch of [...applied.devices].reverse()) {
      await c.query("UPDATE devices SET inventory_status = $2, status_changed_at = now(), updated_at = now() WHERE id = $1", [ch.id, ch.from]);
    }
    for (const ch of [...applied.sims].reverse()) {
      await c.query("UPDATE sim_cards SET status = $2, status_changed_at = now(), updated_at = now() WHERE id = $1", [ch.id, ch.from]);
    }
    for (const ch of applied.configured || []) {
      await c.query("UPDATE devices SET configuration_status = $2, updated_at = now() WHERE id = $1", [ch.id, ch.from]);
    }
    // 3. The items the technician selected are reserved again.
    await c.query(
      `INSERT INTO inventory_reservations (transaction_id, device_id, sim_card_id)
       SELECT transaction_id, device_id, sim_card_id FROM inventory_reservations
        WHERE transaction_id = $1 AND release_reason = 'approved'
          AND released_at = (SELECT max(released_at) FROM inventory_reservations WHERE transaction_id = $1 AND release_reason = 'approved')`,
      [t.id]
    );
    // 4. The operation waits for review again; the FMS task is cancelled.
    await c.query("UPDATE transactions SET status = 'pending', decided_at = NULL, decided_by_user_id = NULL, decision_reason = NULL, applied_changes = NULL WHERE id = $1", [t.id]);
    await c.query("UPDATE fms_tasks SET status = 'cancelled', cancelled_at = now(), cancelled_by_user_id = $2 WHERE id = $1", [r.fms_task_id, principal.userId]);
    await c.query(
      "UPDATE operation_returns SET decision = 'reversed', decided_by_user_id = $2, decided_at = now(), decision_note = $3, reversal = $4 WHERE id = $1",
      [id, principal.userId, n, JSON.stringify(applied)]
    );
    await audit.record(c, {
      actor: audit.actorOf(principal), action: "operation.reversed", entityType: "transaction", entityId: t.id, entityLabel: t.reference,
      reason: n, after: { returnedReason: r.reason, installationsClosed: applied.opened.length, installationsRestored: applied.closed.length, devices: applied.devices.length, sims: applied.sims.length }, requestId,
    });
  });
  return returnDto((await db.query(`${RETURN_SELECT} WHERE r.id = $1`, [id])).rows[0]);
}

/** Return history of one operation (newest first), for the Approvals detail. */
async function forTransaction(transactionId) {
  const { rows } = await db.query(`${RETURN_SELECT} WHERE r.transaction_id = $1 ORDER BY r.returned_at DESC`, [transactionId]);
  return rows.map(returnDto);
}

module.exports = { returnTask, listOpen, keep, reverse, forTransaction, RETURNABLE };
