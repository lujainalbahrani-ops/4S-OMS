-- 029: Bell notifications for things that need attention (decision 9 Dec 2026).
-- The 15-minute check (operations and FMS updates waiting more than 12 hours, WASL forms stuck at
-- Sent to IOT, low stock, Public SIMs waiting for a cancellation batch, daily expiry summaries)
-- remembers here what it has already reported, so each item is notified once.

BEGIN;

CREATE TABLE alert_marks (
  kind        text        NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_.]{2,60}$'),
  key         text        NOT NULL CHECK (length(key) BETWEEN 1 AND 120),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, key)
);
COMMENT ON TABLE alert_marks IS 'What the attention check has already notified (one row per item); rows are removed when the item no longer needs attention.';

COMMIT;
