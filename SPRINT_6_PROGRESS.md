# Sprint 6 — Progress

Sprint 6 = **Dashboard, reports, Offline GPS, Lookup** (Data Model v0.3 §9).

| Part | Status |
|---|---|
| **1. Dashboard (CR-12), notification bell, Duplicate Drivers · No Driver (CR-11)** (migration `015_notifications.sql`) | ✅ Built and tested 3 Dec 2026 (local) |
| **2. Offline GPS devices (CR-14) and AI Lookup (CR-13)** (migrations `016_offline_lookup.sql`, `017_lookup_role.sql`) | ✅ Built and tested 3 Dec 2026 (local) |

The Operations report (CR-15) was built in Sprint 4 part 2.

## Dashboard (CR-12; `dashboard.view`: Operators and the System Administrator)

**Department / project filter** at the top. The asset figures follow it; stock and Public SIMs are company-wide.

- **Installed:** Installed GPS (one per asset, so also the number of assets in the Assets module; opens Assets), Installed Dashcams, Installed AI cameras, Installed weight sensors, Installed PWAS, each with its % of GPS assets. Approved installations only. ("Assets with GPS" removed on 3 Dec 2026: same figure as Installed GPS.)
- **Pending work:**
  - **Operations waiting for approval** (including those returned by Operators);
  - **FMS updates waiting** (with the oldest);
  - **Duplicate drivers**;
  - **New WASL forms** (shown, filled in Sprint 7 with Trucks Management).
- **Needs attention:**
  - **SIM consumption warnings** for the current billing month: ≥ 100 % · ≥ 80 % · installed with 0 %. With a department filter, only SIMs installed on that department's assets count.
  - **Devices requiring configuration:** GPS / Dashcam; all departments = installed and in stock, a department = installed there.
  - **Assets without a driver.**
  - **Offline GPS devices** (filled in part 2).
- **Asset type distribution:** BQ FLEET model, or the type a technician typed; GPS only vs GPS + Dashcam; top 12 plus "Other".
- **Installed by department / project:** GPS and Dashcam per department. Click a department to filter.
- **Stock available for installation:** GPS, Dashcams, AI cameras, GPS and Dashcam M2MLight SIMs. **Low** below 80 (setting `inventory.low_stock_threshold`).
- **Public SIMs by stage:** still installed → waiting for a batch → in a draft / exported batch → sent to IOT → confirmed.
- **Technician ranking:** approved operations by performed date. Today / Week (from Saturday) / Month / All; follows the filter.
- **Links:** each tile opens its screen when the user may open it.

**Read-only check on the dev database (real data):**
- 2,032 GPS assets and 645 Dashcams;
- 110 duplicate drivers and 338 GPS assets without a driver;
- 1,140 devices requiring configuration;
- 259 Public SIMs still installed;
- the page loads in about 0.1 s.

## Notification bell (top bar, every user)

- **Who sees what:** each notification is for the users holding one permission.
- **Read state:** each user marks a notification read for themselves (click it, or "Mark all as read"). Kept 60 days. In-app only, no email (decision 30 Nov 2026).

| When | Who sees it | Opens |
|---|---|---|
| A technician submits an operation | approvers (`operations.approve`) | that operation in Approvals |
| An Operator returns an operation (CR-5) | approvers | Approvals → Returned by Operator |
| A technician-added asset matches several BQ FLEET records | approvers | Approvals → Awaiting BQ FLEET |
| A technician-added asset is linked to BQ FLEET (CR-4) | FMS confirmers (`fms.confirm`) | FMS Updates |
| A weekly consumption file has SIMs at 80 % / 100 % or more | inventory viewers (`inventory.view`) | SIM Consumption |

**Sidebar counts** next to **Approvals** (waiting and returned), **FMS Updates** (waiting) and **Duplicate Drivers**. They are shown only for what the user may open and refresh after a change.

## Duplicate Drivers · No Driver (CR-11)

- **Placement:** in the menu under Operations, below FMS Updates (`assets.view`; cancelling needs `assets.manage`, Operators included).
- **Duplicate drivers tab:**
  - **The list:** badge, name, number of assets and the assets.
  - **Inspect:** lists each asset with model, department, since and by.
  - **Cancel assignment:** asks "Remove … from …?", with no reason. It ends the assignment (recorded as removed from duplicate drivers), creates an FMS update "… → No driver (duplicate drivers clean-up)" and shows on the asset's Driver card.
  - A driver leaves the list once only one asset remains.
- **No Driver tab:**
  - **The list:** assets with a GPS installed and no driver, with search and a department filter.
  - **Last driver:** who it was, when it ended and by whom.
  - **Assign driver:** opens the asset profile.

## Tests (3 Dec 2026)

