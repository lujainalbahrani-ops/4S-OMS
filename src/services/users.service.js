"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const { hashPassword } = require("../auth/password");
const { ROLES } = require("../auth/permissions");
const audit = require("./audit.service");

/**
 * Users & Roles administration (permission users.manage).
 *
 * Safeguards:
 *  - nobody can deactivate themselves or remove their own System Administrator role;
 *  - the last active System Administrator can never be deactivated or demoted;
 *  - System-Administrator-only permissions cannot be granted to a user;
 *  - the administrator sets the password when adding a user and when resetting one
 *    (password policy checked here); the account is ready at once, with no forced change.
 *    The password is only stored as a hash and is never returned, logged or audited.
 */

const USER_SELECT = `
  SELECT u.id, u.email, u.display_name, u.is_active, u.must_change_password, u.last_login_at, u.locked_until,
         u.created_at,
         COALESCE((SELECT json_agg(json_build_object('id', r.id, 'code', r.code, 'name', r.name) ORDER BY r.name)
                     FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id), '[]') AS roles,
         COALESCE((SELECT array_agg(up.permission_code ORDER BY up.permission_code)
                     FROM user_permissions up WHERE up.user_id = u.id), '{}') AS extra_permissions
    FROM users u`;

function toDto(r) {
  return {
    id: r.id,
    email: r.email,
    displayName: r.display_name,
    isActive: r.is_active,
    mustChangePassword: r.must_change_password,
    lastLoginAt: r.last_login_at,
    lockedUntil: r.locked_until && new Date(r.locked_until) > new Date() ? r.locked_until : null,
    createdAt: r.created_at,
    roles: r.roles,
    extraPermissions: r.extra_permissions,
  };
}

/** What the audit log keeps about a user (never a password or hash). */
function auditView(u) {
  return { email: u.email, displayName: u.displayName, isActive: u.isActive, roles: u.roles.map((r) => r.code), extraPermissions: u.extraPermissions };
}

async function list() {
  const { rows } = await db.query(`${USER_SELECT} ORDER BY lower(u.display_name)`);
  return rows.map(toDto);
}

async function getById(id, client = db) {
  const { rows } = await client.query(`${USER_SELECT} WHERE u.id = $1`, [id]);
  return rows[0] ? toDto(rows[0]) : null;
}

async function checkRoles(client, roleIds) {
  const { rows } = await client.query("SELECT id, code FROM roles WHERE id = ANY($1::uuid[])", [roleIds]);
  if (rows.length !== new Set(roleIds).size) throw AppError.validation([{ field: "roleIds", message: "Unknown role" }]);
  return rows;
}

async function checkExtraPermissions(client, codes) {
  if (!codes.length) return;
  const { rows } = await client.query("SELECT code, system_admin_only FROM permissions WHERE code = ANY($1::text[])", [codes]);
  if (rows.length !== new Set(codes).size) throw AppError.validation([{ field: "extraPermissions", message: "Unknown permission" }]);
  const adminOnly = rows.filter((r) => r.system_admin_only).map((r) => r.code);
  if (adminOnly.length) {
    throw AppError.validation([{ field: "extraPermissions", message: `Only the System Administrator can have: ${adminOnly.join(", ")}` }]);
  }
}

async function activeAdminCount(client, excludingUserId) {
  const { rows } = await client.query(
    `SELECT count(DISTINCT u.id)::int AS n
       FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
      WHERE r.code = $1 AND u.is_active AND u.id <> $2`,
    [ROLES.SYSTEM_ADMINISTRATOR, excludingUserId]
  );
  return rows[0].n;
}

/** Sign the user out everywhere (sessions stored by connect-pg-simple). */
async function revokeSessions(client, userId) {
  await client.query("DELETE FROM sessions WHERE sess ->> 'userId' = $1", [userId]);
}

function uniqueViolation(err) {
  return err && err.code === "23505";
}

