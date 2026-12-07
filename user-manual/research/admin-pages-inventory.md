# 4S-OMS admin web app — operational screens inventory

Research for the user manual. Every label, message and rule below was checked against the source code (`src/public/admin/*.html`, `src/public/admin/js/*.js`, `src/public/shared/js/*.js`, `src/services/*`, `src/routes/*`, `src/auth/permissions.js`, `docs/PERMISSIONS_MATRIX.md`). Text in "quotes" is the exact on-screen wording. **Unclear** marks things the code does not settle.

Not covered: the technician phone form, and the Administration pages (System Administrator only; see section 20).

---

## 0. Roles and permissions (applies to every screen)

There are six user types. Their default rights come from `DEFAULT_ROLE_PERMISSIONS` in `src/auth/permissions.js`, which matches migration 021.

| Screen | Admin | Approver | Operator | Viewer | TGA Agent | Permission (view / full) |
|---|---|---|---|---|---|---|
| Dashboard | Full | Full | Full | View | View | `dashboard.view` |
| Approvals | Full | Full | — | — | — | `operations.approve` (page gate) |
| FMS Updates | Full | View | Full | View | View | `fms.view` / `fms.confirm` (+ `operations.return`) |
| Duplicate Drivers | Full | View | Full | View | View | `assets.view` / `assets.manage` |
| Operations | Full | Full | — | — | View | `operations.view` |
| Assets / Asset profile | Full | View | Full | View | View | `assets.view` / `assets.manage` |
| Devices | Full | Full | View | View | View | `devices.view` / `devices.manage` |
| SIM Cards | Full | Full | View | View | View | `sims.view` / `sims.manage` |
| Offline GPS | Full | Full | View | View | View | `offline.view` / `offline.manage` |
| AI Lookup | Full | — | — | — | View | `lookup.view` / `lookup.run` |
| WASL & TGA | Full | — | — | — | Full | `wasl.manage` (one permission only) |
| SIM Consumption | Full | View | View | View | View | `consumption.view` / `consumption.import` |
| Cancellation Batches | Full | View | — | — | View | `cancellation.view` / `cancellation.manage` |

- **System Administrator** has every permission. These are reserved for the System Administrator and cannot be given to anyone else: `operations.edit`, `users.manage`, `technicians.manage`, `audit.view`, `employees.view/manage/import/personal`, `settings.manage`, `integrations.manage`, `legacy.import`.
- **Operator** also has `operations.return` (the "Return to Approval" button in FMS Updates).
- `employees.personal` is System Administrator only. It controls whether a driver's ID/Iqama and mobile are shown unmasked on the Asset profile.
- **Page gate.** Each page's `<body data-permission="…">` is checked by the shell. A user without that permission sees "You do not have permission to open this page." Sidebar items the user cannot open are hidden.
- **View Only vs Full Access.** On every screen, View Only hides the create, import, edit, confirm and template buttons. The server refuses those actions as well. The per-screen differences are listed below.
- **Stale code comments.** `consumption.js` and `cancellation.js` both say "System Administrator by default" for import/manage. In fact the Admin role also has `consumption.import` and `cancellation.manage`.

---

## 1. Login (`/admin/login.html`)

There is no shell on this page and it never sets `html[data-app-ready]`.

**Brand panel**
- Bin Quraya logo; "BQ" mark with "4S-OMS" / "Operations & Maintenance System".
- Pitch: "Every installation, tracked end to end."
- Footer credit: "Developed by R&D Team" / "Bin Quraya Research & Development".

**Sign-in form `[data-login-form]`**
- Title "Sign in". Lead: "Welcome back. Use your work email to continue."
- **Email**: placeholder "name@binquraya.com", maximum 254 characters.
- **Password**: maximum 1024 characters.
- Checkbox "Remember me for 30 days on this device". The session lasts 30 days instead of the normal 12 hours, for this browser only.
- Button "Sign in".
- Note: "Technicians do not sign in here: they use the technician form on their phone."
- Error area: `[data-login-error]`.

**Messages**
- Every failure shows the same text: "Sign-in failed. Check your email and password, or try again later." This covers an unknown email, a wrong password, a locked account and an inactive account. The screen never reveals which accounts exist.
- Too many attempts from one IP (HTTP 429): "Too many sign-in attempts. Wait a few minutes and try again." The limit is 20 attempts per 15 minutes per IP (`LOGIN_RATE_LIMIT_MAX`).

**Account lockout**
- Settings: `auth.max_failed_logins` = 5 and `auth.lock_minutes` = 15 (app_settings, migration 002).
- After 5 wrong passwords the account is locked for 15 minutes.
- While the account is locked, even the correct password fails with the same generic message.
- Once a lock has expired, the next wrong password starts the count again at 1.
- A successful sign-in resets the count to 0.
- Every failure is written to the audit log (`auth.login_failed`, with reason "unknown email", "wrong password", "account locked", "inactive account", or "wrong password; account locked for 15 minutes").

**Admin unlock / reset**
- Where: Administration → Users & Roles → "Reset password" (System Administrator).
- Dialog text: "Set a new password for X. They are signed out everywhere; a locked account is unlocked."
- Effect: sets `failed_login_count = 0`, `locked_until = NULL` and `must_change_password = false`. **Unclear:** this suggests the reset password is *not* forced to change. Confirm in users.service if the manual must say whether the user has to change it.

**Password rule** (`src/auth/password.js`, decision 5 Dec 2026)
- No password rules: any non-empty password is accepted.
- The only error is "Password is required". The maximum length is 1024 characters.

**Change-password form `[data-change-form]`**
- Opened by `login.html?change=1&next=…` (from the user menu), or forced after a sign-in with a temporary password.
- Title "Change your password".
- Intro: "Choose a new password." When the change is forced: "You signed in with a temporary password. Choose your own password to continue."
- Fields: "Current or temporary password", "New password", "Repeat new password".
- Button "Save new password". The "Cancel" button `[data-change-cancel]` is hidden when the change is forced.
- Errors:
  - "The two new passwords do not match."
  - "Current password is not correct" (from the server)
- While a temporary password is in use, the API answers everything else with 403 `PASSWORD_CHANGE_REQUIRED`: "Change your temporary password before continuing".

**Selectors:** `[data-login-form]`, `input[name=email]`, `input[name=password]`, `input[name=remember]`, `[data-login-error]`, `[data-change-form]`, `[data-change-intro]`, `[data-change-error]`, `[data-change-cancel]`.

---

## 2. Shared shell (every page except Login)

**Startup**
- The shell calls `GET /api/auth/me`. If that fails it shows "Session check failed". Without a session it redirects to Login.
- It renders the sidebar from `ItsNavRegistry` and applies the `body[data-permission]` gate.
- It sets `window.ItsSession.can()`, fires the `its:ready` event, then sets **`html[data-app-ready]`**. Use this as the screenshot wait condition.
- Landing page: System Administrator → Home (`/admin/`, h1 "Welcome back …"); everyone else → Dashboard. A non-admin who opens Home is redirected.

**Sidebar** (sections and items in order)
- Overview: Home (System Administrator only), Dashboard
- Operations: Approvals, FMS Updates, Duplicate Drivers, Operations
- Fleet & Inventory: Assets, Devices, SIM Cards, Offline GPS
- SIM Management: SIM Consumption, Cancellation Batches
- Trucks: WASL & TGA
- Tools: AI Lookup
- Administration: Users & Roles, Technician List, Audit Log, Employees, Departments, Google Sheets Sync, Legacy Data

