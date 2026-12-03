-- 019_legacy_import.sql
-- Sprint 8: bring the history kept in the old "Installations Tracking" workbook into 4S-OMS
-- before go-live. The current inventory, assets and installations were loaded in Sprints 2-3;
-- this adds only what had nowhere to go:
--   * Public / Private SIMs cancelled before 4S-OMS (sheet "CANCELLED SIMs"): kept as a
--     read-only history, not as inventory (they can no longer be installed);
--   * earlier GPS installation dates of assets installed several times
--     (sheet "Repetitive Installations");
--   * installation dates missing on current installations (sheets "GPS Record" and
--     "Dashcam Record": blanks are filled, a different date in the system is kept);
--   * earlier weekly consumption blocks (sheet "SIM Data Consumption"), stored as ordinary
--     consumption imports (no new table).
-- Every run is logged with its counts and exceptions. System Administrator only.
BEGIN;

INSERT INTO permissions (code, description, system_admin_only) VALUES
  ('legacy.import', 'Legacy data: import the history kept in the old Installations Tracking workbook (go-live)', true);
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, 'legacy.import' FROM roles r WHERE r.code = 'system_administrator'
ON CONFLICT DO NOTHING;

CREATE TABLE legacy_import_runs (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name           text        NOT NULL CHECK (length(file_name) <= 200),
  file_sha256         text        NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  sections            text[]      NOT NULL,
  summary             jsonb       NOT NULL DEFAULT '{}',
  exceptions          jsonb       NOT NULL DEFAULT '[]',
  imported_by_user_id uuid        REFERENCES users (id),
  imported_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX legacy_import_runs_at_idx ON legacy_import_runs (imported_at DESC);
COMMENT ON TABLE legacy_import_runs IS 'Each import of the old workbook: what was chosen, the counts and the exception rows.';

CREATE TABLE legacy_cancelled_sims (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  iccid           text        NOT NULL CHECK (iccid ~ '^[0-9]{18,20}$'),
  msisdn          text        CHECK (msisdn IS NULL OR msisdn ~ '^[0-9]{9,15}$'),
  sim_category    text        NOT NULL CHECK (sim_category IN ('gps', 'dashcam')),
  sim_type        text        CHECK (sim_type IS NULL OR length(sim_type) <= 40),
  service_profile text        CHECK (service_profile IS NULL OR length(service_profile) <= 60),
  provider_status text        CHECK (provider_status IS NULL OR length(provider_status) <= 30),
  activated_on    date,
  removal_note    text        CHECK (removal_note IS NULL OR length(removal_note) <= 500),
  comment         text        CHECK (comment IS NULL OR length(comment) <= 500),
  source_row      integer     NOT NULL,
  run_id          uuid        NOT NULL REFERENCES legacy_import_runs (id),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX legacy_cancelled_sims_iccid_uq ON legacy_cancelled_sims (iccid);
COMMENT ON TABLE legacy_cancelled_sims IS 'SIMs cancelled before 4S-OMS (old workbook). History only: not inventory, never installable.';

CREATE TABLE legacy_installation_dates (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_no     text        NOT NULL CHECK (length(asset_no) BETWEEN 1 AND 40),
  asset_key    text        NOT NULL CHECK (asset_key = upper(replace(asset_no, ' ', ''))),
  asset_id     uuid        REFERENCES assets (id),
  device_type  text        NOT NULL DEFAULT 'gps' CHECK (device_type IN ('gps', 'dashcam')),
  seq          smallint    NOT NULL CHECK (seq BETWEEN 1 AND 20),
  installed_on date        NOT NULL,
  run_id       uuid        NOT NULL REFERENCES legacy_import_runs (id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX legacy_installation_dates_uq ON legacy_installation_dates (asset_key, device_type, seq);
CREATE INDEX legacy_installation_dates_asset_idx ON legacy_installation_dates (asset_id);
COMMENT ON TABLE legacy_installation_dates IS 'Earlier installation dates of assets installed several times (old workbook, "Repetitive Installations").';

COMMIT;
