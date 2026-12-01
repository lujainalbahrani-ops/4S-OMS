-- 003_master_data.sql
-- Sprint 1 (master data part) - Data Model v0.3 section 5.
--
-- Departments / projects, assets (BQ FLEET + technician-added), department
-- history, BQ FLEET document expiry dates, Asset No. changes, employees
-- (BQ EMP Excel import), driver assignments (history), import batches, sync
-- runs and the encrypted Google connection. Adds the permissions
-- employees.import and employees.personal (System Administrator by default).
BEGIN;

-- ---------------------------------------------------------------- departments
CREATE TABLE departments (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  is_active  boolean     NOT NULL DEFAULT true,
  sort_order integer     NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX departments_name_lower_uq ON departments (lower(btrim(name)));
COMMENT ON TABLE departments IS 'Department / Project list, maintained in the app (decision 27 Nov 2026).';

INSERT INTO departments (name, sort_order) VALUES
  ('4S', 10), ('Logistics', 20), ('Facility', 30), ('MGS Project', 40),
  ('Jafurah Project', 50), ('Ras Tanura Project', 60), ('Yanbu Project', 70);

-- ------------------------------------------------------------- import batches
CREATE TABLE import_batches (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  import_type         text        NOT NULL CHECK (import_type IN ('employees', 'gps', 'dashcam', 'ai_camera', 'sim', 'pwas', 'offline_gps', 'lookup_department', 'lookup_driver', 'wasl_drivers')),
  file_name           text        NOT NULL,
  file_sha256         text        NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by_user_id uuid        REFERENCES users (id),
  uploaded_at         timestamptz NOT NULL DEFAULT now(),
  rows_total          integer     NOT NULL DEFAULT 0,
  rows_valid          integer     NOT NULL DEFAULT 0,
  rows_rejected       integer     NOT NULL DEFAULT 0,
  summary             jsonb       NOT NULL DEFAULT '{}',
  status              text        NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'failed'))
);
CREATE INDEX import_batches_type_idx ON import_batches (import_type, uploaded_at DESC);
COMMENT ON TABLE import_batches IS 'Every Excel import (file, user, counts). Rejected rows are listed in summary.';

-- ------------------------------------------------------------------ sync runs
CREATE TABLE sync_runs (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  source             text        NOT NULL CHECK (source IN ('bq_fleet')),
  started_at         timestamptz NOT NULL DEFAULT now(),
  completed_at       timestamptz,
  status             text        NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'succeeded', 'failed', 'partial')),
  started_by_user_id uuid        REFERENCES users (id),
  rows_read          integer     NOT NULL DEFAULT 0,
  inserted           integer     NOT NULL DEFAULT 0,
  updated            integer     NOT NULL DEFAULT 0,
  unchanged          integer     NOT NULL DEFAULT 0,
  missing_flagged    integer     NOT NULL DEFAULT 0,
  problems           jsonb       NOT NULL DEFAULT '[]',
  error_summary      text
);
CREATE INDEX sync_runs_started_idx ON sync_runs (source, started_at DESC);

-- ---------------------------------------------------- integration credentials
CREATE TABLE integration_credentials (
  id                      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  provider                text        NOT NULL CHECK (provider IN ('google')),
  account_email           text,
  encrypted_refresh_token text        NOT NULL,
  scopes                  text        NOT NULL,
  connected_by_user_id    uuid        REFERENCES users (id),
  connected_at            timestamptz NOT NULL DEFAULT now(),
  revoked_at              timestamptz
);
CREATE UNIQUE INDEX integration_credentials_active_uq ON integration_credentials (provider) WHERE revoked_at IS NULL;
COMMENT ON TABLE integration_credentials IS 'Google connection for the BQ FLEET sync. The refresh token is AES-256-GCM encrypted with INTEGRATION_SECRET_KEY.';