Sidebar details:
- Links are `a.nav__item[data-nav-id]`. The current page has `aria-current="page"`. Disabled items show an "S#" tag.
- Counts `.nav__count` come from `/api/admin/dashboard/counts` and are capped at "999+":
  - Approvals = pending operations + open Operator returns. **The Awaiting BQ FLEET items are not counted.**
  - FMS Updates = waiting tasks
  - Duplicate Drivers = number of duplicate drivers
  - Offline GPS = open offline cases
- Collapse/expand button `[data-nav-toggle]`: "Collapse sidebar" / "Expand sidebar". The state is stored in localStorage `its-sidebar` and applied as `html[data-sidebar="collapsed"]`.
- In a narrow window (≤ 900 px):
  - the toggle reads "Open navigation" and a scrim `[data-nav-scrim]` appears
  - the sidebar has a user block `[data-sidebar-user]` with "Change password" and "Sign out"

**Top bar**
- Breadcrumb `.topbar__crumb`: section name › page title `[data-topbar-title]`.
- Environment chip `[data-env]` (also `[data-env-footer]`): "Live" (production), "Local development" or "Test".
- Theme button `[data-theme-button]`: "Switch to light theme" / "Switch to dark theme". **Dark is the default.** The choice is stored in localStorage `its-theme` and applied as `html[data-theme]`.
- **There is no global search.** Search boxes exist only inside individual pages.

**Bell `[data-bell]`**
- aria-label "Notifications, N unread". The count badge `.bell__count` caps at "99+".
- Panel `#bell-panel`: heading "Notifications" and a "Mark all as read" button.
- Items `[data-notification]` show their time as a relative time ("5 min ago" style). Clicking an item marks it read and opens its link.
- Empty state: "No notifications."
- Refreshes every 120 s.

**User menu `[data-user-menu]`**
- The button shows the avatar (initials), display name and a chevron.
- Panel `#usermenu-panel` shows the avatar, name, **email** and role chips (role code in Title Case, e.g. "System Administrator", "Tga Agent").
- Items:
  - "Dark theme" / "Light theme" `[data-theme-toggle]`
  - "Change password" (link to `login.html?change=1&next=<current page>`)
  - "Sign out" `[data-sign-out]`

**Shared components** (`ui.js`)
- Dialogs: `<dialog class="dialog">` containing `.dialog__title`, `.dialog__body`, `.form-error` (validation message) and `.dialog__actions`. Cancel/Close is `.btn--secondary`.
- Toasts: `[data-toast]`, disappear after 3.5 s.
- Empty table rows: `td.table__empty .empty`.
- Pager: "Page X of Y" with "Previous" / "Next".

**Shared Excel import dialog** (`import-dialog.js`, used by Assets, Devices, SIMs, Offline, Consumption and WASL drivers)
- Step 1: drop zone `.dropzone` with a "Choose file" label, plus the expected columns text. The button reads "Import".
- Step 2: the server returns a **preview, and nothing is saved yet**. It shows result tiles, notes, a "Rejected rows" section with "Download rejected rows (N)" (a CSV), and "Valid rows (first N)".
- The button becomes "Import N valid row(s)", or "Nothing to import" (disabled).
- Errors:
  - "The file must be an Excel .xlsx workbook."
  - "Choose the Excel file first."
  - "There is nothing to import: no new or changed rows."
- **AI Lookup does not use this preview** (see section 14).

---

## 3. Dashboard (`dashboard.html`, `dashboard.view`)

Purpose: fleet installation figures from **approved** operations only.

**Header**
- Eyebrow "Overview".
- Greeting `[data-greeting]`: "Good morning/afternoon/evening, <FirstName>".
- h1 "Fleet installation overview".
- Subtitle: "Approved installations only; pending submissions do not change these figures."

**Filter:** `select[data-dept]` "Department / project", default "All departments / projects".

**Section "Installed" `[data-installed]`** (tiles `.dash-tile[data-tile]`)
- "Installed GPS" (links to Assets)
- "Installed Dashcams" (sub-text "% of GPS assets")
- "Installed AI cameras" (sub-text "with Dashcams")
- "Installed weight sensors"
- "Installed PWAS"

**Section "Pending work" `[data-pending]`**
- "Operations waiting for approval": sub-text "N returned by Operators", or "technician submissions".
- "FMS updates waiting": sub-text "oldest …", or "the FMS is up to date".
- "Duplicate drivers": sub-text "drivers on more than one asset".
- "New WASL forms to create": users without `wasl.manage` see "—" with "WASL & TGA users only".

**Section "Needs attention" `[data-attention]`**
- "Operation cards · 007- trucks" (WASL users only): total / valid / "expiring ≤ 30 days" / expired.
- "SIM consumption · <month>": counts at ≥ 100 %, ≥ 80 %, and "installed · 0 %". Before any import it shows "no weekly file imported yet".
- "Devices requiring configuration" (GPS / Dashcam).
- "Assets without a driver".
- "Offline GPS devices": offline, "> 7 days", "> 14 days".

**Cards**
- "Offline GPS devices by department / project" `[data-offline]`
  - legend "> 14 days", "8–14 days", "≤ 7 days"
  - empty: "No GPS device is offline."
- "Asset type distribution" `[data-types]`
  - top 12 types plus "Other (N types)"
  - empty: "No asset with a GPS."
- "Installed by department / project" `[data-depts]`
- "Stock available" `[data-stock]`
  - rows: GPS devices, Dashcams, AI cameras, "GPS SIMs (M2MLight)", "Dashcam SIMs (M2MLight)"
  - badge "Low · below 80" or "OK" (setting `inventory.low_stock_threshold`, default 80)
- "Public SIMs" `[data-public]`
  - rows: "Still installed — need replacing", "Removed — waiting for a batch", "In a draft or exported batch", "Sent to IOT", "Cancellation confirmed"
- "Technician ranking" `[data-ranking]`
  - period buttons `[data-period]`: Today / Week / Month (default) / All. Weeks start on Saturday.
  - shows the top 10
  - empty: "No approved operations in this period."

**Rules**
- A tile is a link only when the user has the target screen's permission.
- Dashboard is View Only for Viewer and TGA Agent, but **nothing on the page differs** between View and Full: it is read-only for everyone.

**Personal data:** first name in the greeting; technician names in the ranking.

---

## 4. Approvals (`approvals.html`, page gate `operations.approve`)

Who: Admin, Approver, System Administrator. There is no View Only version (the data API also needs `operations.view`).

Subtitle: "Operations submitted by technicians. Approving applies every assignment and status change in one step; rejecting releases the reserved inventory."

**Tabs `[data-status]`** (each shows a count)
- "Waiting for review" (pending)
- "Approved"
- "Rejected"
- "Returned by Operator"
- "Awaiting BQ FLEET"

URL parameters: `?tab=returned`, `?tab=bq`, `?tx=<uuid>` (opens one operation).

### 4.1 Queue (Waiting / Approved / Rejected)
- Search `[data-search]`, placeholder "Reference, asset or technician".
- List `[data-queue]`. Each item `.queue__item[data-tx]` shows the reference (TX-YYYY-000000), a category badge, operation · asset, and technician · submitted time. Extra badges: "Returned", "Reversed".
- 50 per page. Pending is sorted oldest first; the other tabs newest first.
- Empty texts:
  - "Nothing is waiting for review."
  - "None yet."
  - "No operation matches."

