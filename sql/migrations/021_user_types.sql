-- 021: user types (3 Dec 2026, from the "OMS ROLES & PERMISSIONS" sheet).
--
-- Six roles: System Administrator (everything, including the Administration section),
-- Admin, Approver, Operator, Viewer and TGA Agent. Each screen is either Full Access,
-- View Only or No access per role, so the shared inventory.view / inventory.manage are
-- split into one view / manage permission per screen:
--   Devices (devices.*), SIM Cards (sims.*), Offline Report (offline.*),
--   SIM Consumption (consumption.view + consumption.import),
--   Cancellation Batches (cancellation.view + cancellation.manage).
-- FMS Updates and AI Lookup gain a view-only level (fms.view, lookup.view).
-- Assets and Duplicate Drivers keep assets.view / assets.manage: every role has the same
-- level on both screens (Approver: View Only on both, decision 3 Dec 2026).
-- Dashboard and Operations have nothing to edit, so Full Access = View Only there.

BEGIN;

INSERT INTO permissions (code, description, system_admin_only) VALUES
  ('fms.view',          'FMS Updates: see the updates waiting and confirmed (confirming needs fms.confirm)', false),
  ('devices.view',      'Devices: view and export GPS, Dashcam, AI camera and PWAS inventory',               false),
  ('devices.manage',    'Devices: add, import, change status and location; import the installation sheet',   false),
  ('sims.view',         'SIM Cards: view and export SIM cards',                                               false),
  ('sims.manage',       'SIM Cards: add, import and change status',                                           false),
  ('offline.view',      'Offline Report: view and export offline GPS devices',                                false),
  ('offline.manage',    'Offline Report: import the offline report and close cases',                          false),
  ('consumption.view',  'SIM Consumption: view the analysis and the weekly imports',                          false),
  ('cancellation.view', 'Cancellation Batches: view batches and SIMs cancelled before 4S-OMS',                false),
  ('lookup.view',       'AI Lookup: view lookup runs and their differences',                                  false);

-- Keep every existing right: inventory.view / inventory.manage become their per-screen codes,
-- and holders of a "do" permission also get its "view" permission.
CREATE TEMP TABLE permission_split (old_code text, new_code text) ON COMMIT DROP;
INSERT INTO permission_split VALUES
  ('inventory.view', 'devices.view'), ('inventory.view', 'sims.view'), ('inventory.view', 'offline.view'),
  ('inventory.view', 'consumption.view'), ('inventory.view', 'cancellation.view'),
  ('inventory.manage', 'devices.manage'), ('inventory.manage', 'sims.manage'), ('inventory.manage', 'offline.manage'),
  ('inventory.manage', 'devices.view'), ('inventory.manage', 'sims.view'), ('inventory.manage', 'offline.view'),
  ('fms.confirm', 'fms.view'), ('lookup.run', 'lookup.view'),
  ('consumption.import', 'consumption.view'), ('cancellation.manage', 'cancellation.view');

INSERT INTO role_permissions (role_id, permission_code)
SELECT rp.role_id, s.new_code FROM role_permissions rp JOIN permission_split s ON s.old_code = rp.permission_code
ON CONFLICT DO NOTHING;
INSERT INTO user_permissions (user_id, permission_code, granted_by_user_id, granted_at)
SELECT up.user_id, s.new_code, up.granted_by_user_id, up.granted_at FROM user_permissions up JOIN permission_split s ON s.old_code = up.permission_code
ON CONFLICT DO NOTHING;
-- Notifications addressed to inventory.view (SIM consumption warnings) go to consumption.view.
UPDATE notifications SET audience_permission = 'consumption.view' WHERE audience_permission = 'inventory.view';
UPDATE notifications SET audience_permission = 'offline.manage' WHERE audience_permission = 'inventory.manage';

DELETE FROM role_permissions WHERE permission_code IN ('inventory.view', 'inventory.manage');
DELETE FROM user_permissions WHERE permission_code IN ('inventory.view', 'inventory.manage');
DELETE FROM permissions WHERE code IN ('inventory.view', 'inventory.manage');

