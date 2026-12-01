# Change Requests — Batch from 30 Nov 2026

Each request is recorded here one by one. For every item: the decision goes into
`SPRINT_0_REVIEW.md` (confirmed decisions table), and its effect on the build plan is noted below.
**The HTML mockup (`mockups/installations-tracking-mockup.html`) is NOT updated until the whole batch is complete**, then all items are applied together.

| # | Request (summary) | Decision recorded | Plan impact (sprint / area) | Mockup |
|---|---|---|---|---|
| CR-1 | Technician app: choose **Company asset** or **Rental asset** first; type-to-search asset list; **Add asset** form (Reason: New/Rental, Asset Number\* max 10 chars letters/digits/"-", Asset Type, Chassis last 5\* letters or digits, Plate) | Yes — SPRINT_0_REVIEW.md, 30 Nov; questions 1–4 answered | **Data model (Sprint 1):** `assets` gains `ownership` (company / rental), `source` (bq_fleet / technician), `added_reason` (new / rental), `chassis_last5`, `asset_type`, `review_status`; Asset Number validation; matching of technician-added "New Asset" to BQ FLEET on sync. **Sprint 3:** searchable asset picker and Add-asset form in the technician PWA; form-options API filters by ownership and search text. **Sprint 4:** approving an operation on a provisional asset also creates/confirms that asset. **Assets screen:** show Rental / Added-by-technician tags and filter | Done — 30 Nov (mockup) |
| CR-3 | **Awaiting BQ FLEET** tab in Approvals: approved technician-added *New Assets* stay on a watch list; every sync matches them to BQ FLEET by **chassis last 5**; on a match the asset is linked automatically and the approver is notified. Duplicate Asset Number is rejected **with the reason shown**; Asset Type free text | Yes — SPRINT_0_REVIEW.md, 30 Nov (assumptions a–c) | **Sprint 1 (sync):** matching step in every BQ FLEET sync run, `assets.bq_fleet_link_status` (not_applicable / awaiting / needs_decision / linked), `linked_at`, `linked_by` (system or user), `match_method`; asset-number change history. **Sprint 1/4:** in-app notifications table + bell for approvers. **Sprint 4:** Approvals page second tab "Awaiting BQ FLEET" with manual link for ambiguous matches. **Sprint 3:** duplicate-number message in the Add-asset form | Done — 30 Nov (mockup) |
| CR-4 | When an Awaiting-BQ-FLEET asset is linked, create an **FMS Updates** task "Asset linked to BQ FLEET" (before: technician details → after: BQ FLEET Asset No. and details) so Operators update the FMS with the official number | Yes — SPRINT_0_REVIEW.md, 30 Nov (one assumption) | **Sprint 1 (sync):** the link step also creates the FMS task. **FMS Updates module:** new task type `asset_linked`; details view shows before/after asset fields | Done — 30 Nov (mockup) |
| CR-5 | FMS Updates details: third button **"Return to Approval"** so an Operator can send back an approved operation that looks wrong | Yes — SPRINT_0_REVIEW.md, 30 Nov (design below approved) | **Sprint 4:** reversal service (compensating transaction), "Returned" status, return requests on Approvals. **FMS Updates:** button + reason. **Schema:** `operation_returns` table, transaction statuses `returned` / `reversed` | Done — 30 Nov (mockup) |
| CR-6 | **Import from Excel** on Devices and SIM Cards (instead of adding one by one); Excel templates to be provided later | Yes — SPRINT_0_REVIEW.md, 30 Nov (assumptions a–c) | **Sprint 2 (inventory):** import endpoint using the streaming upload foundation + ExcelJS reader, row validation shared with the single-add forms, `inventory_imports` batch table, exception-file export, preview/confirm UI on both screens. **Templates:** deliver `Devices_Import_Template.xlsx` and `SIM_Import_Template.xlsx` when requested | Done — 30 Nov (mockup) |
| CR-7 | **Operators are viewers only** — they cannot add or import devices/SIMs. User types and rights will be specified later | Yes — SPRINT_0_REVIEW.md, 30 Nov; Operator rights re-confirmed (see question 10); applied in `permissions.js` + unit test | **Sprint 1 (security):** roles/permissions catalogue rewritten when user types arrive; `src/auth/permissions.js` defaults are placeholders. **Mockup:** "+ Add", "Import" and "Update status" hidden for Operators; other Operator actions (department/driver edit, FMS confirm, Return to Approval) shown per the user types once given | Done — 30 Nov (mockup) |
| CR-8 | **SIM consumption analysis** in the consumption tab: billing month 28th → 27th; week-by-week comparison within the month, month-by-month comparison; warnings for SIMs ≥ 100 % / ≥ 80 % (first-week ones flagged first) and installed SIMs with 0 % usage; graphs comparing weeks and months | Yes — SPRINT_0_REVIEW.md, 30 Nov (all points confirmed) | **Sprint 5 (imports):** billing-cycle calculation (28th start), week index per import, weekly delta from cumulative figures, warning rules job after each import, `consumption_warnings` table, notifications; Analysis view with ECharts graphs (ECharts is already the DMS charting library) and Excel export of warnings. **Sprint 6 (dashboard):** summary of open warnings on the dashboard | Done — 30 Nov (mockup) |
| CR-9 | **Trucks Management** section (hidden from Operators) for trucks whose Asset No. starts with **007-**: WASL form creation in the vendor's exact format, three tabs (new GPS installations/replacements · operation cards expiring within a month · search any truck), WASL drivers list, truck Istimara upload | Yes — SPRINT_0_REVIEW.md, 30 Nov; questions 12–24 answered, 3 follow-up assumptions (25–27) | **New module (proposed Sprint 6, after inventory and operations):** Trucks Management screens (New GPS installations · Operation cards expiring · All trucks · WASL forms log · WASL drivers); `wasl_drivers` import (Excel + Iqama pictures); Istimara picture uploaded per form and stored only with that `wasl_forms` record; `wasl_forms` log with status history (Exported / Sent to IOT / Integration completed / OC Printed, user + time); template upload by System Administrator (locks Customer's Details); WASL exporter that fills the vendor template in place; operation-card rule (≥ 20 years exempt) | Done — 30 Nov (mockup) |
| CR-10 | **Location** column on Devices and SIM Cards (installed → asset's Department/Project; otherwise optional free text from Update status). New **Update status for SIMs**: Active/Inactive (activation date mandatory when Active, date picker) and location when not installed | Yes — SPRINT_0_REVIEW.md, 30 Nov (questions 29–31 answered) | **Sprint 2 (inventory):** `location_text` on devices and SIMs + location history; computed location for installed items from the asset's department; SIM `provider_status` + `activated_on` editable with validation; SIM Update status dialog; audit entries | Done — 30 Nov (mockup) |
| CR-11 | **Duplicate Drivers** tab (drivers on more than one asset; Inspect → assets with since/by and **Cancel assignment**); cancellations go to FMS Updates and to the asset's Driver card log; Driver card lists the driver's **assigned assets**; warning when assigning a driver already on another asset (**Cancel xxx assignment** / **Keep both**) | Yes — SPRINT_0_REVIEW.md, 30 Nov; S1–S4 answered, No Driver tab confirmed | **Sprint 1 (master data):** `asset_driver_assignments` history table (asset, badge, assigned_at/by, ended_at/by, end_reason); duplicate query (badge with > 1 open assignment); assign API returns a conflict listing the other assets. **Assets UI:** warning dialog, Driver card "Assigned assets" + last unassignment, Duplicate Drivers tab with Inspect/Cancel; FMS task on every cancel. **Data migration (Sprint 6):** legacy driver mappings will create duplicates at go-live — this tab is where they get cleaned up | Done — 30 Nov (mockup) |
| CR-12 | **Dashboard**: Department/Project filter; installed GPS & Dashcams; asset type distribution; pending counters (approvals, FMS updates, new WASL forms, duplicate drivers); more content proposed (D1–D9) | Yes — SPRINT_0_REVIEW.md, 30 Nov; all points confirmed | **Sprint 6 (dashboard):** one summary API taking an optional department; ECharts bar/donut charts; tiles link to their screens with the same filter applied; role-aware tiles (Trucks Management ones for its users only) | Done — 30 Nov (mockup) |
| CR-13 | **Lookup section** with tabs **Department Lookup** and **Driver Lookup**: import Excel (Asset Number + Department / Asset Number + Driver Badge), compare with the system, show differences (system vs imported), confirm one by one or all; every confirmed change → FMS Updates | Yes — SPRINT_0_REVIEW.md, 30 Nov; points 32–37 answered | **Sprint 1–2 area (master data):** two import parsers (reuse import pipeline from CR-6), comparison service, `lookup_imports` + `lookup_differences` tables (status: open / applied / skipped), apply = same service as manual department/driver change (so audit, Driver card log, duplicate-driver check and FMS task all happen the same way); two templates `Department_Lookup_Template.xlsx`, `Driver_Lookup_Template.xlsx` | Done — 30 Nov (mockup) |
| CR-2 | Configuration operation has a single outcome (completed → Configured); remove "Not completed" | Yes — SPRINT_0_REVIEW.md, 30 Nov | **Sprint 3:** remove the result choice from the Configuration form. **Sprint 4:** approval always sets the device to Configured; `configuration_events.resulting_status` becomes fixed (or dropped) | Done — 30 Nov (mockup) |
| CR-14 | **Offline GPS devices** section: tabs Offline / Completed; import of the offline report (Asset No., Project / Department, GPS IMEI, SIM ICCID, SIM No, SIM Type, Configuration Status); **Update status** Offline → Back Online with a fixing operation (GPS replaced, SIM replaced, Configuration Done, Maintenance); cards: offline count, back online count, offline with Public SIMs, offline with M2MLight SIMs | Yes — SPRINT_0_REVIEW.md, 1 Dec (requested as described; open points below) | **New module (after Sprint 5):** `offline_gps_cases` table (asset, department, IMEI, ICCID, SIM No, SIM type, configuration, offline since, import id, status, fixing operation, back online date, updated by/at, notes) + `offline_imports`; import reuses the Excel import service (template, valid rows only, rejected-rows file); audit log on every status change | Done — 1 Dec (mockup) |
| CR-15 | **Operations tab — technician report**: filter by **technician**, **date From – To** (presets Today · This week · This month · Last month) and **device** (GPS · Dashcam · Weight sensor · PWAS); export daily / weekly / monthly reports for the technicians | Yes — SPRINT_0_REVIEW.md, 1 Dec (PWAS open, see below) | **Sprint 6 (reports):** operations list API gains `technician`, `category`, `from`, `to` filters (indexed on performed date); report endpoint returns the per-technician summary; Excel export with **Summary** and **Operations** sheets. **PWAS** needs a decision (new device category or not) | Done — 1 Dec (mockup) |
| CR-16 | **PWAS** device category: a **PWAS tab in Devices** filled by an Excel import (Asset No., PWAS Reference No.); the asset profile shows **Weight sensor and PWAS in one card** as installed / not installed (no reference numbers); the **technician app** gets PWAS with **Install / Remove** | Yes — SPRINT_0_REVIEW.md, 1 Dec | **Schema:** `pwas_records` (asset, reference no. nullable, status installed/removed, installed on, removed on, source import / transaction); `operation_category` gains `pwas`. **Sprint 3:** technician app category. **Sprint 4:** approval sets installed / removed. **Devices module:** PWAS tab + import (reuses the Excel import service) | Done — 1 Dec (mockup) |

## CR-5 — feasibility and proposed design ("Return to Approval")

**Can it be done?** Yes, safely, because the agreed design never overwrites data. Every installation row records the operation that started it and the operation that ended it, device/SIM status changes are logged, and approval applies everything in one database transaction. An approved operation can therefore be **reversed by a second, opposite transaction** (a "compensating" transaction) instead of deleting or editing rows. Nothing is erased; the history shows *approved → returned → reversed → re-approved or rejected*.

**What it cannot do:** reverse an operation after something newer has used the same items. Example: the old GPS was sent to stock by the approval and has since been installed on another truck, or the old SIM is already in a cancellation batch, or a later operation was approved on the same asset. Undoing would then break the newer records, so the system must block it and explain why.

**Proposed flow**
1. In FMS Updates → Show details, an Operator clicks **Return to Approval** and must write a reason. Available only for tasks that come from an approved operation (installation, replacement, removal), and only while the FMS task is still *Waiting*. Not for driver/department changes (the Operator can simply correct those directly) or BQ FLEET links.
2. The Operator's click does **not** change the asset data. It creates a **return request**; the FMS task shows "Returned to approver by Sara M. — reason". (Operators cannot approve, so they should not be able to undo an approval on their own either.)
3. The request appears on the Approvals page as **"Returned by Operator"**. The approver then either:
   - **Reverses it**: the system first checks that none of the involved asset, devices, SIMs or AI camera has a later change; if clear, one transaction restores the previous installation and statuses, re-reserves the selected items, and puts the operation back to *Pending Approval* so it can be approved again (corrected) or rejected. The FMS task is cancelled (and a new one is created if it is approved again). If not clear, the approver sees exactly what blocks it and fixes it with a new operation instead.
   - **Keeps it**: dismisses the request with a note; the FMS task goes back to *Waiting*.
4. Every step is in the audit log with user names.

## CR-6 — template columns (confirmed by you, 30 Nov 2026)

Column headers as you specified (they match the legacy workbook). Columns are matched by header name, so their order may change.

**Devices template** (one file, three sheets)
| Sheet | Columns | Checks |
|---|---|---|
| GPS | **GPS IMEI** | required, 15 digits, not already registered |
| Dashcam | **D_IMEI**, **D_Serial** | D_IMEI required, 15 digits, unique; D_Serial optional |
| AI camera | **AI Camera Serial No.** | required, letters/digits, unique |

**SIM cards template** (one file, two sheets: **GPS SIMs** and **Dashcam SIMs**, same columns; the sheet decides GPS vs Dashcam)
| Columns | Checks |
|---|---|
| **SIM ICCID** | required, 18–20 digits, unique |
| **SIM No** | the phone number (MSISDN), digits |
| **SIM Type** | required: **Public** or **M2MLight** (this is the SIM profile; Public → status Public, M2MLight → status Available) |
| **SIM Status** | **Active / Inactive** (status reported by the provider) |
| **Activated sim card date** | required when SIM Status = Active; may be empty when Inactive |

"Service Profile" is **not** used (cancelled 30 Nov 2026).

Notes on how these map into the system:
- Devices and AI cameras are imported as **Available stock**; devices start as **Requires configuration** (there is no configuration column).
- **SIM Status Active/Inactive is the provider's status**, stored as information. It is not the system status: the system status stays Available / Public / Defective and is set from the SIM profile (Public profile → Public; M2MLight → Available).
- IMSI and Notes are not in the templates (they can still be added one by one).

## CR-13 — Lookup section (how it would work)

**Templates** (one sheet each, nothing else):
| Department Lookup | Driver Lookup |
|---|---|
| Asset Number · Department | Asset Number · Driver Badge |

**After import, the screen shows:**
- **Differences** — asset found, value differs: Asset No. · System value · Imported value · **Confirm** (and **Confirm all** at the top). For drivers, the system value shows badge + name, the imported value badge + name from the employee list.
- **Problems** (cannot be applied, shown with the reason): department not in the department/project list; driver badge not in the employee list; asset listed twice in the file.
- Counted, not listed: rows that already match; assets only in the file or only in the system (ignored); rows with an empty Driver Badge (skipped).

**Confirming** uses exactly the same logic as changing the department or driver by hand on the asset profile, so the Driver card shows "assigned on … by …", the audit log records it (source: lookup import), and an **FMS Updates** task is created for each change.

## CR-12 — proposed dashboard layout

**Top:** Department / Project filter (All · 4S · Logistics · Facility · MGS Project · Jafurah Project · Ras Tanura Project · Yanbu Project) and the period buttons (Today / This week / This month / All time) that already exist.

**Row 1 — Installed (follows the filter):** Assets with GPS · Installed GPS · Installed Dashcams · Weight sensors · AI cameras.

**Row 2 — Pending work (each tile opens its screen):** Operations waiting for approval · FMS updates waiting · New WASL forms to create · Duplicate drivers.

**Row 3 — Asset type distribution:** horizontal bar chart, largest first (Tractor Head 120, Sideboom 20, Pickup 20, SUV 15, Crane 5 …), with a GPS-only vs GPS + Dashcam split in each bar.

**Additional content — answered 30 Nov 2026:**
- D1 **yes** — Operation cards (007- trucks with GPS, excluding trucks ≥ 20 years): **total · valid · expiring within 30 days · expired**. *(Trucks Management users only.)*
- D2 **no** — WASL forms in progress.
- D3 **yes** — SIM consumption warnings, current billing month: ≥ 100 % · ≥ 80 % · installed with 0 %.
- D4 **yes** — devices requiring configuration, filterable by department.
- D5 **only assets without a driver** (no Awaiting BQ FLEET count).
- D6 **yes** — stock available (GPS · Dashcams · AI cameras · M2MLight SIMs GPS/Dashcam) with low-stock warning; ignores the department filter.
- D7 **yes** — a **Public SIMs chart**.
- D8 **yes** — department comparison chart (installed GPS and Dashcams per department/project), **replacing** the current "Approved operations per week" chart.
- D9 — weekly operations chart **removed**; **technician ranking kept** (follows the filter).

Confirmed 30 Nov 2026:
- **Public SIMs chart** shows Public SIMs by stage: still installed (need replacing) → removed, waiting for a batch → in a batch sent to IOT → cancellation confirmed.
- **Low-stock level = 80 for every item type** for now (warning when available stock is below 80); stored as a setting so it can be changed later.
- ~~Recent operations table~~ → **removed** from the dashboard (confirmed 30 Nov 2026); still available on the Operations screen.

## CR-9 — WASL form study (from `Downloads\WASL Form.xlsx`, read 30 Nov 2026)

One sheet (named after the door number, e.g. `007-04-292`), landscape, two wide columns B and C, vendor logo picture at the top-left.

| Block | Cells | Content | Filled from |
|---|---|---|---|
| Title + date | B1 (merged B1:C4) | "(Wasl Form)    Date: November/30/2026" | **Today's date**, same text pattern (Month/DD/YYYY) |
| Customer's Details | C6–C13 | Company name, ID number, CR number, CR issue date (Hijri), contact name, email, mobile, activity | **Fixed** — never changes (kept as stored settings) |
| Vehicle Sequence Number | C15 | e.g. 843953320 | BQ FLEET **Serial Registration No.** |
| Plate Number | C16 (merged C16:C19) | e.g. 3178-BEA | BQ FLEET **Plate No. (EN)** |
| Door Number | C20 | e.g. 007-04-292 | **Asset No.** |
| Tracking Device Number (IMEI) | C21 | GPS IMEI | **Active GPS installation** |
| Registration Type | C22 | Public Transport / Private Transport | BQ FLEET **Use** (see question 17) |
| Wasl Activity | C23 | — | **Always empty** |
| Driver's Details | C25–C28 | Name, ID number, date of birth ("23, Apr, 1993"), mobile | **WASL drivers list** (to be provided) |
| Attachment — left | B30:B39 (picture area) | in the sample: a picture | **Truck Istimara** uploaded by the user |
| Attachment — right | C30:C39 | "Please attach copy of the Driver ID here" + picture | **Driver's Iqama picture** from the WASL drivers list |
| Attachment | B40:C48 | "Please attach a picture of the truck and trailer" — empty in the sample | see question 14 |
| Attachment | B49:C57 | "Please attach a copy of C.R here" — empty in the sample | see question 14 |

**Keeping the vendor format exactly:** the system will keep the vendor file as a template and only write the values and pictures into these cells — it never rebuilds the layout. Because the form is set by the vendor, the exporter will be checked in that sprint against the original file (fonts, sizes, merged cells, logo, page setup). If the standard Excel library changes anything, the exporter will edit the file's internal XML directly instead, so the result is identical to the template.

**Personal data:** your sample contains a real driver's name, ID number, birth date, mobile and ID picture. It will **not** be copied into the project or the mockup; the stored template will have the driver fields and pictures cleared. I did not open the pictures.

**Proposed screens (Trucks Management, hidden from Operators)** — trucks = assets whose number starts with `007-`
1. **New GPS installations** — every approved GPS *New installation* or *Device replacement* on a 007- truck appears here with **Create WASL form**.
2. **Operation cards expiring** — only 007- trucks whose Operation Card expires within a month, with the status of the other documents (Registration, MVPI) next to it, and **Create WASL form**.
3. **All trucks** — search any 007- truck and create its WASL form.
4. **WASL drivers** — the special driver list (name, ID, birth date, mobile, Iqama picture).
- **Create WASL form** opens a confirmation screen with every value that will go into the form (editable where the data is missing, e.g. a driver not found), the pictures to be attached, then **Export**. Each export is logged (who, when, values used) and can be downloaded again.

## CR-14 — Offline GPS devices (built in the mockup 1 Dec 2026)

**As requested:** sidebar item *Offline GPS* (Fleet & Inventory, with a count); tabs **Offline** and **Completed**; Excel import; **Update status** per row; search, department and SIM-type filters; Export of the current tab. The section is a **log of offline progress only** — it is not linked to technician operations (decided 1 Dec 2026, O2 = no for now).

**Decided 1 Dec 2026 (suggestions O1–O8):**

| # | Suggestion | Decision | Built as |
|---|---|---|---|
| O1 | Compare each imported row with the system | **Yes** | Rows are still imported but flagged *Differs from system* (IMEI / SIM in the system shown) or *Unknown asset*; the flag shows in the import preview and in the Offline table |
| O2 | Link GPS/SIM-replaced fixes to technician operations | **No (for now)** | — |
| O3 | Devices missing from the next report offered as "probably back online" | **Yes** | Import preview lists them with tick boxes; ticked ones close as *Back online · Not in latest report* (note: file name). Public-SIM devices are left unticked so they close through Update status with SIM replaced |
| O4 | Public SIM rule | **Yes** | For a Public-SIM device, Back Online allows only *SIM replaced* (preselected) |
| O5 | Ageing | **Yes** | Rows offline > 7 days marked amber, > 14 days red; cards *Offline > 7 days* and *Offline > 14 days* |
| O6 | In-progress statuses / notes while offline | **No** | — |
| O7 | Close without fix | **Replaced by a "GPS removed" status** | Update status: Offline · **Back Online** · **GPS removed** (date + optional notes) |
| O8 | Asset-profile history, dashboard tile, repeat-offender report | **No** — instead: **offline devices per department on the main dashboard** | Dashboard card "Offline GPS devices by department / project" (bars split > 14 / 8–14 / ≤ 7 days; follows the department filter; a bar opens the section filtered) |

**Further changes 1 Dec 2026:**
- Import template gains **Last Communication Date** (DD/MM/YYYY; a time after the date is accepted). It is the **Offline since** value and drives the 7 / 14-day ageing.
- **Back Online needs a proof picture** (e.g. FMS screenshot) attached in Update status; it shows as a thumbnail in Completed and opens full size.
- Cards: Offline devices · Offline > 7 days · Offline > 14 days · Offline with Public SIMs · Offline with M2MLight SIMs · Completed (back online / GPS removed).
- Re-import: a device already in Offline is **not** rejected — it is counted as *still offline* and its last communication date and details are refreshed. A device in Completed can come back and is marked **Offline again**.

**Confirmed 1 Dec 2026:** Configuration Status values are **Configured / Pending** (in this section only; the Devices screen keeps *Requires configuration*); import and Update status are **System Administrator only** for now (Operators view and export) — final users and permissions to be provided later (CR-7); **no proof picture for GPS removed**.

## CR-15 — Operations: technician report (built in the mockup 1 Dec 2026)

**Built:** filters Technician · Device · From · To with presets (Today, This week = Sunday to today, This month, Last month) and *Clear filters*; cards for the filtered period (operations and per-day average, approved, pending, rejected); a **Technician summary** table (installations, device replacements, SIM replacements, removals, configuration, maintenance, AI camera replacements, total, approved, rejected, pending; total row; clicking a technician filters to them); the operations list keeps the search and status chips; **Export report (Excel)** gives a *Summary* sheet (period, filters, per-technician counts) and an *Operations* sheet (every matching operation). The mockup uses two months of fictional operations (Oct–Nov 2026) so the reports have data.

**Confirmed 1 Dec 2026:** the week starts on **Saturday** (*This week* = Saturday to today; weekly chart bars start on Saturday). Still assumed: dates filter on the date the work was **performed** (not submitted or approved); the s**PWAS — answered 1 Dec 2026:** PWAS becomes its own device category — see **CR-16**. Its operations are **Installation** and **Removal** only.nance, yes/no per asset), or does it have its own serial/inventory like the GPS?