### 4.2 Detail `[data-detail]`
- Title with a status badge: "Waiting for review" / "Approved" / "Rejected".
- Facts:
  - Technician
  - Asset (link)
  - Asset model
  - Performed
  - Submitted, with "(recorded offline on the phone, sent later)" when the operation was queued on the phone
  - Ownership: "Rental asset" / "Company asset"
- New-asset alert: "… — created when this operation is approved. Type · Chassis (last 5) · Plate".
- Compare panel "Current (when submitted)" → "After approval", plus chips showing what happens to removed items.
- "Photos (N)" grid `.photo-grid`.
- "Technician notes" (empty: "No notes.").
- Pending note: "The selected inventory is reserved. Validity is re-checked at the moment of approval."
- Decided note:
  - "Approved/Rejected by X on …", with the reason and the FMS task ("FMS Updates task FMS-…")
  - maintenance: "Recorded without approval (maintenance changes nothing on the asset) on …"
- "Returns by Operators" history (when the operation was ever returned).

**Buttons** (pending only)
- "Reject…" `[data-reject]`
- "Approve & apply changes" `[data-approve]`

**Approve dialog**
- Title: "Approve TX-…?"
- Text: "In one step the asset, devices and SIMs are updated as shown under After approval, the reserved items are released and the change is recorded in the audit log. If the asset changed since the technician submitted, approval is refused."
- Toast: "… approved — changes applied; FMS Updates task FMS-… created"
- Errors:
  - ASSET_CHANGED: "<message> Reject this operation and ask the technician to submit it again."
  - GPS_FIRST: "Approve the GPS installation TX-… first: this Dashcam/Weight sensor was installed with it."
  - Already decided: "This operation was already <status>"

**Reject dialog**
- Field "Reason" (textarea, maximum 300, placeholder "e.g. Photo of the SIM label is missing").
- Error: "Give the reason for rejecting (at least 3 characters)."
- Toast: "… rejected — reserved items released"

### 4.3 Returned by Operator tab
- Info text: "Operators send an approved operation back from FMS Updates when something looks wrong. Nothing has changed yet: you decide whether to reverse it (it goes back to Waiting for review) or keep it as approved."
- Cards `.return-card[data-return]` have the badge "Returned by Operator" and compare "Before the approval" → "Applied by the approval".
- Buttons:
  - "Keep as approved" `[data-keep]`: dialog with "Note (optional)". Toast "Kept as approved — the FMS task is waiting again".
  - "Reverse & send back to review" `[data-reverse]`: dialog with "Note (optional)".
- Reversal:
  - The reversal can be refused with "Cannot reverse." and a list of reasons, for example:
    - "A newer operation exists for this asset: …"
    - "SIM … is now …"
    - "Device … is installed on … now."
  - On success: installations are restored, statuses are put back, items are reserved again, the FMS task is cancelled, and the operation returns to Waiting for review.
- Empty: "No operations returned by Operators."

### 4.4 Awaiting BQ FLEET tab
Technician-added assets that are not yet linked to a BQ FLEET record.

- Table columns: "Asset No. (typed)", "Type", "Chassis last 5", "Plate", "Added by · approved", "Status", action.
- Statuses:
  - "Waiting for BQ FLEET"
  - "Needs your decision" (with "N BQ FLEET matches")
- "Choose record" `[data-bq-choose]` opens the dialog "Choose the BQ FLEET record":
  - radio options `.pick[data-pick]`
  - button "Link to selected record"
  - error "Choose one of the BQ FLEET records."
- Empty: "Nothing waiting — every technician-added asset is linked to BQ FLEET."
- "Recently linked" table: Typed number, BQ FLEET record (badge "number changed"), Linked, By.
- Matching:
  - Runs on every BQ FLEET sync. It looks for the same Asset No. first, otherwise for the chassis last 5 among unused records.
  - Exactly one match → linked automatically.
  - Several matches → "Needs your decision".
  - Each link creates the FMS task "New asset linked to BQ FLEET".

**Personal data:** technician names, approver names, plates, chassis, photos (vehicles, plates, possibly people), IMEI/ICCID in the compare panels, technician notes.

---

## 5. Approval workflow: statuses and transitions

**Operation types by category**
- GPS: new, sim, dev, rem, cfg, mnt
- Dashcam: the GPS set plus ai
- Weight sensor: new, rem, mnt
- PWAS: new, rem, mnt

**Labels**
- "New installation", "SIM replacement", "Device replacement", "Removal", "Configuration", "Maintenance", "Replace AI camera"
- Weight sensor "new" is labelled "Installation"
- PWAS "new" is "Install" and PWAS "rem" is "Remove"

**What goes to Approvals and what is recorded at once**
- **Maintenance, in all four categories, is recorded immediately as Approved.** It has no approver, reserves nothing and sends no notification.
- **Everything else goes to Approvals as pending**, including Configuration. Its inventory is reserved, and the notification "New operation to review: …" goes to users with `operations.approve`.

**Transitions**
- `pending` → Approved: changes are applied and an FMS task is created for GPS/Dashcam changes.
- `pending` → Rejected: reserved items are released.
- Approved → returned by an Operator from FMS Updates:
  - "Keep as approved": the FMS task is waiting again.
  - "Reverse": the operation goes back to pending (the "Reversed" badge) and the FMS task is cancelled.
- Technician-added assets are created on approval and appear under Awaiting BQ FLEET until linked.

**References**
- Operations: TX-YYYY-000000
- FMS tasks: FMS-000000
- WASL forms: WF-0000
- Cancellation batches: CB-YYYY-000

---

## 6. FMS Updates (`fms.html`, `fms.view` / `fms.confirm`)

Subtitle: "Approved changes that must also be entered in the FMS. After updating the FMS, confirm it here; the log keeps who confirmed each change and when."

**Stats**
- "Waiting for FMS update", with "· oldest N days waiting" or "· the FMS is up to date".
- "Confirmed this month (all operators)".
- "What creates a task" (explainer).

**Filters**
- Segmented `[data-status]`: Waiting (includes returned tasks) / "Confirmed (log)" / All.
- Search: "Asset, change or operator…".

**Table** (rows `[data-fms-row]`)
- Columns: Change, Asset, "What to update in FMS", "Triggered by", "FMS status", action "Show details" `[data-fms]`.
- Status badges:
  - "Waiting" (N days waiting / new today)
  - "FMS updated" (by X)
  - "Returned to approver"
  - "Cancelled" (operation reversed by X)
- Task types:
  - "GPS installation", "GPS replacement", "GPS removal"
  - "Dashcam installation", "Dashcam replacement", "Dashcam removal"
  - "Driver change", "Department / project change", "New asset linked to BQ FLEET"
- Empty: "Nothing waiting — the FMS is up to date."

**Detail dialog**
- Compare "Before" → "After (enter this in FMS)", plus "Technician notes".
- Confirm area (`fms.confirm` only):
  - heading "Confirm the FMS has been updated"
  - field "FMS reference / note (optional)"
  - checkbox "I have entered this change in the FMS."
  - button "Confirm FMS updated"
  - error: "Tick “I have entered this change in the FMS” first."
- "↩ Return to Approval" (`operations.return`: Admin, Operator, System Administrator):
  - only for waiting GPS/Dashcam tasks that came from an operation
  - dialog "What is wrong?", button "↩ Return to approver"
  - error: "Say what is wrong (at least 3 characters)."
  - creates the notification "Returned to approval: TX · asset"
- Conflicts:
  - "This FMS update has already been confirmed"
  - "…returned to the approver — wait for the decision"
  - "…reversed — nothing to update in the FMS"

