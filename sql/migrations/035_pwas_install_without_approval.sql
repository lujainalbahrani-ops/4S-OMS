-- 035: A technician's PWAS Install on an asset already in the system no longer waits for approval
-- (decision 17 Dec 2026). Many PWAS on the trucks were never recorded, and Maintenance needs an
-- installed PWAS, so the technician form now records the Install at once, as approved with no
-- approver, and Maintenance can follow straight away. A PWAS Install on a new asset still waits:
-- the asset itself is only created when an approver approves it.
-- PWAS Installs still waiting from before on existing assets are recorded the same way here,
-- unless the asset has a PWAS by now (those stay waiting, for the approver to reject).
-- A PWAS Install reserves nothing and creates no FMS task, so there is nothing else to release.

BEGIN;

WITH todo AS (
  -- One per asset (the first submitted), so the one-installed-PWAS-per-asset rule always holds.
  SELECT DISTINCT ON (upper(replace(a.asset_no, ' ', '')))
         t.id, t.pwas_model, t.technician_name, t.performed_at, upper(replace(a.asset_no, ' ', '')) AS asset_key
    FROM transactions t JOIN assets a ON a.id = t.asset_id
   WHERE t.status = 'pending' AND t.category = 'pwas' AND t.operation = 'new'
     AND length(coalesce(t.pwas_model, '')) BETWEEN 1 AND 40
     AND NOT EXISTS (SELECT 1 FROM pwas_units p WHERE p.asset_no = upper(replace(a.asset_no, ' ', '')) AND p.removed_at IS NULL)
   ORDER BY upper(replace(a.asset_no, ' ', '')), t.submitted_at
), added AS (
  INSERT INTO pwas_units (asset_no, model, installed_at, installed_source, transaction_id, technician_name)
  SELECT asset_key, pwas_model, performed_at, 'technician', id, left(technician_name, 80) FROM todo
  RETURNING transaction_id
)
UPDATE transactions t
   SET status = 'approved', decided_at = now(),
       applied_changes = '{"devices":[],"sims":[],"configured":[],"opened":[],"closed":[]}'::jsonb
  FROM added WHERE t.id = added.transaction_id;

COMMENT ON COLUMN transactions.decided_by_user_id IS 'Who approved or rejected. Empty on an approved Maintenance or PWAS Install: recorded without approval.';

COMMIT;
