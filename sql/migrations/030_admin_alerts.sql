-- 030: The installation sheet import alert is for the System Administrator only (decision 13 Dec 2026).
-- It went to devices.manage, so Approvers saw it. New alerts are sent to settings.manage
-- (System Administrator only) by the app; this moves the alerts already in the bell.

BEGIN;

UPDATE notifications SET audience_permission = 'settings.manage'
 WHERE type = 'import.rejected_rows' AND title LIKE 'Installation sheet import:%';

COMMIT;
