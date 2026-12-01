"use strict";

const AppError = require("../utils/AppError");
const { ACCESS_SCOPES } = require("../auth/permissions");

/**
 * Authentication and authorization guards. Authorization is always enforced
 * here on the server; the frontend navigation only mirrors it.
 *
 * The session stores only the user id (req.session.userId, set at sign-in).
 * On every request the user and their rights are re-read from the database by
 * `loadPrincipal`, so deactivation or a role change takes effect at once.
 * When no loader is given (unit/integration tests without a database), a
 * principal object placed in req.session.principal is used as-is.
 */

function getPrincipal(req) {
  const p = req.session && req.session.principal;
  if (!p || !p.userId || !Array.isArray(p.permissions)) return null;
  return p;
}

function destroySession(req) {
  return new Promise((resolve) => {
    if (!req.session || typeof req.session.destroy !== "function") return resolve();
    req.session.destroy(() => resolve());
  });
}

/**
 * @param {(userId: string) => Promise<object|null>} [loadPrincipal]
 * @param {{ allowPasswordChangePending?: boolean }} [options]
 *   Unless allowPasswordChangePending is true, a user who must change a
 *   temporary password is refused (403 PASSWORD_CHANGE_REQUIRED).
 */
function createRequireAuth(loadPrincipal, { allowPasswordChangePending = false } = {}) {
  return async function requireAuth(req, res, next) {
    try {
      let principal;
      if (loadPrincipal) {
        const userId = req.session && req.session.userId;
        if (!userId) return next(AppError.unauthorized());
        principal = await loadPrincipal(userId);
        if (!principal) {
          await destroySession(req); // user deactivated or removed since sign-in
          return next(AppError.unauthorized());
        }
      } else {
        principal = getPrincipal(req);
        if (!principal) return next(AppError.unauthorized());
      }
      if (principal.mustChangePassword && !allowPasswordChangePending) {
        return next(new AppError(403, "PASSWORD_CHANGE_REQUIRED", "Change your temporary password before continuing"));
      }
      req.principal = principal;
      req.accessScope = ACCESS_SCOPES.ADMIN_SESSION;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/** Sprint 0 compatible guard (session principal only). */
const requireAuth = createRequireAuth(null);

/** Require ALL listed permissions. Use after requireAuth. */
function requirePermission(...required) {
  if (!required.length) throw new Error("requirePermission needs at least one permission");
  return function permissionGuard(req, res, next) {
    const principal = req.principal || getPrincipal(req);
    if (!principal) return next(AppError.unauthorized());
    const granted = new Set(principal.permissions);
    if (!required.every((p) => granted.has(p))) return next(AppError.forbidden());
    req.principal = principal;
    return next();
  };
}

/**
 * Technician submission scope (no login). Fail-closed: disabled until the
 * production access-control mechanism (QR/link token, site network, ...) is
 * approved and TECHNICIAN_SUBMISSION_ENABLED is set. Only submission
 * endpoints may ever be mounted behind this guard.
 */
function technicianSubmissionScope(config) {
  return function technicianGuard(req, res, next) {
    if (!config.technician.submissionEnabled) {
      return next(AppError.serviceUnavailable("Technician submission is not enabled", "TECHNICIAN_SUBMISSION_DISABLED"));
    }
    req.accessScope = ACCESS_SCOPES.TECHNICIAN_SUBMISSION;
    return next();
  };
}

module.exports = { createRequireAuth, requireAuth, requirePermission, technicianSubmissionScope, getPrincipal };