**Decided 1 Dec 2026 (suggestions R1–R7):**

| # | Suggestion | Decision | Built as |
|---|---|---|---|
| R1 | Department / Project and operation-type filters | **Yes** | Two more filters (department of the asset; Installations, Device / SIM / AI camera replacement, Removal, Configuration, Maintenance) |
| R2 | Charts for the period | **Yes** | *Operations per day* (bars; grouped by week when the range is longer than 62 days) and *Operations per technician* (approved / pending / rejected); both follow the filters |
| R3 | Compare with the previous period, average per working day | **No** | — |
| R4 | Approval turnaround and rejection reasons | **No** | — |
| R5 | Click-through from the summary | **Yes** | Every number in the technician summary (and each bar of the technician chart) lists exactly those operations below, shown as a removable "Showing: Faisal M. · SIM repl." chip |
| R6 | Scheduled reports | **No need** | — |
| R7 | PDF / print | **No — instead redesign the Excel report** | **One sheet, one report:** title, period and filters at the top; **summary cards** (Summary: operations, approved, pending, rejected, average per day · By operation type · By device + assets worked on · By technician); below them the **detailed operations** table (filter buttons on the header, status coloured, zebra rows). Landscape, fits one page wide, header row repeats on printed pages |

## CR-16 — PWAS (built in the mockup 1 Dec 2026)

