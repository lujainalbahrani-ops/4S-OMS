-- 014_consumption_cancellation.sql
-- Sprint 5: weekly SIM consumption (CR-8) and Public SIM cancellation batches
-- (mockup "SIM Consumption" and "Cancellation Batches"; decisions 27-30 Nov 2026).
--   * the billing month runs from the 28th to the 27th; each weekly file holds the
--     usage since the 28th (month-to-date) up to its "usage till" date;
--   * weekly usage, % of allowance and warnings are calculated, not stored;
--   * Public SIMs removed from vehicles are sent to IOT in batches; confirming the
--     cancellation does not change the SIM status.
BEGIN;

-- ------------------------------------------------------------- consumption
CREATE TABLE sim_consumption_imports (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  billing_month_start  date        NOT NULL CHECK (extract(day FROM billing_month_start) = 28),
  usage_till           date        NOT NULL,
  week_no              smallint    NOT NULL CHECK (week_no BETWEEN 1 AND 31),
  file_name            text        NOT NULL CHECK (length(file_name) <= 200),
  file_sha256          text        NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by_user_id  uuid        REFERENCES users (id),
  uploaded_at          timestamptz NOT NULL DEFAULT now(),
  rows_total           integer     NOT NULL DEFAULT 0,
  rows_matched         integer     NOT NULL DEFAULT 0,
  rows_unmatched       integer     NOT NULL DEFAULT 0,
  rows_duplicate       integer     NOT NULL DEFAULT 0,
  rows_invalid         integer     NOT NULL DEFAULT 0,
  rows_review          integer     NOT NULL DEFAULT 0,
  status               text        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'superseded')),
  supersedes_import_id uuid        REFERENCES sim_consumption_imports (id),
  superseded_at        timestamptz,
  exceptions           jsonb       NOT NULL DEFAULT '[]',
  CHECK (usage_till >= billing_month_start AND usage_till < billing_month_start + interval '1 month')
);
-- One dataset per "usage till" date; a second file for the same date replaces it explicitly.
CREATE UNIQUE INDEX sim_consumption_imports_till_uq ON sim_consumption_imports (usage_till) WHERE status = 'active';
CREATE UNIQUE INDEX sim_consumption_imports_sha_uq ON sim_consumption_imports (file_sha256) WHERE status = 'active';
CREATE INDEX sim_consumption_imports_month_idx ON sim_consumption_imports (billing_month_start, usage_till);
COMMENT ON TABLE sim_consumption_imports IS 'Weekly consumption files (CR-8). Earlier files are never overwritten; a re-import of the same date supersedes the earlier one.';

CREATE TABLE sim_consumption_records (
  id                  uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  import_id           uuid          NOT NULL REFERENCES sim_consumption_imports (id),
  sim_id              uuid          REFERENCES sim_cards (id),
  row_no              integer       NOT NULL,
  iccid_raw           text          NOT NULL,
  msisdn_raw          text,
  imsi_raw            text,
  package_raw         text,
  provider_status_raw text,
  usage_mb_to_date    numeric(14,4) NOT NULL CHECK (usage_mb_to_date >= 0),
  -- Lower than the previous file of the same billing month: kept for review, no negative week.
  review_flag         boolean       NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX sim_consumption_records_sim_uq ON sim_consumption_records (import_id, sim_id) WHERE sim_id IS NOT NULL;
CREATE INDEX sim_consumption_records_sim_idx ON sim_consumption_records (sim_id, import_id);
COMMENT ON TABLE sim_consumption_records IS 'Usage per SIM per weekly file (MB since the 28th). Unmatched ICCIDs are kept with sim_id empty.';

-- ------------------------------------------------------ cancellation batches
CREATE SEQUENCE cancellation_batch_seq START 1;
CREATE TABLE cancellation_batches (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_no             text        NOT NULL UNIQUE CHECK (batch_no ~ '^CB-\d{4}-\d{3,}$'),
  status               text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'exported', 'sent_to_iot', 'confirmed', 'cancelled')),
  created_by_user_id   uuid        REFERENCES users (id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  exported_at          timestamptz,
  exported_by_user_id  uuid        REFERENCES users (id),
  sent_at              date,
  sent_by_user_id      uuid        REFERENCES users (id),
  confirmed_at         date,
  confirmed_by_user_id uuid        REFERENCES users (id),
  iot_reference        text        CHECK (iot_reference IS NULL OR length(iot_reference) <= 80),
  cancelled_at         timestamptz,
  cancelled_by_user_id uuid        REFERENCES users (id),
  notes                text        CHECK (notes IS NULL OR length(notes) <= 300),
  CHECK (status = 'draft' OR status = 'cancelled' OR exported_at IS NOT NULL),
  CHECK (status NOT IN ('sent_to_iot', 'confirmed') OR sent_at IS NOT NULL),
  CHECK (status <> 'confirmed' OR confirmed_at IS NOT NULL)
);
COMMENT ON TABLE cancellation_batches IS 'Public SIMs sent to IOT for cancellation: Draft -> Exported -> Sent to IOT -> Confirmed. Contents are frozen once exported.';

CREATE TABLE cancellation_batch_items (
  batch_id        uuid        NOT NULL REFERENCES cancellation_batches (id),
  sim_id          uuid        NOT NULL REFERENCES sim_cards (id),
  added_at        timestamptz NOT NULL DEFAULT now(),
  export_snapshot jsonb,
  -- Copied from the batch so "one open batch per SIM" can be a unique index.
  batch_open      boolean     NOT NULL DEFAULT true,
  PRIMARY KEY (batch_id, sim_id)
);
-- A SIM can be in one open batch only (open = not cancelled; a confirmed batch keeps the SIM for good).
CREATE UNIQUE INDEX cancellation_batch_items_open_uq ON cancellation_batch_items (sim_id) WHERE batch_open;
COMMENT ON TABLE cancellation_batch_items IS 'SIMs in a cancellation batch; export_snapshot is what was sent to IOT.';

COMMIT;
