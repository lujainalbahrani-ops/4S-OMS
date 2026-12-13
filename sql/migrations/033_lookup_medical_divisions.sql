-- AI Lookup (13 Dec 2026): every Medical Division site is the same as its site:
-- Medical Division - MGS = MGS Project, - RT = Ras Tanura Project, - Sanad 1212 = Sanad 1212
-- (Medical Division - Jafurah = Jafurah Project is in 032). Also their old misspelling "Devision".
BEGIN;
INSERT INTO department_aliases (alias_key, canonical_name) VALUES
  ('medical division-mgs', 'MGS Project'),
  ('medical devision-mgs', 'MGS Project'),
  ('medical division-rt', 'Ras Tanura Project'),
  ('medical devision-rt', 'Ras Tanura Project'),
  ('medical division-sanad 1212', 'Sanad 1212'),
  ('medical devision-sanad 1212', 'Sanad 1212')
  ON CONFLICT (alias_key) DO UPDATE SET canonical_name = EXCLUDED.canonical_name;
COMMIT;