-- The six user types. The System Administrator always has every permission (principal.service).
INSERT INTO roles (code, name, description, is_system) VALUES
  ('admin', 'Admin', 'Full access to every screen except the Administration section (Users & Roles, Technician List, Audit Log, Employees, Departments, Google Sheets Sync, Legacy Data).', true),
  ('approver', 'Approver', 'Approves operations; full access to Operations, Devices, SIM Cards and the Offline Report; views the rest. No WASL & TGA or AI Lookup.', true),
  ('viewer', 'Viewer', 'View only: Dashboard, FMS Updates, Duplicate Drivers, Assets, Devices, SIM Cards, Offline Report and SIM Consumption.', true),
  ('tga_agent', 'TGA Agent', 'Full access to WASL & TGA; views every other operational screen except Approvals.', true)
ON CONFLICT (code) DO NOTHING;
UPDATE roles SET is_system = true,
  description = 'Confirms FMS updates and may return operations to approval; edits asset department / project and drivers; views devices, SIM cards, the offline report and SIM consumption.',
  updated_at = now()
WHERE code = 'operator';

CREATE TEMP TABLE role_matrix (role_code text, permission_code text) ON COMMIT DROP;
INSERT INTO role_matrix VALUES
  -- Admin: Full Access everywhere outside the Administration section.
  ('admin', 'dashboard.view'), ('admin', 'reports.view'), ('admin', 'operations.submit'),
  ('admin', 'operations.view'), ('admin', 'operations.approve'), ('admin', 'operations.return'),
  ('admin', 'fms.view'), ('admin', 'fms.confirm'), ('admin', 'assets.view'), ('admin', 'assets.manage'),
  ('admin', 'devices.view'), ('admin', 'devices.manage'), ('admin', 'sims.view'), ('admin', 'sims.manage'),
  ('admin', 'offline.view'), ('admin', 'offline.manage'), ('admin', 'lookup.view'), ('admin', 'lookup.run'),
  ('admin', 'wasl.manage'), ('admin', 'consumption.view'), ('admin', 'consumption.import'),
  ('admin', 'cancellation.view'), ('admin', 'cancellation.manage'),
  -- Approver
  ('approver', 'dashboard.view'), ('approver', 'reports.view'), ('approver', 'operations.view'), ('approver', 'operations.approve'),
  ('approver', 'fms.view'), ('approver', 'assets.view'),
  ('approver', 'devices.view'), ('approver', 'devices.manage'), ('approver', 'sims.view'), ('approver', 'sims.manage'),
  ('approver', 'offline.view'), ('approver', 'offline.manage'), ('approver', 'consumption.view'), ('approver', 'cancellation.view'),
  -- Operator
  ('operator', 'dashboard.view'), ('operator', 'reports.view'), ('operator', 'fms.view'), ('operator', 'fms.confirm'), ('operator', 'operations.return'),
  ('operator', 'assets.view'), ('operator', 'assets.manage'), ('operator', 'devices.view'), ('operator', 'sims.view'),
  ('operator', 'offline.view'), ('operator', 'consumption.view'),
  -- Viewer
  ('viewer', 'dashboard.view'), ('viewer', 'fms.view'), ('viewer', 'assets.view'), ('viewer', 'devices.view'),
  ('viewer', 'sims.view'), ('viewer', 'offline.view'), ('viewer', 'consumption.view'),
  -- TGA Agent
  ('tga_agent', 'dashboard.view'), ('tga_agent', 'fms.view'), ('tga_agent', 'assets.view'), ('tga_agent', 'operations.view'),
  ('tga_agent', 'devices.view'), ('tga_agent', 'sims.view'), ('tga_agent', 'offline.view'), ('tga_agent', 'wasl.manage'),
  ('tga_agent', 'lookup.view'), ('tga_agent', 'consumption.view'), ('tga_agent', 'cancellation.view');

-- These roles get exactly the sheet's rights (the Operator role is reset to it as well).
DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE code IN ('admin', 'approver', 'operator', 'viewer', 'tga_agent'));
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, m.permission_code FROM role_matrix m JOIN roles r ON r.code = m.role_code
ON CONFLICT DO NOTHING;

-- The System Administrator's role rows list every permission, as before.
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r CROSS JOIN permissions p WHERE r.code = 'system_administrator'
ON CONFLICT DO NOTHING;

COMMIT;
