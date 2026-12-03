-- 023: every record that uses a stored file now points to it with a foreign key (ON DELETE
-- RESTRICT), so a file still in use can never be deleted and a record can never be saved with a
-- file that does not exist. Replaced Iqama pictures are deleted with the change (wasl.service).
--
-- The keys are added NOT VALID (checked for every new or changed row from now on) and then
-- validated here when every existing record already has its file in stored_files: always true on
-- a new database (e.g. Replit). On a database where files written to disk before migration 022
-- were not copied yet, `npm run files:to-db` copies them and validates the keys afterwards.
-- `npm run files:check` reports files without a record and records without a file.

BEGIN;

ALTER TABLE attachments
  ADD CONSTRAINT attachments_stored_file_fk FOREIGN KEY (storage_key) REFERENCES stored_files (storage_key) ON DELETE RESTRICT NOT VALID;
ALTER TABLE offline_gps_cases
  ADD CONSTRAINT offline_gps_cases_proof_file_fk FOREIGN KEY (proof_storage_key) REFERENCES stored_files (storage_key) ON DELETE RESTRICT NOT VALID;
ALTER TABLE wasl_templates
  ADD CONSTRAINT wasl_templates_stored_file_fk FOREIGN KEY (storage_key) REFERENCES stored_files (storage_key) ON DELETE RESTRICT NOT VALID;
ALTER TABLE wasl_drivers
  ADD CONSTRAINT wasl_drivers_iqama_file_fk FOREIGN KEY (iqama_storage_key) REFERENCES stored_files (storage_key) ON DELETE RESTRICT NOT VALID;
ALTER TABLE wasl_forms
  ADD CONSTRAINT wasl_forms_stored_file_fk FOREIGN KEY (storage_key) REFERENCES stored_files (storage_key) ON DELETE RESTRICT NOT VALID;

-- The other three columns are already UNIQUE (indexed); these two are looked up when a file is deleted.
CREATE INDEX offline_gps_cases_proof_file_idx ON offline_gps_cases (proof_storage_key) WHERE proof_storage_key IS NOT NULL;
CREATE INDEX wasl_drivers_iqama_file_idx ON wasl_drivers (iqama_storage_key) WHERE iqama_storage_key IS NOT NULL;

COMMENT ON TABLE attachments IS 'Photos of technician operations; the file itself is in stored_files (same storage_key), served only to signed-in users.';

-- Validate each key now when no existing record points to a missing file.
DO $$
DECLARE
  k record;
  missing boolean;
BEGIN
  FOR k IN
    SELECT * FROM (VALUES
      ('attachments', 'storage_key', 'attachments_stored_file_fk'),
      ('offline_gps_cases', 'proof_storage_key', 'offline_gps_cases_proof_file_fk'),
      ('wasl_templates', 'storage_key', 'wasl_templates_stored_file_fk'),
      ('wasl_drivers', 'iqama_storage_key', 'wasl_drivers_iqama_file_fk'),
      ('wasl_forms', 'storage_key', 'wasl_forms_stored_file_fk')
    ) AS t (tbl, col, con)
  LOOP
    EXECUTE format(
      'SELECT EXISTS (SELECT 1 FROM %I t WHERE t.%I IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stored_files s WHERE s.storage_key = t.%I))',
      k.tbl, k.col, k.col
    ) INTO missing;
    IF NOT missing THEN
      EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', k.tbl, k.con);
    END IF;
  END LOOP;
END
$$;

COMMIT;
