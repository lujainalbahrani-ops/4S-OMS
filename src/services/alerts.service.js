"use strict";

const db = require("../config/db");
const logger = require("../utils/logger");
const notifications = require("./notifications.service");

/**
 * Bell notifications for changes and things that need attention (decision 9 Dec 2026).
 * Each one goes to the users holding the permission that lets them act on it.
 *
 * Sent at once (inside the change's own transaction):
 *   - from the audit log entry (onAudit): driver added who is not in BQ EMP, technician link
 *     created / replaced / revoked, account locked, Google disconnected, Maintenance recorded,
 *     imports with rejected rows;
 *   - from the services: FMS update to enter, truck added to WASL New GPS installations,
 *     duplicate driver, BQ FLEET sync failed, Google connection stopped working.
 * Sent by the attention check (runChecks, every 15 minutes; each item once, see alert_marks):
 *   - operations waiting for approval and FMS updates not entered after 12 hours;
 *   - WASL forms in one status (Exported, Sent to IOT, Integration completed) for 24, 48,
 *     72 hours and every further 24 hours; Sent to IOT also at 12 hours;
 *   - low stock (Available, unreserved, not installed) below LOW_STOCK;
 *   - Public SIMs waiting for a cancellation batch; batches exported but not sent after 12 hours;
 *   - once a day: operation cards and BQ FLEET documents expiring soon or expired.
 */

const OVERDUE_HOURS = 12;
const LOW_STOCK = 10;
const CHECK_EVERY_MS = 15 * 60 * 1000;
/** Up to this many new items are notified one by one; more become one summary. */
const ONE_BY_ONE = 3;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const riyadhDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());

// ------------------------------------------------------------ from the audit log
// The installation sheet (old installations data) is an administration import: System Administrator only (13 Dec 2026).
const IMPORTS = {
  "devices.imported": ["devices.manage", "/admin/devices.html", "Devices import"],
  "sims.imported": ["sims.manage", "/admin/sims.html", "SIM cards import"],
  "pwas.imported": ["devices.manage", "/admin/devices.html", "PWAS import"],
  "installations.imported": [notifications.ADMIN, "/admin/devices.html", "Installation sheet import"],
  "employees.imported": ["employees.import", "/admin/employees.html", "BQ EMP import"],
  "offline.imported": ["offline.manage", "/admin/offline.html", "Offline GPS report import"],
  "wasl.drivers_imported": ["wasl.manage", "/admin/wasl.html", "WASL drivers import"],
};

/** Called by audit.record for every entry: turns the ones that need attention into notifications. */
async function onAudit(c, { actor, action, entityId, entityLabel, reason, after }) {
  const by = actor && actor.label ? actor.label : "system";
  const send = (n) => notifications.create(c, { entityId: entityId || null, ...n });
  const imp = IMPORTS[action];
  if (imp && after && Number(after.rejected) > 0) {
    return send({
      type: "import.rejected_rows", permission: imp[0], link: imp[1], entityType: "import",
      title: `${imp[2]}: ${plural(Number(after.rejected), "row")} rejected${entityLabel ? ` in ${String(entityLabel).slice(0, 60)}` : ""}`,
      body: `Imported by ${by}. The rejected rows were not saved; fix them in the file and import it again.`,
    });
  }
  switch (action) {
    case "employees.driver_added":
      return send({ type: "employees.driver_added", permission: "employees.manage", link: "/admin/employees.html", entityType: "employee", title: `Driver added who is not in BQ EMP: ${entityLabel}`, body: `Added by ${by} from an asset profile.` });
    case "technician_link.created":
    case "technician_link.replaced":
    case "technician_link.revoked":
      return send({
        type: action, permission: "technicians.manage", link: "/admin/technicians.html", entityType: "technician_access_link",
        title: action === "technician_link.revoked" ? "The technician link was revoked" : action === "technician_link.replaced" ? "A new technician link replaced the old one" : "A technician link was created",
        body: action === "technician_link.created" ? `By ${by}.` : `By ${by}. Phones with the old link can no longer send operations.`,
      });
    case "auth.login_failed":
      if (!/account locked/.test(String(reason || "")) || /^account locked$/.test(String(reason))) return null;
      return send({ type: "user.locked", permission: "users.manage", link: "/admin/users.html", entityType: "user", title: `Account locked: ${entityLabel}`, body: `Too many wrong passwords (${reason.replace(/^wrong password; /, "")}).` });
    case "integration.google_disconnected":
      return send({ type: "integration.google_disconnected", permission: "integrations.manage", link: "/admin/integrations.html", entityType: "integration", title: "Google (BQ FLEET) was disconnected", body: `By ${by}. BQ FLEET cannot be synced until Google is connected again.` });
    case "transaction.recorded":
      return send({
        type: "operation.maintenance", permission: "operations.approve", link: `/admin/approvals.html?tx=${entityId}`, entityType: "transaction",
        // Maintenance, or a PWAS Install on an existing asset (both recorded without approval).
        title: `${after && after.operation && after.operation !== "Maintenance" ? "Installation recorded" : "Maintenance recorded"}: ${after && after.category ? after.category : ""} · ${after && after.asset ? after.asset : ""}`.slice(0, 160),
        body: `${entityLabel} by ${by.replace(/^Technician /, "")}. No approval needed; for information.`,
      });
    default:
      return null;
  }
}

