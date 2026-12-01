"use strict";

const AppError = require("../utils/AppError");
const { ACCESS_SCOPES } = require("../auth/permissions");

/**
 * Authentication and authorization guards. Authorization is always enforced
 * here on the server; the frontend navigation only mirrors it.
 *
 * Session principal shape (written by the Sprint 1 login service):
 *   req.session.principal = { userId, displayName, roles: [...], permissions: [...] }
 */

function getPrincipal(req) {
  const p = req.session && req.session.principal;
  if (!p || !p.userId || !Array.isArray(p.permissions)) return null;
  return p;
}

function requireAuth(req, res, next) {
  const principal = getPrincipal(req);
  if (!principal) return next(AppError.unauthorized());
  req.principal = principal;
  req.accessScope = ACCESS_SCOPES.ADMIN_SESSION;
  return next();
}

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

module.exports = { requireAuth, requirePermission, technicianSubmissionScope, getPrincipal };
