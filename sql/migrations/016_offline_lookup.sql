-- 016_offline_lookup.sql
-- Sprint 6 part 2:
--   * Offline GPS devices (CR-14, decisions 1 Dec 2026): a log of offline progress filled
--     from the offline report; each case is closed as Back Online (fix + proof picture) or
--     GPS removed. Not linked to technician operations.
--   * AI Lookup (CR-13, decisions 30 Nov 2026): Department / Driver lookup files compared
--     with the system; each difference is confirmed one by one or all at once.
BEGIN;

-- ------------------------------------------------------------- offline GPS
CREATE TABLE offline_imports (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name           text        NOT NULL CHECK (length(file_name) <= 200),
  file_sha256         text        NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by_user_id uuid        REFERENCES users (id),
  uploaded_at         timestamptz NOT NULL DEFAULT now(),
  summary             jsonb       NOT NULL DEFAULT '{}'
);
COMMENT ON TABLE offline_imports IS 'Offline GPS reports imported (CR-14), with their counts.';

CREATE TABLE offline_gps_cases (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_no             text        NOT NULL CHECK (length(asset_no) BETWEEN 1 AND 40),
  asset_key            text        NOT NULL CHECK (asset_key = upper(replace(asset_no, ' ', ''))),
  asset_id             uuid        REFERENCES assets (id),
  department_text      text        CHECK (department_text IS NULL OR length(department_text) <= 120),
  department_id        uuid        REFERENCES departments (id),
  gps_imei             text        CHECK (gps_imei IS NULL OR gps_imei ~ '^[0-9]{15}$'),
  sim_iccid            text        CHECK (sim_iccid IS NULL OR sim_iccid ~ '^[0-9]{18,20}$'),
  sim_no               text        CHECK (sim_no IS NULL OR sim_no ~ '^[0-9]{9,15}$'),
  sim_type             text        CHECK (sim_type IN ('public', 'm2mlight')),
  configuration        text        CHECK (configuration IN ('configured', 'pending')),
  offline_since        date,
  status               text        NOT NULL DEFAULT 'offline' CHECK (status IN ('offline', 'back_online', 'gps_removed')),
  offline_again        boolean     NOT NULL DEFAULT false,
  -- Comparison with the system at the last import (O1): differs / unknown_asset.
  system_flag          text        CHECK (system_flag IN ('differs', 'unknown_asset')),
  system_note          text        CHECK (system_note IS NULL OR length(system_note) <= 300),
  first_import_id      uuid        NOT NULL REFERENCES offline_imports (id),
  last_import_id       uuid        NOT NULL REFERENCES offline_imports (id),
  closed_on            date,
  closed_fix           text        CHECK (closed_fix IN ('gps_replaced', 'sim_replaced', 'configuration_done', 'maintenance', 'not_in_report')),
  closed_notes         text        CHECK (closed_notes IS NULL OR length(closed_notes) <= 500),
  closed_by_user_id    uuid        REFERENCES users (id),
  closed_at            timestamptz,
  proof_storage_key    text,
  proof_mime_type      text        CHECK (proof_mime_type IS NULL OR proof_mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'offline') = (closed_at IS NULL)),
  CHECK (status <> 'back_online' OR closed_fix IS NOT NULL)
);
-- One open case per asset; a device in Completed that comes back opens a new case ("Offline again").
CREATE UNIQUE INDEX offline_gps_cases_open_uq ON offline_gps_cases (asset_key) WHERE status = 'offline';
CREATE INDEX offline_gps_cases_status_idx ON offline_gps_cases (status, offline_since);
COMMENT ON TABLE offline_gps_cases IS 'Offline GPS devices (CR-14): Offline until closed as Back Online (fix + proof) or GPS removed.';

-- ------------------------------------------------------------ AI Lookup
INSERT INTO permissions (code, description, system_admin_only) VALUES
  ('lookup.run', 'AI Lookup: import Department / Driver lookup files and confirm the differences', false);

CREATE TABLE lookup_runs (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  kind                text        NOT NULL CHECK (kind IN ('department', 'driver')),
  file_name           text        NOT NULL CHECK (length(file_name) <= 200),
  file_sha256         text        NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by_user_id uuid        REFERENCES users (id),
  uploaded_at         timestamptz NOT NULL DEFAULT now(),
  summary             jsonb       NOT NULL DEFAULT '{}',
  problems            jsonb       NOT NULL DEFAULT '[]'
);
CREATE INDEX lookup_runs_kind_idx ON lookup_runs (kind, uploaded_at DESC);
COMMENT ON TABLE lookup_runs IS 'AI Lookup imports (CR-13): file, user, date, counts and the rows that could not be applied.';

CREATE TABLE lookup_differences (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id               uuid        NOT NULL REFERENCES lookup_runs (id),
  row_no               integer     NOT NULL,
  asset_id             uuid        NOT NULL REFERENCES assets (id),
  asset_no             text        NOT NULL,
  system_value         text,
  imported_value       text        NOT NULL,
  target_department_id uuid        REFERENCES departments (id),
  target_employee_id   uuid        REFERENCES employees (id),
  status               text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'applied')),
  applied_at           timestamptz,
  applied_by_user_id   uuid        REFERENCES users (id),
  applied_note         text,
  CHECK ((target_department_id IS NULL) <> (target_employee_id IS NULL)),
  CHECK ((status = 'applied') = (applied_at IS NOT NULL))
);
CREATE INDEX lookup_differences_run_idx ON lookup_differences (run_id, status);
COMMENT ON TABLE lookup_differences IS 'A difference between a lookup file and the system; applying it changes the asset like a manual change (FMS task, history).';

COMMIT;
