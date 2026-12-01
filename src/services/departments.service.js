"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");

/** Department / Project list (maintained in the app; managed with settings.manage). */

function toDto(r) {
  return { id: r.id, name: r.name, isActive: r.is_active, sortOrder: r.sort_order, assetCount: r.asset_count === undefined ? undefined : r.asset_count };
}

async function list({ activeOnly = false } = {}) {
  const { rows } = await db.query(
    `SELECT d.*, (SELECT count(*)::int FROM assets a WHERE a.department_id = d.id) AS asset_count
       FROM departments d ${activeOnly ? "WHERE d.is_active" : ""}
      ORDER BY d.sort_order, lower(d.name)`
  );
  return rows.map(toDto);
}

function duplicate(err) {
  return err && err.code === "23505" ? AppError.conflict("A department / project with this name already exists") : err;
}

async function create(principal, { name, sortOrder = 100 }, requestId) {
  try {
    return await db.withTransaction(async (c) => {
      const { rows } = await c.query("INSERT INTO departments (name, sort_order) VALUES ($1, $2) RETURNING *", [name.trim(), sortOrder]);
      const d = toDto(rows[0]);
      await audit.record(c, { actor: audit.actorOf(principal), action: "department.created", entityType: "department", entityId: d.id, entityLabel: d.name, after: { name: d.name, isActive: d.isActive }, requestId });
      return d;
    });
  } catch (err) {
    throw duplicate(err);
  }
}

async function update(principal, id, { name, isActive, sortOrder }, requestId) {
  try {
    return await db.withTransaction(async (c) => {
      const cur = await c.query("SELECT * FROM departments WHERE id = $1 FOR UPDATE", [id]);
      if (!cur.rows[0]) throw AppError.notFound("Department not found");
      const { rows } = await c.query(
        `UPDATE departments SET name = COALESCE($2, name), is_active = COALESCE($3, is_active), sort_order = COALESCE($4, sort_order), updated_at = now()
          WHERE id = $1 RETURNING *`,
        [id, name === undefined ? null : name.trim(), isActive === undefined ? null : isActive, sortOrder === undefined ? null : sortOrder]
      );
      const before = toDto(cur.rows[0]);
      const after = toDto(rows[0]);
      await audit.record(c, { actor: audit.actorOf(principal), action: "department.updated", entityType: "department", entityId: id, entityLabel: after.name, before: { name: before.name, isActive: before.isActive }, after: { name: after.name, isActive: after.isActive }, requestId });
      return after;
    });
  } catch (err) {
    throw duplicate(err);
  }
}

module.exports = { list, create, update };