**View Only** (Approver, Viewer, TGA Agent): the dialog opens but has no confirm area and no Return button.

---

## 7. Duplicate Drivers (`drivers.html`, `assets.view` / `assets.manage`)

**Tabs:** "Duplicate drivers" / "No Driver".

**Duplicate drivers tab**
- Columns: "Driver badge", "Driver name", "Assigned assets", "Assets", "Inspect" `[data-inspect]`.
- Inspect dialog:
  - columns: Asset No., Model, Department / Project, Assigned since, Assigned by, "Cancel assignment" `[data-cancel-assignment]` (manage only)
  - confirmation "Remove X from Y?", button "Remove"
  - toast "… — FMS update created"
  - when the driver is down to one asset the dialog shows "Resolved"
- Empty: "No driver is assigned to more than one asset."

**No Driver tab**
- Search "Asset, model or department / project"; department select.
- Columns: Asset No., Model, Department / Project, Last driver ("Never had a driver"), "Assign driver" (link to the Asset profile).
- Empty: "Every GPS asset has a driver."

**Personal data:** driver names and badges, the "Assigned by" user.

---

## 8. Operations (`operations.html`, `operations.view`)

Read-only report; no editing on this page.

**Filters `.ops-filters [data-f]`**
- Technician, Department / Project, Device.
- Operation type: "Installations", "Device replacement", "SIM replacement", "Removals", "Configuration", "Maintenance", "AI camera replacement".
- From, To.
- Presets: Today / This week / This month (default) / Last month. Button "Clear filters".
- Error: "“From” is after “To” — no operations can match."

**KPIs:** Operations, Approved, "Pending approval · waiting in Approvals", Rejected.

**Charts**
- "Operations per day" (grouped by week when the range is over 62 days).
- "Operations per technician".

**"Technician summary"** (the numbers are clickable)
- Columns: Installations, Device repl., SIM repl., Removals, Configuration, Maintenance, AI camera repl., Total, Approved, Rejected, Pending.

**List**
- Search "Transaction ID or Asset No."; status buttons `[data-st]`.
- Columns: Transaction, Asset No., Department / Project, Device, Operation, Technician, Performed, Reviewer ("No approval needed" for maintenance), Status.
- Status values: "Pending approval" / "Approved" / "Rejected", with the note "returned by an Operator" where it applies.
- Shows the latest 100.

**Export:** "Export report (Excel)" `[data-export]` → `operations-report-YYYY-MM-DD.xlsx`, with three sheets: Report (notes), Summary, and Operations (9 columns).

**Who:** Admin, Approver, TGA Agent (View) and System Administrator. Operator and Viewer cannot open it. View and Full look the same.

---

## 9. Assets (`assets.html`, `assets.view`)

Subtitle: "All assets with a GPS installed. Select an asset to open its profile." An info note explains: "Assets appear here once they have a GPS installed …".

**Buttons**
- "Export to Excel" `[data-export]` (all viewers).
- "Import installation sheet" `[data-import]`. **This needs `devices.manage`, not `assets.manage`.** Operators therefore cannot see it; Approvers can.

**Filters**
- Search "Search door number, model or department/project…". It also matches plate, chassis, driver name/badge, IMEI and serial.
- Department select.
- Segmented: All / With Dashcam / GPS only.

**Table** (rows `tr[data-asset-row]`)
- Columns: "Asset Door No.", Model, "Department / Project", "GPS installed", "Dashcam installed", "Weight sensor", chevron.
- Badge "Not in BQ FLEET".
- Empty: "No asset has a GPS installed yet." / "No assets match your search."

**Export — 44 columns (verified)**

The file is `assets-YYYY-MM-DD.xlsx`. It follows the current filters and the column sections are colour-coded.

| # | Section | Columns |
|---|---|---|
| 1–14 | Fleet (14) | SN, Asset No., Maker, Description, Use, Chassis No., M. Year, Color, Serial Reg. No., Plate No. (AR), Plate No. (EN), Registration Expiry, MVPI Expiry, Operation Card Expiry |
| 15 | Dept (1) | Location/Dept |
| 16–20 | Driver (5) | Badge No, Driver Name, Position, ID (Iqama) No, Mobile |
| 21–28 | GPS (8) | GPS Device, GPS Installation Date, GPS IMEI No, GPS Configuration, GPS SIM Serial, GPS SIM No, GPS SIM Profile, GPS Technician Name |
| 29–31 | Weight (3) | Weight Sensor, Weight Sensor Installed On, Weight Sensor Technician Name |
| 32–35 | PWAS (4) | PWAS, PWAS Model, PWAS Installed On, PWAS Technician Name |
| 36–44 | Dashcam (9) | Dashcam, Dashcam Installation Date, Dashcam_IMEI No, Dashcam_Serial, Dashcam Configuration, A.I Camera No., D_Sim ICCID, D_Sim MSISDN, Dashcam Technician Name |

**Important:** the export writes the driver's **full ID (Iqama) number and mobile, unmasked, for anyone with `assets.view`**. That includes Viewer and TGA Agent. The Asset profile masks the same two values unless the user has `employees.personal`.

**Installation sheet import** (shared import dialog)
- Expected columns: "Asset No. · Location/Dept · Badge No · Technician Name · GPS … · Weight Sensor · Dashcam …".
- Tiles: "Assets with a GPS", "With a Dashcam", "Notes — imported, check these", "Rejected — not imported".
- Button "Import N assets".
- Personal columns in the sheet are not read.

---

## 10. Asset profile (`asset.html?id=…`)

**Header**
- Back link "All assets".
- `.profile-head`: asset number and plate.
- Badges: In / "Not in BQ FLEET"; GPS / Dashcam / "No Dashcam" / Weight sensor / PWAS; "N operation(s) waiting for approval"; "Added by technician"; "From the installation sheet"; "Rental".

**"Fleet details" card** (read-only)
- Fields: Brand, Model, Use, Chassis (Full), Model year, Plate AR/EN, Color, Serial Registration No.
- Documents table: Document, Month, Year, Hijri expiry, Gregorian expiry, Status.
- Document statuses: "Valid" / "Expires in N days" / "Expired" / "No date" / "Not required (20+ years)".
- Footer: "These fields are managed in BQ FLEET and cannot be edited here."

**"Department / project" card**
- Edit button `[data-change-department]` (`assets.manage`) opens a dialog with a select (including "— No department —") and a "Save" button.
- Shows "Previously: …".

**"Driver" card**
- Badge No.
- ID / Iqama: masked "••••••1234". A Show/Hide button appears only with `employees.personal`.
- Mobile No.: masked without `employees.personal`.
- Assigned assets, with the badge "Duplicate driver".
- Source badges: "From employee list (BQ EMP)" / "No longer in BQ EMP".
- Buttons (`assets.manage`): "Assign driver" / "Edit" `[data-assign-driver]`, and "Remove".
- Assign dialog:
  - search "Badge or name" (at least 2 characters), button "Assign"
  - hint: "Only active employees from the latest BQ EMP file are listed."
  - error: "Choose an employee from the list."
- "Already a driver elsewhere" dialog: options "Move the driver to X" / "Keep both", button "Continue".
- "Remove driver?" confirmation dialog.

**Device cards `[data-device-card]`** (GPS and Dashcam)
- Fields: IMEI, Serial, AI camera no., SIM ICCID, MSISDN, SIM profile, SIM status, Installed, "Usage this month".
- SIM status shows Active / Inactive, or the Public badge with "replace with an M2MLight SIM".
- Empty: "No GPS installed", with a hint.