**Devices → PWAS tab:** Reference No., Asset No., Department / Project, Status (Installed / Removed), Since, Source; chips All / Installed / Removed; search by reference, asset or department. The *Add device* button is hidden on this tab — PWAS records come from the import or from approved technician operations.

**Import** (`PWAS IMPORT TEMPLATE.xlsx`: Asset No. · PWAS Reference No.), valid rows only, rejected rows downloadable with the reason:
- the asset must exist in the system; an asset or reference listed twice in the file is rejected;
- a reference already registered (on this or another asset) is rejected;
- an asset that already has an installed PWAS **with another reference** is rejected ("record its removal first");
- an asset whose PWAS was installed by a technician (no reference yet) gets the reference **filled** from the file.

**Asset profile:** the Weight sensor card becomes **"Weight sensor & PWAS"** with one line each — Installed / Not installed, no reference numbers. A PWAS tag is added to the asset's header tags when installed.

**Technician app:** category **PWAS** with **Install** and **Remove** only (Install blocked when one is already recorded, Remove blocked when none). No serial, inventory item or SIM. On approval the asset is recorded as having / not having a PWAS; an installed PWAS shows *Reference pending* in Devices until the next import fills it.

**Assumptions (please confirm):** PWAS does **not** need a GPS on the asset (unlike the weight sensor); PWAS changes do **not** create FMS Updates tasks.

