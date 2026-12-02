"use strict";

const crypto = require("node:crypto");
const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");

/**
 * The shared technician link (decision R-02, 2 Dec 2026).
 *
 * One link at a time. Creating a new link revokes the previous one, so a link
 * that has been passed on too widely is cut off by replacing it. The link is
 * shown to the administrator once; only its SHA-256 hash is stored. The key
 * travels in the address fragment (#k=...), so it never reaches server logs;
 * the technician page keeps it and sends it in the X-Technician-Key header.
 */

const hash = (key) => crypto.createHash("sha256").update(String(key)).digest("hex");
const TOUCH_EVERY_MS = 5 * 60 * 1000;

async function status() {
  const { rows } = await db.query(
    `SELECT l.id, l.created_at, l.last_used_at, u.display_name AS created_by
       FROM technician_access_links l LEFT JOIN users u ON u.id = l.created_by_user_id
      WHERE l.revoked_at IS NULL`
  );
  const r = rows[0];
  return r ? { active: true, createdAt: r.created_at, createdBy: r.created_by, lastUsedAt: r.last_used_at } : { active: false };
}

/** Create the shared link (revoking the current one). Returns the key, shown once. */
async function create(principal, requestId) {
  const key = crypto.randomBytes(24).toString("base64url");
  await db.withTransaction(async (c) => {
    const old = await c.query("UPDATE technician_access_links SET revoked_at = now(), revoked_by_user_id = $1 WHERE revoked_at IS NULL RETURNING id", [principal.userId]);
    const { rows } = await c.query("INSERT INTO technician_access_links (token_hash, created_by_user_id) VALUES ($1, $2) RETURNING id", [hash(key), principal.userId]);
    await audit.record(c, {
      actor: audit.actorOf(principal), action: old.rowCount ? "technician_link.replaced" : "technician_link.created",
      entityType: "technician_access_link", entityId: rows[0].id, entityLabel: "Technician link", requestId,
    });
  });
  return { key };
}

async function revoke(principal, requestId) {
  await db.withTransaction(async (c) => {
    const { rows } = await c.query("UPDATE technician_access_links SET revoked_at = now(), revoked_by_user_id = $1 WHERE revoked_at IS NULL RETURNING id", [principal.userId]);
    if (!rows[0]) throw AppError.notFound("There is no active technician link");
    await audit.record(c, { actor: audit.actorOf(principal), action: "technician_link.revoked", entityType: "technician_access_link", entityId: rows[0].id, entityLabel: "Technician link", requestId });
  });
  return status();
}

/** The active link for a key, or null. */
async function verify(key) {
  if (!key || typeof key !== "string" || key.length > 100) return null;
  const { rows } = await db.query("SELECT id, last_used_at FROM technician_access_links WHERE token_hash = $1 AND revoked_at IS NULL", [hash(key)]);
  const link = rows[0];
  if (!link) return null;
  if (!link.last_used_at || Date.now() - new Date(link.last_used_at).getTime() > TOUCH_EVERY_MS) {
    await db.query("UPDATE technician_access_links SET last_used_at = now() WHERE id = $1", [link.id]);
  }
  return { id: link.id };
}

module.exports = { status, create, revoke, verify, hash };
