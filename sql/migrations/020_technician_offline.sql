-- 020_technician_offline.sql
-- Technician form offline mode (3 Dec 2026): operations recorded without signal are kept on
-- the phone and sent later.
--   * client_submission_id: generated on the phone for each operation, so an operation sent
--     twice (lost answer, retried by the phone) is stored once;
--   * captured_offline: the operation was recorded without signal and sent later (shown to
--     the approver next to "Performed" and "Submitted").
BEGIN;

ALTER TABLE transactions
  ADD COLUMN client_submission_id uuid,
  ADD COLUMN captured_offline     boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX transactions_client_submission_uq ON transactions (client_submission_id) WHERE client_submission_id IS NOT NULL;
COMMENT ON COLUMN transactions.client_submission_id IS 'Id made by the technician''s phone; a second submission with the same id returns the first one.';
COMMENT ON COLUMN transactions.captured_offline IS 'Recorded on the phone without signal and sent later.';

COMMIT;