// ------------------------------------------------------------ from the services
/** FMS update to enter (fms.createTask). */
function fmsTask(c, { id, reference, assetNo, typeLabel, what }) {
  return notifications.create(c, {
    type: "fms.task", permission: "fms.confirm", link: "/admin/fms.html", entityType: "fms_task", entityId: id,
    title: `FMS update to enter: ${typeLabel} · ${assetNo}`.slice(0, 160), body: `${reference}: ${what}`,
  });
}

/** Several FMS updates at once (AI Lookup "Confirm all"). */
function fmsTasks(c, n, source) {
  if (!n) return null;
  return notifications.create(c, { type: "fms.tasks", permission: "fms.confirm", link: "/admin/fms.html", title: `${plural(n, "FMS update")} to enter (${source})` });
}

/** An approved GPS installation / replacement on a 007- truck: it now waits for its WASL form. */
function waslNewTruck(c, { transactionId, reference, assetNo, operation }) {
  return notifications.create(c, {
    type: "wasl.new_truck", permission: "wasl.manage", link: "/admin/wasl.html", entityType: "transaction", entityId: transactionId,
    title: `WASL form needed: ${assetNo} (${operation === "new" ? "GPS installed" : "GPS replaced"})`, body: `${reference} was approved. The truck is in New GPS installations.`,
  });
}

/** An employee now drives several assets. */
function duplicateDriver(c, { assetId, assetNo, driver, others, by }) {
  return notifications.create(c, {
    type: "driver.duplicate", permission: "assets.manage", link: "/admin/drivers.html", entityType: "asset", entityId: assetId,
    title: `Duplicate driver: ${driver} drives ${assetNo} and ${others.join(", ")}`.slice(0, 160), body: `Kept on both by ${by}. Review it in Duplicate Drivers.`,
  });
}
function duplicateDrivers(c, n, source) {
  if (!n) return null;
  return notifications.create(c, { type: "driver.duplicates", permission: "assets.manage", link: "/admin/drivers.html", title: `${plural(n, "duplicate driver")} created (${source})`, body: "Review them in Duplicate Drivers." });
}

/** BQ FLEET sync failed (outside any transaction). */
async function fleetSyncFailed(message) {
  await notifications.create(db, { type: "bq_fleet.sync_failed", permission: "integrations.manage", link: "/admin/integrations.html", title: "BQ FLEET sync failed", body: String(message || "").slice(0, 400) });
}

/** The saved Google connection stopped working (once a day at most). */
async function googleBroken(message) {
  if (!(await mark(db, "google.broken", riyadhDay()))) return;
  await notifications.create(db, { type: "integration.google_broken", permission: "integrations.manage", link: "/admin/integrations.html", title: "Google (BQ FLEET) connection stopped working", body: `${String(message || "").slice(0, 300)} Connect Google again in Google Sheets Sync.` });
}

// ------------------------------------------------------------ the attention check
/** Remember an item; true when it was not reported before. */
async function mark(c, kind, key) {
  const r = await c.query("INSERT INTO alert_marks (kind, key) VALUES ($1, $2) ON CONFLICT DO NOTHING", [kind, String(key).slice(0, 120)]);
  return r.rowCount === 1;
}
/** Marks the items not reported yet and returns them. */
async function fresh(c, kind, items, keyOf) {
  const out = [];
  for (const it of items) if (await mark(c, kind, keyOf(it))) out.push(it);
  return out;
}
/** Forget items that no longer need attention, so they are reported again if they come back. */
async function forgetExcept(c, kind, keys) {
  await c.query("DELETE FROM alert_marks WHERE kind = $1 AND NOT (key = ANY($2::text[]))", [kind, keys.map(String)]);
}
/** Few new items: one notification each; many: one summary. */
async function oneByOneOrSummary(c, items, each, summary) {
  if (!items.length) return;
  if (items.length <= ONE_BY_ONE) for (const it of items) await notifications.create(c, each(it));
  else await notifications.create(c, summary(items));
}

