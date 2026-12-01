"use strict";

/**
 * Authorization vocabulary (Sprint 0 foundation).
 *
 * - Operators and System Administrators are authenticated users with roles.
 * - Technicians are NOT users: they never log in. Their requests run in the
 *   separate, submission-only TECHNICIAN_SUBMISSION access scope.
 *
 * Sprint 1 moves roles, permissions and user_roles into database tables
 * (Technical Architecture v0.2 section 6). This file is the code-side
 * catalogue those tables will be seeded from, and what route guards reference.
 *
 * DEFAULT_ROLE_PERMISSIONS is PROVISIONAL. It follows System Specification v0.4
 * section 4 (the primary reference). Capabilities marked "only if granted" in
 * the specification are deliberately NOT in the Operator default set; they are
 * granted per user later. Conflicts with the Implementation Blueprint are listed
 * in SPRINT_0_REVIEW.md (C-03) and must be confirmed before Sprint 1.
 */

const ROLES = Object.freeze({
  SYSTEM_ADMINISTRATOR: "system_administrator",
  OPERATOR: "operator",
});

const ACCESS_SCOPES = Object.freeze({
  ADMIN_SESSION: "admin_session",
  TECHNICIAN_SUBMISSION: "technician_submission",
});

const PERMISSIONS = Object.freeze({
  DASHBOARD_VIEW: "dashboard.view",
  OPERATIONS_SUBMIT: "operations.submit",
  OPERATIONS_VIEW: "operations.view",
  OPERATIONS_APPROVE: "operations.approve",
  OPERATIONS_EDIT: "operations.edit",
  ASSETS_VIEW: "assets.view",
  // App-managed asset fields only (department/project, driver). BQ FLEET fields stay read-only.
  ASSETS_MANAGE: "assets.manage",
  INVENTORY_VIEW: "inventory.view",
  INVENTORY_MANAGE: "inventory.manage",
  EMPLOYEES_VIEW: "employees.view",
  EMPLOYEES_MANAGE: "employees.manage",
  TECHNICIANS_MANAGE: "technicians.manage",
  CONSUMPTION_IMPORT: "consumption.import",
  CANCELLATION_MANAGE: "cancellation.manage",
  // Confirm that an approved change has been entered in the external FMS (logged with the user's name).
  FMS_CONFIRM: "fms.confirm",
  // Send an approved operation back to the approver (CR-5); only the approver can reverse it.
  OPERATIONS_RETURN: "operations.return",
  REPORTS_VIEW: "reports.view",
  AUDIT_VIEW: "audit.view",
  INTEGRATIONS_MANAGE: "integrations.manage",
  USERS_MANAGE: "users.manage",
  SETTINGS_MANAGE: "settings.manage",
});

const ALL_PERMISSIONS = Object.freeze(Object.values(PERMISSIONS));

const DEFAULT_ROLE_PERMISSIONS = Object.freeze({
  [ROLES.SYSTEM_ADMINISTRATOR]: ALL_PERMISSIONS,
  [ROLES.OPERATOR]: Object.freeze([
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.OPERATIONS_SUBMIT,
    PERMISSIONS.OPERATIONS_VIEW,
    PERMISSIONS.ASSETS_VIEW,
    PERMISSIONS.ASSETS_MANAGE, // confirmed 30 Nov 2026: Operators edit department/project and driver
    PERMISSIONS.INVENTORY_VIEW,
    PERMISSIONS.EMPLOYEES_VIEW,
    PERMISSIONS.EMPLOYEES_MANAGE,
    PERMISSIONS.FMS_CONFIRM, // confirmed 30 Nov 2026: Operators confirm FMS updates
    PERMISSIONS.OPERATIONS_RETURN, // confirmed 30 Nov 2026: Operators may Return to Approval (CR-5)
    PERMISSIONS.REPORTS_VIEW,
    // Confirmed 30 Nov 2026 NOT for Operators (they are viewers for inventory):
    // INVENTORY_MANAGE (add / import devices and SIMs, update device status),
    // CONSUMPTION_IMPORT, CANCELLATION_MANAGE.
    // Not default for Operator (spec v0.4: "only if granted" / "System Administrator only"):
    // OPERATIONS_APPROVE, OPERATIONS_EDIT, TECHNICIANS_MANAGE, INTEGRATIONS_MANAGE,
    // USERS_MANAGE, SETTINGS_MANAGE, AUDIT_VIEW.
  ]),
});

/** Permissions that can never be granted to Operators (System Administrator only per spec). */
const SYSTEM_ADMINISTRATOR_ONLY = Object.freeze([PERMISSIONS.INTEGRATIONS_MANAGE, PERMISSIONS.OPERATIONS_EDIT]);

function isKnownPermission(p) {
  return ALL_PERMISSIONS.includes(p);
}

/**
 * Resolve the effective permission set for a principal from roles plus
 * explicit grants. Unknown permissions are ignored (fail closed).
 */
function resolvePermissions(roles = [], grants = []) {
  const set = new Set();
  for (const role of roles) for (const p of DEFAULT_ROLE_PERMISSIONS[role] || []) set.add(p);
  const isAdmin = roles.includes(ROLES.SYSTEM_ADMINISTRATOR);
  for (const p of grants) {
    if (!isKnownPermission(p)) continue;
    if (!isAdmin && SYSTEM_ADMINISTRATOR_ONLY.includes(p)) continue;
    set.add(p);
  }
  return [...set].sort();
}

module.exports = {
  ROLES,
  ACCESS_SCOPES,
  PERMISSIONS,
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  SYSTEM_ADMINISTRATOR_ONLY,
  resolvePermissions,
  isKnownPermission,
};
