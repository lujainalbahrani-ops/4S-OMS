-- 007_pwas.sql
-- PWAS built from the real PWAS inventory file (decisions 2 Dec 2026):
--   * a PWAS is an asset number and a model (no reference number);
--   * one PWAS installed per asset at a time; a newer row for the same asset wins;
--   * the asset number is kept as written, even when BQ FLEET does not have it yet
--     (the list links it to BQ FLEET by asset number whenever it exists there);
--   * imports only add or update; removals are made on the PWAS page or, later,
--     from the technician app, and are kept as history.
-- The weight sensor stays in equipment_records (yes / no per asset, Sprint 3-4).
BEGIN;

-- PWAS leaves equipment_records (no rows used it yet).
DELETE FROM equipment_records WHERE equipment_type = 'pwas';
DROP INDEX IF EXISTS equipment_records_pwas_ref_uq;
ALTER TABLE equipment_records DROP COLUMN reference_no;
ALTER TABLE equipment_records DROP CONSTRAINT equipment_records_equipment_type_check;
ALTER TABLE equipment_records ADD CONSTRAINT equipment_records_equipment_type_check CHECK (equipment_type IN ('weight_sensor'));
COMMENT ON TABLE equipment_records IS 'Weight sensor per asset (installed / not installed, with history). PWAS has its own table, pwas_units.';

CREATE TABLE pwas_units (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Upper case, no spaces; matched to assets.asset_no when BQ FLEET has it.
  asset_no           text        NOT NULL CHECK (asset_no ~ '^[^[:space:]]{1,40}$' AND asset_no = upper(asset_no)),
  model              text        NOT NULL CHECK (length(model) BETWEEN 1 AND 40),
  installed_at       timestamptz NOT NULL DEFAULT now(),
  installed_source   text        NOT NULL CHECK (installed_source IN ('import', 'technician')),
  import_batch_id    uuid        REFERENCES import_batches (id),
  created_by_user_id uuid        REFERENCES users (id),
  -- Removal: the date it was taken off the asset, when and by whom it was recorded, and why.
  removal_date       date,
  removed_at         timestamptz,
  removed_by_user_id uuid        REFERENCES users (id),
  removal_source     text        CHECK (removal_source IN ('manual', 'import', 'technician')),
  removal_reason     text        CHECK (removal_reason IS NULL OR length(removal_reason) <= 300),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pwas_units_removal_complete CHECK (
    (removed_at IS NULL AND removal_date IS NULL AND removal_source IS NULL)
    OR (removed_at IS NOT NULL AND removal_date IS NOT NULL AND removal_source IS NOT NULL)
  )
);
-- One installed PWAS per asset.
CREATE UNIQUE INDEX pwas_units_installed_uq ON pwas_units (asset_no) WHERE removed_at IS NULL;
CREATE INDEX pwas_units_asset_idx ON pwas_units (asset_no, installed_at DESC);
CREATE INDEX pwas_units_removed_idx ON pwas_units (removed_at DESC) WHERE removed_at IS NOT NULL;
COMMENT ON TABLE pwas_units IS 'PWAS per asset: installed (removed_at empty) and removed (history). From the PWAS import and, later, the technician app.';

COMMIT;