async function overdueOperations(c) {
  const { rows } = await c.query(
    `SELECT t.id, t.reference, t.category, t.operation, t.technician_name, coalesce(a.asset_no, t.new_asset_no) AS asset_no
       FROM transactions t LEFT JOIN assets a ON a.id = t.asset_id
      WHERE t.status = 'pending' AND t.submitted_at < now() - make_interval(hours => $1) ORDER BY t.submitted_at`,
    [OVERDUE_HOURS]
  );
  await forgetExcept(c, "op.overdue", rows.map((r) => r.id));
  const tx = require("./transactions.service");
  await oneByOneOrSummary(c, await fresh(c, "op.overdue", rows, (r) => r.id),
    (r) => ({ type: "operation.overdue", permission: "operations.approve", link: `/admin/approvals.html?tx=${r.id}`, entityType: "transaction", entityId: r.id, title: `Waiting more than ${OVERDUE_HOURS} hours: ${r.reference} · ${tx.opLabel(r.category, r.operation)} · ${r.asset_no}`.slice(0, 160), body: `Submitted by ${r.technician_name}.` }),
    (list) => ({ type: "operation.overdue", permission: "operations.approve", link: "/admin/approvals.html", title: `${plural(list.length, "operation")} waiting for approval more than ${OVERDUE_HOURS} hours`, body: list.map((r) => r.reference).slice(0, 20).join(", ") }));
}

async function overdueFms(c) {
  const { rows } = await c.query(
    `SELECT f.id, f.reference, f.task_type, a.asset_no FROM fms_tasks f JOIN assets a ON a.id = f.asset_id
      WHERE f.status = 'waiting' AND f.created_at < now() - make_interval(hours => $1) ORDER BY f.created_at`,
    [OVERDUE_HOURS]
  );
  await forgetExcept(c, "fms.overdue", rows.map((r) => r.id));
  const { TYPE_LABEL } = require("./fms.service");
  await oneByOneOrSummary(c, await fresh(c, "fms.overdue", rows, (r) => r.id),
    (r) => ({ type: "fms.overdue", permission: "fms.confirm", link: "/admin/fms.html", entityType: "fms_task", entityId: r.id, title: `Not entered in the FMS after ${OVERDUE_HOURS} hours: ${TYPE_LABEL[r.task_type] || r.task_type} · ${r.asset_no}`.slice(0, 160), body: r.reference }),
    (list) => ({ type: "fms.overdue", permission: "fms.confirm", link: "/admin/fms.html", title: `${plural(list.length, "FMS update")} not entered after ${OVERDUE_HOURS} hours`, body: list.map((r) => r.reference).slice(0, 20).join(", ") }));
}

/**
 * WASL forms that have stayed in one status (decision 13 Dec 2026): an alert at 24, 48, 72
 * hours and every further 24 hours while Exported, Sent to IOT or Integration completed;
 * Sent to IOT also at 12 hours (12, 24, 48, 72…). OC Printed is the last step. Each alert
 * replaces the form's previous one in the bell (notifications.service SOLVED).
 */
