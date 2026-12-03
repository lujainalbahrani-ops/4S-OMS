# Sprint 8 — Progress

Sprint 8 covers two things, both local only:
- **legacy data migration:** bringing the history kept in the old *Installations Tracking* workbook into 4S-OMS;
- **go-live preparation:** release and backup drafts, the production configuration check, the permissions matrix and a security review.

Migration `019_legacy_import.sql`. Nothing was deployed, nothing was pushed, and no server or external service was contacted.

| Part | Status |
|---|---|
| Legacy workbook analysed (structure and counts only) | ✅ 3 Dec 2026 |
| *Administration › Legacy Data*: check → exception report → import, safe to repeat | ✅ Built and tested 3 Dec 2026 (local) |
| SIMs cancelled before 4S-OMS on the Cancellation Batches page; earlier installation dates on the asset profile | ✅ |
| Go-live preparation: pre-flight check, release / backup drafts, permissions matrix, security review, runbook | ✅ Drafts (nothing run on a server) |
| Real workbook imported into the development database | ⏳ **Not done.** Only checked; waiting for your go-ahead on what to bring in (below) |

## What the old workbook brings in

Most of the workbook was already loaded in Sprints 2–3 from its own files:
- assets (BQ FLEET);
- employees (BQ EMP);
- devices and SIM cards;
- PWAS;
- the installation sheet.

The Legacy Data screen covers only what had nowhere to go:

| Part (sheet) | Where it goes | Rule |
|---|---|---|
| **Cancelled SIMs** (*CANCELLED SIMs*: GPS and Dashcam blocks) | New `legacy_cancelled_sims`. Listed under **Cancelled before 4S-OMS** on *Cancellation Batches*, with search and Excel export (`inventory.view`) | History only: not added to the inventory, never installable. A SIM that **is** in the inventory is left as it is (exception row) |
| **Installation dates** (*GPS Record*, *Dashcam Record*) | `installations.installed_on` of the **current** installation | Only where the system has no date, and only when the same device is on the same asset. A different date in the system is kept (exception row). Typed dates such as "July 26 , 2026", "1 Sep , 2026" and "28-Oct.2026" are read |
| **Repetitive installations** (*Repetitive Installations*: 1st…5th GPS installation date) | New `legacy_installation_dates`. Shown on the asset profile under *Earlier GPS installation dates (old workbook)* | Unknown asset numbers are kept by number (exception row) |
| **Weekly consumption** (*SIM Data Consumption*: the weekly blocks side by side) | Ordinary consumption imports, one per ticked block, named "Legacy workbook · <label>" | **None ticked by default.** Each ticked block needs its "usage till" date, which is proposed from the label (year assumed when not written). Blocks without a usage column, or whose date is already imported, are skipped. No warning notifications for history |
| **Old Private GPS SIMs** | Nothing (report only) | The exception report lists the SIMs that are not in the inventory |

How it works:
1. Choose the workbook and click **Check**. Nothing is written.
2. Optionally, **Download exception report**: an Excel file with a *Summary* sheet and an *Exceptions* sheet (section, sheet, row, ICCID / IMEI / asset, reason).
3. Tick the parts to import and click **Import ticked parts**.
   - The workbook is checked again against the system at that moment, and everything is imported in one transaction.
   - Each run is logged (`legacy_import_runs`) with its own exception report, and in the audit log (`legacy.imported`).
   - Importing the same workbook again adds nothing twice and overwrites nothing.

Permission: `legacy.import`, System Administrator only (it is under *Administration*).

### Dry run on the development database (real workbook, counts only, nothing imported)

| Part | Result of **Check** |
|---|---|
| Cancelled SIMs | 707 rows: **684 to add** (GPS 533 · Dashcam 151), 23 duplicates inside the sheet, none in the inventory |
| Installation dates | GPS: 1,946 already the same, **0 blanks to fill** (the 43 undated GPS installations have no date in the workbook either; one cell reads "29-Ot-26" and is listed), 3 different dates kept, 2 devices not in the system. Dashcam: 609 the same, **7 blanks to fill**, 1 different date kept, 1 device not in the system |
| Repetitive installations | 34 assets, **99 earlier dates**, all assets known |
| Weekly consumption | 28 blocks: 26 importable, with dates proposed for 25. "WEEK 1" has no date. "Usage till 01-Nov" and "07-Nov" have no usage column |
| Old Private GPS SIMs | 1,650 rows: 946 in the inventory (945 M2MLight available, 1 Private), **704 not in the inventory** (report only) |

The check takes about 2 seconds on the 10 MB workbook.

### Defaults I chose (please confirm or change)

