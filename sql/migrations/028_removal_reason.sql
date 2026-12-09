-- 028: Reason for removing a device (decision 9 Dec 2026). Every Removal from the technician app
-- (GPS, Dashcam, weight sensor, PWAS) must say why: going inside the plant, removal request
-- received, sold asset, asset not operational, or other (with the reason typed).
-- Removals sent before this change have no reason.

BEGIN;

ALTER TABLE transactions
  ADD COLUMN removal_reason        text CHECK (removal_reason IN ('inside_plant', 'removal_request', 'sold_asset', 'not_operational', 'other')),
  ADD COLUMN removal_reason_other  text CHECK (removal_reason_other IS NULL OR length(removal_reason_other) <= 200),
  ADD CONSTRAINT transactions_removal_reason_other_ck CHECK (removal_reason IS DISTINCT FROM 'other' OR coalesce(btrim(removal_reason_other), '') <> '');

COMMIT;
