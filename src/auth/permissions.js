"use strict";

/**
 * Authorization vocabulary.
 *
 * - Operators and System Administrators are authenticated users with roles.
 * - Technicians are NOT users: they never log in. Their requests run in the
 *   separate, submission-only TECHNICIAN_SUBMISSION access scope.
 *
 * Since Sprint 1 the database is the source of truth for roles and their
 * permissions (tables roles, role_permissions, user_permissions; migration
 * 002). This file holds:
 *   - PERMISSIONS: the permission codes the route guards check. Every code here
 *     must exist in the "permissions" table (a test enforces it). A new code
 *     needs a migration that inserts it.
 *   - DEFAULT_ROLE_PERMISSIONS: the defaults migration 002 seeded for the two
 *     built-in roles (Operator rights confirmed 30 Nov 2026, CR-7). The System
 *     Administrator may change the Operator role afterwards.
 *   - resolvePermissions(): the rule that turns roles + per-user grants into
 *     the effective permission set (System Administrator = everything;
 *     System-Administrator-only permissions never reach anyone else).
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
  // Import the BQ EMP Excel file (migration 003; System Administrator by default).
  EMPLOYEES_IMPORT: "employees.import",
  // See employees' ID numbers and mobiles (personal data; System Administrator by default).
  EMPLOYEES_PERSONAL: "employees.personal",
  TECHNICIANS_MANAGE: "technicians.manage",
  CONSUMPTION_IMPORT: "consumption.import",
  CANCELLATION_MANAGE: "cancellation.manage",
  // Confirm that an approved change has been entered in the external FMS (logged with the user's name).
  FMS_CONFIRM: "fms.confirm",
  // Send an approved operation back to the approver (CR-5); only the approver can reverse it.
  OPERATIONS_RETURN: "operations.return",
  // AI Lookup (CR-13): System Administrator by default (decision 30 Nov 2026); can be granted later.
  LOOKUP_RUN: "lookup.run",
  // WASL & TGA (CR-9; formerly Trucks Management): hidden from Operators; can be granted later.
  WASL_MANAGE: "wasl.manage",
  REPORTS_VIEW: "reports.view",
  AUDIT_VIEW: "audit.view",
  INTEGRATIONS_MANAGE: "integrations.manage",
  USERS_MANAGE: "users.manage",
  SETTINGS_MANAGE: "settings.manage",
  // Sprint 8: import the old Installations Tracking workbook before go-live (migration 019).
  LEGACY_IMPORT: "legacy.import",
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
    PERMISSIONS.FMS_CONFIRM, // confirmed 30 Nov 2026: Operators confirm FMS updates
    PERMISSIONS.OPERATIONS_RETURN, // confirmed 30 Nov 2026: Operators may Return to Approval (CR-5)
    PERMISSIONS.REPORTS_VIEW,
    // Confirmed 30 Nov 2026 NOT for Operators (they are viewers for inventory):
    // INVENTORY_MANAGE (add / import devices and SIMs, update device status),
    // CONSUMPTION_IMPORT, CANCELLATION_MANAGE.
    // Not default for Operator (spec v0.4: "only if granted"): OPERATIONS_APPROVE.
    // The Administration section is System Administrator only (see below).
  ]),
});

/**
 * Permissions that can never be given to anyone but the System Administrator.
 * Decision 2 Dec 2026: everything under the Administration section (Users &
 * Roles, Technician List, Audit Log, Employees, Departments, Google Sheets
 * Sync) is for the System Administrator only (migration 005). Operators still
 * pick drivers for assets through assets.manage.
 */
const SYSTEM_ADMINISTRATOR_ONLY = Object.freeze([
  PERMISSIONS.OPERATIONS_EDIT,
  PERMISSIONS.USERS_MANAGE,
  PERMISSIONS.TECHNICIANS_MANAGE,
  PERMISSIONS.AUDIT_VIEW,
  PERMISSIONS.EMPLOYEES_VIEW,
  PERMISSIONS.EMPLOYEES_MANAGE,
  PERMISSIONS.EMPLOYEES_IMPORT,
  PERMISSIONS.EMPLOYEES_PERSONAL,
  PERMISSIONS.SETTINGS_MANAGE,
  PERMISSIONS.INTEGRATIONS_MANAGE,
  PERMISSIONS.LEGACY_IMPORT,
]);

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
