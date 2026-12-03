# Sprint 1 — Progress

Sprint 1 = **Security and master data** (Data Model v0.3, §9). It is delivered in two parts.

| Part | Status |
|---|---|
| **1. Security** — users, roles, permissions, sign-in, Technician List, audit log | ✅ Done 1 Dec 2026 (local, tested) |
| **2. Master data** — departments, assets (+ department history, documents), employees, driver assignments, BQ FLEET Google Sheets sync, BQ EMP Excel import | ✅ Built and tested 1 Dec 2026 (local). Connecting the real BQ FLEET sheet waits on your Google setup (see below) |

## Part 1 — Security (done 1 Dec 2026)

### Database (migration `002_access_control.sql`)

| Table | Purpose |
|---|---|
| `permissions` | The 21 permission codes the route guards check (seeded; a test keeps it equal to `src/auth/permissions.js`) |
| `roles`, `role_permissions` | User types and their rights. Seeded: **System Administrator** (always every permission) and **Operator** (rights confirmed 30 Nov 2026, CR-7). New user types are new rows, created from the screen. |
| `users`, `user_roles`, `user_permissions` | Sign-in accounts, their roles and optional per-user extra rights |
| `technicians` | Technician List (names unique, case-insensitive; deactivated, never deleted) |
| `audit_logs` | Every change, sign-in and failed sign-in, with before/after. **Append-only**: UPDATE, DELETE and TRUNCATE are refused by triggers |
| `app_settings` | SIM allowances (10 MB / 10 GB), billing day (28), low-stock threshold (80), operation-card warning (30 days), truck age (20 years), sign-in lock policy (5 failures → 15 minutes) |

No user account is seeded.

### Application

- **Sign-in / sign-out** (`/api/auth/login`, `/logout`, `/me`, `/password`):
  - one generic message for every failure (unknown email, wrong password, locked, inactive);
  - temporary lock after 5 wrong passwords for 15 minutes; the counter restarts after a lock ends;
  - session id regenerated at sign-in; the session stores only the user id;
  - per-IP sign-in rate limit (20 per 15 minutes).
- **Rights checked on every request** from the database: deactivating a user, changing a role or removing a permission takes effect immediately. Deactivating a user or resetting their password signs them out everywhere.
- **Passwords set by the administrator** (changed 3 Dec 2026; previously a one-time temporary password): the System Administrator types the password when adding a user and when resetting one. The account works at once, with no forced change; the password is checked against the policy, stored only as a hash, and never returned, logged or audited. Accounts still flagged from the old flow must change their password at the next sign-in (`PASSWORD_CHANGE_REQUIRED`) until they do so or are reset.
- **Safeguards:** nobody can deactivate themselves or remove their own System Administrator role. The last active System Administrator cannot be deactivated or demoted. `integrations.manage` and `operations.edit` can never be given to anyone but the System Administrator. The System Administrator role cannot be edited. Built-in roles and roles in use cannot be deleted.
- **Screens:**
  - sign-in and change-password page;
  - **Users & Roles** (users tab and roles tab with permission checklists);
  - **Technician List**;
  - **Audit Log** (search, record type, date range, before → after, paging).
- **Shell:** redirects to sign-in when signed out and to change-password when required. The menu shows only modules the user may open; a page opened without permission shows a notice.
- **First System Administrator:** `npm run admin:create -- --email … --name "…"`. You type the password twice with hidden input, and it is never accepted from arguments, files or environment variables.

### Tests (1 Dec 2026)

| Check | Result |
|---|---|
| `npm run lint` | ✅ clean |
| `npm test` | ✅ **78 passed, 0 failed**, 1 skipped by design. 18 new access-control tests run against a real PostgreSQL schema with the real session store (each test file gets its own throw-away schema) |
| `npm run test:e2e` (Edge) | ✅ **13 passed**, 1 skipped by design (mobile-only test on desktop): sign-in redirect, wrong password, permitted menu, Users & Roles, Technician List → Audit Log, mobile menu, sign-out, 404 |

### Your next step

Create your own account in the development database:

```powershell
npm run admin:create -- --email you@company.com --name "Your Name"
```

Then run `npm run dev` and sign in at http://127.0.0.1:3100.

## Part 2 — Master data (built 1 Dec 2026)

Decisions behind it are in [SPRINT_0_REVIEW.md](SPRINT_0_REVIEW.md), "Master data sources":
- BQ FLEET is read with **your own Google account** (OAuth, read-only).
- BQ EMP is an **Excel import**.
- The "Registration" column is ignored.
- Plate No. is Arabic only.

### Database (migration `003_master_data.sql`)

