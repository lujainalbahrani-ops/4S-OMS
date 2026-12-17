"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");

/**
 * Submitted operations for administrators (mockup "Approvals": queue + detail).
 * Sprint 3 shows them read-only; Approve / Reject arrive in Sprint 4.
 * The detail shows the asset as it was when the technician submitted (before)
 * and what approval would change (after), the dispositions, photos and notes.
 */

const CAT_LABEL = { gps: "GPS", dashcam: "Dashcam", weight_sensor: "Weight sensor", pwas: "PWAS" };
const OP_LABEL = { new: "New installation", sim: "SIM replacement", dev: "Device replacement", rem: "Removal", cfg: "Configuration", mnt: "Maintenance", ai: "Replace AI camera" };
const GOES_TO = { available: "Available stock", maintenance: "Maintenance", defective: "Defective" };
const SIM_TO = { available: "Available", defective: "Defective", public: "Public" };
const { REMOVAL_REASONS } = require("./technicianForm.service");
/** "Sold asset", or "Other: <typed reason>"; null when no reason was given (removals sent before 9 Dec 2026). */
const removalReasonText = (r) => (r.removal_reason ? REMOVAL_REASONS[r.removal_reason] + (r.removal_reason === "other" && r.removal_reason_other ? `: ${r.removal_reason_other}` : "") : null);

function opLabel(cat, op) {
  if (cat === "weight_sensor" && op === "new") return "Installation";
  if (cat === "pwas" && op !== "mnt") return op === "new" ? "Install" : "Remove";
  return OP_LABEL[op];
}

/**
 * Recorded at once without approval: Maintenance (it changes nothing on the asset, decision 5 Dec 2026)
 * and a PWAS Install on an existing asset (decision 17 Dec 2026).
 */
const recordedWithoutApproval = (r) => r.status === "approved" && !r.decided_by_user_id && (r.operation === "mnt" || (r.category === "pwas" && r.operation === "new"));

const SELECT = `
  SELECT t.*, a.asset_no, a.description, a.maker,
         nd.imei AS new_imei, nd.serial_number AS new_serial, nd.configuration_status AS new_cfg,
         ns.iccid AS new_iccid, ns.msisdn AS new_msisdn,
         na.serial_number AS new_ai_serial,
         (SELECT count(*)::int FROM attachments x WHERE x.transaction_id = t.id) AS photo_count,
         du.display_name AS decided_by_name,
         (SELECT f.reference FROM fms_tasks f WHERE f.transaction_id = t.id AND f.status <> 'cancelled' ORDER BY f.created_at DESC LIMIT 1) AS fms_reference,
         EXISTS (SELECT 1 FROM operation_returns r WHERE r.transaction_id = t.id AND r.decision IS NULL) AS is_returned,
         EXISTS (SELECT 1 FROM operation_returns r WHERE r.transaction_id = t.id AND r.decision = 'reversed') AS was_reversed
    FROM transactions t
    LEFT JOIN users du ON du.id = t.decided_by_user_id
    LEFT JOIN assets a ON a.id = t.asset_id
    LEFT JOIN devices nd ON nd.id = t.new_device_id
    LEFT JOIN sim_cards ns ON ns.id = t.new_sim_card_id
    LEFT JOIN devices na ON na.id = t.new_ai_camera_id`;

function summary(r) {
  return {
    id: r.id,
    reference: r.reference,
    status: r.status,
    category: r.category,
    categoryLabel: CAT_LABEL[r.category],
    operation: r.operation,
    operationLabel: opLabel(r.category, r.operation),
    assetNo: r.asset_no || r.new_asset_no,
    // Added by the technician: still in the columns while pending, in the snapshot once approved.
    newAsset: Boolean(r.new_asset_no || (r.before_state && r.before_state.newAsset)),
    technician: r.technician_name,
    submittedAt: r.submitted_at,
    performedAt: r.performed_at,
    // Recorded on the phone without signal and sent later (offline mode).
    capturedOffline: Boolean(r.captured_offline),
    photos: r.photo_count,
    // Returned by an Operator and waiting for the approver's decision / reversed at least once (CR-5).
    returned: Boolean(r.is_returned),
    reversed: Boolean(r.was_reversed),
    recordedWithoutApproval: recordedWithoutApproval(r),
    removalReason: removalReasonText(r),
  };
}

