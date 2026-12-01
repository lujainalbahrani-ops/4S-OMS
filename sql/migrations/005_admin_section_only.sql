-- 005_admin_section_only.sql
-- Decision 2 Dec 2026 (business owner): everything under the Administration
-- section is for the System Administrator only, and can never be given to an
-- Operator or another user type: Users & Roles, Technician List, Audit Log,
-- Employees (view, manage, import, personal data), Departments (settings) and
-- Google Sheets Sync.
-- Operators keep assigning drivers to assets: the driver picker is part of
-- assets.manage and shows only badge, name and position.
BEGIN;

UPDATE permissions SET system_admin_only = true
 WHERE code IN ('users.manage', 'technicians.manage', 'audit.view', 'employees.view', 'employees.manage',
                'employees.import', 'employees.personal', 'settings.manage', 'integrations.manage');

-- Remove them from every other user type and from per-user grants.
DELETE FROM role_permissions rp
 USING roles r, permissions p
 WHERE rp.role_id = r.id AND p.code = rp.permission_code AND p.system_admin_only AND r.code <> 'system_administrator';

DELETE FROM user_permissions up
 USING permissions p
 WHERE p.code = up.permission_code AND p.system_admin_only;

UPDATE roles SET description = 'Views data; edits department / project and driver; confirms FMS updates; may return operations to approval (confirmed 30 Nov 2026, CR-7). No access to the Administration section (2 Dec 2026).'
 WHERE code = 'operator';

COMMIT;
