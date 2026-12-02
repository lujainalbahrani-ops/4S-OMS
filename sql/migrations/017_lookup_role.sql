-- 017_lookup_role.sql
-- The System Administrator role carries every permission (migration 002); add the
-- AI Lookup permission created in 016. Operators do not get it (CR-13: System
-- Administrator only until the user types are defined).
BEGIN;

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, 'lookup.run' FROM roles r WHERE r.code = 'system_administrator'
ON CONFLICT DO NOTHING;

COMMIT;
