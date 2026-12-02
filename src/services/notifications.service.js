"use strict";

const db = require("../config/db");

/**
 * In-app notifications (the bell). A notification is shown to every user who holds
 * its audience permission; each user marks it read for themselves. Kept for 60 days
 * in the bell. Created inside the caller's transaction so it exists only if the
 * change it reports was saved.
 */

const KEEP_DAYS = 60;

async function create(c, { type, title, body = null, permission, link = null, entityType = null, entityId = null }) {
  await c.query(
    `INSERT INTO notifications (type, title, body, audience_permission, link, entity_type, entity_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [type, String(title).slice(0, 160), body ? String(body).slice(0, 500) : null, permission, link, entityType, entityId]
  );
}

async function listFor(principal, { limit = 30 } = {}) {
  const perms = principal.permissions || [];
  const { rows } = await db.query(
    `SELECT n.id, n.type, n.title, n.body, n.link, n.created_at, r.read_at
       FROM notifications n LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = $2
      WHERE n.audience_permission = ANY($1::text[]) AND n.created_at > now() - make_interval(days => $3)
      ORDER BY n.created_at DESC LIMIT $4`,
    [perms, principal.userId, KEEP_DAYS, limit]
  );
  const unread = (await db.query(
    `SELECT count(*)::int AS n FROM notifications n
      WHERE n.audience_permission = ANY($1::text[]) AND n.created_at > now() - make_interval(days => $3)
        AND NOT EXISTS (SELECT 1 FROM notification_reads r WHERE r.notification_id = n.id AND r.user_id = $2)`,
    [perms, principal.userId, KEEP_DAYS]
  )).rows[0].n;
  return {
    unread,
    items: rows.map((r) => ({ id: r.id, type: r.type, title: r.title, body: r.body, link: r.link, createdAt: r.created_at, read: Boolean(r.read_at) })),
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

module.exports = { create, listFor, markRead };
