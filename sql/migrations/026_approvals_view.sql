-- 026: Approvals gets a View Only level (decision 7 Dec 2026): the TGA Agent may open Approvals
-- and see the queue, but not approve, reject, keep, reverse or choose BQ FLEET records
-- (those stay with operations.approve).

BEGIN;

INSERT INTO permissions (code, description, system_admin_only) VALUES
  ('approvals.view', 'Approvals: open the page and see the operations waiting and decided (deciding needs operations.approve)', false);

-- Whoever may approve may also open the page.
INSERT INTO role_permissions (role_id, permission_code)
SELECT role_id, 'approvals.view' FROM role_permissions WHERE permission_code = 'operations.approve'
ON CONFLICT DO NOTHING;
INSERT INTO user_permissions (user_id, permission_code, granted_by_user_id, granted_at)
SELECT user_id, 'approvals.view', granted_by_user_id, granted_at FROM user_permissions WHERE permission_code = 'operations.approve'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_code)
SELECT id, 'approvals.view' FROM roles WHERE code = 'tga_agent'
ON CONFLICT DO NOTHING;

UPDATE roles SET description = 'Full access to WASL & TGA; views every other operational screen, Approvals included.'
 WHERE code = 'tga_agent';

COMMIT;