| Check | Result |
|---|---|
| `npm run lint` | ✅ clean |
| `npm test` | ✅ **155 passed, 0 failed**, 1 skipped by design. 3 new tests: notifications (approvers only, per-user read, sidebar counts); dashboard (department filter, company-wide stock, ranking after approval); Duplicate Drivers (cancel with FMS update, refused when no longer duplicate, No Driver with last driver and filters) |
| `npm run test:e2e` (Edge) | ✅ **13 passed** (Dashboard, bell, Duplicate Drivers added) |
| Browser (fictional data) | Dashboard tiles, charts, stock, Public SIMs, ranking; bell with consumption notifications; Duplicate Drivers → Inspect → Cancel assignment → resolved |

# Part 2

## Offline GPS devices (CR-14, decisions 1 Dec 2026)

Fleet & Inventory → **Offline GPS** (with a count). It is a log of offline progress, not linked to technician operations.
- **Viewing and Export:** `inventory.view`.
- **Import and Update status:** `inventory.manage` (System Administrator until the user types are defined).

**Import the offline list:**
- **Template:** OFFLINE GPS IMPORT TEMPLATE, with the agreed columns: Asset No. · Project / Department · GPS IMEI · SIM ICCID · SIM No · SIM Type (Public / M2MLight) · Configuration Status (Configured / Pending) · Last Communication Date (DD/MM/YYYY, a time after the date accepted).
- **Offline since:** the Last Communication Date. It drives the ageing: more than 7 days amber, more than 14 days red.
- **Re-import:** a device already offline is **refreshed** ("still offline"), not rejected. A device in Completed that comes back is marked **Offline again**.
- **Comparison with the system:** **Unknown asset**, or **Differs from system** with the GPS / SIM recorded in the system. Flagged rows are still imported.
- **Department names:** the known other spellings are accepted (e.g. "MGS Riyadh" → MGS Project).
- **Rejected rows:** no Asset No., an asset listed twice, a bad IMEI / ICCID / SIM No, an unknown SIM Type or configuration, a bad or future date.
- **Probably back online:** after the import, devices offline but **missing from the new report** are offered with tick boxes; Public-SIM devices are left unticked. The ticked ones close as Back online · *Not in latest report*.

**Update status** (per device):
- **Back Online:**
  - date;
  - fixing operation: GPS replaced · SIM replaced · Configuration done · Maintenance. A Public-SIM device allows only *SIM replaced*;
  - required **proof picture**, stored privately and shown as a thumbnail in Completed.
- **GPS removed:** date and optional notes, no picture.

**Cards:** Offline devices · more than 7 days · more than 14 days · with Public SIMs · with M2MLight SIMs · Completed (back online / GPS removed).

**Tabs:** **Offline** and **Completed**, with search, department and SIM-type filters, and **Export** of the current tab (Excel).

**Dashboard:**
- An **Offline GPS devices** tile.
- A chart **Offline GPS devices by department / project**: bars split more than 14 / 8–14 / 7 days or less. It follows the department filter, and a bar opens the section filtered.

## AI Lookup (CR-13, decisions 30 Nov 2026)

Tools → **AI Lookup**, with tabs **Department Lookup** and **Driver Lookup**.
- **Permission:** new permission `lookup.run`, System Administrator by default. Operators don't see it and only see the resulting FMS updates; it can be granted later in Users & Roles.
- **Files:** Asset No. · Department, or Asset No. · Driver Badge (templates on the page).
- **What is compared:** only assets in **both** the file and the Assets module. The rest are counted ("only in the file", "already matching"), and empty Driver Badge rows are skipped.
- **Problems** (listed, not applied): department not in the list or inactive, badge not in the employee list or inactive, asset listed twice in the file.
- **Differences** (Asset No. · in the system · in the file) are confirmed **one by one** or with **Confirm all**:
  - Each one changes the asset exactly like the asset profile does: history with the source *AI Lookup*, audit log, and an FMS Updates task "Changed by … (AI Lookup)".
  - **Driver already on another asset:**
    - **Confirming one** asks "This driver is assigned to asset …. Do you want to cancel the existing assignment?", with **Cancel … assignment** or **Keep both**.
    - **Confirm all** keeps both and says "This change created duplicate drivers, please review the Duplicate Drivers tab".
- **History:** every import is kept (file, user, date, counts). Unconfirmed differences stay listed for that import.

## Tests, part 2 (3 Dec 2026)

| Check | Result |
|---|---|
| `npm run lint` | ✅ clean |
| `npm test` | ✅ **158 passed, 0 failed**, 1 skipped by design. 3 new tests: offline report (comparison, Public SIM rule, proof picture, GPS removed, re-import Offline again, probably back online, export, dashboard figures); Department Lookup (problems, confirm one / all, history source, FMS updates); Driver Lookup (skipped empty badge, unknown badge, cancel / keep both question, Confirm all duplicates message) |
| `npm run test:e2e` (Edge) | ✅ **14 passed** (Offline GPS and AI Lookup added) |
| Browser (fictional data) | Offline GPS cards, flags (Differs from system, Unknown asset, department alias), Update status dialog; AI Lookup with a department file (difference, problem, counts) |