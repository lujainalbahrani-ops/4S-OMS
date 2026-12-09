"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const notifications = require("./notifications.service");
const fms = require("./fms.service");

/**
 * Awaiting BQ FLEET (CR-3, CR-4; mockup Approvals → Awaiting BQ FLEET).
 *
 * A New asset a technician added is created when its operation is approved and
 * waits here until BQ FLEET has it. Every BQ FLEET sync then:
 *  - links it when BQ FLEET has the same Asset No.;
 *  - otherwise matches by chassis last 5 against BQ FLEET records not used in this
 *    system yet: one match links automatically (the asset takes the BQ FLEET number;
 *    the typed number stays in the number history), several wait for the approver
 *    to choose ("Needs your decision").
 * Each link creates an FMS Updates task "New asset linked to BQ FLEET" so the FMS
 * gets the official number. Rental assets are not expected in BQ FLEET.
 *
 * Linking merges the BQ FLEET record into the technician's asset: the asset keeps its
 * installations, operations and history and takes the BQ FLEET number and details;
 * the separate, unused BQ FLEET row is then removed (it only mirrored the sheet).
 */

const FLEET_FIELDS = ["source_sn", "maker", "description", "use_text", "chassis_full", "model_year", "plate_no_ar", "color", "serial_registration_no", "plate_no_en", "source_present", "source_synced_at", "last_sync_run_id"];

// A BQ FLEET row this system has not used yet: no installation, driver, department, operation, equipment or PWAS.
const UNUSED = `NOT EXISTS (SELECT 1 FROM installations i WHERE i.asset_id = b.id)
  AND NOT EXISTS (SELECT 1 FROM driver_assignments d WHERE d.asset_id = b.id)
  AND NOT EXISTS (SELECT 1 FROM asset_department_history h WHERE h.asset_id = b.id)
  AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.asset_id = b.id)
  AND NOT EXISTS (SELECT 1 FROM equipment_records e WHERE e.asset_id = b.id)
  AND NOT EXISTS (SELECT 1 FROM fms_tasks f WHERE f.asset_id = b.id)
  AND NOT EXISTS (SELECT 1 FROM pwas_units p WHERE p.asset_no = upper(replace(b.asset_no, ' ', '')))
  AND b.department_id IS NULL`;

const norm = (s) => String(s || "").replace(/\s+/g, "").toUpperCase();

function plateOf(r) {
  return r.plate_no_en || r.plate_no_ar || null;
}

/** The FMS task and audit entry for a link (asset already carries the BQ FLEET number). */
async function recordLink(c, { asset, typedNo, method, actor, syncRunId }) {
  const changed = norm(typedNo) !== norm(asset.asset_no);
  if (changed) {
    await c.query(
      "INSERT INTO asset_number_changes (asset_id, old_asset_no, new_asset_no, reason, sync_run_id, changed_by_user_id) VALUES ($1, $2, $3, 'bq_fleet_link', $4, $5)",
      [asset.id, typedNo, asset.asset_no, syncRunId || null, actor.userId]
    );
    // PWAS rows are kept by asset number.
    await c.query("UPDATE pwas_units SET asset_no = $2, updated_at = now() WHERE asset_no = $1", [norm(typedNo), norm(asset.asset_no)]);
  }
  const task = await fms.createTask(c, {
    type: "asset_linked",
    assetId: asset.id,
    what: `${changed ? `${typedNo} → ${asset.asset_no} (Asset No. changed)` : asset.asset_no} · linked to BQ FLEET`,
    before: [["Asset No.", typedNo], ["Asset type", asset.added_asset_type || "—"], ["Chassis (last 5)", asset.added_chassis_last5 || "—"], ["Plate", asset.added_plate || "—"]],
    after: [["Asset No.", asset.asset_no], ["Model", [asset.maker, asset.description].filter(Boolean).join(" · ") || "—"], ["Chassis (Full)", asset.chassis_full || "—"], ["Plate", plateOf(asset) || "—"], ["Model year", asset.model_year ? String(asset.model_year) : "—"]],
    actor: { userId: actor.userId, label: `Linked by ${actor.label}` }, notify: false, // asset.bq_linked below tells Operators
  });
  await audit.record(c, {
    actor, action: "asset.bq_linked", entityType: "asset", entityId: asset.id, entityLabel: asset.asset_no,
    before: { assetNo: typedNo }, after: { assetNo: asset.asset_no, method, fmsTask: task.reference },
  });
  await notifications.create(c, {
    type: "asset.bq_linked", permission: "fms.confirm", link: "/admin/fms.html", entityType: "asset", entityId: asset.id,
    title: `${typedNo} found in BQ FLEET and linked${changed ? ` — Asset No. changed to ${asset.asset_no}` : ""}`, body: `FMS update ${task.reference} created.`,
  });
  return { changed, fmsReference: task.reference };
}

/**
 * Merge an unused BQ FLEET row into the technician's asset (inside the caller's transaction).
 * Throws a conflict when the BQ FLEET row is already used in this system.
 */
