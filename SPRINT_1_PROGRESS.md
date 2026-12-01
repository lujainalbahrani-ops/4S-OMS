# Sprint 1 — Progress

Sprint 1 = **Security and master data** (Data Model v0.3, §9). It is delivered in two parts.

| Part | Status |
|---|---|
| **1. Security** — users, roles, permissions, sign-in, Technician List, audit log | ✅ Done 1 Dec 2026 (local, tested) |
| **2. Master data** — departments, assets (+ department history, documents), employees, driver assignments, BQ FLEET / BQ EMP Google Sheets sync | ⏳ Waiting for the Google Sheet details (R-09) |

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
- **Temporary passwords:** new users and password resets get a one-time temporary password, shown once to the administrator, and must choose their own at the next sign-in. Until then every other admin API answers `PASSWORD_CHANGE_REQUIRED`.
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

## Part 2 — Master data (next)

Needed from you before it can connect to real data:

- **Google Sheet details for BQ FLEET and BQ EMP:** link, tab name, column headers, and a read-only service account approved by IT (R-09).
- **The user types and their permissions:** can be entered directly in Users & Roles, no code change needed.

Until the sheet details arrive, the sync can be built and tested with fictional data and connected later.