const WASL_EVERY_HOURS = 24;
const WASL_EARLY_HOURS = { "Sent to IOT": 12 }; // an extra first alert before 24 hours
const WASL_WAITING = ["Exported", "Sent to IOT", "Integration completed"];
const WASL_FIRST_HOURS = Math.min(WASL_EVERY_HOURS, ...Object.values(WASL_EARLY_HOURS));
/** The last alert point reached (hours), or 0 when none is due yet. */
function waslReached(status, ageHours) {
  if (ageHours >= WASL_EVERY_HOURS) return Math.floor(ageHours / WASL_EVERY_HOURS) * WASL_EVERY_HOURS;
  const early = WASL_EARLY_HOURS[status];
  return early && ageHours >= early ? early : 0;
}
const WASL_NEXT = {
  Exported: "Send it to IOT, then update the status.",
  "Sent to IOT": "Follow up with IOT, then update the status or the remarks.",
  "Integration completed": "Print the operation card, then set the status to OC Printed.",
};
async function stuckWaslForms(c) {
  // Since when the form has had its current status (remarks updates do not count).
  const { rows: all } = await c.query(
    `SELECT f.id, f.reference, f.asset_no, f.status, s.since, extract(epoch FROM now() - s.since) / 3600 AS age_hours
       FROM wasl_forms f
       JOIN LATERAL (SELECT min(h.changed_at) AS since FROM wasl_form_status_history h
                      WHERE h.form_id = f.id AND h.status = f.status
                        AND h.changed_at > coalesce((SELECT max(h2.changed_at) FROM wasl_form_status_history h2 WHERE h2.form_id = f.id AND h2.status <> f.status), '-infinity')) s ON true
      WHERE f.status = ANY($1::text[]) AND s.since <= now() - make_interval(hours => $2::int) ORDER BY s.since`,
    [WASL_WAITING, WASL_FIRST_HOURS]
  );
  const rows = all.map((r) => ({ ...r, reached: waslReached(r.status, Number(r.age_hours)) })).filter((r) => r.reached > 0);
  // One mark per form, status period and alert point: the next point is a new alert.
  const key = (r) => `${r.id}:${new Date(r.since).getTime()}:${r.reached}`;
  await forgetExcept(c, "wasl.stuck", rows.map(key));
  // Up to 24 hours the time reads in hours; after that in whole days (2 days, 3 days, ...).
  const waited = (r) => (r.reached <= 24 ? `${r.reached} hours` : `${Math.round(r.reached / 24)} days`);
  await oneByOneOrSummary(c, await fresh(c, "wasl.stuck", rows, key),
    (r) => ({ type: "wasl.form_stuck", permission: "wasl.manage", link: "/admin/wasl.html", entityType: "wasl_form", entityId: r.id, title: `${r.reference} · ${r.asset_no} has been ${r.status} for ${waited(r)}`, body: WASL_NEXT[r.status] }),
    (list) => ({ type: "wasl.form_stuck", permission: "wasl.manage", link: "/admin/wasl.html", title: `${plural(list.length, "WASL form")} waiting too long in the same status`, body: list.map((r) => `${r.reference} (${r.status}, ${waited(r)})`).slice(0, 20).join(", ") }));
}

const STOCK = [
  { key: "gps_device", label: "GPS devices", permission: "devices.manage", link: "/admin/devices.html", sql: "SELECT count(*)::int AS n FROM devices d WHERE d.device_type = 'gps' AND {FREE_DEVICE}" },
  { key: "dashcam_device", label: "Dashcam devices", permission: "devices.manage", link: "/admin/devices.html", sql: "SELECT count(*)::int AS n FROM devices d WHERE d.device_type = 'dashcam' AND {FREE_DEVICE}" },
  { key: "gps_sim", label: "GPS SIM cards", permission: "sims.manage", link: "/admin/sims.html", sql: "SELECT count(*)::int AS n FROM sim_cards s WHERE s.sim_category = 'gps' AND {FREE_SIM}" },
  { key: "dashcam_sim", label: "Dashcam SIM cards", permission: "sims.manage", link: "/admin/sims.html", sql: "SELECT count(*)::int AS n FROM sim_cards s WHERE s.sim_category = 'dashcam' AND {FREE_SIM}" },
];
async function lowStock(c) {
  const { FREE_DEVICE, FREE_SIM } = require("./technicianForm.service");
  for (const s of STOCK) {
    const n = (await c.query(s.sql.replace("{FREE_DEVICE}", FREE_DEVICE).replace("{FREE_SIM}", FREE_SIM))).rows[0].n;
    if (n >= LOW_STOCK) {
      await c.query("DELETE FROM alert_marks WHERE kind = 'stock.low' AND key = $1", [s.key]); // reported again if it drops later
      continue;
    }
    if (await mark(c, "stock.low", s.key)) {
      await notifications.create(c, { type: "stock.low", permission: s.permission, link: s.link, title: `Low stock: ${plural(n, "available item")} left in ${s.label}`, body: `Below ${LOW_STOCK}. Counts Available, unreserved items that are not installed.` });
    }
  }
}

