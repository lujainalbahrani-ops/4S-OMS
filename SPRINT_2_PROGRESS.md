# Sprint 2 — Progress

Sprint 2 = **Inventory**: devices (GPS, Dashcam, AI camera), SIM cards and PWAS (Data Model v0.3, §9).

The import templates are built from your real files, not the earlier mockup templates (decision 2 Dec 2026). Each import is built when its file has been reviewed.

| Part | Status |
|---|---|
| Inventory tables (migration `006_inventory.sql`) | ✅ Applied locally 2 Dec 2026 |
| **SIM Cards**: list and Excel import | ✅ Built and tested 2 Dec 2026 (local) |
| SIM Cards: Add SIM, Update SIM status, Export to Excel | ✅ Built and tested 2 Dec 2026 (local) |
| **GPS / Dashcam / AI camera**: imports, list with filters, Add device, Update status, Export (migration `008_device_imports.sql`) | ✅ Built and tested 2 Dec 2026 (local) |
| **PWAS**: import, Currently installed / Removed tabs, Mark as removed (migration `007_pwas.sql`) | ✅ Built and tested 2 Dec 2026 (local) |
| Devices page | ✅ GPS, Dashcam, AI camera and PWAS tabs |
| **Installation sheet**: links assets to GPS / Dashcam / AI camera / SIMs, weight sensor, department, driver; Assets module lists GPS assets (migrations `009`, `010`) | ✅ Built and tested 2 Dec 2026 (local) |

## SIM Cards (2 Dec 2026)

Decisions are in [SPRINT_0_REVIEW.md](SPRINT_0_REVIEW.md), dated 2 Dec 2026.

### Template

Your SIM inventory file is used as it is. The template (**SIM template** button) has the same columns:

| IMSI | MSISDN | ICCID | SIM TYPE | Package | SIM Status | Activation Date |
|---|---|---|---|---|---|---|
| optional, 15 digits | 9–15 digits | required, 18–20 digits | M2MLight / Public / Private individual | 10 MB - GPS / 10 GB - Dashcam | ACTIVE / INACTIVE | optional, not in the future |

- The identifier columns are formatted as Text.
- The list columns have drop-downs.
- A second sheet explains how to fill each column.
- To rebuild the template: `npm.cmd run templates:build`.

### Rules

- **Package** decides GPS or Dashcam.
- **SIM TYPE** gives the starting status:
  - M2MLight → **Available**
  - Public → **Public**
  - Private individual → **Private**: not offered to technicians until a later file shows it as M2MLight, which makes it Available.
- **Matching and updates:**
  - SIMs are matched by ICCID: new SIMs are added and existing ones updated.
  - SIMs missing from the file are left alone, because files may hold only new SIMs.
- **Empty cells:** IMSI and Activation Date may be empty, even for ACTIVE SIMs. An empty cell never erases a saved value.
- **Status set in the app:** Available or Defective is kept unless the SIM type changes.
- **Rejected rows:**
  - an ICCID Excel turned into a number (lost digits);
  - wrong formats;
  - a repeated ICCID, MSISDN or IMSI;
  - an MSISDN or IMSI already on another SIM;
  - a future date.
- **Placeholders:** "-" and Excel's empty date (1899) count as empty.
- **MSISDN:** a 12-digit MSISDN starting 8 gets the 966 country code added.

### Screens

- **SIM Cards** (`inventory.view`):
  - GPS SIMs / Dashcam SIMs tabs, with counts.
  - Status filter: All / Available / Public / Private / Defective.
  - Search by ICCID, MSISDN or IMSI.
  - Activation shown as Active with its date ("Date not received yet" if none) or Inactive.
- **Import Excel** (`inventory.manage`, System Administrator by default; Operators only view):
  1. Choose or drop the file.
  2. The preview shows what will be added, updated, already up to date or rejected, with the reason per rejected row.
  3. **Download rejected rows** gives a CSV with the reasons.
  4. Nothing is saved until you press **Import N valid rows**.
- Every import is recorded in `import_batches`. The audit log keeps counts only.
- **Add SIM** (`inventory.manage`), following the mockup:
  - Fields: GPS SIM / Dashcam SIM, ICCID (checked while typing), SIM type, MSISDN, IMSI, SIM Status (Active / Inactive), activation date (optional) and location.
  - A note says which status the SIM type gives.
  - A repeated ICCID, MSISDN or IMSI is refused and named.
- **Update status** button on each row (`inventory.manage`), following the mockup:
  - SIM Status Active / Inactive; an Inactive SIM keeps its activation date.
  - Activation date: optional, never in the future.
  - SIM type: for example, convert a Private individual SIM to M2MLight, which makes it Available.
  - Status: Available / Defective for M2MLight. Public and Private are fixed by the type.
  - Location.
  - The dialog lists the changes before saving.
  - Every change goes to the audit log with before → after.
