-- Offline GPS import (15 Dec 2026): the report brings only Asset No. and Last Communication
-- (date and time). GPS, SIM, SIM type, configuration and department / project are filled from
-- the asset's record in the system. offline_since stays the Riyadh day of the last
-- communication and still drives the 7 / 14-day ageing.
BEGIN;
ALTER TABLE offline_gps_cases ADD COLUMN last_communication_at timestamptz;
-- New flag: the asset is in the system but has no GPS installed.
ALTER TABLE offline_gps_cases DROP CONSTRAINT IF EXISTS offline_gps_cases_system_flag_check;
ALTER TABLE offline_gps_cases ADD CONSTRAINT offline_gps_cases_system_flag_check CHECK (system_flag IN ('differs', 'unknown_asset', 'no_gps'));
COMMIT;
