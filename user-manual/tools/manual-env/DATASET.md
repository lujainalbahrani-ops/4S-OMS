# Manual screenshot dataset (fictional)

This folder builds a fictional, fully populated copy of 4S-OMS for the role-manual screenshots
(Admin, Approver, Operator, Viewer, TGA Agent, Technician form at `/t/`).

Everything lives in the schema `its_manual` of the **local test database** (the one used when
`NODE_ENV=test`, name ending in `_test`). Each script stops if that is not the case. The dev
database, the live Replit site and all other schemas are never touched. No network calls are
made: Google sign-in and the BQ FLEET sheet are answered by an in-process fake.

## How to run

From the project root, in PowerShell:

```powershell
node user-manual/tools/manual-env/seed.js    # (re)build: drops and recreates its_manual, ~20 s
node user-manual/tools/manual-env/serve.js   # http://127.0.0.1:3299  (Ctrl+C or type q + Enter to stop)
node user-manual/tools/manual-env/drop.js    # remove the schema and the demo uploads
```

- `seed.js` is idempotent: every run starts from an empty schema and produces the same story.
  It exits with code 2 if any story step failed.
- Passwords and the technician link are **not printed**. They are written to
  `C:\Users\Lujain Al-Bahrani\AppData\Local\Temp\claude\s\089800169916\scratchpad\manual-accounts.json`
  (`accounts[].password`, `technician.url`). Passwords are regenerated on every seed.
- Uploaded pictures are stored in the `manual-uploads` folder of the same scratchpad.
- The story is dated relative to the day you seed ("today" = seed day). Seeded on 6 Dec 2026.

Files: `env.js` (shared settings, safety check, fake Google), `seed.js`, `serve.js`, `drop.js`.

## Accounts

| Email | Role | Name |
|---|---|---|
| preview-sysadmin@test.local | System Administrator | Rakan Al-Dosari |
| preview-admin@test.local | Admin | Noura Al-Harbi |
| preview-approver@test.local | Approver | Majed Al-Qahtani |
| preview-operator@test.local | Operator | Huda Al-Shehri |
| preview-viewer@test.local | Viewer | Salem Al-Ghamdi |
| preview-tga@test.local | TGA Agent | Latifa Al-Otaibi |

Technician form: open the `technician.url` from manual-accounts.json (`/t/#k=...`).

Technicians: Ahmed Rafiq, Bilal Siddiqui, Imran Qureshi, Joseph Mathew, Khalid Nasser,
Rajesh Kumar, Tariq Mahmood (active) and Sameer Hassan (deactivated 30 days ago, so the form
shows 7).

## Fictional formats

- Asset numbers in the real format (`007-04-101`, `002-08-137`, rentals `RENT 5523`, `RNT-4480`).
- 79 employees, badges 41001-41079, IDs `10000xxxxx`, mobiles `0500000xxx`, invented names.
- GPS IMEIs `35000000xxxxxx`, dashcam IMEIs `35000010xxxxxx` (all pass the IMEI check digit).
- Dashcam serials `DCK24A####`, AI camera serials `AIC24B####`, PWAS models ENSCO681 / HQ-YX924.
- ICCIDs `899660110000xxxxxx(+check)`, MSISDNs `96680000xxxxxxx`, IMSIs `00101xxxxxxxxxx`.
- Photos: generated PNGs (truck, device, SIM, FMS screen, sensor) and
  `src/public/shared/img/login/depot-technician.jpg`.

## What each screen shows (counts as seeded)

| Screen | Contents |
|---|---|
| Dashboard | All tiles filled: installed, pending, attention, offline by department, WASL, device types |
| Notifications | 30 (older ones marked read 3 days ago, recent ones unread) |
| Approvals | 12 pending, 79 approved, 6 rejected, 1 returned, 2 awaiting BQ FLEET |
| Returns | 3 returns: 1 kept, 1 reversed, 1 open |
| BQ FLEET links | 2 (one needs a decision, one awaiting) |
| FMS tasks | 7 waiting + 1 returned, 65 confirmed (4 this month), 74 total; oldest waiting 23 Nov |
| Drivers | 3 duplicate drivers, 8 assets without a driver, 1 inactive driver still assigned |
| Operations | 97 operations (GPS, dashcam, AI camera, weight sensor, PWAS; new, replace, SIM, config, maintenance, removal) |
| Assets | 67 assets (60 with GPS, 20 with dashcam), 6 not in BQ FLEET, 6 without department, 5 with expired documents, 7 expiring soon; last BQ FLEET sync 28 Nov |
| Devices | GPS 111 (60 installed, 35 stock, 5 reserved, 11 other), dashcam 48, AI camera 24; 2 GPS import runs |
| PWAS | 4 installed, 2 removed |
| SIM cards | GPS 130 (15 public, 5 private, 3 defective, 9 inactive), dashcam 50 (4 public); 2 import runs |
| Offline GPS | 5 open (3 over 7 days, 2 over 14), 11 completed (10 back online, 1 GPS removed); 3 offline imports |
| AI Lookup | 1 department run (4 differences: 2 applied, 2 open), 1 driver run (4 differences: 1 applied, 3 open) |
| WASL | 5 new installations, 5 expiring, 22 trucks, 7 forms, 7 drivers (1 removed), template uploaded |
| SIM consumption | 8 weekly imports (1 superseded by a corrected file); analysis with KPIs, bands, warnings, top users |
| Cancellation | 5 batches in every status, 1 SIM waiting for a batch |
| Legacy cancelled SIMs | 12 |
| Audit log (sysadmin) | about 514 entries |
| Users / Roles | 6 users / 6 roles |
| Technicians / link | 8 technicians; active link |
| Employees | 79 (76 active, 3 missing from the last BQ EMP file); 2 imports |
| Departments | 10 |
| Integrations | Google connected as fleet.owner@example.test; 2 BQ FLEET sync runs |
| Legacy | totals and runs from the legacy cancelled-SIM import |