## Open questions raised by this batch

7. ~~CR-5 — confirm the design~~ → **approved 30 Nov 2026** as written above.
8. ~~CR-6 — rows with errors~~ → **confirmed**: import the valid rows only; rejected rows come back in an exception file with reasons.
10. ~~CR-7 — Operator rights~~ → **confirmed**: Operators CAN edit department/project and driver, confirm FMS updates, Return to Approval; CANNOT add/import devices or SIMs, update device status, import weekly consumption or manage cancellation batches. Still waiting for the full list of other user types.
11. ~~CR-8 — what the weekly number means~~ → **confirmed**: total since the 28th. Warnings use it directly; weekly usage = this import − previous import of the same month.
**CR-9 — Trucks Management / WASL form** (answered 30 Nov 2026)
12. ~~Driver~~ → **dropdown of the WASL drivers list** every time.
13. ~~WASL drivers list~~ → you send an **Excel file + Iqama pictures**; no badge; **not linked** to trucks or employees, used only for WASL forms.
14. ~~Other picture areas~~ → truck/trailer and C.R areas **always empty**.
15. ~~Istimara~~ → **uploaded for each WASL form and used only once** (corrected 30 Nov 2026: never reused; each new form needs its own upload; it stays inside the exported form kept in the log).
16. ~~New GPS installations tab~~ → every exported form is kept in a **WASL forms log** tab with status **Exported → Sent to IOT → Integration completed → OC Printed** (completed); user updates the status **and can write remarks with each update** (added 30 Nov 2026); the full status history (status, remarks, user, time) is shown per form; all entries stay forever.
28. ~~Remarks~~ → **confirmed**: optional, and only written as part of a status update.

