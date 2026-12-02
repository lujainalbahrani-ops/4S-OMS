-- 012_approvals_fms.sql
-- Sprint 4 part 1: approving / rejecting technician operations, and FMS Updates (mockup
-- "Approvals" and "FMS Updates").
--   * approving applies every change in one step; history rows record which operation did it;
--   * FMS tasks: GPS / Dashcam installation, replacement, removal; driver and department changes.
BEGIN;

-- Which approved operation installed / removed what.
ALTER TABLE installations ADD COLUMN installed_by_transaction_id uuid REFERENCES transactions (id);
ALTER TABLE installations ADD COLUMN removed_by_transaction_id uuid REFERENCES transactions (id);
ALTER TABLE equipment_records ADD CONSTRAINT equipment_records_installed_tx_fk FOREIGN KEY (installed_by_transaction_id) REFERENCES transactions (id);
ALTER TABLE equipment_records ADD CONSTRAINT equipment_records_removed_tx_fk FOREIGN KEY (removed_by_transaction_id) REFERENCES transactions (id);
ALTER TABLE pwas_units ADD COLUMN transaction_id uuid REFERENCES transactions (id);
ALTER TABLE pwas_units ADD COLUMN removed_by_transaction_id uuid REFERENCES transactions (id);

-- Assets added by a technician (created when the operation is approved).
ALTER TABLE assets ADD COLUMN added_chassis_last5 text CHECK (added_chassis_last5 IS NULL OR added_chassis_last5 ~ '^[A-Z0-9]{5}$');
ALTER TABLE assets ADD CONSTRAINT assets_added_by_transaction_fk FOREIGN KEY (added_by_transaction_id) REFERENCES transactions (id);

-- --------------------------------------------------------------- FMS tasks
CREATE TABLE fms_tasks (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  reference            text        NOT NULL UNIQUE CHECK (reference ~ '^FMS-\d{6}$'),
  task_type            text        NOT NULL CHECK (task_type IN ('gps_new', 'gps_rep', 'gps_rem', 'dc_new', 'dc_rep', 'dc_rem', 'driver', 'dept', 'asset_linked')),
  asset_id             uuid        NOT NULL REFERENCES assets (id),
  transaction_id       uuid        REFERENCES transactions (id),
  what                 text        NOT NULL CHECK (length(what) <= 500),
  before_rows          jsonb       NOT NULL DEFAULT '[]',
  after_rows           jsonb       NOT NULL DEFAULT '[]',
  dispositions         jsonb       NOT NULL DEFAULT '[]',
  triggered_by_label   text        NOT NULL,
  created_by_user_id   uuid        REFERENCES users (id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  status               text        NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'confirmed', 'cancelled')),
  confirmed_at         timestamptz,
  confirmed_by_user_id uuid        REFERENCES users (id),
  confirm_note         text        CHECK (confirm_note IS NULL OR length(confirm_note) <= 300),
  CHECK ((status = 'confirmed') = (confirmed_at IS NOT NULL))
);
CREATE SEQUENCE fms_task_reference_seq START 1;
CREATE INDEX fms_tasks_status_idx ON fms_tasks (status, created_at);
CREATE INDEX fms_tasks_asset_idx ON fms_tasks (asset_id, created_at DESC);
COMMENT ON TABLE fms_tasks IS 'Approved changes to enter in the external FMS; confirming records who and when (mockup FMS Updates).';

COMMIT;
