"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");

/**
 * Public SIM cancellation batches (mockup "Cancellation Batches"; decisions 27 Nov 2026).
 *
 * - Only Public SIMs that have been removed from a vehicle (no open installation)
 *   can go in a batch; Public SIMs still installed must be replaced first.
 * - A SIM is in one open batch at a time. A cancelled batch frees its SIMs; a
 *   confirmed batch keeps them for good (cancelled at IOT).
 * - Draft → Exported → Sent to IOT → Confirmed. SIMs can be added or taken out
 *   only while Draft; the Excel export freezes the contents (re-download gives the
 *   same file). Confirming the cancellation does not change the SIM status.
 * - Export columns follow the legacy "CANCELLED SIMs" sheet, one sheet per SIM type.
 */

const STATUS_LABEL = { draft: "Draft", exported: "Exported", sent_to_iot: "Sent to IOT", confirmed: "Confirmed", cancelled: "Cancelled" };

// Public SIMs waiting for a batch: removed (not installed) and in no open batch.
const ELIGIBLE = `s.profile = 'public' AND s.status = 'public'
  AND NOT EXISTS (SELECT 1 FROM installations i WHERE i.sim_card_id = s.id AND i.removed_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM cancellation_batch_items x WHERE x.sim_id = s.id AND x.batch_open)`;

function clean(v, max) {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max) || null;
}
/** Today in Riyadh (YYYY-MM-DD). */
const riyadhDay = (offsetDays = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date(Date.now() + offsetDays * 86400000));
function dayOrToday(v, field) {
  const s = String(v ?? "").trim();
  if (!s) return riyadhDay();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) throw AppError.validation([{ field, message: "Use a date (YYYY-MM-DD)" }]);
  if (s > riyadhDay(1)) throw AppError.validation([{ field, message: "The date is in the future" }]);
  return s;
}

async function overview() {
  const stats = (await db.query(
    `SELECT
       (SELECT count(*)::int FROM sim_cards s WHERE ${ELIGIBLE}) AS waiting,
       (SELECT count(*)::int FROM sim_cards s WHERE s.profile = 'public' AND EXISTS (SELECT 1 FROM installations i WHERE i.sim_card_id = s.id AND i.removed_at IS NULL)) AS still_installed,
       (SELECT count(*)::int FROM cancellation_batch_items x JOIN cancellation_batches b ON b.id = x.batch_id WHERE b.status IN ('draft', 'exported')) AS in_preparation,
       (SELECT count(*)::int FROM cancellation_batch_items x JOIN cancellation_batches b ON b.id = x.batch_id WHERE b.status = 'sent_to_iot') AS sent,
       (SELECT count(*)::int FROM cancellation_batch_items x JOIN cancellation_batches b ON b.id = x.batch_id WHERE b.status = 'confirmed') AS confirmed`
  )).rows[0];
  const { rows } = await db.query(
    `SELECT b.*, b.sent_at::text AS sent_day, b.confirmed_at::text AS confirmed_day, u.display_name AS created_by,
            (SELECT count(*)::int FROM cancellation_batch_items x WHERE x.batch_id = b.id) AS sims,
            (SELECT count(*)::int FROM cancellation_batch_items x JOIN sim_cards s ON s.id = x.sim_id WHERE x.batch_id = b.id AND s.sim_category = 'gps') AS gps
       FROM cancellation_batches b LEFT JOIN users u ON u.id = b.created_by_user_id
      ORDER BY b.created_at DESC LIMIT 200`
  );
  return { stats, items: rows.map(batchDto) };
}

function batchDto(b) {
  return {
    id: b.id,
    batchNo: b.batch_no,
    status: b.status,
    statusLabel: STATUS_LABEL[b.status],
    sims: b.sims,
    gps: b.gps,
    dashcam: b.sims - b.gps,
    createdAt: b.created_at,
    createdBy: b.created_by,
    exportedAt: b.exported_at,
    sentAt: b.sent_day,
    confirmedAt: b.confirmed_day,
    iotReference: b.iot_reference,
    cancelledAt: b.cancelled_at,
    notes: b.notes,
  };
}