**CR-10 — Location / SIM update status**
29. ~~After removal~~ → **location becomes empty** until someone writes it.
30. ~~SIM system status~~ → **yes**: the SIM Update status dialog can switch an M2MLight SIM between Available and Defective (Public-profile SIMs stay Public).
**CR-13 — Lookup section**
32. ~~Name~~ → keep **"AI Lookup"**.
33. ~~Assets not in both~~ → **only assets in both the file and the system are compared**; the rest are ignored (counted only).
34. ~~Empty Driver Badge~~ → **row skipped**.
35. ~~Driver already on another asset~~ → **individual confirm: ask** the usual question; **Confirm all: no question**, keep both, show *"This change created duplicate drivers, please review the Duplicate Drivers tab"* and add them there.
36. ~~Unconfirmed differences~~ → **confirmed**: stay listed for that import only.
37. ~~Who~~ → **System Administrator only**; Operators only see the resulting FMS Updates tasks.
31. ~~Installed SIMs~~ → **confirmed**: the Available/Defective switch is only for SIMs not installed; installed SIMs change through SIM replacement / removal.

**CR-11 — Duplicate Drivers: how I understood it, and suggestions**

Understanding: a driver (badge) normally drives one asset. Duplicates happen when someone assigns a driver to a new asset and forgets the old one, or from old spreadsheet data. The tab shows only *current* duplicates (it is calculated live from the open assignments), so cleaning up one asset makes the row shrink, and at one asset it disappears. Nothing is deleted: a cancellation closes the assignment with date, user and reason, which is what the Driver card and the audit log show. Operators can do all of this (editing drivers is an Operator right, CR-7).