**"Weight sensor & PWAS" card:** "Installed" / "Not installed".

**"Operations history" timeline**
- Items `[data-asset-op]`; an "Open" link to Approvals appears with `operations.approve`. Migrated records are included.
- Empty: "No operations yet."

**"Devices history" table:** Type, Device, SIM ICCID (last 4), From, To.

**Rules:** every department or driver change creates an FMS task ("Department / project change" / "Driver change").

**Personal data:** plate, chassis, serial registration number, driver name/badge/ID/mobile, IMEI/ICCID/MSISDN, technician names in the history.

---

## 11. Devices (`devices.html`, `devices.view` / `devices.manage`)

**Tabs `[data-type]`** (URL hash `#gps` etc.): GPS / Dashcam / AI camera / PWAS. **There is no weight-sensor tab**: weight sensors are not tracked as inventory.

**Buttons**
- Export menu `[data-export-menu]` (all users): "This view" / "All <type> devices".
- Manage only:
  - "<Type> template" `[data-template]`
  - "Import <Type> Excel" `[data-import]`
  - "Add device" `[data-add]`

**Filters `[data-device-filters] [data-filter]`** (each with a count)
- All, Installed, "In stock", Reserved, "Maintenance / Defective / Retired"
- "Requires configuration" (not on AI camera)
- "Serial to review" (Dashcam only)

**Columns** (rows `tr[data-device-row]`; manage users also get a checkbox column)
- GPS: IMEI, Asset No., Configuration, Inventory status, Location, Since
- Dashcam: the GPS columns plus "Serial number"
- AI camera: "A.I Camera No.", Asset No., Inventory status, Location, Since

**Statuses**
- Inventory: "Available stock", "Reserved", "Installed", "Maintenance", "Defective", "Retired".
- Configuration: "Configured" / "Requires configuration".

**Row actions** (manage): "Location" `[data-move-device]` and "Update status" `[data-update-device]`.

**Bulk "Change location (N)" `[data-move]`**
- Fields: "New location" (required, at least 2 characters) and "Note".
- Error: "Give the new location."
- Installed devices are skipped.

**Add device dialog**
- Fields: Device (GPS / Dashcam / AI camera), IMEI*, Serial number (for AI camera: "A.I Camera No." *), Configuration*, Location.
- New devices start as Available stock.
- Checks in the browser:
  - "IMEI may only contain digits."
  - "IMEI must be 15 digits (N entered)."
  - "The IMEI check digit is wrong — check the number on the device."
- Server messages:
  - "IMEI must be 15 digits"
  - "IMEI check digit is wrong — check the number on the device"
  - "Serial may only contain letters, digits and “-” (2–40 characters)"
  - "AI camera number is required"
  - "This IMEI is already registered in inventory"
  - "This serial number is already on another device of this type"

**Update status dialog**
- Fields: Configuration status, Inventory status, Serial, Location, "Reason for change"*.
- Installed and Reserved devices cannot have their inventory status changed; the dialog explains why.
- Errors:
  - "Nothing has changed."
  - "Give a reason for the change (at least 3 characters)."

**PWAS tab**
- Segmented "Currently installed" / "Removed"; model select.
- Installed columns: "Asset Door No.", "PWAS model", "Asset model", "Department / Project", "Installed", plus the action "Mark as removed".
- Removed columns: the same plus "Removed", "Reason", "Removed by".
- Remove dialog:
  - fields "Removal date" and "Reason" (required, at least 3 characters)
  - error: "The removal date cannot be in the future"

**Imports**

| Type | Expected columns | Template file |
|---|---|---|
| GPS | "IMEI · Reconfiguration Status" | "GPS IMPORT TEMPLATE.xlsx" |
| Dashcam | "D_IMEI · D_Serial · Configuration Status" | "DASHCAM IMPORT TEMPLATE.xlsx" |
| AI camera | "A.I Camera No." | "AI CAM IMPORT TEMPLATE.xlsx" |
| PWAS | "Asset Number · Model" | "PWAS IMPORT TEMPLATE.xlsx" |

**Export columns**
- GPS: 6
- Dashcam: 7
- AI camera: 5
- Drawn from IMEI / Serial / Configuration / Inventory status / Asset No. / Location / Since.

---

## 12. SIM Cards (`sims.html`, `sims.view` / `sims.manage`)

**Tabs:** "GPS SIMs" / "Dashcam SIMs".

**Filters**
- Search "ICCID, MSISDN or IMSI".
- Status: All / Available / Public / Private / Defective.

**Columns**
- ICCID, MSISDN.
- IMSI ("Not received yet" when empty).
- Profile: M2MLight / Public / Private individual.
- Status, with the cancellation batch when the SIM is in one.
- Activation: "Active" plus date / "Date not received yet" / "Inactive".
- Usage: % of 10 MB (GPS) or 10 GB (Dashcam); orange at ≥ 80 %, red at ≥ 100 %.
- Installed on, Location.
- Action "Update status" `[data-update-status]` (manage).

**Export:** "This view" / "All SIM cards", 10 columns: ICCID, MSISDN, IMSI, SIM, SIM TYPE, Status, SIM Status, Activation Date, Installed on, Location.

**Add SIM dialog** (manage)
- SIM type*
- SIM profile*
- ICCID*: "ICCID must be 18–20 digits"
- MSISDN: 9–15 digits
- IMSI: 15 digits
- SIM Status* (Active / Inactive)
- Activation date (cannot be in the future)
- Location
- Duplicate ICCID, MSISDN and IMSI values are refused.

**Update rules**
- Public is fixed.
- Private must be converted to M2MLight.
- M2MLight can be Available or Defective.
- An installed or reserved SIM is locked.

**Import**
- Expected columns: "IMSI · MSISDN · ICCID · SIM TYPE · Package · SIM Status · Activation Date".
- Template "SIM IMPORT TEMPLATE.xlsx".
- The 966 country code is added to MSISDNs that lack it.

---

## 13. Offline GPS (`offline.html`, `offline.view` / `offline.manage`)

Name differences: the nav label is "Offline GPS", the h1 is "Offline GPS devices", and the permissions matrix calls it "Offline Report".

**Buttons**
- Template "OFFLINE GPS IMPORT TEMPLATE.xlsx"
- Export
- "Import offline list" (manage)

**Stats**
- "Offline devices"
- "Offline more than 7 days"
- "Offline more than 14 days"
- "Offline with Public SIMs · replace the SIM"
- "Offline with M2MLight SIMs"
- "Completed · N back online · N GPS removed"

**Tabs:** Offline / Completed.

**Filters:** search "Asset, IMEI, ICCID or SIM No"; department; SIM type.

**Offline tab columns**
- Asset No., with the badges "Offline again", "Unknown asset", "Differs from system".
- Department / Project, GPS IMEI, "SIM ICCID · SIM No", SIM Type, Configuration.
- "Offline since", with an age badge: warning above 7 days, danger above 14 days.
- Action "Update status".

**Completed tab columns:** the same base columns plus Closed ("Back online" / "GPS removed"), Fixing operation, Proof (image).

**Update dialog**
- Outcome: "Back Online" / "GPS removed".
- Date.
- Fixing operation: GPS replaced / SIM replaced / Configuration done / Maintenance. A Public SIM forces "SIM replaced".
- "Proof picture (e.g. FMS screenshot)", required for Back Online.
- Notes.
- Errors:
  - "Choose the fixing operation."
  - "Attach the proof picture."
  - "The date is in the future"
  - "The date is before the device went offline (…)"

