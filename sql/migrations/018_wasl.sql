-- 018_wasl.sql
-- Sprint 7: WASL & TGA (formerly "Trucks Management", CR-9; mockup "Trucks Management").
--   * trucks = assets numbered 007- with a GPS installed;
--   * WASL forms are filled into the vendor's own template (kept as uploaded, never rebuilt);
--   * WASL drivers are a separate list (name, ID number, date of birth, mobile, Iqama picture);
--   * every exported form is logged with its status history:
--     Exported -> Sent to IOT -> Integration completed -> OC Printed (remarks with each change).
BEGIN;

INSERT INTO permissions (code, description, system_admin_only) VALUES
  ('wasl.manage', 'WASL & TGA: trucks, WASL forms, WASL drivers and the WASL template', false);
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, 'wasl.manage' FROM roles r WHERE r.code = 'system_administrator'
ON CONFLICT DO NOTHING;

-- The vendor WASL template. One is in use at a time; earlier ones are kept.
CREATE TABLE wasl_templates (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name           text        NOT NULL CHECK (length(file_name) <= 200),
  storage_key         text        NOT NULL UNIQUE,
  sha256              text        NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  sheet_name          text        NOT NULL,
  customer            jsonb       NOT NULL DEFAULT '[]',
  uploaded_by_user_id uuid        REFERENCES users (id),
  uploaded_at         timestamptz NOT NULL DEFAULT now(),
  in_use              boolean     NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX wasl_templates_in_use_uq ON wasl_templates ((true)) WHERE in_use;
COMMENT ON TABLE wasl_templates IS 'Vendor WASL form templates. Customer details (B6:C13) are read from the template and change only with a new template.';

-- Drivers used only for WASL forms (not linked to trucks or employees).
CREATE TABLE wasl_drivers (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name           text        NOT NULL CHECK (length(full_name) BETWEEN 3 AND 120),
  id_number           text        NOT NULL CHECK (id_number ~ '^[12][0-9]{9}$'),
  date_of_birth       date        NOT NULL,
  mobile              text        CHECK (mobile IS NULL OR mobile ~ '^0?5[0-9]{8}$'),
  iqama_storage_key   text,
  iqama_width         integer,
  iqama_height        integer,
  created_by_user_id  uuid        REFERENCES users (id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_by_user_id  uuid        REFERENCES users (id),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  removed_at          timestamptz,
  removed_by_user_id  uuid        REFERENCES users (id),
  CHECK ((iqama_storage_key IS NULL) = (iqama_width IS NULL))
);
CREATE UNIQUE INDEX wasl_drivers_id_number_uq ON wasl_drivers (id_number) WHERE removed_at IS NULL;
COMMENT ON TABLE wasl_drivers IS 'WASL drivers (personal data: ID number, date of birth, mobile, Iqama picture stored privately).';

CREATE SEQUENCE wasl_form_seq START 1;
CREATE TABLE wasl_forms (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  reference           text        NOT NULL UNIQUE CHECK (reference ~ '^WF-\d{4,}$'),
  asset_id            uuid        NOT NULL REFERENCES assets (id),
  asset_no            text        NOT NULL,
  wasl_driver_id      uuid        REFERENCES wasl_drivers (id),
  driver_name         text        NOT NULL,
  template_id         uuid        NOT NULL REFERENCES wasl_templates (id),
  file_name           text        NOT NULL,
  storage_key         text        NOT NULL UNIQUE,
  filled_values       jsonb       NOT NULL DEFAULT '{}',
  exported_by_user_id uuid        REFERENCES users (id),
  exported_at         timestamptz NOT NULL DEFAULT now(),
  status              text        NOT NULL DEFAULT 'Exported' CHECK (status IN ('Exported', 'Sent to IOT', 'Integration completed', 'OC Printed'))
);
CREATE INDEX wasl_forms_asset_idx ON wasl_forms (asset_id, exported_at DESC);
COMMENT ON TABLE wasl_forms IS 'Every exported WASL form (the file is kept privately and can be downloaded again).';

CREATE TABLE wasl_form_status_history (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id            uuid        NOT NULL REFERENCES wasl_forms (id),
  status             text        NOT NULL CHECK (status IN ('Exported', 'Sent to IOT', 'Integration completed', 'OC Printed')),
  remarks            text        CHECK (remarks IS NULL OR length(remarks) <= 500),
  changed_by_user_id uuid        REFERENCES users (id),
  changed_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wasl_form_status_history_form_idx ON wasl_form_status_history (form_id, changed_at);
COMMENT ON TABLE wasl_form_status_history IS 'Status changes of a WASL form, with remarks, user and time (all entries stay forever).';

COMMIT;
