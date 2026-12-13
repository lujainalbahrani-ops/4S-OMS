-- AI Lookup: smart department matching (13 Dec 2026).
-- "Fabrication" (and its typos, e.g. "Fabrocation") in a lookup file means Salasil-FAB.
-- The department name as written in the file is kept on each difference, to show how it was matched.
BEGIN;
INSERT INTO department_aliases (alias_key, canonical_name) VALUES ('fabrication', 'Salasil-FAB')
  ON CONFLICT (alias_key) DO UPDATE SET canonical_name = EXCLUDED.canonical_name;
ALTER TABLE lookup_differences ADD COLUMN file_value text;
COMMIT;