**After an import**
- The dialog "Probably back online" lists devices that are no longer in the report, with the button "Close the ticked devices as Back online".
- Those close as "Not in latest report".

**Export columns:** Offline tab 10, Completed tab 13.

**Personal data:** proof pictures (FMS screenshots may show driver or vehicle data), IMEI/ICCID/SIM numbers.

---

## 14. AI Lookup (`lookup.html`, `lookup.view` / `lookup.run`)

**Tabs:** "Department Lookup" / "Driver Lookup".

**Buttons**
- "Import department file" / "Import driver file" (`lookup.run` only).
- "Template", **visible to View Only users too**: "DEPARTMENT LOOKUP TEMPLATE.xlsx" / "DRIVER LOOKUP TEMPLATE.xlsx".
- "Showing" select: previous runs.

**Import:** **the file is read directly, with no preview step.** Nothing is applied until differences are confirmed.

**Result tiles:** "Rows read", "Differences to confirm", "Confirmed", "Already matching", "Problems — not applied", "Only in the file (ignored)", plus "Empty badge (skipped)" on the driver tab.

**Differences table**
- Columns: Asset No., "In the system", "In the file", "Confirm".
- View Only users see a "To confirm" badge instead of the button.
- Button "Confirm all (N)".

**Problem reasons**
- "Asset No. is empty"
- "Asset listed twice in the file"
- "Department is empty"
- "Department / project not in the list" / "… is inactive"
- "Badge not in the employee list"
- "Employee is inactive (not in the latest BQ EMP file)"
- "Missing column: Department / Driver Badge"

**Duplicate driver:** the dialog "Driver already assigned" offers "Keep both".

**Who:** Admin and System Administrator (Full); TGA Agent (View).

---

## 15. WASL & TGA (`wasl.html`, `wasl.manage`)

Full Access only: Admin, TGA Agent, System Administrator. "Trucks" are assets whose number starts with 007- and that have a GPS installed.

**Tabs `[data-tab]`** (URL `?tab=`)
1. "New GPS installations": Door No., Model, Operation, Approved, Operation card.
2. "Operation cards expiring": Door No., "Model · M.Year", Operation card, Registration, MVPI.
3. "All trucks": Door No., Model, Plate, M.Year, Operation card, Last WASL form.
4. "WASL forms log": Form, Truck, Driver, Exported, Status, Latest remark, ⤓ (download), "Update status".
5. "WASL drivers": Driver name, ID number (masked ••••••1234 in the list), Date of birth, Mobile, Iqama picture ("Attached" / "Missing"), Edit / Remove.
6. "WASL template": the cell map used to fill the form (B1, C15, C16, C20–C23, C25–C28, B30:B39, C30:C39, B40–C57).

**Operation card badges:** "Valid" / "Expires in N days" / "Expired" / "No date" / "Not required (20+ years)".

**"Create WASL form" `[data-wasl]`** (on tabs 1–3)
- Bilingual rows; an Istimara upload is required.
- Button "⤓ Export WASL form" → "WASL Form - <asset> - <date>.xlsx".
- Errors are prefixed "Before exporting: …".

**Form statuses**
- "Exported", "Sent to IOT", "Integration completed", "OC Printed".
- **Any status can be chosen in any order.** Only choosing the current status again is refused: "The form is already X."

**WASL drivers**
- Buttons: "⤒ Import drivers" (template "WASL DRIVERS TEMPLATE.xlsx"; Iqama pictures named `<ID>.jpg`) and "+ Add driver".
- Validation:
  - "Enter the driver name."
  - "Driver ID number must be 10 digits starting with 1 or 2."
  - "Enter the date of birth."
  - "Date of birth must be in the past."
  - "Mobile must look like 05XXXXXXXX."
  - "Add the Iqama picture."
  - "A WASL driver with this ID number already exists."
- The single-driver API (`GET /drivers/:id`) returns the full ID number for the edit dialog.

**Personal data (heaviest page):** driver names, ID numbers, dates of birth, mobiles, Iqama pictures, Istimara images, plates, and the exported WASL forms.

---

## 16. SIM Consumption (`consumption.html`, `consumption.view` / `consumption.import`)

Eyebrow "SIM Management".

Subtitle: "The billing month runs from the 28th to the 27th. Each weekly file holds the usage since the 28th; earlier files are never overwritten. Allowance per month: GPS SIM 10 MB, Dashcam SIM 10 GB."

**Button:** "Import weekly file" `[data-import]` (`consumption.import` only: Admin, System Administrator). **There is no template button and no Excel export on this page.**

**Tabs `[data-tab]`:** "Analysis" / "Imports" (with a count `[data-count-imports]`).

### 16.1 Analysis tab
- "Billing month" select `[data-month]`, with the note `[data-month-note]`: "N files · latest usage till <date>".
- KPIs `[data-kpis]`:
  - "SIMs in the latest file · GPS x · Dashcam y"
  - "At or above 100 %" (· "N in the first week"); red
  - "Between 80 % and 100 %"; amber
  - "Installed but 0 % used"; amber
- **Warnings** card
  - Segmented `[data-warn]` (each shows its count): "≥ 100 %", "≥ 80 %", "Installed, 0 %", "To review".
  - Notes `[data-warn-note]`:
    - ≥ 100 %: "SIMs at or above their monthly allowance in the latest file. SIMs that got there in the first week are listed first."
    - ≥ 80 %: "SIMs between 80 % and 100 % of their monthly allowance. SIMs that got there in the first week are listed first."
    - Installed, 0 %: "SIMs installed on a device that used nothing this month: possibly an offline device, wiring or SIM problem."
    - To review: "Usage lower than in an earlier file of the same month (kept for review; no negative week is counted)."
  - Columns: SIM (ICCID) (link to SIM Cards), MSISDN, SIM (GPS/Dashcam badge), Used this month, This week, Reached in ("Week 1" shown as a red badge, "Week N"), Installed on (asset link + IMEI, or "Not installed").
  - Rows `[data-warn-row]`; at most 300 are shown.
  - Empty: "No SIM in this list."
- "Week by week (usage of each week)": bar chart plus table Week, Usage till, SIMs, GPS, Dashcam, ≥ 80 %, ≥ 100 %. The chart note reads "GPS and Dashcam bars are each scaled to their own largest value; the figures are in the table below."
- "SIMs per usage band" (latest file): GPS and Dashcam bands "0 %", "1–79 %", "80–99 %", "≥ 100 %".
- "Billing months": chart plus table Billing month, Usage till ("month not complete"), GPS SIMs, GPS, Dashcam SIMs, Dashcam, ≥ 100 %.
- "Top consumers" (% of allowance): SIM (ICCID), SIM, Used, Installed on. Empty: "No data yet."
- Empty page: "No weekly consumption file has been imported yet." Users who can import also see " Use Import weekly file to add the first one."

### 16.2 Imports tab — "Import history" ("one dataset per “usage till” date")
- Columns: "Billing month · usage till", Week (W1…, or "–" when replaced), File, Uploaded (user + time), Matched, Unmatched, "Duplicate / invalid", "To review", Status, plus an exceptions button.
- Status: "In use" or "Replaced".
- The button "Exceptions (N)" downloads "Exceptions - <file>.csv".
- Empty: "No file imported yet."
- Rows `[data-import-row]`.

