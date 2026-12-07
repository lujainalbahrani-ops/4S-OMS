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
 *   - DEFAULT_ROLE_PERMISSIONS: the rights migration 021 gives the six built-in
 *     user types (from the "OMS ROLES & PERMISSIONS" sheet, 3 Dec 2026). The
 *     System Administrator may change the roles afterwards under Users & Roles.
 *   - resolvePermissions(): the rule that turns roles + per-user grants into
 *     the effective permission set (System Administrator = everything;
 *     System-Administrator-only permissions never reach anyone else).
 */

const ROLES = Object.freeze({
  SYSTEM_ADMINISTRATOR: "system_administrator",
  ADMIN: "admin",
  APPROVER: "approver",
  OPERATOR: "operator",
  VIEWER: "viewer",
  TGA_AGENT: "tga_agent",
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
  // Open Approvals without deciding (migration 026; View Only for the TGA Agent).
  APPROVALS_VIEW: "approvals.view",
  OPERATIONS_EDIT: "operations.edit",
  ASSETS_VIEW: "assets.view",
  // App-managed asset fields only (department/project, driver). BQ FLEET fields stay read-only.
  ASSETS_MANAGE: "assets.manage",
  // One view / manage pair per screen (migration 021 split the former inventory.view / inventory.manage).
  DEVICES_VIEW: "devices.view",
  DEVICES_MANAGE: "devices.manage", // also the installation sheet import (Assets page)
  SIMS_VIEW: "sims.view",
  SIMS_MANAGE: "sims.manage",
  OFFLINE_VIEW: "offline.view",
  OFFLINE_MANAGE: "offline.manage",
  CONSUMPTION_VIEW: "consumption.view",
  CANCELLATION_VIEW: "cancellation.view",
  EMPLOYEES_VIEW: "employees.view",
  EMPLOYEES_MANAGE: "employees.manage",
  // Import the BQ EMP Excel file (migration 003; System Administrator by default).
  EMPLOYEES_IMPORT: "employees.import",
  // See employees' ID numbers and mobiles (personal data; System Administrator by default).
  EMPLOYEES_PERSONAL: "employees.personal",
  TECHNICIANS_MANAGE: "technicians.manage",
  CONSUMPTION_IMPORT: "consumption.import",
  CANCELLATION_MANAGE: "cancellation.manage",
  // FMS Updates: see the list (View Only) / confirm that a change was entered in the external FMS.
  FMS_VIEW: "fms.view",
  FMS_CONFIRM: "fms.confirm",
  // Send an approved operation back to the approver (CR-5); only the approver can reverse it.
  OPERATIONS_RETURN: "operations.return",
  // AI Lookup (CR-13): view the runs / import files and confirm differences.
  LOOKUP_VIEW: "lookup.view",
  LOOKUP_RUN: "lookup.run",
  // WASL & TGA (CR-9; formerly Trucks Management): Full Access only (Admin, TGA Agent).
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

const P = PERMISSIONS;
/** Rights of the six user types (must match migration 021; a test compares them with the database). */
const DEFAULT_ROLE_PERMISSIONS = Object.freeze({
  [ROLES.SYSTEM_ADMINISTRATOR]: ALL_PERMISSIONS,
  // Full Access to every screen outside the Administration section.
  [ROLES.ADMIN]: Object.freeze([
    P.DASHBOARD_VIEW, P.REPORTS_VIEW, P.OPERATIONS_SUBMIT, P.OPERATIONS_VIEW, P.APPROVALS_VIEW, P.OPERATIONS_APPROVE, P.OPERATIONS_RETURN,
    P.FMS_VIEW, P.FMS_CONFIRM, P.ASSETS_VIEW, P.ASSETS_MANAGE, P.DEVICES_VIEW, P.DEVICES_MANAGE, P.SIMS_VIEW, P.SIMS_MANAGE,
    P.OFFLINE_VIEW, P.OFFLINE_MANAGE, P.LOOKUP_VIEW, P.LOOKUP_RUN, P.WASL_MANAGE, P.CONSUMPTION_VIEW, P.CONSUMPTION_IMPORT,
    P.CANCELLATION_VIEW, P.CANCELLATION_MANAGE,
  ]),
  // Approvals and Operations; Full on Devices, SIM Cards, Offline Report; View on FMS, Duplicate Drivers, Assets,
  // SIM Consumption, Cancellation Batches; no WASL & TGA or AI Lookup.
  [ROLES.APPROVER]: Object.freeze([
    P.DASHBOARD_VIEW, P.REPORTS_VIEW, P.OPERATIONS_VIEW, P.APPROVALS_VIEW, P.OPERATIONS_APPROVE, P.FMS_VIEW, P.ASSETS_VIEW,
    P.DEVICES_VIEW, P.DEVICES_MANAGE, P.SIMS_VIEW, P.SIMS_MANAGE, P.OFFLINE_VIEW, P.OFFLINE_MANAGE,
    P.CONSUMPTION_VIEW, P.CANCELLATION_VIEW,
  ]),
  // Full on FMS Updates (incl. Return to Approval), Duplicate Drivers, Assets; View on Devices, SIM Cards,
  // Offline Report, SIM Consumption; no Approvals, Operations, WASL & TGA, AI Lookup, Cancellation Batches.
  [ROLES.OPERATOR]: Object.freeze([
    P.DASHBOARD_VIEW, P.REPORTS_VIEW, P.FMS_VIEW, P.FMS_CONFIRM, P.OPERATIONS_RETURN, P.ASSETS_VIEW, P.ASSETS_MANAGE,
    P.DEVICES_VIEW, P.SIMS_VIEW, P.OFFLINE_VIEW, P.CONSUMPTION_VIEW,
  ]),
  [ROLES.VIEWER]: Object.freeze([
    P.DASHBOARD_VIEW, P.FMS_VIEW, P.ASSETS_VIEW, P.DEVICES_VIEW, P.SIMS_VIEW, P.OFFLINE_VIEW, P.CONSUMPTION_VIEW,
  ]),
  // Full on WASL & TGA; View on everything else, Approvals included (migration 026).
  [ROLES.TGA_AGENT]: Object.freeze([
    P.DASHBOARD_VIEW, P.APPROVALS_VIEW, P.FMS_VIEW, P.ASSETS_VIEW, P.OPERATIONS_VIEW, P.DEVICES_VIEW, P.SIMS_VIEW, P.OFFLINE_VIEW,
    P.WASL_MANAGE, P.LOOKUP_VIEW, P.CONSUMPTION_VIEW, P.CANCELLATION_VIEW,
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