Where (confirmed): sidebar **Operations → Duplicate Drivers**, below FMS Updates, with a count badge.

Suggestions — answered 30 Nov 2026:
- ~~S1~~ → **confirmation yes, no reason**: "Remove Arjun Nair from 007-01-412?" → Yes / No.
- ~~S2~~ → **no reason** for Keep both; just the two options.
- ~~S3~~ → **yes**: asset numbers in "Assigned assets" open the asset; current one marked "this asset".
- ~~S4~~ → **yes, add a No Driver list**: assets with an active GPS and no driver — Asset No., Model, Department/Project, last driver (unassigned date + user), **Assign driver** button. **Confirmed**: second tab on the same page ("Duplicate Drivers · No Driver"); the sidebar count shows duplicates only.
- (Also: the duplicate warning lists **all** the other assets when a driver is already on two or more, with "Cancel all other assignments" / "Keep all".)
17. ~~Registration Type~~ → **copied as it is** from BQ FLEET "Use".
18. ~~Expiring~~ → **next 30 days + already expired (red)**.
19. ~~Which trucks~~ → only `007-` assets **with an active GPS**; search also limited to them.
20. ~~Output~~ → **Excel only**; file name `WASL Form - 007-04-292 - 2026-11-30.xlsx`.
21. ~~Access~~ → **System Administrator only** for now.
22. ~~Customer's Details~~ → **locked**; changed only by uploading a new vendor template.
23. ~~Date format~~ → exactly **"Date: November/30/2026"**.
24. ~~Operation card exceptions~~ → trucks **20 years or older** (by BQ FLEET "M.Year") **do not need an Operation Card**.