### 16.3 Import dialog — "Import weekly consumption file" (shared import dialog)
- Drop title: "Drop the weekly consumption Excel file here".
- Expected columns: "ICCID · MSISDN · IMSI · Service Profile · SIM Status · Sum of Total Volume Data (MB)".
- Intro: "Rows are matched to the SIM inventory by ICCID. The usage is the total since the 28th. Unmatched, duplicate and invalid rows are kept in an exception report. Nothing is saved until you press Import."
- Field "Usage till (date in the file)". Hint: "Filled in from the file name when it holds the period (e.g. “28-10-2026 TO 14-11-2026”)."
- Tiles: "Matched SIMs", "Unmatched ICCIDs", "Duplicate rows", "Invalid rows", "SIMs at 80 % or more".
- Notes shown in the preview:
  - billing month and usage till
  - "This week's usage is compared with the file of …" or "First file of this billing month: it is week 1."
  - rows reading "no data usage" or with an empty usage are read as 0 MB
  - lower-than-previous rows are flagged for review
  - a Service Profile that differs from the inventory: "the inventory is used"
  - "This exact file was already imported … Nothing to import."
  - "A file for this date was already imported (…). Importing replaces it; the earlier one stays in the history as replaced."
- Preview sections:
  - "Unmatched ICCIDs" (downloadable as CSV)
  - "Lower than the previous file"
- Submit button: "Import N SIM records", or "Replace the file of <date> · N SIM records".
- Toast: "Imported — week N of the <month>, N SIMs" / "File replaced — …".
- Server errors:
  - "Give the “usage till” date of the file (YYYY-MM-DD)"
  - "The “usage till” date is in the future"
  - "The “usage till” date is too old"
  - "The file is not an Excel workbook (.xlsx)"
  - "The Excel file could not be read"
  - "No sheet has an ICCID column"
  - "Missing column: Sum of Total Volume Data (MB)"
  - "No row matches a SIM in the inventory, so nothing was imported"
  - "Choose the weekly consumption Excel file (.xlsx)"
- After the import, the notification "SIM consumption <month>, week N: X SIMs at 100 % or more, Y at 80 % or more" goes to users with `consumption.view`.

**Personal data:** ICCID, MSISDN, IMEI, asset numbers; the uploader's name in the history.

---

## 17. Cancellation Batches (`cancellation.html`, `cancellation.view` / `cancellation.manage`)

Eyebrow "SIM Management".

Subtitle: "Public SIMs removed from vehicles are sent to IOT in batches. Confirming the cancellation does not change the SIM status."

**Button:** "New batch from Public SIMs (N waiting)" `[data-new]` (manage only; disabled when N = 0).

**Stats `[data-stats]`**
- "Public SIMs still installed · replace them first"
- "Removed, waiting for a batch"
- "In a draft or exported batch"
- "Sent to IOT · N cancellation confirmed"

**Batch table** (rows `[data-batch-row]`)
- Columns: Batch (CB-YYYY-000), SIMs ("x GPS · y Dashcam"), Created (time + user), Progress (4-dot pipe), Sent to IOT, IOT confirmation (date · "ref …"), Status (a cancelled batch shows its reason), and "Open" `[data-open-batch]`.
- Empty: "No batch yet."

**Info box:** "Progress: Draft → Exported → Sent to IOT → Confirmed. Only Public SIMs that have been **removed** from a vehicle can be added; Public SIMs still installed must be replaced first. A SIM in an open batch cannot be added to another one. The contents are frozen once the batch is exported."

**Batch statuses** (`STATUS_LABEL`)
- "Draft" (neutral)
- "Exported" (warning)
- "Sent to IOT" (info)
- "Confirmed" (success)
- "Cancelled" (danger)

**Flow and dialogs**
1. **New batch**
   - Dialog "New cancellation batch": "All N Public SIMs that have been removed and are in no other batch go into a new draft. You can take SIMs out before exporting."
   - Button "Create draft batch". Toast "CB-… created with N SIMs", then the batch opens.
   - Error: "No Public SIM is waiting for a batch (only removed Public SIMs that are in no open batch can be added)."
2. **Batch dialog "Batch CB-…"** (wide; Close button)
   - Header: badge + pipe + "N SIMs · x GPS · y Dashcam · created … by X".
   - Dates: "Sent to IOT on …", "Cancellation confirmed on … (IOT reference …)".
   - SIM table: "SIM Card (ICCID)", "SIM No", "SIM", "Provider status" (Active/Inactive), "Last installed on" (asset + "removed <date>", or "Never installed"), and "Take out" (Draft only). Rows `[data-batch-sim]`.
   - Empty: "No SIMs in this batch."
   - Actions (manage only), by status:
     - Draft:
       - "Add waiting SIMs (N)"
       - "Export Excel (freezes the batch)". Toast "CB-… exported — its contents are now frozen".
       - "Cancel batch…"
       - "Take out" per SIM. Errors: "SIMs can be added only while the batch is a draft." / "No other Public SIM is waiting for a batch." / "The contents are frozen once the batch is exported."
     - Exported: "Download Excel again", "Mark as sent to IOT…", "Cancel batch…"
     - Sent to IOT: "Download Excel again", "Confirm cancellation…"
     - Confirmed: "Download Excel again"
3. **Export file:** "CB-… - Public SIMs for cancellation.xlsx", two sheets ("GPS SIMs", "Dashcam SIMs"), 7 columns each: #, SIM Card, SIM No, SIM Type (always "Public"), Service Profile (GPS/Dashcam), SIM Status (ACTIVE/INACTIVE), Activated sim card date.
   - The first export takes a snapshot; later downloads return the same rows.
   - Errors: "The batch has no SIMs." / "This batch was cancelled."
4. **"Mark CB-… as sent to IOT"**
   - Field "Sent on" (defaults to today); button "Mark as sent"; toast "CB-… sent to IOT".
   - Errors: "Export the batch first; the exported file is what IOT receives." / "The batch cannot be sent before it was exported".
5. **"Confirm cancellation of CB-…"**
   - Hint: "IOT has cancelled the N SIMs. The SIM status stays Public; the SIM list shows the confirmed batch."
   - Fields "Confirmed on" and "IOT reference (optional)" (maximum 80, placeholder "e.g. IOT-55102").
   - Button "Confirm cancellation"; toast "CB-… — cancellation confirmed".
   - Errors: "Only a batch sent to IOT can be confirmed." / "The confirmation cannot be before the batch was sent".
6. **"Cancel CB-…?"** (Draft or Exported only)
   - Hint: "The batch stays in the list as Cancelled and its SIMs can go into a new batch."
   - Field "Reason" (maximum 300, placeholder "e.g. Prepared by mistake").
   - Button "Cancel batch".
   - Errors: "Give the reason (at least 3 characters)." / "A batch that is <status> cannot be cancelled."
   - Toast: "CB-… cancelled — its SIMs are waiting for a batch again".

**"Cancelled before 4S-OMS" card** `[data-legacy-card]`
- Hidden until legacy data exists.
- Search "Search ICCID, SIM No or note"; select "GPS and Dashcam" / GPS / Dashcam; "Export" (`cancelled-sims-before-4s-oms-<date>.xlsx`).
- Columns: SIM, ICCID, SIM No, SIM Type, SIM Status, Activated, "Status (old workbook)".
- Paged. Empty: "No cancelled SIM matches."
- Footer: "SIMs cancelled before 4S-OMS, from the old Installations Tracking workbook. They are not in the SIM inventory and cannot be installed."