async function absorb(c, techId, fleetId, { method, actor, syncRunId }) {
  const tech = (await c.query("SELECT * FROM assets WHERE id = $1 FOR UPDATE", [techId])).rows[0];
  if (!tech || tech.origin !== "technician" || !["awaiting", "needs_decision"].includes(tech.bq_link_status)) {
    throw AppError.conflict("This asset is not waiting for BQ FLEET any more.");
  }
  const fleet = (await c.query(`SELECT b.*, (${UNUSED}) AS unused FROM assets b WHERE b.id = $1 FOR UPDATE`, [fleetId])).rows[0];
  if (!fleet || fleet.origin !== "bq_fleet") throw AppError.conflict("That BQ FLEET record is not available.");
  if (!fleet.unused) {
    throw AppError.conflict(`BQ FLEET record ${fleet.asset_no} is already used in this system (it has installations, a driver, a department or operations), so it cannot be merged.`);
  }
  const typedNo = tech.asset_no;
  await c.query("DELETE FROM asset_link_candidates WHERE asset_id = ANY($1::uuid[]) OR candidate_asset_id = ANY($1::uuid[])", [[tech.id, fleet.id]]);
  await c.query("DELETE FROM asset_documents WHERE asset_id = $1", [tech.id]);
  await c.query("UPDATE asset_documents SET asset_id = $2 WHERE asset_id = $1", [fleet.id, tech.id]);
  await c.query("UPDATE asset_number_changes SET asset_id = $2 WHERE asset_id = $1", [fleet.id, tech.id]);
  await c.query("SAVEPOINT bq_merge");
  try {
    await c.query("DELETE FROM assets WHERE id = $1", [fleet.id]);
    await c.query("RELEASE SAVEPOINT bq_merge");
  } catch (err) {
    await c.query("ROLLBACK TO SAVEPOINT bq_merge");
    if (err.code === "23503") throw AppError.conflict(`BQ FLEET record ${fleet.asset_no} is already used in this system, so it cannot be merged.`);
    throw err;
  }
  const sets = FLEET_FIELDS.map((f, i) => `${f} = $${i + 3}`).join(", ");
  const { rows } = await c.query(
    `UPDATE assets SET asset_no = $2, ${sets}, origin = 'bq_fleet', bq_link_status = 'linked', linked_at = now(), link_method = $${FLEET_FIELDS.length + 3},
            linked_by_user_id = $${FLEET_FIELDS.length + 4}, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [tech.id, fleet.asset_no, ...FLEET_FIELDS.map((f) => fleet[f]), method, actor.userId]
  );
  return recordLink(c, { asset: rows[0], typedNo, method, actor, syncRunId });
}

/** Called by the BQ FLEET sync after the sheet was applied (same transaction). */
async function matchAfterSync(c, runId, principal) {
  const actor = principal ? { ...audit.actorOf(principal), label: "BQ FLEET sync" } : { userId: null, label: "BQ FLEET sync" };
  const result = { linkedByNumber: 0, linkedByChassis: 0, needsDecision: 0 };
  // 1. BQ FLEET now has the same Asset No.: the sync already filled in its details.
  const same = (await c.query(
    `SELECT * FROM assets WHERE origin = 'technician' AND bq_link_status IN ('awaiting', 'needs_decision') AND last_sync_run_id = $1 FOR UPDATE`,
    [runId]
  )).rows;
  for (const a of same) {
    await c.query("DELETE FROM asset_link_candidates WHERE asset_id = $1", [a.id]);
    const { rows } = await c.query(
      "UPDATE assets SET origin = 'bq_fleet', source_present = true, bq_link_status = 'linked', linked_at = now(), link_method = 'asset_no', linked_by_user_id = NULL WHERE id = $1 RETURNING *",
      [a.id]
    );
    await recordLink(c, { asset: rows[0], typedNo: a.asset_no, method: "asset_no", actor, syncRunId: runId });
    result.linkedByNumber += 1;
  }
  // 2. Match the rest by chassis last 5.
  const waiting = (await c.query(
    "SELECT id, asset_no, added_chassis_last5 FROM assets WHERE origin = 'technician' AND bq_link_status IN ('awaiting', 'needs_decision') AND added_chassis_last5 IS NOT NULL ORDER BY created_at"
  )).rows;
  for (const w of waiting) {
    const cands = (await c.query(
      `SELECT b.id FROM assets b WHERE b.origin = 'bq_fleet' AND b.source_present AND b.chassis_last5 = $1 AND ${UNUSED} ORDER BY b.asset_no`,
      [w.added_chassis_last5]
    )).rows;
    await c.query("DELETE FROM asset_link_candidates WHERE asset_id = $1", [w.id]);
    if (cands.length === 1) {
      await absorb(c, w.id, cands[0].id, { method: "chassis", actor, syncRunId: runId });
      result.linkedByChassis += 1;
    } else if (cands.length > 1) {
      for (const k of cands) {
        await c.query("INSERT INTO asset_link_candidates (asset_id, candidate_asset_id, sync_run_id) VALUES ($1, $2, $3)", [w.id, k.id, runId]);
      }
      await c.query("UPDATE assets SET bq_link_status = 'needs_decision', updated_at = now() WHERE id = $1", [w.id]);
      await notifications.create(c, {
        type: "asset.bq_decision", permission: "operations.approve", link: "/admin/approvals.html?tab=bq", entityType: "asset", entityId: w.id,
        title: `${w.asset_no} matches ${cands.length} BQ FLEET records by chassis last 5 — choose the right one`,
      });
      result.needsDecision += 1;
    } else {
      await c.query("UPDATE assets SET bq_link_status = 'awaiting' WHERE id = $1 AND bq_link_status <> 'awaiting'", [w.id]);
    }
  }
  return result;
}

/** The Awaiting BQ FLEET tab: waiting assets (with candidates) and the latest links. */
async function overview() {
  const waiting = (await db.query(
    `SELECT a.id, a.asset_no, a.added_asset_type, a.added_chassis_last5, a.added_plate, a.bq_link_status, a.created_at,
            t.technician_name, t.decided_at, t.reference
       FROM assets a LEFT JOIN transactions t ON t.id = a.added_by_transaction_id
      WHERE a.origin = 'technician' AND a.bq_link_status IN ('awaiting', 'needs_decision')
      ORDER BY a.bq_link_status = 'needs_decision' DESC, a.created_at`
  )).rows;
  const cands = waiting.length ? (await db.query(
    `SELECT k.asset_id, b.id, b.asset_no, b.maker, b.description, b.chassis_full, b.plate_no_en, b.plate_no_ar, b.model_year
       FROM asset_link_candidates k JOIN assets b ON b.id = k.candidate_asset_id WHERE k.asset_id = ANY($1::uuid[]) ORDER BY b.asset_no`,
    [waiting.map((w) => w.id)]
  )).rows : [];
  const linked = (await db.query(
    `SELECT a.id, a.asset_no, a.maker, a.description, a.linked_at, a.link_method, u.display_name AS linked_by,
            (SELECT n.old_asset_no FROM asset_number_changes n WHERE n.asset_id = a.id AND n.reason = 'bq_fleet_link' ORDER BY n.changed_at DESC LIMIT 1) AS typed_no
       FROM assets a LEFT JOIN users u ON u.id = a.linked_by_user_id
      WHERE a.link_method IS NOT NULL ORDER BY a.linked_at DESC LIMIT 20`
  )).rows;
  const lastSync = (await db.query("SELECT max(completed_at) AS at FROM sync_runs WHERE source = 'bq_fleet' AND status IN ('succeeded', 'partial')")).rows[0].at;
  return {
    lastSync,
    items: waiting.map((w) => ({
      assetId: w.id,
      assetNo: w.asset_no,
      type: w.added_asset_type,
      chassisLast5: w.added_chassis_last5,
      plate: w.added_plate,
      status: w.bq_link_status,
      technician: w.technician_name,
      approvedAt: w.decided_at || w.created_at,
      transactionReference: w.reference,
      candidates: cands.filter((k) => k.asset_id === w.id).map((k) => ({
        id: k.id, assetNo: k.asset_no, model: [k.maker, k.description].filter(Boolean).join(" · ") || null, chassisFull: k.chassis_full, plate: k.plate_no_en || k.plate_no_ar, modelYear: k.model_year,
      })),
    })),
    linked: linked.map((l) => ({
      assetId: l.id, assetNo: l.asset_no, typedNo: l.typed_no || l.asset_no, model: [l.maker, l.description].filter(Boolean).join(" · ") || null,
      linkedAt: l.linked_at, method: l.link_method, linkedBy: l.link_method === "manual" ? l.linked_by : "BQ FLEET sync",
    })),
  };
}

/** Approver chooses the BQ FLEET record for an asset with several matches. */
async function linkChosen(principal, assetId, candidateId, requestId) {
  const actor = audit.actorOf(principal);
  const out = await db.withTransaction(async (c) => {
    const ok = (await c.query("SELECT 1 FROM asset_link_candidates WHERE asset_id = $1 AND candidate_asset_id = $2", [assetId, candidateId])).rowCount;
    if (!ok) throw AppError.conflict("That record is not one of the BQ FLEET matches for this asset. Reload the page.");
    const r = await absorb(c, assetId, candidateId, { method: "manual", actor });
    await audit.record(c, { actor, action: "asset.bq_link_chosen", entityType: "asset", entityId: assetId, entityLabel: null, after: r, requestId });
    return r;
  });
  const a = (await db.query("SELECT asset_no FROM assets WHERE id = $1", [assetId])).rows[0];
  return { assetId, assetNo: a.asset_no, ...out };
}

module.exports = { matchAfterSync, overview, linkChosen, absorb };
