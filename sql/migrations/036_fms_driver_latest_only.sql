-- 036: Only the latest driver change of an asset waits in FMS Updates (decision 17 Dec 2026).
-- When an asset's driver changes again while an earlier driver update is still waiting, the
-- earlier one is marked 'superseded' (Replaced) and leaves the Waiting list; the new one keeps
-- the Before of the oldest waiting one, which is what the FMS still shows. When the changes
-- cancel out (A -> No driver -> A), every one of them is superseded: nothing to enter in the FMS.
-- Driver updates already waiting are merged the same way here.

BEGIN;

ALTER TABLE fms_tasks DROP CONSTRAINT fms_tasks_status_check;
ALTER TABLE fms_tasks ADD CONSTRAINT fms_tasks_status_check CHECK (status IN ('waiting', 'returned', 'confirmed', 'cancelled', 'superseded'));
ALTER TABLE fms_tasks ADD COLUMN superseded_at timestamptz;
ALTER TABLE fms_tasks ADD COLUMN superseded_by_task_id uuid REFERENCES fms_tasks (id);
ALTER TABLE fms_tasks ADD CONSTRAINT fms_tasks_superseded_check CHECK ((status = 'superseded') = (superseded_at IS NOT NULL));
COMMENT ON COLUMN fms_tasks.superseded_by_task_id IS 'Superseded: the newer driver update that replaced this one; empty when a later change undid it.';

-- Assets with more than one waiting driver update: the oldest Before and the newest update.
CREATE TEMP TABLE fms_driver_merge ON COMMIT DROP AS
WITH w AS (
  SELECT id, asset_id, before_rows, after_rows,
         row_number() OVER (PARTITION BY asset_id ORDER BY created_at, reference) AS rn_old,
         row_number() OVER (PARTITION BY asset_id ORDER BY created_at DESC, reference DESC) AS rn_new,
         count(*) OVER (PARTITION BY asset_id) AS n
    FROM fms_tasks WHERE task_type = 'driver' AND status = 'waiting'
)
SELECT o.asset_id, o.before_rows AS first_before, nw.id AS newest_id,
       (o.before_rows -> 0 ->> 1) IS NOT DISTINCT FROM (nw.after_rows -> 0 ->> 1) AS undone
  FROM w o JOIN w nw ON nw.asset_id = o.asset_id AND nw.rn_new = 1
 WHERE o.rn_old = 1 AND o.n > 1;

UPDATE fms_tasks f
   SET status = 'superseded', superseded_at = now(), superseded_by_task_id = CASE WHEN m.undone THEN NULL ELSE m.newest_id END
  FROM fms_driver_merge m
 WHERE f.asset_id = m.asset_id AND f.task_type = 'driver' AND f.status = 'waiting' AND (f.id <> m.newest_id OR m.undone);

UPDATE fms_tasks f
   SET before_rows = m.first_before,
       what = left((m.first_before -> 0 ->> 1) || substr(f.what, strpos(f.what, ' → ')), 500)
  FROM fms_driver_merge m
 WHERE f.id = m.newest_id AND NOT m.undone AND strpos(f.what, ' → ') > 0 AND (m.first_before -> 0 ->> 1) IS NOT NULL;

COMMIT;
