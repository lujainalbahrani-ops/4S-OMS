-- 027: Drivers who are not in BQ EMP (decision 9 Dec 2026). Anyone who may assign a driver
-- (assets.manage) may add a driver whose badge is not in the BQ EMP file. Such employees are
-- added with source_present = false, so a BQ EMP import never marks them inactive; if a later
-- file has the badge, the import takes them over as ordinary BQ EMP employees.

BEGIN;

ALTER TABLE employees
  ADD COLUMN added_in_app_at          timestamptz,
  ADD COLUMN added_in_app_by_user_id  uuid REFERENCES users (id);

COMMENT ON COLUMN employees.added_in_app_at IS 'Set when the driver was added from the asset profile because the badge was not in BQ EMP.';

COMMIT;
