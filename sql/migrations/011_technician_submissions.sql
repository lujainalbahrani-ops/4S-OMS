-- 011_technician_submissions.sql
-- Sprint 3: technician submissions (mockup "Technician App"; decision R-02 of 2 Dec 2026).
--   technician_access_links  the one shared link technicians use (only its hash is stored)
--   transactions             each operation a technician submits (waits for approval, Sprint 4)
--   inventory_reservations   devices / SIMs held by a pending operation so nobody else can pick them
--   attachments              the photos of an operation (files in private storage)
BEGIN;

-- ------------------------------------------------------------ access link
CREATE TABLE technician_access_links (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash         text        NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  label              text        CHECK (label IS NULL OR length(label) <= 80),
  created_by_user_id uuid        REFERENCES users (id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  revoked_at         timestamptz,
  revoked_by_user_id uuid        REFERENCES users (id),
  last_used_at       timestamptz
);
-- One shared link at a time (decision 2 Dec 2026).
CREATE UNIQUE INDEX technician_access_links_active_uq ON technician_access_links ((true)) WHERE revoked_at IS NULL;
COMMENT ON TABLE technician_access_links IS 'The shared technician link. The link itself is shown once and never stored; requests are checked against token_hash (SHA-256).';

-- ------------------------------------------------------------ transactions
CREATE SEQUENCE transaction_reference_seq START 1;

CREATE TABLE transactions (
  id                     uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  reference              text        NOT NULL UNIQUE CHECK (reference ~ '^TX-\d{4}-\d{6}$'),
  status                 text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  technician_id          uuid        NOT NULL REFERENCES technicians (id),
  technician_name        text        NOT NULL,
  ownership              text        NOT NULL CHECK (ownership IN ('company', 'rental')),
  asset_id               uuid        REFERENCES assets (id),
  -- An asset the technician added (created only when the operation is approved).
  new_asset_reason       text        CHECK (new_asset_reason IN ('new_asset', 'rental_asset')),
  new_asset_no           text        CHECK (new_asset_no IS NULL OR new_asset_no ~ '^[A-Z0-9-]{1,10}$'),
  new_asset_type         text        CHECK (new_asset_type IS NULL OR length(new_asset_type) <= 80),
  new_asset_chassis5     text        CHECK (new_asset_chassis5 IS NULL OR new_asset_chassis5 ~ '^[A-Z0-9]{5}$'),
  new_asset_plate        text        CHECK (new_asset_plate IS NULL OR length(new_asset_plate) <= 30),
  category               text        NOT NULL CHECK (category IN ('gps', 'dashcam', 'weight_sensor', 'pwas')),
  operation              text        NOT NULL CHECK (operation IN ('new', 'sim', 'dev', 'rem', 'cfg', 'mnt', 'ai')),
  -- What the technician chose.
  new_device_id          uuid        REFERENCES devices (id),
  new_sim_card_id        uuid        REFERENCES sim_cards (id),
  new_ai_camera_id       uuid        REFERENCES devices (id),
  old_device_goes_to     text        CHECK (old_device_goes_to IN ('available', 'maintenance', 'defective')),
  old_sim_becomes        text        CHECK (old_sim_becomes IN ('available', 'defective', 'public')),
  old_ai_goes_to         text        CHECK (old_ai_goes_to IN ('available', 'maintenance', 'defective')),
  pwas_model             text        CHECK (pwas_model IS NULL OR length(pwas_model) BETWEEN 1 AND 40),
  -- What was installed when the technician submitted (for the approver and FMS Updates).
  before_state           jsonb       NOT NULL DEFAULT '{}',
  performed_at           timestamptz NOT NULL,
  notes                  text        CHECK (notes IS NULL OR length(notes) <= 1000),
  access_link_id         uuid        REFERENCES technician_access_links (id),
  submitted_at           timestamptz NOT NULL DEFAULT now(),
  decided_at             timestamptz,
  decided_by_user_id     uuid        REFERENCES users (id),
  decision_reason        text,
  CHECK ((asset_id IS NULL) = (new_asset_no IS NOT NULL)),
  CHECK ((new_asset_no IS NULL) = (new_asset_reason IS NULL)),
  CHECK (new_asset_no IS NULL OR new_asset_chassis5 IS NOT NULL)
);
CREATE INDEX transactions_status_idx ON transactions (status, submitted_at DESC);
CREATE INDEX transactions_asset_idx ON transactions (asset_id, submitted_at DESC);
COMMENT ON TABLE transactions IS 'Operations submitted by technicians. Nothing changes on the asset until an administrator approves (Sprint 4).';

-- ------------------------------------------------------------ reservations
CREATE TABLE inventory_reservations (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid        NOT NULL REFERENCES transactions (id),
  device_id      uuid        REFERENCES devices (id),
  sim_card_id    uuid        REFERENCES sim_cards (id),
  reserved_at    timestamptz NOT NULL DEFAULT now(),
  released_at    timestamptz,
  release_reason text        CHECK (release_reason IN ('approved', 'rejected', 'cancelled')),
  CHECK ((device_id IS NULL) <> (sim_card_id IS NULL)),
  CHECK ((released_at IS NULL) = (release_reason IS NULL))
);
CREATE UNIQUE INDEX inventory_reservations_device_uq ON inventory_reservations (device_id) WHERE released_at IS NULL AND device_id IS NOT NULL;
CREATE UNIQUE INDEX inventory_reservations_sim_uq ON inventory_reservations (sim_card_id) WHERE released_at IS NULL AND sim_card_id IS NOT NULL;
COMMENT ON TABLE inventory_reservations IS 'Devices and SIMs held by a pending operation; released when it is approved or rejected.';

-- ------------------------------------------------------------ attachments
CREATE TABLE attachments (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid        NOT NULL REFERENCES transactions (id),
  storage_key    text        NOT NULL UNIQUE,
  original_name  text,
  mime_type      text        NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes     integer     NOT NULL CHECK (size_bytes > 0),
  sha256         text        NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attachments_transaction_idx ON attachments (transaction_id);
COMMENT ON TABLE attachments IS 'Photos of technician operations, stored privately under UPLOADS_ROOT (never in src/public).';

COMMIT;