- **Export** (`inventory.view`, so Operators too). It downloads a real Excel file, so every digit of an ICCID is kept, and offers two choices:
  - **This view**: the current tab, status filter and search.
  - **All SIM cards**: GPS and Dashcam SIMs, every status.
  - Columns: ICCID, MSISDN, IMSI, SIM, SIM TYPE, Status, SIM Status, Activation Date, Installed on, Location.
  - The header row has filters.

## Installation sheet and the Assets module (2 Dec 2026)

Decisions are in [SPRINT_0_REVIEW.md](SPRINT_0_REVIEW.md), dated 2 Dec 2026.

- **Assets module:**
  - Lists only assets with a **GPS installed**. An asset is brought in by its GPS installation: the installation sheet now, approved operations later.
  - The GPS installed / Dashcam installed / Weight sensor columns and the With Dashcam / GPS only filters now work.
  - Search also finds an asset by an installed device's IMEI or serial number.
- **Import installation sheet** (Assets page, `inventory.manage`): preview first, nothing is saved until Import.
- **Columns read:**
  - Asset No., Location/Dept, Badge No, Technician Name;
  - GPS: Device, Installation Date, IMEI No, SIM Serial, SIM No;
  - Weight Sensor;
  - Dashcam: Dashcam, Installation Date, Dashcam_IMEI No, Dashcam_Serial, A.I Camera No., D_Sim ICCID, D_Sim MSISDN.
- **Columns never read:** the BQ FLEET and expiry columns (BQ FLEET is the source) and the personal columns (Iqama, Emp Name, Mobile No).
- **Rules:**
  - **Asset matching:**
    - matched by number;
    - a number with a suffix ("123-45-678 XYZ") is matched by the part before the space;
    - assets BQ FLEET does not have are added as **Not in BQ FLEET**, as written, and link when the BQ FLEET sync finds them.
  - **GPS:** the GPS IMEI must be in the GPS inventory, otherwise the row is rejected.
  - **Partial links:** a SIM, Dashcam or AI camera that cannot be linked is left unlinked and listed in the preview's **Notes**, and the rest of the row is imported. This covers:
    - not in the inventory;
    - wrong kind of SIM;
    - listed on two assets: linked to neither.
  - **Status:** installed GPS units, Dashcams and AI cameras become **Installed**. Device and SIM lists show the asset in "Installed on".
  - **Dashcam serials:** a Dashcam serial left for review is filled from the sheet when the serial is unique.
  - **Departments:**
    - from Location/Dept;
    - spelling variants and confirmed equivalents are merged through `department_aliases` (Jafurah/Yanbu/Ras Tanura → the "… Project" departments, MGS Riyadh → MGS Project, Transport → Transportation, RMD-Salasil → Salasil RMD, Procurment, Workshop Adminstration, Medical Devision → Medical Division);
    - other names become new departments.
  - **Drivers:** from Badge No when it is an active BQ EMP employee. Unknown or inactive badges are listed.
  - **Weight sensor:** YES = installed; No / NA = not installed.
  - **Re-imports:** the import adds and updates, and never removes an installation, weight sensor or driver. A different GPS or Dashcam on an asset replaces the old one, which is kept as history and goes back to Available stock.
- **Asset profile:** new **Installed equipment** card, listing:
  - GPS with its SIM;
  - Dashcam with serial and SIM;
  - AI camera;
  - weight sensor;
  - PWAS;
  - earlier installations.
- **Real sheet** (rolled-back trial, nothing kept), about 4 seconds:
  - 2,032 assets with GPS, of which 25 are not in BQ FLEET and 29 were matched by suffix;
  - 645 Dashcams and 568 AI cameras;
  - 658 weight sensors;
  - 1,694 drivers set;
  - 31 new departments;
  - 4 rows rejected (no GPS IMEI).
  - **SIMs link only after the SIM file is imported.**

## GPS, Dashcam and AI camera (2 Dec 2026)

Built from your three inventory files. Decisions are in [SPRINT_0_REVIEW.md](SPRINT_0_REVIEW.md), dated 2 Dec 2026.

**Templates.** Each one has your file's columns; IMEIs and numbers are formatted as Text.

| Device | Columns |
|---|---|
| GPS | IMEI · Reconfiguration Status (Done / Pending) |
| Dashcam | D_IMEI · D_Serial · Configuration Status (Done / Pending) |
| AI camera | A.I Camera No. |

