-- 006_inventory.sql
-- Sprint 2 - Inventory (Data Model v0.3 section 6.1; CR-6 imports, CR-10
-- location, CR-16 PWAS; decisions 27-29 Nov 2026).
--
--   devices            GPS units, Dashcams and AI cameras
--   sim_cards          GPS and Dashcam SIM cards
--   equipment_records  weight sensor and PWAS on an asset (yes / no, with history)
--
-- "installed" and "reserved" are set only by operations (Sprint 3-4); by hand a
-- device moves between available, maintenance, defective and retired.
BEGIN;

-- -------------------------------------------------------------------- devices
CREATE TABLE devices (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  device_type          text        NOT NULL CHECK (device_type IN ('gps', 'dashcam', 'ai_camera')),
  imei                 text        CHECK (imei IS NULL OR imei ~ '^[0-9]{15}$'),
  serial_number        text        CHECK (serial_number IS NULL OR serial_number ~ '^[A-Z0-9-]{2,40}$'),
  configuration_status text        CHECK (configuration_status IS NULL OR configuration_status IN ('configured', 'requires_configuration')),
  inventory_status     text        NOT NULL DEFAULT 'available'
                                   CHECK (inventory_status IN ('available', 'reserved', 'installed', 'maintenance', 'defective', 'retired')),
  status_changed_at    timestamptz NOT NULL DEFAULT now(),
  location_text        text        CHECK (location_text IS NULL OR length(location_text) <= 120),
  notes                text        CHECK (notes IS NULL OR length(notes) <= 500),
  import_batch_id      uuid        REFERENCES import_batches (id),
  created_by_user_id   uuid        REFERENCES users (id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  -- GPS and Dashcam: IMEI required, configuration status required (legacy devices without IMEI are rejected, Q6).
  -- AI camera: no IMEI, serial number required, no configuration status.
  CONSTRAINT devices_identity_by_type CHECK (
    (device_type IN ('gps', 'dashcam') AND imei IS NOT NULL AND configuration_status IS NOT NULL)
    OR (device_type = 'ai_camera' AND imei IS NULL AND serial_number IS NOT NULL AND configuration_status IS NULL)
  )
  -- Dashcam serial (D_Serial): required by the Dashcam import template, optional in the Add device form (mockup).
);
CREATE UNIQUE INDEX devices_imei_uq ON devices (imei) WHERE imei IS NOT NULL;
CREATE UNIQUE INDEX devices_serial_uq ON devices (device_type, serial_number) WHERE serial_number IS NOT NULL;
CREATE INDEX devices_type_status_idx ON devices (device_type, inventory_status);
COMMENT ON TABLE devices IS 'GPS units, Dashcams and AI cameras. Technicians can only select devices registered here.';
COMMENT ON COLUMN devices.location_text IS 'Where the device is when not installed (CR-10). Installed / reserved devices show the asset instead.';

-- ------------------------------------------------------------------ sim cards
CREATE TABLE sim_cards (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  iccid              text        NOT NULL CHECK (iccid ~ '^[0-9]{18,20}$'),
  msisdn             text        CHECK (msisdn IS NULL OR msisdn ~ '^[0-9]{9,15}$'),
  -- IMSI and activation date arrive in a later file once the SIM is activated (decision 2 Dec).
  imsi               text        CHECK (imsi IS NULL OR imsi ~ '^[0-9]{15}$'),
  sim_category       text        NOT NULL CHECK (sim_category IN ('gps', 'dashcam')),
  -- Private individual SIMs must be converted to M2MLight before they can be installed (decision 2 Dec).
  profile            text        NOT NULL CHECK (profile IN ('m2mlight', 'public', 'private_individual')),
  status             text        NOT NULL CHECK (status IN ('available', 'public', 'private', 'defective')),
  provider_status    text        NOT NULL DEFAULT 'inactive' CHECK (provider_status IN ('active', 'inactive')),
  activation_date    date        CHECK (activation_date IS NULL OR activation_date >= DATE '2000-01-01'),
  status_changed_at  timestamptz NOT NULL DEFAULT now(),
  location_text      text        CHECK (location_text IS NULL OR length(location_text) <= 120),
  notes              text        CHECK (notes IS NULL OR length(notes) <= 500),
  import_batch_id    uuid        REFERENCES import_batches (id),
  created_by_user_id uuid        REFERENCES users (id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  -- Public => status Public; Private individual => status Private; M2MLight => Available or Defective (decisions 27 Nov, 2 Dec).
  CONSTRAINT sim_cards_profile_status CHECK (
    (profile = 'public' AND status = 'public')
    OR (profile = 'private_individual' AND status = 'private')
    OR (profile = 'm2mlight' AND status IN ('available', 'defective'))
  )
);
CREATE UNIQUE INDEX sim_cards_iccid_uq ON sim_cards (iccid);
-- A phone number (MSISDN) and an IMSI belong to one SIM at a time.
CREATE UNIQUE INDEX sim_cards_msisdn_uq ON sim_cards (msisdn) WHERE msisdn IS NOT NULL;
CREATE UNIQUE INDEX sim_cards_imsi_uq ON sim_cards (imsi) WHERE imsi IS NOT NULL;
CREATE INDEX sim_cards_category_status_idx ON sim_cards (sim_category, status);
COMMENT ON TABLE sim_cards IS 'GPS and Dashcam SIM cards. A GPS SIM fits only a GPS device, a Dashcam SIM only a Dashcam.';

-- ---------------------------------------------------------- equipment records
CREATE TABLE equipment_records (
  id                          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id                    uuid        NOT NULL REFERENCES assets (id),
  equipment_type              text        NOT NULL CHECK (equipment_type IN ('weight_sensor', 'pwas')),
  reference_no                text        CHECK (reference_no IS NULL OR reference_no ~ '^[A-Z0-9/-]{2,30}$'),
  installed_at                timestamptz NOT NULL DEFAULT now(),
  removed_at                  timestamptz,
  installed_by_transaction_id uuid,
  removed_by_transaction_id   uuid,
  source                      text        NOT NULL CHECK (source IN ('technician', 'import')),
  import_batch_id             uuid        REFERENCES import_batches (id),
  created_at                  timestamptz NOT NULL DEFAULT now(),
  CHECK (equipment_type = 'pwas' OR reference_no IS NULL),
  CHECK (removed_at IS NULL OR removed_at >= installed_at)
);
-- One current record per asset and type; a PWAS reference is current on one asset at a time (Q7).
CREATE UNIQUE INDEX equipment_records_current_uq ON equipment_records (asset_id, equipment_type) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX equipment_records_pwas_ref_uq ON equipment_records (reference_no) WHERE removed_at IS NULL AND reference_no IS NOT NULL;
CREATE INDEX equipment_records_asset_idx ON equipment_records (asset_id, installed_at DESC);
COMMENT ON TABLE equipment_records IS 'Weight sensor and PWAS per asset (installed / not installed, with history). The PWAS reference comes from the PWAS import.';

COMMIT;
