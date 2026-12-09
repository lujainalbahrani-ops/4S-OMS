"use strict";

const db = require("../config/db");

/**
 * Audit log (append-only table audit_logs, migration 002).
 *
 * record() must be called with the same database client as the change it
 * describes, inside the same transaction, so a change and its audit entry are
 * committed together or not at all. Never pass passwords, hashes or secrets in
 * before/after.
 */

/** Who is acting: a signed-in user, or a label such as "system" / "cli". */
function actorOf(principal, fallbackLabel = "system") {
  if (principal && principal.userId) return { userId: principal.userId, label: principal.displayName || principal.email || "user" };
  return { userId: null, label: fallbackLabel };
}

async function record(client, { actor, action, entityType, entityId = null, entityLabel = null, reason = null, before = null, after = null, requestId = null }) {
  const a = actor || { userId: null, label: "system" };
  await client.query(
    `INSERT INTO audit_logs (actor_user_id, actor_label, action, entity_type, entity_id, entity_label, reason, before_json, after_json, request_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [a.userId, String(a.label).slice(0, 200), action, entityType, entityId, entityLabel, reason, before, after, requestId]
  );
  // Bell notifications for the entries that need someone's attention (same transaction).
  await require("./alerts.service").onAudit(client, { actor: a, action, entityId, entityLabel, reason, after });
}

/** Paginated search of the audit log for the Audit Log screen. */
async function search({ entityType, action, actorUserId, from, to, q, page = 1, pageSize = 50 } = {}) {
  const where = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace("?", `$${params.length}`));
  };
  if (entityType) add("a.entity_type = ?", entityType);
  if (action) add("a.action = ?", action);
  if (actorUserId) add("a.actor_user_id = ?", actorUserId);
  if (from) add("a.created_at >= ?::date", from);
  if (to) add("a.created_at < (?::date + 1)", to);
  if (q) {
    params.push(`%${q}%`);
    where.push(`(a.entity_label ILIKE $${params.length} OR a.actor_label ILIKE $${params.length})`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const total = await db.query(`SELECT count(*)::int AS n FROM audit_logs a ${whereSql}`, params);
  params.push(pageSize, (page - 1) * pageSize);
  const { rows } = await db.query(
    `SELECT a.id, a.created_at, a.actor_user_id, a.actor_label, a.action, a.entity_type, a.entity_id,
            a.entity_label, a.reason, a.before_json, a.after_json
       FROM audit_logs a ${whereSql}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return {
    total: total.rows[0].n,
    page,
    pageSize,
    items: rows.map((r) => ({
      id: r.id,
      at: r.created_at,
      actor: { userId: r.actor_user_id, label: r.actor_label },
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      entityLabel: r.entity_label,
      reason: r.reason,
      before: r.before_json,
      after: r.after_json,
    })),
  };
}

module.exports = { record, search, actorOf };