**Rules**
- **Starting status:** every imported device starts as **Available stock**. Your installation sheet will later link installed devices to their assets.
- **Configuration:** Done → Configured, Pending → Requires configuration. An empty cell counts as Pending.
- **IMEIs:** must be 15 digits with a correct **check digit**. Any other IMEI is rejected.
- **Repeated rows:** a repeated row with the same details counts once. A repeated IMEI with different details is rejected. An AI camera number listed twice counts once.
- **Shared Dashcam serial:** a serial on more than one D_IMEI, or already on another Dashcam, is left empty. The Dashcam is still imported with its IMEI and flagged **Serial to review**.
- **Re-imports:** devices already saved get the configuration (and Dashcam serial) from the file. The inventory status is never changed by an import, and an empty cell never erases a serial.

**Screens** (Devices; follows the mockup)
- **Tabs:** GPS / Dashcam / AI camera / PWAS, with counts.
- **Filters:** All / Installed / In stock / Reserved / Maintenance-Defective-Retired / Requires configuration. The Dashcam tab adds Serial to review.
- **Columns:** IMEI (A.I Camera No. for AI cameras), Dashcam serial, Asset No., Configuration, Inventory status, Location, Since.
- **Add device:** GPS, Dashcam or AI camera. The IMEI and its check digit are checked while you type. New devices start as Available stock.
- **Update status** (reason required, audited):
  - Configuration.
  - Inventory status: Available stock / Maintenance / Defective / Retired. Installed and Reserved devices change only through operations.
  - Location.
  - Serial number, for Dashcams and AI cameras. Entering the right serial clears Serial to review.
- **Export to Excel:** this view, or all devices of the type, with IMEIs kept as text.

**Real files** (read only, counts only, not imported)

| | Valid | Configured / Requires configuration | Rejected | Other |
|---|---|---|---|---|
| GPS | 2,086 | 1,103 / 983 | 1 (check digit) | — |
| Dashcam | 695 | 538 / 157 | 2 (check digit; 14 digits) | 6 to review (3 shared serials) |
| AI camera | 610 | — | 0 | 19 repeats counted once |

## PWAS (2 Dec 2026)

Built from your PWAS inventory file. Decisions are in [SPRINT_0_REVIEW.md](SPRINT_0_REVIEW.md), dated 2 Dec 2026.

- **Data:** a PWAS is an **asset number and a model**, with no reference number. One PWAS is installed per asset. Migration `007_pwas.sql` gives PWAS its own table, and removed PWAS are kept as history.
- **Import** (**Devices → PWAS → Import PWAS Excel**, `inventory.manage`):
  - Columns: Asset Number · Model. The **PWAS template** button gives the same layout.
  - If an asset appears more than once, its **last row** is used. The earlier rows are listed in the preview and can be downloaded.
  - Asset numbers BQ FLEET does not have are **imported as written** and marked "Not in BQ FLEET". They link to the asset as soon as BQ FLEET has it.
  - An asset that already has a PWAS:
    - same model → left unchanged;
    - different model → the new one replaces it, and the old one moves to Removed with the reason.
  - **The import never removes a PWAS.** Removals happen on this page or, later, from the technician app.
- **Tabs:**
  - **Currently installed:** Asset Door No. (links to the asset), PWAS model, Asset model, Department / Project, Installed, and **Mark as removed**.
  - **Removed:** removal date, reason and who removed it.
  - Both tabs have search and a model filter.
- **Mark as removed:** needs a removal date (today by default, never in the future) and a reason. It is recorded in the audit log.
- **Real file** (read only, counts only, not imported): 206 rows → 182 assets (90 HQ-YX924, 92 ENSCO681), 24 earlier rows replaced by a later row for the same asset, 0 rejected.

### Tests (2 Dec 2026)

| Check | Result |
|---|---|
| `npm run lint` | ✅ clean |
| `npm test` | ✅ **128 passed, 0 failed**, 1 skipped by design. 9 SIM, 5 PWAS, 7 device and 3 installation-sheet tests on fictional data |
| `npm run test:e2e` (Edge) | ✅ **10 passed** (SIM Cards: import dialog, Add SIM check, Export menu; Devices: type tabs, filters, Add device check, imports, PWAS tabs) |
| Real SIM file (read only, counts only, not imported) | 3,041 valid, 0 rejected: 2,168 GPS and 873 Dashcam; 2,733 M2MLight, 273 Public and 35 Private individual; 180 without IMSI and 160 without an activation date |

### Your next step

1. Restart `npm.cmd run dev`.
2. Open **SIM Cards → Import Excel**.
3. Choose `Bin Quraya SIMs Inventory.xlsx`.
4. Check the preview, then import.