You asked to start Sprint 8 without further questions, so these defaults are built in. Each one is a tick-box on the screen, not a fixed rule.
1. **Cancelled SIMs are history, not inventory.** They do not appear in SIM Cards counts and cannot be installed.
2. **Weekly consumption is unticked.** The current billing rule is month-to-date from the 28th. Blocks before late September may be plain weekly figures, and importing them would give wrong weekly usage. Tick only the blocks you trust (likely those from "FULL SEPTEMBER" onwards).
3. **Not brought in:**
   - *GPS Devices not working* (the Offline GPS module has its own report);
   - *Removed SIM* (its one Dashcam row is already in the system);
   - *Duplicate Devices*, *Unmapped*, *No Driver*, *Drivers Sep15*, *Dhahran Yard Update*, *MGS STOCK*, *Yanbu Stock*, *D.N*: these are working lists, and the system now calculates or holds them itself;
   - *IOT Dashcam* sheets, *BQ EMP*, *BQFLEET FULL*, *Main Trucks List*: already loaded from their own sources.

## Go-live preparation (local drafts only)

All in [DEPLOYMENT_PREPARATION.md](DEPLOYMENT_PREPARATION.md), renamed to 4S-OMS:
- **Pre-flight check**: `node scripts/preflight.js --env-file <file>` (`npm run preflight -- --env-file …`). It checks a production env file offline and never prints values. It refuses:
  - placeholders and weak or reused secrets;
  - a wrong host or proxy setting, DMS ports, http addresses;
  - dev / test / DMS databases, and the owner role for the app;
  - an uploads folder inside the release;
  - Google settings without the encryption key.

  Template: [deploy/env/production.env.example](deploy/env/production.env.example).
- **Release tool draft**: [deploy/release/4s-oms-release.sh.example](deploy/release/4s-oms-release.sh.example). Exact commit on `main` → verified `pg_dump` → `npm ci` → pre-flight → migrations as the owner role → symlink switch → `pm2 reload 4s-oms` → health check with automatic code rollback → deployment record.
- **Backup draft**: [deploy/backup/4s-oms-backup.sh.example](deploy/backup/4s-oms-backup.sh.example). Daily database **and** uploads, verified, off-server copy. The restore steps are in the doc (§6).
- **Templates renamed**: `deploy/nginx/4s-oms.conf.example`; the PM2 app is now `4s-oms`.
- **Permissions matrix**: [docs/PERMISSIONS_MATRIX.md](docs/PERMISSIONS_MATRIX.md), generated from the database. It covers all 26 permissions, the screens each one opens, the System Administrator / Operator defaults, which are System-Administrator-only, and the open decisions on user types.
- **Security review** (§8): sessions, permission guards on every route, strict CSP (no inline script, style or handler in any page), parameterised SQL, upload checks, personal data, secrets and the append-only audit.

  Open before go-live:
  - sign-in lockout / MFA;
  - antivirus on uploads;
  - log rotation;
  - the technician access mechanism;
  - a dependency scan from an approved machine (`npm audit` was **not** run, because it contacts the registry).
- **Go-live runbook** (§7): the order from the first release to switching off the old workbook, including the legacy import and the reconciliation.

## Changes to existing code

- `consumption.service`: the parsing and the storing of a weekly file are split out (`parseData`, `importParsed`), so the legacy blocks go through exactly the same rules. The behaviour of the weekly import is unchanged; its tests pass.
- `api-client.js`: requests can carry extra headers. The legacy import sends its choices in `X-Import-Options` (≤ 8 KB, within nginx's default header buffer).
- Asset profile: *Earlier GPS installation dates (old workbook)* in the Installed equipment card.

## Tests

- `test/integration/legacy.test.js` (5): fictional workbook with the same layout.
  - Permissions.
  - Check writes nothing.
  - Exception report.
  - Validation of the choices.
  - Import: blank dates filled only, a different date kept, no notifications.
  - Repeat import adds nothing.
  - Cancelled list, search and export.
  - Asset profile dates.
- `test/unit/preflight.test.js` (3).
- E2E: *Sprint 8: Legacy Data checks a workbook without importing*.
- `test/helpers/xlsx.js`: `buildXlsxSheets` for multi-sheet fictional workbooks.
- Results: lint clean. Unit + integration: 172 tests, 171 pass, 0 fail, 1 not run. E2E: 16 / 16 pass. In one full run, the Sprints 3–4 Approvals tab check failed once on timing; it passed on 3 repeats and in the next full run.

Checked in the browser on the fictional-data preview, then cleaned up:
- check, import and the import log;
- the Cancelled before 4S-OMS card;
- no console errors.