## Good records to screenshot

Approvals - pending:
- TX-2026-000062 `002-08-137` GPS device replacement (was approved, then reversed through a return)
- TX-2026-000089 / 000090 `007-31-230` new asset, GPS + dashcam
- TX-2026-000091 `RNT-4480` rental asset
- TX-2026-000093 `007-10-205` GPS SIM replacement captured offline
- TX-2026-000094 `005-03-112` weight sensor; TX-2026-000097 `005-04-121` PWAS
- also 002-05-192, 007-07-188, 004-03-051, 006-08-208, 007-08-171

Approvals - rejected (each with a written reason): TX-2026-000014 `007-05-139` config,
000024 `007-08-171` dashcam removal, 000037 `005-03-112` weight sensor removal,
000045 `002-10-163` GPS new, 000063 `005-05-133` GPS removal, 000074 `006-10-230` PWAS removal.

Returns: TX-2026-000057 `007-10-205` (kept), 000062 `002-08-137` (reversed), 000073 `007-09-140` (open).

BQ FLEET: `006-14-310` needs a decision, `002-22-090` awaiting; linked `007-31-208` (by number),
`007-31-251` (by chassis), `005-09-047` (chosen by hand); `002-07-118` not in BQ FLEET.

Asset history: `007-04-101` and `007-12-345` (5 operations each), `006-08-201`, `006-10-230`.

FMS waiting: FMS-000059 `006-09-222` dashcam new, FMS-000063 `007-09-140` returned,
FMS-000069 `005-09-047` asset linked, FMS-000070..72 `007-11-240` (GPS new, department, driver).

Drivers: duplicates 41037 Sultan Mansour Al-Balawi (006-08-208, 006-11-244), 41020 Manoj Reddy
(3 assets), 41007 Vinod Kurian; inactive driver 41029 Rodel Villanueva on `004-02-038`.

Offline open: `007-02-087` (since 7 Oct), `007-08-171` (offline again), `007-12-352`,
`002-05-192`, `006-08-208`. Completed includes `008-01-999` (unknown asset) and `006-10-237`
(differs flag).

Documents: operation card expired on `007-05-139`, `007-03-099`; expiring on `007-08-171`,
`007-09-140`, `007-12-352`; no date on `007-10-219`; `007-02-087` (2005 model) exempt.

WASL forms: WF-0001 `007-04-117` OC printed, WF-0002 `007-09-152` integration completed,
WF-0003 `007-11-226` sent to IOT, WF-0004 `007-10-219` exported, WF-0005 `007-06-145` sent to
IOT (with remark), WF-0006 `007-02-094` OC printed, WF-0007 `007-12-345` exported.

Cancellation batches: CB-2026-001 confirmed (IOT-55102, 5 SIMs), 002 sent to IOT (3),
003 exported (2), 004 cancelled (3), 005 draft (4).

## Unpopulated screens

None. Every list endpoint returned data for every role that can open it (verified for all six
accounts; no server errors). Screens that a role cannot open return 403 by design.

## Caveats

- The environment chip shows "Test" (the app runs with `NODE_ENV=test`).
- WASL form file names and the date inside exported files use the real export day, not the
  back-dated story day.
- The 6 final sign-ins (and a few setup sign-ins) are dated today in the audit log.
- Iqama and Istimara pictures are the depot photo; the WASL template customer is
  "Test Company Ltd.".
- To back-date the story, `seed.js` briefly disables the audit-log no-update trigger inside its
  own schema, then re-enables it.
- "Sync now" and the Google connection work offline only while `serve.js` is used (it installs
  the fake); `serve.js` reads `manual-google.json` from the scratchpad for that.
