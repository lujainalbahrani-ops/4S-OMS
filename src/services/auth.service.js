"use strict";

const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const db = require("../config/db");
const AppError = require("../utils/AppError");
const { hashPassword, verifyPassword, checkPasswordPolicy } = require("../auth/password");
const { getConfig } = require("../config/env");
const audit = require("./audit.service");
const { loadPrincipal } = require("./principal.service");

/**
 * Sign-in and own-password change.
 *
 * Every failure returns the same message, whether the email is unknown, the
 * password is wrong, the account is locked or inactive, so the screen never
 * reveals which accounts exist. Wrong passwords count towards a temporary lock
 * (app_settings auth.max_failed_logins / auth.lock_minutes; default 5 and 15).
 */

const INVALID = () => new AppError(401, "INVALID_CREDENTIALS", "Sign-in failed. Check your email and password, or try again later.");

// A real bcrypt hash of a random value: comparing against it for unknown
// emails keeps the response time the same as for real accounts.
let dummyHash = null;
function getDummyHash() {
  if (!dummyHash) dummyHash = bcrypt.hashSync(crypto.randomBytes(16).toString("hex"), getConfig().auth.bcryptCost);
  return dummyHash;
}

async function lockPolicy(client) {
  const { rows } = await client.query(
    "SELECT key, value FROM app_settings WHERE key IN ('auth.max_failed_logins', 'auth.lock_minutes')"
  );
  const map = Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]));
  return { maxFailed: map["auth.max_failed_logins"] || 5, lockMinutes: map["auth.lock_minutes"] || 15 };
}

/** Verify credentials. Returns the principal on success; throws INVALID_CREDENTIALS otherwise. */
async function login({ email, password, requestId }) {
  const normalized = String(email || "").trim().toLowerCase();
  const { rows } = await db.query(
    "SELECT id, email, display_name, password_hash, is_active, failed_login_count, locked_until FROM users WHERE email = $1",
    [normalized]
  );
  const user = rows[0];
  if (!user) {
    await verifyPassword(String(password || ""), getDummyHash());
    await db.withTransaction((c) =>
      audit.record(c, { actor: { userId: null, label: "anonymous" }, action: "auth.login_failed", entityType: "user", entityLabel: normalized.slice(0, 254), reason: "unknown email", requestId })
    );
    throw INVALID();
  }

  const ok = await verifyPassword(String(password || ""), user.password_hash);
  const locked = user.locked_until && new Date(user.locked_until) > new Date();

  if (!ok || locked || !user.is_active) {
    await db.withTransaction(async (c) => {
      let reason = !user.is_active ? "inactive account" : locked ? "account locked" : "wrong password";
      if (!ok && user.is_active && !locked) {
        const policy = await lockPolicy(c);
        // After an expired lock the count starts again from 1 (right-hand sides see the old row values).
        const upd = await c.query(
          `UPDATE users
              SET failed_login_count = CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_login_count + 1 END,
                  locked_until = CASE
                    WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_login_count + 1 END) >= $2
                    THEN now() + make_interval(mins => $3)
                    ELSE NULL END,
                  updated_at = now()
            WHERE id = $1 RETURNING failed_login_count, locked_until`,
          [user.id, policy.maxFailed, policy.lockMinutes]
        );
        if (upd.rows[0].locked_until) reason = `wrong password; account locked for ${policy.lockMinutes} minutes`;
      }
      await audit.record(c, { actor: { userId: null, label: "anonymous" }, action: "auth.login_failed", entityType: "user", entityId: user.id, entityLabel: user.email, reason, requestId });
    });
    throw INVALID();
  }

  return db.withTransaction(async (c) => {
    await c.query(
      "UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = now(), updated_at = now() WHERE id = $1",
      [user.id]
    );
    const principal = await loadPrincipal(user.id, { client: c });
    await audit.record(c, { actor: { userId: user.id, label: user.display_name }, action: "auth.login", entityType: "user", entityId: user.id, entityLabel: user.email, requestId });
    return principal;
  });
}

/** Change the signed-in user's own password (also used for the forced first change). */
async function changeOwnPassword(principal, { currentPassword, newPassword, requestId }) {
  const { rows } = await db.query("SELECT password_hash FROM users WHERE id = $1 AND is_active", [principal.userId]);
  if (!rows[0] || !(await verifyPassword(String(currentPassword || ""), rows[0].password_hash))) {
    throw AppError.validation([{ field: "currentPassword", message: "Current password is not correct" }]);
  }
  checkPasswordPolicy(newPassword);
  if (await verifyPassword(newPassword, rows[0].password_hash)) {
    throw AppError.validation([{ field: "newPassword", message: "The new password must be different from the current one" }]);
  }
  const hash = await hashPassword(newPassword);
  return db.withTransaction(async (c) => {
    await c.query(
      "UPDATE users SET password_hash = $2, must_change_password = false, password_changed_at = now(), updated_at = now() WHERE id = $1",
      [principal.userId, hash]
    );
    await audit.record(c, { actor: audit.actorOf(principal), action: "user.password_changed", entityType: "user", entityId: principal.userId, entityLabel: principal.email, requestId });
    return loadPrincipal(principal.userId, { client: c });
  });
}

module.exports = { login, changeOwnPassword };