**View Only** (Approver, TGA Agent): the batch list and Open dialog only. There are no action buttons, no "Take out", and no New batch button. **Notable:** "Download Excel again" also needs manage, so View Only users cannot download a batch file. They can, however, export the legacy list.

---

## 18. Notifications

- Notifications are kept for 60 days. The bell lists the latest 30.
- Each notification has an audience permission, and read state is kept per user.

| Type | Audience | Title | Link |
|---|---|---|---|
| operation.submitted | `operations.approve` | "New operation to review: <op> · <category> · <asset>" | `approvals.html?tx=…` |
| operation.returned | `operations.approve` | "Returned to approval: TX-… · <asset>" | `approvals.html?tab=returned` |
| asset.bq_decision | `operations.approve` | "… matches N BQ FLEET records by chassis last 5 — choose the right one" | `approvals.html?tab=bq` |
| asset.bq_linked | `fms.confirm` | "… found in BQ FLEET and linked[ — Asset No. changed to …]" | `fms.html` |
| consumption.warnings | `consumption.view` | "SIM consumption <month>, week N: X SIMs at 100 % or more, Y at 80 % or more" | consumption page |

- Maintenance operations create no notification.
- **Unclear:** there is no notification for offline imports, WASL expiries or FMS waiting tasks. Those appear only as dashboard and sidebar counts.

---

## 19. Things the manual should not claim

- There is no global search in the top bar.
- There is no weight-sensor tab in Devices.
- "Offline Report" is the matrix name; the screen is "Offline GPS" / "Offline GPS devices".
- AI Lookup has no import preview. Its Template button is visible to View Only users.
- WASL form status is not a strict sequence.
- SIM Consumption has no template and no export.
- Approving maintenance is never needed.
- The Approvals sidebar badge ignores Awaiting BQ FLEET.
- "Import installation sheet" on Assets is controlled by `devices.manage`.

---

## 20. Administration pages (skipped; System Administrator only)

| Page | File | h1 | Permission |
|---|---|---|---|
| Home | index.html | "Welcome back …" | role system_administrator |
| Users & Roles | users.html | Users & Roles | `users.manage` |
| Technician List | technicians.html | Technician List | `technicians.manage` |
| Audit Log | audit.html | Audit Log | `audit.view` |
| Employees | employees.html | Employees | `employees.view` |
| Departments | departments.html | Departments & Projects | `settings.manage` |
| Google Sheets Sync | integrations.html | Google Sheets Sync | `integrations.manage` |
| Legacy Data | legacy.html | Legacy Data | `legacy.import` |

---

## Appendix A — screenshot automation selectors

**Global**
- Ready signal: `html[data-app-ready]`. Login never sets it, so wait for `[data-login-form]` there.
- Theme: `html[data-theme]`; sidebar state: `html[data-sidebar]`.
- Shell: `a.nav__item[data-nav-id]`, `.nav__count`, `[data-nav-toggle]`, `[data-nav-scrim]`, `[data-sidebar-user]`, `[data-topbar-title]`, `[data-env]`, `[data-theme-button]`, `[data-bell]`, `#bell-panel`, `[data-notification]`, `[data-user-menu]`, `#usermenu-panel`, `[data-theme-toggle]`, `[data-sign-out]`.
- Common: `dialog.dialog`, `.dialog__title`, `.form-error`, `[data-toast]`, `td.table__empty`, `.dropzone`.

**Per page**

| Page | Selectors |
|---|---|
| Dashboard | `[data-greeting]`, `[data-dept]`, `[data-installed]`, `[data-pending]`, `[data-attention]`, `.dash-tile[data-tile]`, `[data-offline]`, `[data-types]`, `[data-depts]`, `[data-stock]`, `[data-public]`, `[data-ranking]`, `[data-period]` |
| Approvals | `[data-status]`, `[data-search]`, `[data-queue]`, `.queue__item[data-tx]`, `[data-detail]`, `.photo-grid`, `[data-approve]`, `[data-reject]`, `.return-card[data-return]`, `[data-keep]`, `[data-reverse]`, `[data-bq-choose]`, `.pick[data-pick]` |
| FMS Updates | `[data-status]`, `[data-fms-row]`, `[data-fms]` |
| Duplicate Drivers | `[data-inspect]`, `[data-cancel-assignment]` |
| Operations | `.ops-filters [data-f]`, `[data-st]`, `[data-export]` |
| Assets | `tr[data-asset-row]`, `[data-export]`, `[data-import]` |
| Asset profile | `.profile-head`, `[data-change-department]`, `[data-assign-driver]`, `[data-device-card]`, `[data-asset-op]` |
| Devices | `[data-type]`, `[data-device-filters] [data-filter]`, `tr[data-device-row]`, `[data-export-menu]`, `[data-template]`, `[data-import]`, `[data-add]`, `[data-move]`, `[data-move-device]`, `[data-update-device]` |
| SIM Cards | `[data-update-status]` |
| WASL & TGA | `[data-tab]`, `[data-wasl]` |
| SIM Consumption | `[data-import]`, `[data-tab]`, `[data-panel]`, `[data-month]`, `[data-month-note]`, `[data-kpis]`, `[data-warn]`, `[data-warn-note]`, `[data-warn-row]`, `[data-week-chart]`, `[data-bands]`, `[data-month-chart]`, `[data-top-body]`, `[data-count-imports]`, `[data-import-row]`, `[data-empty-note]` |
| Cancellation Batches | `[data-new]`, `[data-new-label]`, `[data-stats]`, `[data-body]`, `[data-batch-row]`, `[data-open-batch]`, `[data-batch-sim]`, `[data-legacy-card]`, `[data-legacy-q]`, `[data-legacy-cat]`, `[data-legacy-export]` |

**Unclear:** SIM Cards, Offline GPS and AI Lookup tables may not carry row-level `data-*` attributes. Not every row selector was confirmed for those pages, so check before relying on them.

---

## Appendix B — personal data to blur in screenshots

**People**
- **Signed-in user:** display name and email in the user menu, the sidebar user block (narrow window) and the Dashboard greeting.
- **Users named in "by X" text:** Approvals ("Approved by X"), FMS ("FMS updated by X", "Triggered by"), Duplicate Drivers ("Assigned by"), Cancellation ("created … by X"), Consumption import history ("Uploaded"), Approvals "Recently linked" ("By"), PWAS "Removed by", Audit Log.
- **Technician names:** Dashboard ranking, Approvals queue/detail, Operations filters/summary/list, Asset history, the Assets export.
- **Drivers:** names and badges (Duplicate Drivers, Asset profile, AI Lookup driver tab, Assets search results); ID/Iqama and mobile (Asset profile masked unless `employees.personal`; **unmasked in the Assets Excel export**).
- **WASL drivers:** name, ID number (masked in the list, full in the edit dialog), date of birth, mobile, Iqama pictures; Istimara images and generated WASL forms.

**Vehicles and devices**
- **Vehicle identifiers:** plates (AR/EN), chassis numbers (full on the profile, last 5 in Approvals), Serial Registration No.
- **Device and SIM identifiers:** IMEI, serials, AI camera numbers, ICCID, MSISDN, IMSI. These appear on Devices, SIM Cards, Offline, Consumption, Cancellation, the Asset profile and Approvals.

**Images**
- Approval photos (`.photo-grid`).
- Offline "Proof picture" images (FMS screenshots).

**Not personal data (no blur needed):** asset door numbers (company asset identifiers), and department or project names.
