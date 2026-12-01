"use strict";

const db = require("../config/db");
const { ROLES, resolvePermissions, isKnownPermission } = require("../auth/permissions");

/**
 * Load the signed-in user's current identity and rights from the database.
 * Called on every authenticated request, so deactivating a user, changing a
 * role or removing a permission takes effect immediately (no stale session).
 *
 * Returns null when the user no longer exists or is inactive.
 */
async function loadPrincipal(userId, { client } = {}) {
  const q = client || db;
  const { rows } = await q.query(
    `SELECT u.id, u.email, u.display_name, u.is_active, u.must_change_password,
            COALESCE(array_agg(DISTINCT r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS roles
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
      WHERE u.id = $1
      GROUP BY u.id`,
    [userId]
  );
  const u = rows[0];
  if (!u || !u.is_active) return null;

  const isAdmin = u.roles.includes(ROLES.SYSTEM_ADMINISTRATOR);
  let permissions;
  if (isAdmin) {
    // The System Administrator always has every permission in the catalogue.
    const all = await q.query("SELECT code FROM permissions ORDER BY code");
    permissions = all.rows.map((r) => r.code).filter(isKnownPermission);
  } else {
    const granted = await q.query(
      `SELECT rp.permission_code AS code
         FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id
        WHERE ur.user_id = $1
       UNION
       SELECT up.permission_code FROM user_permissions up WHERE up.user_id = $1`,
      [userId]
    );
    // resolvePermissions drops unknown codes and System-Administrator-only ones (fail closed).
    permissions = resolvePermissions([], granted.rows.map((r) => r.code));
  }

  return {
    userId: u.id,
    email: u.email,
    displayName: u.display_name,
    roles: [...u.roles].sort(),
    permissions,
    mustChangePassword: u.must_change_password,
  };
}

module.exports = { loadPrincipal };