async function get(id) {
  const b = (await db.query(
    `SELECT b.*, b.sent_at::text AS sent_day, b.confirmed_at::text AS confirmed_day, u.display_name AS created_by,
            (SELECT count(*)::int FROM cancellation_batch_items x WHERE x.batch_id = b.id) AS sims,
            (SELECT count(*)::int FROM cancellation_batch_items x JOIN sim_cards s ON s.id = x.sim_id WHERE x.batch_id = b.id AND s.sim_category = 'gps') AS gps
       FROM cancellation_batches b LEFT JOIN users u ON u.id = b.created_by_user_id WHERE b.id = $1`,
    [id]
  )).rows[0];
  if (!b) throw AppError.notFound("Batch not found");
  const items = (await db.query(
    `SELECT s.id, s.iccid, s.msisdn, s.sim_category, s.provider_status, to_char(s.activation_date, 'YYYY-MM-DD') AS activation_date, x.added_at,
            last.asset_no, last.removed_on
       FROM cancellation_batch_items x JOIN sim_cards s ON s.id = x.sim_id
       LEFT JOIN LATERAL (SELECT a.asset_no, to_char(i.removed_on, 'YYYY-MM-DD') AS removed_on FROM installations i JOIN assets a ON a.id = i.asset_id
                           WHERE i.sim_card_id = s.id ORDER BY i.removed_at DESC NULLS LAST LIMIT 1) last ON true
      WHERE x.batch_id = $1 ORDER BY s.sim_category DESC, s.iccid`,
    [id]
  )).rows;
  return {
    ...batchDto(b),
    items: items.map((s) => ({
      simId: s.id, iccid: s.iccid, msisdn: s.msisdn, category: s.sim_category, providerStatus: s.provider_status, activationDate: s.activation_date,
      lastAsset: s.asset_no, removedOn: s.removed_on, addedAt: s.added_at,
    })),
  };
}

/** Public SIMs that can go into a batch now. */
async function waiting({ q } = {}) {
  const params = [];
  let where = ELIGIBLE;
  if (q) {
    params.push(`%${String(q).replace(/\D/g, "") || q}%`);
    where += ` AND (s.iccid ILIKE $1 OR s.msisdn ILIKE $1)`;
  }
  const { rows } = await db.query(
    `SELECT s.id, s.iccid, s.msisdn, s.sim_category, s.provider_status, last.asset_no, last.removed_on
       FROM sim_cards s
       LEFT JOIN LATERAL (SELECT a.asset_no, to_char(i.removed_on, 'YYYY-MM-DD') AS removed_on FROM installations i JOIN assets a ON a.id = i.asset_id
                           WHERE i.sim_card_id = s.id ORDER BY i.removed_at DESC NULLS LAST LIMIT 1) last ON true
      WHERE ${where} ORDER BY s.sim_category DESC, s.iccid LIMIT 2000`,
    params
  );
  return rows.map((s) => ({ simId: s.id, iccid: s.iccid, msisdn: s.msisdn, category: s.sim_category, providerStatus: s.provider_status, lastAsset: s.asset_no, removedOn: s.removed_on }));
}

async function lockBatch(c, id) {
  const b = (await c.query("SELECT *, sent_at::text AS sent_day, (exported_at AT TIME ZONE 'Asia/Riyadh')::date::text AS exported_day FROM cancellation_batches WHERE id = $1 FOR UPDATE", [id])).rows[0];
  if (!b) throw AppError.notFound("Batch not found");
  return b;
}

/** Add SIMs (all waiting ones when none are named) to a draft; only eligible SIMs are taken. */
async function addEligible(c, batchId, simIds) {
  const params = [batchId];
  let filter = "";
  if (simIds) {
    params.push(simIds);
    filter = " AND s.id = ANY($2::uuid[])";
  }
  const { rowCount } = await c.query(`INSERT INTO cancellation_batch_items (batch_id, sim_id) SELECT $1, s.id FROM sim_cards s WHERE ${ELIGIBLE}${filter}`, params);
  return rowCount;
}