async function list({ status = "pending", q, page = 1, pageSize = 50 } = {}) {
  const where = ["t.status = $1"];
  const params = [status];
  if (q) {
    params.push(`%${q}%`);
    where.push(`(t.reference ILIKE $${params.length} OR a.asset_no ILIKE $${params.length} OR t.new_asset_no ILIKE $${params.length} OR t.technician_name ILIKE $${params.length})`);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const total = await db.query(`SELECT count(*)::int AS n FROM transactions t LEFT JOIN assets a ON a.id = t.asset_id ${whereSql}`, params);
  params.push(pageSize, (page - 1) * pageSize);
  // Oldest first, as in the mockup's review queue.
  const { rows } = await db.query(`${SELECT} ${whereSql} ORDER BY t.submitted_at ${status === "pending" ? "ASC" : "DESC"} LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  const counts = await db.query("SELECT status, count(*)::int AS n FROM transactions GROUP BY status");
  const byStatus = { pending: 0, approved: 0, rejected: 0 };
  counts.rows.forEach((c) => { byStatus[c.status] = c.n; });
  byStatus.returned = (await db.query("SELECT count(*)::int AS n FROM operation_returns WHERE decision IS NULL")).rows[0].n;
  byStatus.awaitingBq = (await db.query("SELECT count(*)::int AS n FROM assets WHERE origin = 'technician' AND bq_link_status IN ('awaiting', 'needs_decision')")).rows[0].n;
  return { total: total.rows[0].n, page, pageSize, counts: byStatus, items: rows.map(summary) };
}

/** Before / after rows for the detail, from the snapshot taken at submission. */
function compare(r) {
  const b = r.before_state || {};
  const cat = r.category;
  const op = r.operation;
  const before = [];
  const after = [];
  if (cat === "weight_sensor") {
    before.push(["Weight sensor", b.weightSensor ? "Installed" : "Not installed"]);
    after.push(["Weight sensor", op === "new" ? "Installed (on approval)" : op === "rem" ? "Not installed (on approval)" : "Maintenance recorded — nothing changes"]);
    return { before, after };
  }
  if (cat === "pwas") {
    before.push(["PWAS", b.pwas ? `Installed · ${b.pwas.model}` : "Not installed"]);
    after.push(["PWAS", op === "new" ? `Installed · ${r.pwas_model}${recordedWithoutApproval(r) ? "" : " (on approval)"}` : op === "rem" ? "Not installed (on approval)" : "Maintenance recorded — nothing changes"]);
    return { before, after };
  }
  const cur = b[cat];
  const simText = (iccid, msisdn) => (iccid ? `${iccid}${msisdn ? ` · ${msisdn}` : ""}` : "No SIM recorded");
  if (cur) {
    before.push(["Device IMEI", cur.imei]);
    if (cat === "dashcam") before.push(["Serial", cur.serialNumber || "To review"]);
    before.push(["Configuration", cur.configured ? "Configured" : "Requires configuration"]);
    before.push(["SIM ICCID", cur.sim ? simText(cur.sim.iccid, cur.sim.msisdn) : "No SIM recorded"]);
    if (cur.aiCamera) before.push(["AI camera", cur.aiCamera]);
  }
  const newDevice = () => after.push(["Device IMEI", r.new_imei], ...(cat === "dashcam" && r.new_serial ? [["Serial", r.new_serial]] : []), ["Configuration", r.new_cfg === "configured" ? "Configured" : "Requires configuration"]);
  if (op === "new") {
    newDevice();
    after.push(["SIM ICCID", simText(r.new_iccid, r.new_msisdn)]);
    if (cat === "dashcam") after.push(["AI camera", r.new_ai_serial || "None"]);
  } else if (op === "sim") {
    after.push(["Device IMEI", `${cur.imei} (unchanged)`], ["SIM ICCID", simText(r.new_iccid, r.new_msisdn)]);
  } else if (op === "dev") {
    newDevice();
    after.push(["SIM ICCID", simText(r.new_iccid, r.new_msisdn)]);
    if (cur && cur.aiCamera) after.push(["AI camera", `${cur.aiCamera} (unchanged)`]);
  } else if (op === "rem") {
    after.push(["Asset", `No ${CAT_LABEL[cat]}${cat === "dashcam" && cur && cur.aiCamera ? " and no AI camera" : ""} after approval`]);
  } else if (op === "cfg") {
    after.push(["Device IMEI", `${cur.imei} (unchanged)`], ["Configuration", "Configured (on approval)"]);
  } else if (op === "mnt") {
    after.push(["Maintenance", "Work recorded — nothing changes"]);
  } else if (op === "ai") {
    after.push(["AI camera", r.new_ai_serial]);
  }
  return { before, after };
}

async function get(id) {
  const { rows } = await db.query(`${SELECT} WHERE t.id = $1`, [id]);
  const r = rows[0];
  if (!r) throw AppError.notFound("Operation not found");
  const photos = await db.query("SELECT id, mime_type, size_bytes FROM attachments WHERE transaction_id = $1 ORDER BY created_at, id", [id]);
  const returns = await db.query(
    `SELECT r.reason, r.returned_at, r.decision, r.decided_at, r.decision_note, ur.display_name AS returned_by, ud.display_name AS decided_by, ua.display_name AS approved_by, r.approved_at
       FROM operation_returns r LEFT JOIN users ur ON ur.id = r.returned_by_user_id LEFT JOIN users ud ON ud.id = r.decided_by_user_id
       LEFT JOIN users ua ON ua.id = r.approved_by_user_id
      WHERE r.transaction_id = $1 ORDER BY r.returned_at DESC`,
    [id]
  );
  const dispositions = [];
  if (r.old_device_goes_to) dispositions.push([r.operation === "rem" ? "Removed device" : "Old device", GOES_TO[r.old_device_goes_to]]);
  if (r.old_sim_becomes) dispositions.push([r.operation === "rem" ? "Removed SIM" : "Old SIM", SIM_TO[r.old_sim_becomes]]);
  if (r.old_ai_goes_to) dispositions.push([r.operation === "rem" ? "Removed AI camera" : "Old AI camera", GOES_TO[r.old_ai_goes_to]]);
  const { before, after } = compare(r);
  return {
    ...summary(r),
    asset: r.asset_id ? { id: r.asset_id, assetNo: r.asset_no, description: [r.maker, r.description].filter(Boolean).join(" · ") || null } : null,
    newAssetInfo: r.new_asset_no
      ? { reason: r.new_asset_reason === "rental_asset" ? "Rental asset" : "New asset", assetNo: r.new_asset_no, type: r.new_asset_type, chassisLast5: r.new_asset_chassis5, plate: r.new_asset_plate, created: false }
      : r.before_state && r.before_state.newAsset
        ? { ...r.before_state.newAsset, reason: r.before_state.newAsset.reason === "rental_asset" ? "Rental asset" : "New asset", created: true }
        : null,
    decidedBy: r.decided_by_name || null,
    ownership: r.ownership,
    notes: r.notes,
    before,
    after,
    dispositions,
    photos: photos.rows.map((p) => ({ id: p.id, mimeType: p.mime_type, sizeBytes: p.size_bytes })),
    decidedAt: r.decided_at,
    decisionReason: r.decision_reason,
    fmsReference: r.fms_reference || null,
    returns: returns.rows.map((x) => ({
      reason: x.reason, returnedBy: x.returned_by, returnedAt: x.returned_at, approvedBy: x.approved_by, approvedAt: x.approved_at,
      decision: x.decision, decidedBy: x.decided_by, decidedAt: x.decided_at, note: x.decision_note,
    })),
  };
}

async function photo(transactionId, photoId) {
  const { rows } = await db.query("SELECT storage_key, mime_type FROM attachments WHERE id = $1 AND transaction_id = $2", [photoId, transactionId]);
  if (!rows[0]) throw AppError.notFound("Photo not found");
  return rows[0];
}

module.exports = { removalReasonText, list, get, photo, compare, SELECT, CAT_LABEL, opLabel, recordedWithoutApproval };
