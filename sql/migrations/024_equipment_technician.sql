-- 024: the technician who installed a weight sensor or a PWAS (shown in the Assets export, like
-- the GPS and Dashcam technician on installations).
--   Approved operations: the technician of the operation.
--   Installation sheet: the row's Technician Name (the same name its GPS / Dashcam get).
--   PWAS import: the PWAS sheet has no technician, so it stays empty.
-- Existing records are filled in from the same sources.

BEGIN;

ALTER TABLE equipment_records ADD COLUMN technician_name text CHECK (technician_name IS NULL OR length(technician_name) <= 80);
ALTER TABLE pwas_units ADD COLUMN technician_name text CHECK (technician_name IS NULL OR length(technician_name) <= 80);

-- From approved operations.
UPDATE equipment_records e SET technician_name = t.technician_name
  FROM transactions t
 WHERE t.id = e.installed_by_transaction_id AND e.technician_name IS NULL;
UPDATE pwas_units p SET technician_name = t.technician_name
  FROM transactions t
 WHERE t.id = p.transaction_id AND p.technician_name IS NULL;

-- From the installation sheet: the GPS written by the same import for the same asset
-- (the sheet has one Technician Name per row).
UPDATE equipment_records e SET technician_name = i.technician_name
  FROM installations i
 WHERE e.source = 'import' AND e.technician_name IS NULL
   AND i.asset_id = e.asset_id AND i.import_batch_id = e.import_batch_id
   AND i.device_type = 'gps' AND i.technician_name IS NOT NULL;
-- When that GPS came from an earlier import, the asset's current GPS from the sheet carries the name.
UPDATE equipment_records e SET technician_name = i.technician_name
  FROM installations i
 WHERE e.source = 'import' AND e.technician_name IS NULL
   AND i.asset_id = e.asset_id AND i.device_type = 'gps' AND i.removed_at IS NULL
   AND i.source = 'import' AND i.technician_name IS NOT NULL;

COMMIT;