async function create(principal, { simIds, notes } = {}, requestId) {
  const ids = Array.isArray(simIds) && simIds.length ? simIds.filter((x) => /^[0-9a-f-]{36}$/i.test(String(x))) : null;
  const out = await db.withTransaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('cancellation_batches'))");
    const seq = (await c.query("SELECT nextval('cancellation_batch_seq') AS n")).rows[0].n;
    const batchNo = `CB-${new Date().getFullYear()}-${String(seq).padStart(3, "0")}`;
    const { rows } = await c.query("INSERT INTO cancellation_batches (batch_no, created_by_user_id, notes) VALUES ($1, $2, $3) RETURNING id", [batchNo, principal.userId, clean(notes, 300)]);
    const added = await addEligible(c, rows[0].id, ids);
    if (!added) throw AppError.conflict("No Public SIM is waiting for a batch (only removed Public SIMs that are in no open batch can be added).");
    await audit.record(c, { actor: audit.actorOf(principal), action: "cancellation.batch_created", entityType: "cancellation_batch", entityId: rows[0].id, entityLabel: batchNo, after: { sims: added }, requestId });
    return rows[0].id;
  });
  return get(out);
}

async function addWaiting(principal, id, { simIds } = {}, requestId) {
  await db.withTransaction(async (c) => {
    const b = await lockBatch(c, id);
    if (b.status !== "draft") throw AppError.conflict("SIMs can be added only while the batch is a draft.");
    const ids = Array.isArray(simIds) && simIds.length ? simIds : null;
    const added = await addEligible(c, id, ids);
    if (!added) throw AppError.conflict("No other Public SIM is waiting for a batch.");
    await audit.record(c, { actor: audit.actorOf(principal), action: "cancellation.sims_added", entityType: "cancellation_batch", entityId: id, entityLabel: b.batch_no, after: { sims: added }, requestId });
  });
  return get(id);
}

async function removeSim(principal, id, simId, requestId) {
  await db.withTransaction(async (c) => {
    const b = await lockBatch(c, id);
    if (b.status !== "draft") throw AppError.conflict("The contents are frozen once the batch is exported.");
    const r = await c.query("DELETE FROM cancellation_batch_items WHERE batch_id = $1 AND sim_id = $2 RETURNING sim_id", [id, simId]);
    if (!r.rowCount) throw AppError.notFound("That SIM is not in this batch");
    const iccid = (await c.query("SELECT iccid FROM sim_cards WHERE id = $1", [simId])).rows[0].iccid;
    await audit.record(c, { actor: audit.actorOf(principal), action: "cancellation.sim_removed", entityType: "cancellation_batch", entityId: id, entityLabel: b.batch_no, after: { iccid }, requestId });
  });
  return get(id);
}

/**
 * Export for IOT. The first export freezes the batch (Draft → Exported) and keeps a
 * snapshot of every row; later downloads give exactly the same rows.
 */
async function exportBatch(principal, id, requestId) {
  return db.withTransaction(async (c) => {
    const b = await lockBatch(c, id);
    if (b.status === "cancelled") throw AppError.conflict("This batch was cancelled.");
    if (b.status === "draft") {
      const n = (await c.query("SELECT count(*)::int AS n FROM cancellation_batch_items WHERE batch_id = $1", [id])).rows[0].n;
      if (!n) throw AppError.conflict("The batch has no SIMs.");
      await c.query(
        `UPDATE cancellation_batch_items x SET export_snapshot = jsonb_build_object(
            'iccid', s.iccid, 'msisdn', s.msisdn, 'category', s.sim_category, 'profile', 'Public',
            'providerStatus', s.provider_status, 'activationDate', to_char(s.activation_date, 'YYYY-MM-DD'))
           FROM sim_cards s WHERE s.id = x.sim_id AND x.batch_id = $1`,
        [id]
      );
      await c.query("UPDATE cancellation_batches SET status = 'exported', exported_at = now(), exported_by_user_id = $2 WHERE id = $1", [id, principal.userId]);
      await audit.record(c, { actor: audit.actorOf(principal), action: "cancellation.batch_exported", entityType: "cancellation_batch", entityId: id, entityLabel: b.batch_no, after: { sims: n }, requestId });
    }
    const rows = (await c.query("SELECT export_snapshot AS s FROM cancellation_batch_items WHERE batch_id = $1 ORDER BY export_snapshot->>'category' DESC, export_snapshot->>'iccid'", [id])).rows.map((r) => r.s);
    return { batchNo: b.batch_no, rows };
  });
}

