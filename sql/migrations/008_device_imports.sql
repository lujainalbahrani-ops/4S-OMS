-- 008_device_imports.sql
-- GPS / Dashcam / AI camera imports built from the real inventory files (decisions 2 Dec 2026):
--   * every imported device starts as Available stock; the installation sheet will
--     link installed devices to their assets later;
--   * the configuration status comes from the file (Done / Pending);
--   * a Dashcam serial shared by two IMEIs is left empty and flagged for review,
--     so the right serial can be entered on the device.
BEGIN;

ALTER TABLE devices ADD COLUMN serial_needs_review boolean NOT NULL DEFAULT false;
ALTER TABLE devices ADD CONSTRAINT devices_serial_review_dashcam CHECK (NOT serial_needs_review OR (device_type = 'dashcam' AND serial_number IS NULL));
COMMENT ON COLUMN devices.serial_needs_review IS 'Dashcam whose serial clashed with another IMEI in an import: serial left empty until it is checked and entered.';
CREATE INDEX devices_serial_review_idx ON devices (device_type) WHERE serial_needs_review;

COMMIT;