async function create(principal, { email, displayName, password, roleIds, extraPermissions = [] }, requestId) {
  const hash = await hashPassword(password); // checks the password policy first
  try {
    return await db.withTransaction(async (c) => {
      await checkRoles(c, roleIds);
      await checkExtraPermissions(c, extraPermissions);
      const { rows } = await c.query(
        `INSERT INTO users (email, display_name, password_hash, must_change_password, created_by_user_id)
         VALUES ($1, $2, $3, false, $4) RETURNING id`,
        [email.trim().toLowerCase(), displayName.trim(), hash, principal.userId]
      );
      const id = rows[0].id;
      for (const roleId of new Set(roleIds)) {
        await c.query("INSERT INTO user_roles (user_id, role_id, granted_by_user_id) VALUES ($1, $2, $3)", [id, roleId, principal.userId]);
      }
      for (const code of new Set(extraPermissions)) {
        await c.query("INSERT INTO user_permissions (user_id, permission_code, granted_by_user_id) VALUES ($1, $2, $3)", [id, code, principal.userId]);
      }
      const user = await getById(id, c);
      await audit.record(c, { actor: audit.actorOf(principal), action: "user.created", entityType: "user", entityId: id, entityLabel: user.email, after: auditView(user), requestId });
      return { user };
    });
  } catch (err) {
    if (uniqueViolation(err)) throw AppError.conflict("A user with this email already exists");
    throw err;
  }
}

async function update(principal, id, patch, requestId) {
  return db.withTransaction(async (c) => {
    const before = await getById(id, c);
    if (!before) throw AppError.notFound("User not found");
    const isSelf = id === principal.userId;
    const wasAdmin = before.roles.some((r) => r.code === ROLES.SYSTEM_ADMINISTRATOR);

    let newRoleCodes = before.roles.map((r) => r.code);
    if (patch.roleIds) newRoleCodes = (await checkRoles(c, patch.roleIds)).map((r) => r.code);
    const willBeAdmin = newRoleCodes.includes(ROLES.SYSTEM_ADMINISTRATOR);
    const willBeActive = patch.isActive === undefined ? before.isActive : patch.isActive;

    if (isSelf && patch.isActive === false) throw AppError.conflict("You cannot deactivate your own account");
    if (isSelf && wasAdmin && !willBeAdmin) throw AppError.conflict("You cannot remove your own System Administrator role");
    if (wasAdmin && before.isActive && (!willBeAdmin || !willBeActive) && (await activeAdminCount(c, id)) === 0) {
      throw AppError.conflict("This is the last active System Administrator. Add another one first.");
    }

    if (patch.displayName !== undefined || patch.isActive !== undefined) {
      await c.query(
        "UPDATE users SET display_name = COALESCE($2, display_name), is_active = COALESCE($3, is_active), updated_at = now() WHERE id = $1",
        [id, patch.displayName === undefined ? null : patch.displayName.trim(), patch.isActive === undefined ? null : patch.isActive]
      );
    }
    if (patch.roleIds) {
      await c.query("DELETE FROM user_roles WHERE user_id = $1", [id]);
      for (const roleId of new Set(patch.roleIds)) {
        await c.query("INSERT INTO user_roles (user_id, role_id, granted_by_user_id) VALUES ($1, $2, $3)", [id, roleId, principal.userId]);
      }
    }
    if (patch.extraPermissions) {
      await checkExtraPermissions(c, patch.extraPermissions);
      await c.query("DELETE FROM user_permissions WHERE user_id = $1", [id]);
      for (const code of new Set(patch.extraPermissions)) {
        await c.query("INSERT INTO user_permissions (user_id, permission_code, granted_by_user_id) VALUES ($1, $2, $3)", [id, code, principal.userId]);
      }
    }
    if (before.isActive && !willBeActive) await revokeSessions(c, id);

    const after = await getById(id, c);
    await audit.record(c, { actor: audit.actorOf(principal), action: "user.updated", entityType: "user", entityId: id, entityLabel: after.email, before: auditView(before), after: auditView(after), requestId });
    return after;
  });
}

/** Set a new password chosen by the administrator; signs the user out everywhere and unlocks the account. */
async function resetPassword(principal, id, { password }, requestId) {
  const hash = await hashPassword(password); // checks the password policy first
  return db.withTransaction(async (c) => {
    const user = await getById(id, c);
    if (!user) throw AppError.notFound("User not found");
    await c.query(
      `UPDATE users SET password_hash = $2, must_change_password = false, failed_login_count = 0, locked_until = NULL,
              password_changed_at = now(), updated_at = now() WHERE id = $1`,
      [id, hash]
    );
    await revokeSessions(c, id);
    await audit.record(c, { actor: audit.actorOf(principal), action: "user.password_reset", entityType: "user", entityId: id, entityLabel: user.email, requestId });
    return { user: await getById(id, c) };
  });
}

module.exports = { list, getById, create, update, resetPassword };
