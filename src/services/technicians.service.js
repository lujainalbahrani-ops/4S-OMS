"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");

/**
 * Technician List (permission technicians.manage). Technicians never sign in;
 * the no-login form shows active technicians in a dropdown. Names are unique
 * (case-insensitive). Technicians are never deleted, only made inactive, so
 * their past operations keep their name.
 */

function toDto(r) {
  return { id: r.id, displayName: r.display_name, isActive: r.is_active, createdAt: r.created_at, updatedAt: r.updated_at };
}

async function list({ active } = {}) {
  const params = [];
  let where = "";
  if (active !== undefined) {
    params.push(active);
    where = "WHERE is_active = $1";
  }
  const { rows } = await db.query(`SELECT * FROM technicians ${where} ORDER BY is_active DESC, lower(display_name)`, params);
  return rows.map(toDto);
}

function duplicate(err) {
  if (err && err.code === "23505") return AppError.conflict("A technician with this name already exists");
  return err;
}

async function create(principal, { displayName }, requestId) {
  try {
    return await db.withTransaction(async (c) => {
      const { rows } = await c.query("INSERT INTO technicians (display_name) VALUES ($1) RETURNING *", [displayName.trim()]);
      const t = toDto(rows[0]);
      await audit.record(c, { actor: audit.actorOf(principal), action: "technician.created", entityType: "technician", entityId: t.id, entityLabel: t.displayName, after: { displayName: t.displayName, isActive: t.isActive }, requestId });
      return t;
    });
  } catch (err) {
    throw duplicate(err);
  }
}

async function update(principal, id, { displayName, isActive }, requestId) {
  try {
    return await db.withTransaction(async (c) => {
      const cur = await c.query("SELECT * FROM technicians WHERE id = $1 FOR UPDATE", [id]);
      if (!cur.rows[0]) throw AppError.notFound("Technician not found");
      const before = toDto(cur.rows[0]);
      const { rows } = await c.query(
        "UPDATE technicians SET display_name = COALESCE($2, display_name), is_active = COALESCE($3, is_active), updated_at = now() WHERE id = $1 RETURNING *",
        [id, displayName === undefined ? null : displayName.trim(), isActive === undefined ? null : isActive]
      );
      const after = toDto(rows[0]);
      await audit.record(c, {
        actor: audit.actorOf(principal),
        action: "technician.updated",
        entityType: "technician",
        entityId: id,
        entityLabel: after.displayName,
        before: { displayName: before.displayName, isActive: before.isActive },
        after: { displayName: after.displayName, isActive: after.isActive },
        requestId,
      });
      return after;
    });
  } catch (err) {
    throw duplicate(err);
  }
}

module.exports = { list, create, update };
