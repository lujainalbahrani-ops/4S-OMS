-- 004_document_hijri.sql
-- BQ FLEET writes many expiry dates in Hijri (most Registration / Istimara
-- dates; a Hijri date also sits next to the Gregorian Operation Card date).
-- Keep the Hijri text as written, and record where expiry_date came from:
--   gregorian        the sheet had a Gregorian date (preferred)
--   hijri_converted  only a Hijri date was found; converted with Umm al-Qura
BEGIN;

ALTER TABLE asset_documents
  ADD COLUMN expiry_hijri text,
  ADD COLUMN date_source  text CHECK (date_source IS NULL OR date_source IN ('gregorian', 'hijri_converted'));

COMMENT ON COLUMN asset_documents.expiry_hijri IS 'Hijri expiry date exactly as written in BQ FLEET (DD/MM/YYYY AH), when present.';
COMMENT ON COLUMN asset_documents.date_source IS 'gregorian = taken from BQ FLEET; hijri_converted = converted from expiry_hijri (Umm al-Qura).';

COMMIT;
