-- 009_installations.sql
-- Installations from the installation sheet (decisions 2 Dec 2026):
--   * an asset is in the Assets module once it has a GPS installed;
--   * installations link an asset to its GPS (+ GPS SIM) and Dashcam (+ AI camera, Dashcam SIM);
--   * the weight sensor is recorded per asset (installed / not installed);
--   * assets the sheet has but BQ FLEET does not are added as "Not in BQ FLEET",
--     as written, and link to BQ FLEET when the sync finds them;
--   * the sheet's department names are created as departments; spelling variants
--     and names confirmed to be the same department are merged through aliases.
BEGIN;

-- ------------------------------------------------------------------- assets
-- Assets added from the installation sheet keep the number as written (may contain a space, e.g. a rental plate).
ALTER TABLE assets DROP CONSTRAINT assets_asset_no_check;
ALTER TABLE assets ADD CONSTRAINT assets_asset_no_check CHECK (asset_no ~ '^[A-Za-z0-9][A-Za-z0-9 /-]{0,39}$' AND asset_no = btrim(asset_no));
ALTER TABLE assets DROP CONSTRAINT assets_origin_check;
ALTER TABLE assets ADD CONSTRAINT assets_origin_check CHECK (origin IN ('bq_fleet', 'technician', 'installation_sheet'));
COMMENT ON COLUMN assets.origin IS 'bq_fleet: from the BQ FLEET sync. technician: added by a technician. installation_sheet: on the installation sheet but not (yet) in BQ FLEET.';

-- Imports may set the driver (the installation sheet's badge).
ALTER TABLE driver_assignments DROP CONSTRAINT driver_assignments_source_check;
ALTER TABLE driver_assignments ADD CONSTRAINT driver_assignments_source_check CHECK (source IN ('manual', 'ai_lookup', 'migration', 'import'));
ALTER TABLE driver_assignments DROP CONSTRAINT driver_assignments_end_reason_check;
ALTER TABLE driver_assignments ADD CONSTRAINT driver_assignments_end_reason_check
  CHECK (end_reason IS NULL OR end_reason IN ('replaced', 'duplicate_cancelled', 'unassigned', 'ai_lookup', 'import'));

-- -------------------------------------------------------- department aliases
CREATE TABLE department_aliases (
  alias_key      text PRIMARY KEY CHECK (alias_key = lower(alias_key)),
  canonical_name text NOT NULL CHECK (length(btrim(canonical_name)) BETWEEN 1 AND 80),
  created_at     timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE department_aliases IS 'Other spellings of a department name used in import files (key: lower case, single spaces, no spaces around "-").';
INSERT INTO department_aliases (alias_key, canonical_name) VALUES
  ('jafurah', 'Jafurah Project'),
  ('yanbu', 'Yanbu Project'),
  ('ras tanura', 'Ras Tanura Project'),
  ('mgs riyadh', 'MGS Project'),
  ('4s dept', '4S'),
  ('transport', 'Transportation'),
  ('rmd-salasil', 'Salasil RMD'),
  ('procurment', 'Procurement'),
  ('workshop adminstration', 'Workshop Administration'),
  ('medical devision', 'Medical Division'),
  ('medical devision-jafurah', 'Medical Division - Jafurah'),
  ('medical devision-sanad 1212', 'Medical Division - Sanad 1212'),
  ('medical devision-mgs', 'Medical Division - MGS'),
  ('medical devision-rt', 'Medical Division - RT');

-- -------------------------------------------------------------- installations
CREATE TABLE installations (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id           uuid        NOT NULL REFERENCES assets (id),
  device_type        text        NOT NULL CHECK (device_type IN ('gps', 'dashcam')),
  device_id          uuid        NOT NULL REFERENCES devices (id),
  sim_card_id        uuid        REFERENCES sim_cards (id),
  ai_camera_id       uuid        REFERENCES devices (id),
  installed_on       date,
  technician_name    text        CHECK (technician_name IS NULL OR length(technician_name) <= 80),
  source             text        NOT NULL CHECK (source IN ('import', 'operation')),
  import_batch_id    uuid        REFERENCES import_batches (id),
  created_by_user_id uuid        REFERENCES users (id),
  removed_at         timestamptz,
  removed_on         date,
  removed_by_user_id uuid        REFERENCES users (id),
  removal_source     text        CHECK (removal_source IN ('import', 'operation')),
  removal_reason     text        CHECK (removal_reason IS NULL OR length(removal_reason) <= 300),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (device_type = 'dashcam' OR ai_camera_id IS NULL),
  CHECK ((removed_at IS NULL) = (removal_source IS NULL))
);
-- One current GPS and one current Dashcam per asset; a device, SIM or AI camera is on one asset at a time.
CREATE UNIQUE INDEX installations_asset_type_uq ON installations (asset_id, device_type) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX installations_device_uq ON installations (device_id) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX installations_sim_uq ON installations (sim_card_id) WHERE removed_at IS NULL AND sim_card_id IS NOT NULL;
CREATE UNIQUE INDEX installations_ai_uq ON installations (ai_camera_id) WHERE removed_at IS NULL AND ai_camera_id IS NOT NULL;
CREATE INDEX installations_asset_idx ON installations (asset_id, created_at DESC);
COMMENT ON TABLE installations IS 'GPS / Dashcam installed on an asset, with its SIM (and AI camera for a Dashcam). History kept: removed rows stay. From the installation sheet and, later, approved operations.';

-- Weight sensor rows may come from the installation sheet.
COMMENT ON TABLE equipment_records IS 'Weight sensor per asset (installed / not installed, with history), from the installation sheet and technician operations.';

COMMIT;