-- --------------------------------------------------------------------- assets
CREATE TABLE assets (
  id                             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_no                       text        NOT NULL CHECK (asset_no ~ '^[A-Za-z0-9-]{1,20}$'),
  origin                         text        NOT NULL DEFAULT 'bq_fleet' CHECK (origin IN ('bq_fleet', 'technician')),
  ownership                      text        NOT NULL DEFAULT 'company' CHECK (ownership IN ('company', 'rental')),
  -- BQ FLEET fields (read-only in the app, refreshed by the sync)
  source_sn                      integer,
  maker                          text,
  description                    text,
  use_text                       text,
  chassis_full                   text,
  chassis_last5                  text GENERATED ALWAYS AS (upper(right(regexp_replace(coalesce(chassis_full, ''), '\s', '', 'g'), 5))) STORED,
  model_year                     smallint CHECK (model_year IS NULL OR model_year BETWEEN 1950 AND 2100),
  plate_no_ar                    text,
  plate_no_en                    text,
  color                          text,
  serial_registration_no         text,
  source_present                 boolean     NOT NULL DEFAULT true,
  source_synced_at               timestamptz,
  last_sync_run_id               uuid        REFERENCES sync_runs (id),
  -- technician-added assets (CR-1, filled from Sprint 3)
  added_reason                   text CHECK (added_reason IS NULL OR added_reason IN ('new_asset', 'rental_asset')),
  added_asset_type               text,
  added_plate                    text,
  added_by_transaction_id        uuid,
  bq_link_status                 text        NOT NULL DEFAULT 'not_applicable' CHECK (bq_link_status IN ('not_applicable', 'awaiting', 'needs_decision', 'linked')),
  linked_at                      timestamptz,
  -- app-managed
  department_id                  uuid        REFERENCES departments (id),
  department_assigned_at         timestamptz,
  department_assigned_by_user_id uuid        REFERENCES users (id),
  created_at                     timestamptz NOT NULL DEFAULT now(),
  updated_at                     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX assets_asset_no_uq ON assets (asset_no);
CREATE INDEX assets_chassis_last5_idx ON assets (chassis_last5);
CREATE INDEX assets_department_idx ON assets (department_id);
COMMENT ON TABLE assets IS 'Fleet assets: BQ FLEET records (synced, read-only fields) and technician-added assets.';

CREATE TABLE asset_department_history (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id            uuid        NOT NULL REFERENCES assets (id),
  department_id       uuid        NOT NULL REFERENCES departments (id),
  valid_from          timestamptz NOT NULL DEFAULT now(),
  valid_to            timestamptz,
  assigned_by_user_id uuid        REFERENCES users (id),
  source              text        NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ai_lookup', 'migration', 'import')),
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE UNIQUE INDEX asset_department_history_current_uq ON asset_department_history (asset_id) WHERE valid_to IS NULL;
CREATE INDEX asset_department_history_asset_idx ON asset_department_history (asset_id, valid_from DESC);

CREATE TABLE asset_documents (
  asset_id         uuid        NOT NULL REFERENCES assets (id),
  document_type    text        NOT NULL CHECK (document_type IN ('registration', 'mvpi', 'operation_card')),
  exp_month        text,
  exp_year         text,
  expiry_date      date,
  source_synced_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (asset_id, document_type)
);
CREATE INDEX asset_documents_expiry_idx ON asset_documents (document_type, expiry_date);

CREATE TABLE asset_number_changes (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id     uuid        NOT NULL REFERENCES assets (id),
  old_asset_no text        NOT NULL,
  new_asset_no text        NOT NULL,
  changed_at   timestamptz NOT NULL DEFAULT now(),
  reason       text        NOT NULL CHECK (reason IN ('bq_fleet_link', 'correction')),
  sync_run_id  uuid        REFERENCES sync_runs (id)
);

-- ------------------------------------------------------------------ employees
CREATE TABLE employees (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  badge            text        NOT NULL CHECK (badge ~ '^[0-9A-Za-z-]{1,20}$'),
  full_name        text        NOT NULL,
  id_number        text,
  mobile           text,
  position         text,
  is_active        boolean     NOT NULL DEFAULT true,
  source_present   boolean     NOT NULL DEFAULT true,
  last_import_id   uuid        REFERENCES import_batches (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX employees_badge_uq ON employees (badge);
CREATE INDEX employees_name_idx ON employees (lower(full_name));
COMMENT ON TABLE employees IS 'BQ EMP employees (Excel import). id_number and mobile are personal data: shown only with employees.personal.';

ALTER TABLE technicians ADD COLUMN employee_id uuid REFERENCES employees (id);

CREATE TABLE driver_assignments (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id            uuid        NOT NULL REFERENCES assets (id),
  employee_id         uuid        NOT NULL REFERENCES employees (id),
  assigned_at         timestamptz NOT NULL DEFAULT now(),
  assigned_by_user_id uuid        REFERENCES users (id),
  source              text        NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ai_lookup', 'migration')),
  ended_at            timestamptz,
  ended_by_user_id    uuid        REFERENCES users (id),
  end_reason          text CHECK (end_reason IS NULL OR end_reason IN ('replaced', 'duplicate_cancelled', 'unassigned', 'ai_lookup')),
  CHECK ((ended_at IS NULL) = (end_reason IS NULL))
);
-- One current driver per asset; the same employee MAY drive several assets (Duplicate Drivers, CR-11).
CREATE UNIQUE INDEX driver_assignments_current_uq ON driver_assignments (asset_id) WHERE ended_at IS NULL;
CREATE INDEX driver_assignments_employee_idx ON driver_assignments (employee_id) WHERE ended_at IS NULL;

-- ---------------------------------------------------------------- permissions
INSERT INTO permissions (code, description, system_admin_only) VALUES
  ('employees.import',   'Import the BQ EMP employee file',                         false),
  ('employees.personal', 'See employees'' ID numbers and mobile numbers',          false);

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r CROSS JOIN (VALUES ('employees.import'), ('employees.personal')) AS p (code)
WHERE r.code = 'system_administrator';

COMMIT;
