# Sprint 6 — Progress

Sprint 6 = **Dashboard, reports, Offline GPS, Lookup** (Data Model v0.3 §9).

| Part | Status |
|---|---|
| **1. Dashboard (CR-12), notification bell, Duplicate Drivers · No Driver (CR-11)** (migration `015_notifications.sql`) | ✅ Built and tested 3 Dec 2026 (local) |
| 2. Offline GPS devices (CR-14) and the Department / Driver Lookup (CR-13) | Next |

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
