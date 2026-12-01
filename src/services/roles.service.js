"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const { ROLES } = require("../auth/permissions");
const audit = require("./audit.service");

/**
 * Roles (user types) and their permissions (permission users.manage).
 * User types are data: a new user type is a new role here, with no code change.
 *
 * - The System Administrator role always has every permission and cannot be edited.
 * - Built-in roles cannot be deleted; a role with users cannot be deleted.
 * - System-Administrator-only permissions cannot be put on any other role.
 */

async function listPermissions() {
  const { rows } = await db.query("SELECT code, description, system_admin_only FROM permissions ORDER BY code");
  return rows.map((r) => ({ code: r.code, description: r.description, systemAdminOnly: r.system_admin_only }));
}

const ROLE_SELECT = `
  SELECT r.id, r.code, r.name, r.description, r.is_system,
         COALESCE((SELECT array_agg(rp.permission_code ORDER BY rp.permission_code) FROM role_permissions rp WHERE rp.role_id = r.id), '{}') AS permissions,
         (SELECT count(*)::int FROM user_roles ur WHERE ur.role_id = r.id) AS user_count
    FROM roles r`;

function toDto(r) {
  return { id: r.id, code: r.code, name: r.name, description: r.description, isSystem: r.is_system, permissions: r.permissions, userCount: r.user_count };
}

async function list() {
  const { rows } = await db.query(`${ROLE_SELECT} ORDER BY r.is_system DESC, lower(r.name)`);
  return rows.map(toDto);
}

async function getById(id, client = db) {
  const { rows } = await client.query(`${ROLE_SELECT} WHERE r.id = $1`, [id]);
  return rows[0] ? toDto(rows[0]) : null;
}

async function checkPermissions(client, codes) {
  const { rows } = await client.query("SELECT code, system_admin_only FROM permissions WHERE code = ANY($1::text[])", [codes]);
  if (rows.length !== new Set(codes).size) throw AppError.validation([{ field: "permissions", message: "Unknown permission" }]);
  const adminOnly = rows.filter((r) => r.system_admin_only).map((r) => r.code);
  if (adminOnly.length) throw AppError.validation([{ field: "permissions", message: `Only the System Administrator can have: ${adminOnly.join(", ")}` }]);
}

async function setPermissions(client, roleId, codes) {
  await client.query("DELETE FROM role_permissions WHERE role_id = $1", [roleId]);
  for (const code of new Set(codes)) await client.query("INSERT INTO role_permissions (role_id, permission_code) VALUES ($1, $2)", [roleId, code]);
}

const view = (r) => ({ code: r.code, name: r.name, description: r.description, permissions: r.permissions });

async function create(principal, { code, name, description = "", permissions = [] }, requestId) {
  try {
    return await db.withTransaction(async (c) => {
      await checkPermissions(c, permissions);
      const { rows } = await c.query("INSERT INTO roles (code, name, description) VALUES ($1, $2, $3) RETURNING id", [code, name.trim(), description.trim()]);
      await setPermissions(c, rows[0].id, permissions);
      const role = await getById(rows[0].id, c);
      await audit.record(c, { actor: audit.actorOf(principal), action: "role.created", entityType: "role", entityId: role.id, entityLabel: role.name, after: view(role), requestId });
      return role;
    });
  } catch (err) {
    if (err && err.code === "23505") throw AppError.conflict("A role with this code or name already exists");
    throw err;
  }
}

async function update(principal, id, patch, requestId) {
  try {
    return await db.withTransaction(async (c) => {
      const before = await getById(id, c);
      if (!before) throw AppError.notFound("Role not found");
      if (before.code === ROLES.SYSTEM_ADMINISTRATOR) throw AppError.conflict("The System Administrator role always has every permission and cannot be changed");
      if (patch.permissions) await checkPermissions(c, patch.permissions);
      await c.query(
        "UPDATE roles SET name = COALESCE($2, name), description = COALESCE($3, description), updated_at = now() WHERE id = $1",
        [id, patch.name === undefined ? null : patch.name.trim(), patch.description === undefined ? null : patch.description.trim()]
      );
      if (patch.permissions) await setPermissions(c, id, patch.permissions);
      const after = await getById(id, c);
      await audit.record(c, { actor: audit.actorOf(principal), action: "role.updated", entityType: "role", entityId: id, entityLabel: after.name, before: view(before), after: view(after), requestId });
      return after;
    });
  } catch (err) {
    if (err && err.code === "23505") throw AppError.conflict("A role with this name already exists");
    throw err;
  }
}

async function remove(principal, id, requestId) {
  return db.withTransaction(async (c) => {
    const role = await getById(id, c);
    if (!role) throw AppError.notFound("Role not found");
    if (role.isSystem) throw AppError.conflict("Built-in roles cannot be deleted");
    if (role.userCount > 0) throw AppError.conflict(`This role is given to ${role.userCount} user(s). Change their role first.`);
    await c.query("DELETE FROM roles WHERE id = $1", [id]);
    await audit.record(c, { actor: audit.actorOf(principal), action: "role.deleted", entityType: "role", entityId: id, entityLabel: role.name, before: view(role), requestId });
  });
}

module.exports = { listPermissions, list, getById, create, update, remove };