Follow-ups (confirmed 30 Nov 2026):
25. **New GPS installations tab:** a truck leaves this tab once a WASL form has been exported for it (from then on it is tracked in the WASL forms log).
26. **Iqama pictures:** name each picture file with the driver's **ID number** (e.g. `2XXXXXXXXX.jpg`) so the system can attach it to the right driver during import; drivers can later be added/edited one by one by the System Administrator.
27. **20-year rule:** age = current year − M.Year, so a 2006 truck is exempt in 2026; exempt trucks show "Operation Card: Not required" and can still get a WASL form from the search tab.
9. ~~CR-6 — SIM Type and Service Profile~~ → **confirmed**: Service Profile removed; **SIM Type = Public / M2MLight** (the SIM profile); the template has two sheets, **GPS SIMs** and **Dashcam SIMs**.

1. ~~CR-1 — Asset Number length~~ → **max 10 characters** (consistent with BQ FLEET numbers).
2. ~~CR-1 — Rental asset option~~ → **confirmed**: searchable list of rental assets added before, plus "Add asset".
3. ~~CR-1 — Chassis last 5~~ → **letters and digits allowed**.
4. ~~CR-1 — Approval of added assets~~ → **confirmed**: the asset is created only when its operation is approved.
5. ~~CR-3 — Ambiguous matches~~ → **confirmed**: automatic link only for a single match; when several BQ FLEET records share the chassis last 5, **the approver chooses**.
6. ~~CR-3 — Different Asset No.~~ → **confirmed**: a single chassis match links directly, even if the Asset No. differs; the asset takes the BQ FLEET number and the technician's number stays in history. No approver decision.
