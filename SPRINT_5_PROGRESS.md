# Sprint 5 — Progress

Sprint 5 = **SIM management**: weekly SIM consumption with analysis and warnings (CR-8), and Public SIM cancellation batches (mockup "SIM Consumption" and "Cancellation Batches"). Migration `014_consumption_cancellation.sql`.

| Part | Status |
|---|---|
| SIM Consumption: weekly import, Analysis, Imports history; usage on SIM Cards and the asset profile | ✅ Built and tested 3 Dec 2026 (local) |
| Cancellation Batches: Draft → Exported → Sent to IOT → Confirmed | ✅ Built and tested 3 Dec 2026 (local) |

## Who can do what

| | View | Change |
|---|---|---|
| SIM Consumption | `inventory.view`: Operators and the System Administrator | Import a weekly file: `consumption.import` (System Administrator; Operators cannot import, CR-7) |
| Cancellation Batches | `inventory.view` | Create / export / send / confirm / cancel: `cancellation.manage` (System Administrator) |

## SIM Consumption (CR-8)

**The weekly file** is the provider's file as it is. The real file "Bin Quraya - 28-10-2026 TO 14-11-2026.xlsx" was checked on 3 Dec 2026 (structure and counts only).
- **Columns**, matched by name: IMSI · MSISDN · ICCID · Service Profile ("10 MB" = GPS, "10 GB" = Dashcam) · SIM Status · Sum of Total Volume Data (MB). Other columns are ignored.
- **No usage:** "no data usage during the week" is read as 0 MB.
- **"Usage till" date:** taken from the file name when it holds the period (e.g. "… TO 14-11-2026"); otherwise you enter it. A note appears if the name's period does not start on the 28th.
- **Matching:** rows are matched to the SIM inventory by ICCID.
- **Exception report:** unmatched ICCIDs, duplicate rows and invalid rows are kept in it, downloadable from the preview and from the Imports tab.
- **Read-only check of the real file against the dev database (nothing saved):**
  - 2,871 rows;
  - 2,861 matched (2,123 GPS and 738 Dashcam);
  - 10 unmatched;
  - 0 invalid;
  - 401 "no data usage" rows read as 0;
  - 41 SIMs at 80% or more;
  - 1.4 s.

**Rules** (decisions 27–30 Nov 2026):
- **Billing month:** runs from the 28th to the 27th. A file belongs to the month its "usage till" date falls in, for example the Nov 2026 billing month = 28 Oct – 27 Nov.
- **Usage figures:** the usage in a file is the total since the 28th.
  - **This week's usage** = this file minus the previous file of the same month. The first file of the month is week 1.
  - **Lower figure:** if a later figure is lower than an earlier one, the SIM is flagged **To review** and no negative week is counted.
- **Allowance:** GPS SIM 10 MB, Dashcam SIM 10 GB per month. Usage is shown as a %, orange at 80% or more and red at 100% or more.
- **Earlier files are never overwritten.**
  - The same file twice is refused.
  - A second file for the same "usage till" date replaces the first only after you confirm; the first stays in the history as "Replaced".

**Analysis tab** (choose the billing month):
- **KPIs:** SIMs in the latest file, at or above 100% (and how many got there in week 1), 80–100%, and installed SIMs with 0%.
- **Warnings:**
  - **≥ 100 %** and **≥ 80 %:** SIMs that got there in the **first week** are listed first.
  - **Installed, 0 %:** possibly an offline device, wiring or SIM problem.
  - **To review.**

  Each row links to the SIM and to the asset it is installed on (with the device IMEI).
- **Week by week:** usage of each week, GPS vs Dashcam, chart and table, with SIM counts at 80% and 100%.
- **SIMs per usage band:** 0% · 1–79% · 80–99% · 100% or more, for GPS and Dashcam.
- **Billing months:** this month against the previous ones, chart and table ("month not complete" until the 27th).
- **Top consumers:** the 10 SIMs with the highest % of their allowance.

**Imports tab:** every file, with its billing month, week, who imported it, matched / unmatched / duplicate / invalid / to-review counts, status (In use / Replaced) and its exception report.

**Elsewhere:**
- **SIM Cards:** new **Usage** column (current billing month).
- **Public SIMs:** show their cancellation batch and its status.
- **Asset profile:** shows "Used this month" under each installed SIM.

## Cancellation Batches

- **Waiting SIMs:** only **removed** Public SIMs (no open installation) in no other open batch can go into a batch. Public SIMs still installed are counted separately ("replace them first").
- **New batch from Public SIMs (N waiting):** creates a draft with all waiting SIMs, numbered CB-2026-001, …
  - While it is a draft, you can take SIMs out or add newly waiting ones.
  - The list shows each SIM's last asset and removal date.
- **Export Excel:** freezes the batch (Draft → Exported) and keeps a copy of what was sent. Downloading again later gives the same rows.
  - **Columns** follow the legacy "CANCELLED SIMs" sheet: # · SIM Card · SIM No · SIM Type · Service Profile · SIM Status · Activated sim card date.
  - **Sheets:** one for GPS SIMs and one for Dashcam SIMs.
- **Mark as sent to IOT** (date), then **Confirm cancellation** (date and optional IOT reference). The SIM status stays **Public**; the SIM list shows "CB-… · Confirmed".
- **Cancel batch** (Draft or Exported only, reason required): its SIMs are waiting for a batch again.
- **Audit log:** every step is recorded.

## Not done in this sprint

- **Bell notifications for warnings:** warnings appear on the SIM Consumption screen; the in-app notification bell is planned with the Dashboard (Sprint 6).
- **Column mapping step:** the mockup's manual column-mapping step is replaced by automatic matching by column name. The preview shows which column was used for each field.

## Tests (3 Dec 2026)

| Check | Result |
|---|---|
| `npm run lint` | ✅ clean |
| `npm test` | ✅ **152 passed, 0 failed**, 1 skipped by design. 4 new tests: billing month and file-name period; weekly import (matching, exceptions, duplicates, permissions); week 2 (weekly difference, warnings, first-week order, review flag, replacing a date, next billing month, SIM list usage); cancellation batches (eligibility, freeze on export, sent, confirmed without changing the SIM, cancelled batch frees SIMs, audit) |
| `npm run test:e2e` (Edge) | ✅ **12 passed** (SIM Consumption and Cancellation Batches added) |
| Browser (fictional data) | Analysis with 2 billing months (KPIs, warnings, week chart, bands, month comparison); SIM Cards usage column and batch status; batch created → exported → sent → confirmed |