async function cancellations(c) {
  const sims = (await c.query(
    `SELECT s.id, s.iccid FROM sim_cards s
      WHERE s.profile = 'public' AND s.status = 'public'
        AND NOT EXISTS (SELECT 1 FROM installations i WHERE i.sim_card_id = s.id AND i.removed_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM cancellation_batch_items x WHERE x.sim_id = s.id AND x.batch_open)`
  )).rows;
  await forgetExcept(c, "cancel.waiting", sims.map((s) => s.id));
  const added = await fresh(c, "cancel.waiting", sims, (s) => s.id);
  if (added.length) {
    await notifications.create(c, { type: "cancellation.waiting", permission: "cancellation.manage", link: "/admin/cancellation.html", title: `${plural(added.length, "Public SIM")} removed and waiting for a cancellation batch`, body: `${sims.length} waiting in total.` });
  }
  const batches = (await c.query(
    "SELECT id, batch_no FROM cancellation_batches WHERE status = 'exported' AND exported_at < now() - make_interval(hours => $1)", [OVERDUE_HOURS]
  )).rows;
  await forgetExcept(c, "cancel.exported", batches.map((b) => b.id));
  for (const b of await fresh(c, "cancel.exported", batches, (x) => x.id)) {
    await notifications.create(c, { type: "cancellation.not_sent", permission: "cancellation.manage", link: "/admin/cancellation.html", entityType: "cancellation_batch", entityId: b.id, title: `${b.batch_no} exported more than ${OVERDUE_HOURS} hours ago and not sent to IOT yet` });
  }
}

/** Once a day: operation cards (WASL) and BQ FLEET documents expiring soon or expired. */
async function dailyExpiry(c) {
  const day = riyadhDay();
  if (await mark(c, "daily.opcards", day)) {
    const items = await require("./wasl.service").expiring();
    const expired = items.filter((t) => t.operationCard.tone === "danger").length;
    const soon = items.length - expired;
    if (items.length) {
      await notifications.create(c, { type: "wasl.cards_expiring", permission: "wasl.manage", link: "/admin/wasl.html", title: `Operation cards: ${soon} expiring soon, ${expired} expired`, body: "See Operation cards expiring in WASL & TGA." });
    }
  }
  if (await mark(c, "daily.documents", day)) {
    const r = (await c.query(
      `SELECT (SELECT count(DISTINCT asset_id)::int FROM asset_documents WHERE expiry_date < current_date) AS expired,
              (SELECT count(DISTINCT asset_id)::int FROM asset_documents WHERE expiry_date BETWEEN current_date AND current_date + 30) AS soon`
    )).rows[0];
    if (r.expired || r.soon) {
      await notifications.create(c, { type: "assets.documents_expiring", permission: "assets.manage", link: "/admin/assets.html", title: `BQ FLEET documents: ${plural(r.soon, "asset")} expiring within 30 days, ${plural(r.expired, "asset")} expired`, body: "Registration, MVPI or operation card, as read from BQ FLEET." });
    }
  }
  await c.query("DELETE FROM alert_marks WHERE kind LIKE 'daily.%' AND created_at < now() - interval '7 days'");
  await c.query("DELETE FROM alert_marks WHERE kind = 'google.broken' AND created_at < now() - interval '7 days'");
}

const CHECKS = [overdueOperations, overdueFms, stuckWaslForms, lowStock, cancellations, dailyExpiry];

/** Run every check; one failing check does not stop the others. Only one server runs it at a time. */
async function runChecks() {
  const done = [];
  for (const check of CHECKS) {
    try {
      await db.withTransaction(async (c) => {
        const got = (await c.query("SELECT pg_try_advisory_xact_lock(hashtext('alerts.' || $1)) AS ok", [check.name])).rows[0].ok;
        if (got) { await check(c); done.push(check.name); }
      });
    } catch (err) {
      logger.warn("alert_check_failed", { check: check.name, error: err.message });
    }
  }
  return done;
}

/** Start the 15-minute check (not in tests). Returns a function that stops it. */
function startChecks() {
  const tick = () => runChecks().catch((err) => logger.warn("alert_checks_failed", { error: err.message }));
  const first = setTimeout(tick, 30 * 1000);
  const timer = setInterval(tick, CHECK_EVERY_MS);
  first.unref(); timer.unref();
  return () => { clearTimeout(first); clearInterval(timer); };
}

module.exports = {
  OVERDUE_HOURS, LOW_STOCK, onAudit, fmsTask, fmsTasks, waslNewTruck, duplicateDriver, duplicateDrivers,
  fleetSyncFailed, googleBroken, runChecks, startChecks,
};
