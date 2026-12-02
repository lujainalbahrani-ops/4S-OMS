-- 013_returns_bq_link.sql
-- Sprint 4 part 2 (CR-3, CR-4, CR-5; mockup "Approvals" tabs Returned by Operator and
-- Awaiting BQ FLEET, "FMS Updates" Return to Approval).
--   * approving records exactly what it changed, so an approval can be reversed;
--   * an Operator returns an approved operation from FMS Updates (operation_returns);
--     the approver reverses it (compensating rows, back to Waiting for review) or keeps it;
--   * technician-added New assets are matched to BQ FLEET by chassis last 5; several
--     matches wait for a decision (asset_link_candidates).
BEGIN;

-- ------------------------------------------------------- what approval changed
ALTER TABLE transactions ADD COLUMN applied_changes jsonb;
COMMENT ON COLUMN transactions.applied_changes IS 'Set on approval: device / SIM status changes and installation rows opened / closed. Used to reverse the approval (CR-5); cleared when reversed.';

-- Reversal closes the rows the approval opened and restores the rows it closed as new rows.
ALTER TABLE installations DROP CONSTRAINT installations_removal_source_check;
ALTER TABLE installations ADD CONSTRAINT installations_removal_source_check CHECK (removal_source IN ('import', 'operation', 'reversal'));
ALTER TABLE installations ADD COLUMN restored_from_id uuid REFERENCES installations (id);
COMMENT ON COLUMN installations.restored_from_id IS 'A row restored when an approval was reversed: the installation the approval had closed.';

-- --------------------------------------------------------- return to approval
CREATE TABLE operation_returns (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id      uuid        NOT NULL REFERENCES transactions (id),
  fms_task_id         uuid        NOT NULL REFERENCES fms_tasks (id),
  returned_by_user_id uuid        NOT NULL REFERENCES users (id),
  reason              text        NOT NULL CHECK (length(reason) BETWEEN 3 AND 300),
  returned_at         timestamptz NOT NULL DEFAULT now(),
  -- The approval being questioned (kept here because a reversal clears it on the operation).
  approved_at         timestamptz NOT NULL,
  approved_by_user_id uuid        REFERENCES users (id),
  decision            text        CHECK (decision IN ('reversed', 'kept')),
  decided_by_user_id  uuid        REFERENCES users (id),
  decided_at          timestamptz,
  decision_note       text        CHECK (decision_note IS NULL OR length(decision_note) <= 300),
  reversal            jsonb,
  CHECK ((decision IS NULL) = (decided_at IS NULL))
);
CREATE UNIQUE INDEX operation_returns_open_uq ON operation_returns (transaction_id) WHERE decision IS NULL;
CREATE INDEX operation_returns_tx_idx ON operation_returns (transaction_id, returned_at DESC);
COMMENT ON TABLE operation_returns IS 'Return to Approval (CR-5): an Operator questions an approved operation; the approver reverses it or keeps it.';

ALTER TABLE fms_tasks DROP CONSTRAINT fms_tasks_status_check;
ALTER TABLE fms_tasks ADD CONSTRAINT fms_tasks_status_check CHECK (status IN ('waiting', 'returned', 'confirmed', 'cancelled'));
ALTER TABLE fms_tasks ADD COLUMN cancelled_at timestamptz;
ALTER TABLE fms_tasks ADD COLUMN cancelled_by_user_id uuid REFERENCES users (id);
ALTER TABLE fms_tasks ADD CONSTRAINT fms_tasks_cancelled_check CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL));

-- ------------------------------------------------------------ BQ FLEET link
ALTER TABLE assets ADD COLUMN link_method text CHECK (link_method IN ('asset_no', 'chassis', 'manual'));
ALTER TABLE assets ADD COLUMN linked_by_user_id uuid REFERENCES users (id);
ALTER TABLE asset_number_changes ADD COLUMN changed_by_user_id uuid REFERENCES users (id);

CREATE TABLE asset_link_candidates (
  asset_id           uuid        NOT NULL REFERENCES assets (id),
  candidate_asset_id uuid        NOT NULL REFERENCES assets (id),
  found_at           timestamptz NOT NULL DEFAULT now(),
  sync_run_id        uuid        REFERENCES sync_runs (id),
  PRIMARY KEY (asset_id, candidate_asset_id),
  CHECK (asset_id <> candidate_asset_id)
);
COMMENT ON TABLE asset_link_candidates IS 'BQ FLEET records with the same chassis last 5 as a technician-added asset, when there is more than one (CR-3: the approver chooses).';

COMMIT;
