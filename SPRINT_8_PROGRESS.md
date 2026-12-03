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

## Technician form: offline mode (added 3 Dec 2026, on request)

Technicians can record operations **without signal**. They are kept on the phone and sent automatically when the signal comes back. Migration `020_technician_offline.sql`.

| What | How it works |
|---|---|
| **Opening the form with no signal** | A service worker (`/t/sw.js`, scope `/t/`) keeps the form's own files on the phone. With signal, a newer version is fetched in the background, so the next opening gets updates. It never handles `/api/`. The phone has to open the form **once with signal** first |
| **Lists on the phone** | `GET /api/technician/offline-pack` returns the technicians, PWAS models, every asset with what is installed and what is waiting, and the stock a technician may pick (≈ 1 MB for the current data). It is kept in IndexedDB and refreshed when online and older than 10 minutes, after sending, or with **Update lists**. Asset search uses the list on the phone. The stock picker and the asset state use the server when there is signal, and the phone's list otherwise (marked *From the list on this phone*) |
| **Saving** | Every operation is first saved on the phone (IndexedDB, with its photos), then sent. With signal it goes straight through, and a refusal is shown in the form as before. Without signal the technician sees **Saved on this phone** and the operation waits |
| **Sending later** | Sending is tried automatically: when the page loads, when the phone reports signal again, and every minute while the form is open. There is also a **Send now** button. Where the browser supports Background Sync (Chrome on Android), the service worker also sends with the form closed. Operations are sent oldest first, and sending stops at the first network problem |
| **Sent twice** | Each operation carries an id made on the phone (`client_submission_id`, unique). If the same operation is sent again (for example the answer was lost), the server returns the first reference, stores nothing new and deletes the extra photos |
| **Rules on the phone** | An operation waiting on the phone counts as *waiting for approval* for its asset and category. A device or SIM chosen in one saved operation is not offered for another |
| **Conflicts** | The server checks everything again when an operation arrives. If the device or SIM was taken meanwhile, or the asset changed, the operation is marked **⚠ Not accepted** with the server's reason. **Fix and send again** reloads it into the form with its photos, and the technician can change it and send it again with the same id. **Delete** removes it from the phone |
| **On this phone** list | Waiting, not accepted, and the receipts (TX-…) of operations sent in the last 7 days (up to 20). Photos are deleted from the phone once sent |
| **Approver** | *Submitted* shows "(recorded offline on the phone, sent later)" (`captured_offline`). The approvers' bell notification says so too |
| **Revoked link** | The key and the company lists are deleted from the phone. Saved operations stay, and are sent once the technician opens the new link |

Things to know:
- **Security:** with the shared link, the phone holds the list of assets with their installed IMEIs / ICCIDs, and of available stock. No drivers, departments or personal data. Before this change, the same data could be reached by searching. Revoking the link wipes the lists from the phone at its next contact.
- **Storage:** the browser is asked to keep the data (`navigator.storage.persist()`). Clearing the browser's data deletes operations that are not sent yet; the saved-on-phone screen says so. Phone photos are already reduced to 1600 px before they are kept.
- **Production:** service workers need HTTPS, which is already the plan. Nothing else changes on the server.

Tests:
- `test/integration/technicianOffline.test.js` (4):
  - the lists need the link and carry no internal ids;
  - a second send with the same id returns the first reference and deletes the extra photos;
  - the offline flag reaches the approver and the notification;
  - stock taken meanwhile is refused, then accepted once fixed;
  - an invalid id is refused;
  - the offline files are served.
- E2E `test/e2e/technician.spec.js` (phone, Pixel 7). It uses the browser's real offline switch:
  1. The form opens without signal.
  2. An operation is saved on the phone.
  3. It is sent by itself when the signal returns, and is stored as recorded offline.
- The e2e server now runs with `TECHNICIAN_SUBMISSION_ENABLED=true`.
- Checked by hand on the fictional preview, with the server stopped to stand in for no signal:
  1. Two operations were saved.
  2. The same asset was blocked while its first operation was waiting.
  3. The used device was not offered again.
  4. After restart, one was sent and the other refused (its device had been made defective).
  5. *Fix and send again* with another device was accepted.
  6. The approver saw the offline note.
