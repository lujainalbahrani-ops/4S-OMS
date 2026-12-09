"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const fms = require("./fms.service");
const tx = require("./transactions.service");
const { loadState } = require("./technicianForm.service");

/**
 * Approve / Reject technician operations (Sprint 4; mockup "Approvals").
 *
 * Approving applies every assignment and status change in one step:
 *  - the asset is created first when the technician added it (New asset: then
 *    awaits BQ FLEET; Rental asset: not expected in BQ FLEET);
 *  - installations are closed and opened (history kept, linked to the operation);
 *  - devices become Installed, or go where the technician said (Available stock /
 *    Maintenance / Defective); old SIMs become Available / Defective (Public stays Public);
 *  - the weight sensor and PWAS records are added or closed;
 *  - the reservations are released and an FMS Updates task is created for GPS /
 *    Dashcam installations, replacements and removals.
 * Validity is re-checked at approval: if the asset changed since the technician
 * submitted, approval is refused (reject it and ask for a new submission).
 *
 * Rejecting needs a reason; it releases the reserved items (back to Available stock).
 */

const SIM_SET = { available: "available", defective: "defective" };

function changed(msg) {
  return new AppError(409, "ASSET_CHANGED", `${msg} Reject this operation and ask the technician to submit it again.`);
}

async function approve(principal, id, requestId) {
  const actor = audit.actorOf(principal);
  await db.withTransaction(async (c) => {
    const t = (await c.query("SELECT * FROM transactions WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!t) throw AppError.notFound("Operation not found");
    if (t.status !== "pending") throw AppError.conflict(`This operation was already ${t.status}`);
    const performedDay = (await c.query("SELECT ($1::timestamptz AT TIME ZONE 'Asia/Riyadh')::date AS d", [t.performed_at])).rows[0].d;

    // ---- installed together (Dashcam / weight sensor submitted after a GPS installation still waiting):
    //      the GPS installation is approved first.
    if (t.operation === "new" && (t.category === "dashcam" || t.category === "weight_sensor")) {
      const gpsFirst = (await c.query(
        `SELECT reference FROM transactions WHERE status = 'pending' AND category = 'gps' AND operation = 'new' AND id <> $1
            AND (($2::uuid IS NOT NULL AND asset_id = $2) OR ($3::text IS NOT NULL AND new_asset_no = $3))
          ORDER BY submitted_at LIMIT 1`,
        [t.id, t.asset_id, t.new_asset_no]
      )).rows[0];
      if (gpsFirst) throw new AppError(409, "GPS_FIRST", `Approve the GPS installation ${gpsFirst.reference} first: this ${tx.CAT_LABEL[t.category]} was installed with it.`);
    }

    // ---- the asset (created now if the technician added it)
    let assetId = t.asset_id;
    if (!assetId) {
      if (!(t.operation === "new" && (t.category === "gps" || t.category === "pwas"))) {
        throw changed(`Asset ${t.new_asset_no} does not exist: its GPS installation was not approved.`);
      }
      const exists = (await c.query("SELECT asset_no FROM assets WHERE upper(replace(asset_no, ' ', '')) = $1", [t.new_asset_no])).rows[0];
      if (exists) throw changed(`Asset ${exists.asset_no} now exists already.`);
      const rental = t.new_asset_reason === "rental_asset";
      const { rows } = await c.query(
        `INSERT INTO assets (asset_no, origin, ownership, source_present, bq_link_status, added_reason, added_asset_type, added_plate, added_chassis_last5, added_by_transaction_id)
         VALUES ($1, 'technician', $2, false, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [t.new_asset_no, rental ? "rental" : "company", rental ? "not_applicable" : "awaiting", t.new_asset_reason, t.new_asset_type, t.new_asset_plate, t.new_asset_chassis5, t.id]
      );
      assetId = rows[0].id;
      await c.query("UPDATE transactions SET asset_id = $2, new_asset_reason = NULL, new_asset_no = NULL, new_asset_type = NULL, new_asset_chassis5 = NULL, new_asset_plate = NULL WHERE id = $1", [t.id, assetId]);
      // Keep what the technician entered in the snapshot (the columns above are cleared by the check constraint rule).
      await c.query("UPDATE transactions SET before_state = before_state || $2::jsonb WHERE id = $1", [t.id, JSON.stringify({ newAsset: { reason: t.new_asset_reason, assetNo: t.new_asset_no, type: t.new_asset_type, chassisLast5: t.new_asset_chassis5, plate: t.new_asset_plate } })]);
      // Operations installed together on this new asset (Dashcam, weight sensor) now point to it.
      await c.query(
        `UPDATE transactions SET asset_id = $2, new_asset_reason = NULL, new_asset_no = NULL, new_asset_type = NULL, new_asset_chassis5 = NULL, new_asset_plate = NULL
          WHERE status = 'pending' AND new_asset_no = $1 AND id <> $3`,
        [t.new_asset_no, assetId, t.id]
      );
    }
    await c.query("SELECT id FROM assets WHERE id = $1 FOR UPDATE", [assetId]);
    const s = await loadState(c, assetId);
    const b = t.before_state || {};
    const cat = t.category;
    const op = t.operation;
    const name = s.assetNo;

    // Everything approval changes is recorded, so the approval can be reversed (CR-5).
    const applied = { devices: [], sims: [], configured: [], opened: [], closed: [] };
    const closeInst = async (instId, reason) => {
      await c.query(
        `UPDATE installations SET removed_at = now(), removed_on = $2, removed_by_user_id = $3, removal_source = 'operation', removal_reason = $4,
                removed_by_transaction_id = $5, updated_at = now() WHERE id = $1`,
        [instId, performedDay, principal.userId, `${reason} (${t.reference})`.slice(0, 300), t.id]
      );
      applied.closed.push(instId);
    };
    const addInst = async (deviceType, deviceId, simId, aiId) => {
      const { rows } = await c.query(
        `INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, ai_camera_id, installed_on, technician_name, source, installed_by_transaction_id, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'operation', $8, $9) RETURNING id`,
        [assetId, deviceType, deviceId, simId, aiId || null, performedDay, t.technician_name, t.id, principal.userId]
      );
      applied.opened.push(rows[0].id);
    };
    const setDevice = async (deviceId, status) => {
      const { rows } = await c.query(
        `UPDATE devices d SET inventory_status = $2, status_changed_at = now(), updated_at = now()
           FROM (SELECT id, inventory_status FROM devices WHERE id = $1 FOR UPDATE) o WHERE d.id = o.id RETURNING o.inventory_status AS was`,
        [deviceId, status]
      );
      if (rows[0]) applied.devices.push({ id: deviceId, from: rows[0].was, to: status });
    };
    const simTo = async (simId, becomes) => {
      if (!simId || !SIM_SET[becomes]) return; // Public stays Public
      const { rows } = await c.query(
        `UPDATE sim_cards s SET status = $2, status_changed_at = CASE WHEN o.status <> $2 THEN now() ELSE s.status_changed_at END, updated_at = now()
           FROM (SELECT id, status FROM sim_cards WHERE id = $1 FOR UPDATE) o WHERE s.id = o.id AND s.profile = 'm2mlight' RETURNING o.status AS was`,
        [simId, SIM_SET[becomes]]
      );
      if (rows[0]) applied.sims.push({ id: simId, from: rows[0].was, to: SIM_SET[becomes] });
    };

    // ---- re-check and apply
    if (cat === "weight_sensor") {
      if (op === "new") {
        if (s.weightSensor) throw changed(`${name} has a weight sensor already.`);
        if (!s.gps) throw changed(`${name} has no GPS installed any more.`);
        await c.query(
          "INSERT INTO equipment_records (asset_id, equipment_type, source, installed_by_transaction_id, technician_name) VALUES ($1, 'weight_sensor', 'technician', $2, $3)",
          [assetId, t.id, t.technician_name]
        );
      } else {
        if (!s.weightSensor) throw changed(`${name} has no weight sensor any more.`);
        if (op === "rem") await c.query("UPDATE equipment_records SET removed_at = now(), removed_by_transaction_id = $2 WHERE asset_id = $1 AND equipment_type = 'weight_sensor' AND removed_at IS NULL", [assetId, t.id]);
      }
    } else if (cat === "pwas") {
      if (op === "new") {
        if (s.pwas) throw changed(`${name} has a PWAS already.`);
        await c.query(
          "INSERT INTO pwas_units (asset_no, model, installed_source, transaction_id, created_by_user_id, technician_name) VALUES (upper($1), $2, 'technician', $3, $4, $5)",
          [name.replace(/\s+/g, ""), t.pwas_model, t.id, principal.userId, t.technician_name]
        );
      } else {
        if (!s.pwas) throw changed(`${name} has no PWAS any more.`);
        await c.query(
          `UPDATE pwas_units SET removal_date = $2, removed_at = now(), removed_by_user_id = $3, removal_source = 'technician', removal_reason = $4, removed_by_transaction_id = $5, updated_at = now()
            WHERE asset_no = upper($1) AND removed_at IS NULL`,
          [name.replace(/\s+/g, ""), performedDay, principal.userId, `Removed by technician ${t.technician_name}${tx.removalReasonText(t) ? `: ${tx.removalReasonText(t)}` : ""} (${t.reference})`.slice(0, 300), t.id]
        );
      }
    } else {
      const cur = s[cat];
      const was = b[cat];
      if (op === "new") {
        if (cur) throw changed(`${name} has a ${tx.CAT_LABEL[cat]} installed now (${cur.imei}).`);
        if (cat === "dashcam" && !s.gps) throw changed(`${name} has no GPS installed.`);
        await addInst(cat, t.new_device_id, t.new_sim_card_id, t.new_ai_camera_id);
        await setDevice(t.new_device_id, "installed");
        if (t.new_ai_camera_id) await setDevice(t.new_ai_camera_id, "installed");
      } else {
        if (!cur || !was || cur.imei !== was.imei) throw changed(`The ${tx.CAT_LABEL[cat]} on ${name} is not the one the technician saw.`);
        if (op === "rem" && cat === "gps" && (s.dashcam || s.weightSensor)) throw changed(`${name} has a Dashcam or weight sensor now.`);
        if (op === "sim") {
          await closeInst(cur.installationId, "SIM replaced");
          await addInst(cat, cur.deviceId, t.new_sim_card_id, cur.aiId);
          await simTo(cur.simId, t.old_sim_becomes);
        } else if (op === "dev") {
          await closeInst(cur.installationId, "Device replaced");
          await addInst(cat, t.new_device_id, t.new_sim_card_id, cur.aiId);
          await setDevice(t.new_device_id, "installed");
          await setDevice(cur.deviceId, t.old_device_goes_to);
          await simTo(cur.simId, t.old_sim_becomes);
        } else if (op === "rem") {
          await closeInst(cur.installationId, tx.removalReasonText(t) ? `Removed: ${tx.removalReasonText(t)}` : "Removed");
          await setDevice(cur.deviceId, t.old_device_goes_to);
          if (cur.aiId) await setDevice(cur.aiId, t.old_ai_goes_to || "available");
          await simTo(cur.simId, t.old_sim_becomes);
        } else if (op === "cfg") {
          const was = (await c.query("SELECT configuration_status FROM devices WHERE id = $1", [cur.deviceId])).rows[0].configuration_status;
          await c.query("UPDATE devices SET configuration_status = 'configured', updated_at = now() WHERE id = $1", [cur.deviceId]);
          applied.configured.push({ id: cur.deviceId, from: was });
        } else if (op === "ai") {
          if (!cur.aiId) throw changed(`The Dashcam on ${name} has no AI camera now.`);
          await closeInst(cur.installationId, "AI camera replaced");
          await addInst(cat, cur.deviceId, cur.simId, t.new_ai_camera_id);
          await setDevice(t.new_ai_camera_id, "installed");
          await setDevice(cur.aiId, t.old_ai_goes_to);
        }
        // op === "mnt": nothing changes; the work is recorded with the operation.
      }
    }

    await c.query("UPDATE inventory_reservations SET released_at = now(), release_reason = 'approved' WHERE transaction_id = $1 AND released_at IS NULL", [t.id]);
    await c.query("UPDATE transactions SET status = 'approved', decided_at = now(), decided_by_user_id = $2, applied_changes = $3 WHERE id = $1", [t.id, principal.userId, JSON.stringify(applied)]);

    // ---- FMS Updates task (GPS / Dashcam installation, replacement, removal)
    const fmsType = { "gps:new": "gps_new", "gps:dev": "gps_rep", "gps:rem": "gps_rem", "dashcam:new": "dc_new", "dashcam:dev": "dc_rep", "dashcam:rem": "dc_rem" }[`${cat}:${op}`];
    let task = null;
    if (fmsType) {
      const full = (await c.query(`${tx.SELECT} WHERE t.id = $1`, [t.id])).rows[0];
      const { before, after } = tx.compare(full);
      const afterRows = after.filter((r) => r[0] !== "Configuration");
      const beforeRows = before.filter((r) => r[0] !== "Configuration");
      const what = op === "rem"
        ? `Removed: ${beforeRows.map((r) => `${r[0]} ${r[1]}`).join(" · ")}`
        : `${afterRows.map((r) => `${r[0]} ${r[1]}`).join(" · ")}${b[cat] ? ` (replaces ${b[cat].imei})` : ""}`;
      const disp = [];
      if (t.old_device_goes_to) disp.push([op === "rem" ? "Removed device" : "Old device", { available: "Available stock", maintenance: "Maintenance", defective: "Defective" }[t.old_device_goes_to]]);
      if (t.old_sim_becomes) disp.push([op === "rem" ? "Removed SIM" : "Old SIM", { available: "Available", defective: "Defective", public: "Public" }[t.old_sim_becomes]]);
      task = await fms.createTask(c, { type: fmsType, assetId, transactionId: t.id, what, before: beforeRows, after: op === "rem" ? after : afterRows, dispositions: disp, actor: { userId: principal.userId, label: `Approved by ${actor.label}` } });
    }
    // Bell: a GPS installed or replaced on a 007- truck needs its WASL form (WASL New GPS installations).
    if (cat === "gps" && (op === "new" || op === "dev") && /^007-/.test(name)) {
      await require("./alerts.service").waslNewTruck(c, { transactionId: t.id, reference: t.reference, assetNo: name, operation: op });
    }
    await audit.record(c, {
      actor, action: "transaction.approved", entityType: "transaction", entityId: t.id, entityLabel: t.reference,
      after: { asset: name, category: tx.CAT_LABEL[cat], operation: tx.opLabel(cat, op), fmsTask: task ? task.reference : null, newAsset: !t.asset_id }, requestId,
    });
  });
  return tx.get(id);
}

async function reject(principal, id, { reason }, requestId) {
  const why = String(reason ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (why.length < 3) throw AppError.validation([{ field: "reason", message: "Give the reason for rejecting (at least 3 characters). The technician's submission is kept in history." }]);
  await db.withTransaction(async (c) => {
    const t = (await c.query("SELECT * FROM transactions WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!t) throw AppError.notFound("Operation not found");
    if (t.status !== "pending") throw AppError.conflict(`This operation was already ${t.status}`);
    const held = (await c.query("UPDATE inventory_reservations SET released_at = now(), release_reason = 'rejected' WHERE transaction_id = $1 AND released_at IS NULL RETURNING device_id", [t.id])).rows;
    const deviceIds = held.map((r) => r.device_id).filter(Boolean);
    if (deviceIds.length) {
      await c.query("UPDATE devices SET inventory_status = 'available', status_changed_at = now(), updated_at = now() WHERE id = ANY($1::uuid[]) AND inventory_status = 'reserved'", [deviceIds]);
    }
    await c.query("UPDATE transactions SET status = 'rejected', decided_at = now(), decided_by_user_id = $2, decision_reason = $3 WHERE id = $1", [t.id, principal.userId, why]);
    await audit.record(c, {
      actor: audit.actorOf(principal), action: "transaction.rejected", entityType: "transaction", entityId: t.id, entityLabel: t.reference,
      reason: why, after: { category: tx.CAT_LABEL[t.category], operation: tx.opLabel(t.category, t.operation), released: held.length }, requestId,
    });
  });
  return tx.get(id);
}

module.exports = { approve, reject };