async function markSent(principal, id, { sentAt, notes } = {}, requestId) {
  const day = dayOrToday(sentAt, "sentAt");
  await db.withTransaction(async (c) => {
    const b = await lockBatch(c, id);
    if (b.status !== "exported") throw AppError.conflict(b.status === "draft" ? "Export the batch first; the exported file is what IOT receives." : `The batch is ${STATUS_LABEL[b.status]}.`);
    if (day < b.exported_day) throw AppError.validation([{ field: "sentAt", message: "The batch cannot be sent before it was exported" }]);
    await c.query("UPDATE cancellation_batches SET status = 'sent_to_iot', sent_at = $2, sent_by_user_id = $3, notes = coalesce($4, notes) WHERE id = $1", [id, day, principal.userId, clean(notes, 300)]);
    await audit.record(c, { actor: audit.actorOf(principal), action: "cancellation.batch_sent", entityType: "cancellation_batch", entityId: id, entityLabel: b.batch_no, after: { sentAt: day }, requestId });
  });
  return get(id);
}

async function confirm(principal, id, { confirmedAt, iotReference } = {}, requestId) {
  const day = dayOrToday(confirmedAt, "confirmedAt");
  const ref = clean(iotReference, 80);
  await db.withTransaction(async (c) => {
    const b = await lockBatch(c, id);
    if (b.status !== "sent_to_iot") throw AppError.conflict("Only a batch sent to IOT can be confirmed.");
    if (day < b.sent_day) throw AppError.validation([{ field: "confirmedAt", message: "The confirmation cannot be before the batch was sent" }]);
    await c.query("UPDATE cancellation_batches SET status = 'confirmed', confirmed_at = $2, confirmed_by_user_id = $3, iot_reference = $4 WHERE id = $1", [id, day, principal.userId, ref]);
    await audit.record(c, { actor: audit.actorOf(principal), action: "cancellation.batch_confirmed", entityType: "cancellation_batch", entityId: id, entityLabel: b.batch_no, after: { confirmedAt: day, iotReference: ref }, requestId });
  });
  return get(id);
}

async function cancel(principal, id, { reason } = {}, requestId) {
  const why = clean(reason, 300);
  if (!why || why.length < 3) throw AppError.validation([{ field: "reason", message: "Give the reason (at least 3 characters)" }]);
  await db.withTransaction(async (c) => {
    const b = await lockBatch(c, id);
    if (!["draft", "exported"].includes(b.status)) throw AppError.conflict(`A batch that is ${STATUS_LABEL[b.status]} cannot be cancelled.`);
    await c.query("UPDATE cancellation_batches SET status = 'cancelled', cancelled_at = now(), cancelled_by_user_id = $2, notes = $3 WHERE id = $1", [id, principal.userId, why]);
    await c.query("UPDATE cancellation_batch_items SET batch_open = false WHERE batch_id = $1", [id]);
    await audit.record(c, { actor: audit.actorOf(principal), action: "cancellation.batch_cancelled", entityType: "cancellation_batch", entityId: id, entityLabel: b.batch_no, reason: why, requestId });
  });
  return get(id);
}

/** Batch of a SIM for the SIM list: the open or confirmed batch it is in. */
const SIM_BATCH_SQL = `
  LEFT JOIN LATERAL (SELECT b.batch_no, b.status FROM cancellation_batch_items x JOIN cancellation_batches b ON b.id = x.batch_id
                      WHERE x.sim_id = s.id AND x.batch_open LIMIT 1) cb ON true`;

module.exports = { overview, get, waiting, create, addWaiting, removeSim, exportBatch, markSent, confirm, cancel, STATUS_LABEL, SIM_BATCH_SQL };
