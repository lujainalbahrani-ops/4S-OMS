-- AI Lookup (13 Dec 2026): "Yanbu - Emergency" is the same as Yanbu Project and
-- "Medical Division - Jafurah" the same as Jafurah Project. Aliases win over a department
-- of the same name in the lookup; typos of them follow (utils/deptMatch).
BEGIN;
INSERT INTO department_aliases (alias_key, canonical_name) VALUES
  ('yanbu-emergency', 'Yanbu Project'),
  ('medical division-jafurah', 'Jafurah Project'),
  ('medical devision-jafurah', 'Jafurah Project')
  ON CONFLICT (alias_key) DO UPDATE SET canonical_name = EXCLUDED.canonical_name;
COMMIT;