| Table | Purpose |
|---|---|
| `departments` | Department / Project list. Seeded: 4S, Logistics, Facility, MGS Project, Jafurah Project, Ras Tanura Project, Yanbu Project. Made inactive, never deleted. |
| `assets` | BQ FLEET fields (read-only in the app, refreshed by the sync), `chassis_last5` computed by the database, the department / project, technician-added asset fields for Sprint 3 |
| `asset_department_history` | Every department change, with who and when |
| `asset_documents` | Registration · MVPI · Operation card: M, Y and the full expiry date from BQ FLEET |
| `asset_number_changes` | For Sprint 3 (technician-added asset linked to BQ FLEET) |
| `employees` | BQ EMP. ID number and mobile are personal data. Inactive / "not in latest file", never deleted |
| `driver_assignments` | One current driver per asset, full history; the same employee may drive several assets when chosen (CR-11) |
| `import_batches` | Every Excel import (file name, SHA-256, user, counts, rejected rows) |
| `sync_runs` | Every BQ FLEET sync, failures included |
| `integration_credentials` | The Google connection. Only the refresh token is kept, encrypted with AES-256-GCM (`INTEGRATION_SECRET_KEY`) |

New permissions:
- `employees.import`: import the BQ EMP file.
- `employees.personal`: see ID numbers and mobiles in full; otherwise they are masked.

Both are System Administrator only, like everything in the Administration section (decision 2 Dec 2026, migration `005`).

### Application

- **Assets** (`assets.view`):
  - The list has search (Asset No., plate, chassis, maker, driver) and filters for department, document expiry (30 days / expired) and BQ FLEET presence.
  - Summary figures: in BQ FLEET, without a department, expiring soon, expired, last sync.
- **Asset profile:**
  - BQ FLEET details, shown read-only.
  - Three expiry cards with a status shown as an icon and text (not colour alone).
  - Department / project and driver, each with a history timeline.
  - With `assets.manage`:
    - **Change** the department.
    - **Assign / change / remove** the driver.
    - If the employee already drives another asset, the system asks whether to **move** the driver or **keep both** (CR-11).
- **Employees** (`employees.view`):
  - Directory with search, active / inactive filter, and the assets each person drives.
  - With `employees.import`, **Import BQ EMP file** (drop or choose the .xlsx):
    - Rows are matched by badge; only the differences are applied.
    - Employees missing from the file become inactive.
    - Mobiles are normalised to `9665XXXXXXXX`.
    - Bad rows are listed with their row number.
    - The audit log records counts only, never names, IDs or mobiles.
    - The file itself is not stored.
- **Departments** (`settings.manage`): add, rename, make inactive.
- **Google Sheets Sync** (System Administrator):
  - Setup checklist, **Connect Google** / **Disconnect**, **Sync BQ FLEET now**, and the sync history with problem rows.
  - Safety rules:
    - An empty read, or one less than half the size of the current fleet, changes nothing and is recorded as failed.
    - Assets missing from BQ FLEET are marked "Not in BQ FLEET", never deleted.

### Tests (1 Dec 2026)

| Check | Result |
|---|---|
| `npm run lint` | ✅ clean |
| `npm test` | ✅ **99 passed, 0 failed**, 1 skipped by design. 21 new master-data tests run on fictional data, with Google faked locally so nothing leaves the machine |
| `npm run test:e2e` (Edge) | ✅ **8 passed** (2 new: the master-data screens open without errors; add a department) |
| Real BQ EMP file (parse only, counts only, not imported) | 6,668 valid rows, 0 rejected, 6,249 mobiles normalised, 5 unusual mobile formats flagged |

### Your next steps

1. Follow [docs/GOOGLE_SHEETS_SETUP.md](docs/GOOGLE_SHEETS_SETUP.md):
   - create the Google Cloud project and OAuth client;
   - put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`.
2. Restart with `npm.cmd run dev` and open **http://127.0.0.1:3100**. Use `127.0.0.1`, not `localhost`, so the Google redirect matches.
3. Go to **Google Sheets Sync → Connect Google**, sign in with the account that can open BQ FLEET, then **Sync BQ FLEET now**.
4. Go to **Employees → Import BQ EMP file** and choose `BQ EMP.xlsx`.

### Follow-up after the first real sync (2 Dec 2026)

Decisions are recorded in [SPRINT_0_REVIEW.md](SPRINT_0_REVIEW.md).

- **Expiry dates:**
  - The Gregorian date is used wherever it sits in its group.
  - A Hijri-only date is converted with the Umm al-Qura calendar (migration `004`: `expiry_hijri`, `date_source`).
  - Live sheet result: Registration 2,347 dates (1,791 converted from Hijri), MVPI 1,468, Operation Card 424.
  - 8 dates are unreadable in BQ FLEET itself.
- **English plate for WASL:**
  - Converted from the Arabic plate, letters reversed (checked against a real vehicle): `أ ب ح 1234` → `1234-JBA`.
  - All 2,354 real plates convert; the remaining placeholder cells ("ـــــ") are treated as empty.
- **Administration section:** System Administrator only (migration `005`). Operators keep the driver picker on the asset profile.
- **Screens follow the approved mockup:**
  - The Assets list has no expiry status and includes Export to Excel.
  - The asset profile has one Fleet details card with a documents table.

Tests: lint clean · `npm test` 104 passed, 0 failed · `npm run test:e2e` 8 passed.
