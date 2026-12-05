-- 025: Maintenance (GPS, Dashcam, weight sensor, PWAS) changes nothing on the asset, so it no
-- longer waits for approval: the technician form records it at once as approved, with no approver
-- (decision 5 Dec 2026). Maintenance still waiting from before is recorded the same way here.
-- Maintenance reserves nothing and creates no FMS task, so there is nothing else to release.

BEGIN;

UPDATE transactions
   SET status = 'approved', decided_at = now(),
       applied_changes = '{"devices":[],"sims":[],"configured":[],"opened":[],"closed":[]}'::jsonb
 WHERE status = 'pending' AND operation = 'mnt';

COMMENT ON COLUMN transactions.decided_by_user_id IS 'Who approved or rejected. Empty on an approved Maintenance: recorded without approval.';

COMMIT;
