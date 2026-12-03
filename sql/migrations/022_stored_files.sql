-- 022: files kept in the database (decision 3 Dec 2026, for hosting where the server disk is
-- not kept, e.g. Replit). Technician photos, offline-report proof pictures, WASL templates,
-- WASL drivers' Iqama pictures and exported WASL forms are stored here, by the same storage
-- key the other tables already record (attachments.storage_key, offline_gps_cases.proof_storage_key,
-- wasl_templates.storage_key, wasl_drivers.iqama_storage_key, wasl_forms.storage_key).
-- Files written to the disk before this change are copied in with `npm run files:to-db`.

BEGIN;

CREATE TABLE stored_files (
  storage_key  text        PRIMARY KEY CHECK (storage_key ~ '^[a-z][a-z0-9-]{1,40}/[0-9]{4}/[0-9]{2}/[0-9a-f-]{36}\.[a-z0-9]{2,5}$'),
  mime_type    text        NOT NULL CHECK (length(mime_type) BETWEEN 3 AND 120),
  size_bytes   integer     NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 104857600),
  sha256       text        NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  content      bytea       NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (octet_length(content) = size_bytes)
);
COMMENT ON TABLE stored_files IS 'Private files (photos, pictures, WASL workbooks) kept in the database; served only through authenticated routes.';
-- Large values are stored out of line by PostgreSQL (TOAST); no compression for already-compressed images.
ALTER TABLE stored_files ALTER COLUMN content SET STORAGE EXTERNAL;

COMMIT;