## Changes requested on 3 Dec 2026 (after offline mode)

| Request | What changed |
|---|---|
| **Technician search by any digits** | Already supported by the server: any part of the IMEI / serial, or of the ICCID / SIM number, e.g. the last 5 digits. The list filters as you type, online and offline. Now the typed digits are **highlighted** in each result, and the hint says "Type any digits of the IMEI, e.g. the last 5" |
| **Add SIM: dropdowns** | **SIM type** (GPS SIM / Dashcam SIM) and **SIM profile** (M2MLight / Public / Private individual) are both dropdown lists, side by side as in the mockup. "SIM type" in the update dialog is now called "SIM profile" |
| **Asset profile, mockup layout** | Fleet details with **Department / Project** and **Driver** beside it. **GPS** (left) and **Dashcam** (right), each in its own card. Then **Weight sensor & PWAS** (installed / not installed), then **Operations history** next to **Devices history** |
| **Department / Driver** | The separate history cards are removed. Each card shows the current one, "assigned <date> by <name>" and "Previously: … (until <date>)". The Driver card shows badge, position, ID / Iqama and mobile: masked unless `employees.personal`, with **Show** / **Hide** for those who have it. It also shows the BQ EMP badge |
| **GPS / Dashcam cards** | IMEI, (Dashcam) serial and AI camera, SIM ICCID, MSISDN, SIM profile, SIM status (Public flagged "replace with an M2MLight SIM"), installed date · technician · TX reference (or "installation sheet"), usage this month, and Configured / Requires configuration |
| **Operations history** | A timeline as in the mockup, newest first: "GPS New installation — approved", then technician · date · approved by · TX · Open. Waiting and rejected operations have their own dot colour. Installation-sheet and old-workbook dates appear as "migrated record" |
| **Devices history** | Every device installed on the asset: Type · Device (and AI camera) · SIM ICCID (…last 4) · From · To (Active for the current ones; removal date and reason for the others), plus the old workbook's earlier installation dates |
| **Device location without status** | Devices page: tick the devices (not installed ones) and **Change location (n)**, or **Location** on a row. Only the location changes, the status stays. It suggests the locations already used and the department / project names (e.g. Yanbu Project, MGS Project). There is an optional note, and one audit entry per device (`device.location_changed`). Installed devices are skipped. In *Update status*, the location of a reserved device can now be changed too |
| **Dashcam / weight sensor with the GPS** | A technician can submit a Dashcam or weight sensor **installation right after the GPS New installation**, while the GPS is still waiting for approval, on an existing asset or a new one. After submitting, the receipt offers **"Add another operation on <asset> (Dashcam, weight sensor…)"**, which keeps the asset and selects Dashcam. Approvals take the **GPS first**: approving the Dashcam / weight sensor before it says "Approve the GPS installation TX-… first". When a new asset's GPS is approved, its waiting Dashcam / weight sensor operations are linked to the new asset. Still one waiting operation per asset and category. This works offline too: operations are sent in order, GPS first |

Tests:
- `test/integration/technicianTogether.test.js` (5):
  - search by last digits and middle digits;
  - existing asset: Dashcam and weight sensor after a waiting GPS, the GPS approved first;
  - new asset: the Dashcam follows its GPS and is linked on approval;
  - moving devices, with installed ones skipped, audited, and Operators refused;
  - asset profile driver details, masked without the permission.
- The Sprint 3 rule test was updated: a weight sensor after a waiting GPS is now allowed.
- Results:
  - unit + integration: 181 tests, 180 pass, 0 fail, 1 not run;
  - e2e: 17 / 17 pass.
- Checked by hand on the fictional preview, then cleaned up:
  - the asset page at desktop width;
  - moving two devices to Yanbu Project;
  - the Add SIM dropdowns;
  - on a phone: digit highlight, GPS submit, then "Add another operation" with Dashcam selected and the note.