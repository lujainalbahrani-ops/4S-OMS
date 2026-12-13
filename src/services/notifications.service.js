"use strict";

const db = require("../config/db");

/**
 * In-app notifications (the bell). A notification is shown to every user who holds
 * its audience permission; each user marks it read for themselves. Kept for 60 days.
 * Created inside the caller's transaction so it exists only if the change it reports
 * was saved.
 *
 * The bell lists only what still needs looking at (decision 13 Dec 2026):
 *   - a notification leaves a user's bell once that user has read it (opened it, or
 *     Mark all as read);
 *   - it leaves everyone's bell once what it reports is solved (see SOLVED), e.g. a new
 *     operation once it is approved or rejected. Worked out when the bell is read, so
 *     no service has to remember to clear it.
 */

const KEEP_DAYS = 60;

/**
 * Audience of administration alerts that only the System Administrator should see
 * (decision 13 Dec 2026), e.g. the installation sheet import. Only the System
 * Administrator holds settings.manage (SYSTEM_ADMINISTRATOR_ONLY).
 */
const ADMIN = "settings.manage";

/** True when what the notification reports no longer needs anyone (one rule per type). */
const SOLVED = `(
  n.entity_id IS NOT NULL AND (
    (n.type IN ('operation.submitted', 'operation.overdue')
      AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.id = n.entity_id AND t.status = 'pending'))
    OR (n.type = 'operation.returned'
      AND NOT EXISTS (SELECT 1 FROM operation_returns o WHERE o.transaction_id = n.entity_id AND o.decision IS NULL))
    OR (n.type IN ('fms.task', 'fms.overdue')
      AND NOT EXISTS (SELECT 1 FROM fms_tasks f WHERE f.id = n.entity_id AND f.status = 'waiting'))
    OR (n.type = 'asset.bq_decision'
      AND NOT EXISTS (SELECT 1 FROM assets a WHERE a.id = n.entity_id AND a.bq_link_status = 'needs_decision'))
    OR (n.type = 'wasl.new_truck'
      AND EXISTS (SELECT 1 FROM transactions t JOIN wasl_forms w ON w.asset_id = t.asset_id AND w.exported_at > t.decided_at WHERE t.id = n.entity_id))
    OR (n.type = 'wasl.form_stuck' AND (
      -- OC Printed or deleted
      NOT EXISTS (SELECT 1 FROM wasl_forms w WHERE w.id = n.entity_id AND w.status IN ('Exported', 'Sent to IOT', 'Integration completed'))
      -- replaced by the next 24-hour alert of the same form
      OR EXISTS (SELECT 1 FROM notifications n2 WHERE n2.type = n.type AND n2.entity_id = n.entity_id AND n2.created_at > n.created_at)
      -- the status changed after the alert (a remarks update keeps the status)
      OR EXISTS (SELECT 1 FROM wasl_form_status_history h WHERE h.form_id = n.entity_id AND h.changed_at > n.created_at
                   AND h.status IS DISTINCT FROM (SELECT h0.status FROM wasl_form_status_history h0 WHERE h0.form_id = n.entity_id AND h0.changed_at <= n.created_at
                                                   ORDER BY h0.changed_at DESC, h0.id DESC LIMIT 1))))
    OR (n.type = 'cancellation.not_sent'
      AND NOT EXISTS (SELECT 1 FROM cancellation_batches b WHERE b.id = n.entity_id AND b.status = 'exported'))
    OR (n.type = 'user.locked'
      AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = n.entity_id AND u.locked_until > now()))
  )
)`;

async function create(c, { type, title, body = null, permission, link = null, entityType = null, entityId = null }) {
  await c.query(
    `INSERT INTO notifications (type, title, body, audience_permission, link, entity_type, entity_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [type, String(title).slice(0, 160), body ? String(body).slice(0, 500) : null, permission, link, entityType, entityId]
  );
}

async function listFor(principal, { limit = 30 } = {}) {
  const perms = principal.permissions || [];
  // Unread by this user and not solved yet: everything else has left the bell.
  const open = `n.audience_permission = ANY($1::text[]) AND n.created_at > now() - make_interval(days => $3)
        AND NOT EXISTS (SELECT 1 FROM notification_reads r WHERE r.notification_id = n.id AND r.user_id = $2)
        AND NOT ${SOLVED}`;
  const { rows } = await db.query(
    `SELECT n.id, n.type, n.title, n.body, n.link, n.created_at FROM notifications n
      WHERE ${open} ORDER BY n.created_at DESC LIMIT $4`,
    [perms, principal.userId, KEEP_DAYS, limit]
  );
  const unread = (await db.query(`SELECT count(*)::int AS n FROM notifications n WHERE ${open}`, [perms, principal.userId, KEEP_DAYS])).rows[0].n;
  return {
    unread,
    items: rows.map((r) => ({ id: r.id, type: r.type, title: r.title, body: r.body, link: r.link, createdAt: r.created_at, read: false })),
  };
}

/** Mark one notification (id) or all visible ones (id null) as read. */
async function markRead(principal, id = null) {
  const perms = principal.permissions || [];
  await db.query(
    `INSERT INTO notification_reads (notification_id, user_id)
     SELECT n.id, $2 FROM notifications n
      WHERE n.audience_permission = ANY($1::text[]) AND ($3::uuid IS NULL OR n.id = $3)
        AND NOT EXISTS (SELECT 1 FROM notification_reads r WHERE r.notification_id = n.id AND r.user_id = $2)`,
    [perms, principal.userId, id]
  );
  return listFor(principal);
}

module.exports = { ADMIN, create, listFor, markRead };
