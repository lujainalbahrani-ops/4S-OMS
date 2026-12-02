-- 010_installation_import_type.sql
-- The installation sheet is recorded in import_batches like the other Excel imports.
BEGIN;

ALTER TABLE import_batches DROP CONSTRAINT import_batches_import_type_check;
ALTER TABLE import_batches ADD CONSTRAINT import_batches_import_type_check CHECK (import_type IN (
  'employees', 'gps', 'dashcam', 'ai_camera', 'sim', 'pwas', 'installations',
  'offline_gps', 'lookup_department', 'lookup_driver', 'wasl_drivers'
));

COMMIT;
