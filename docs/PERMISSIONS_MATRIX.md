# 4S-OMS — User types and permissions

Source: the "OMS ROLES & PERMISSIONS" sheet (3 Dec 2026), built in migration `021_user_types.sql`
and `src/auth/permissions.js` (`DEFAULT_ROLE_PERMISSIONS`). The server checks every permission;
the screens only show what the user may open or do. A test compares the database with the code
(`test/integration/access.test.js`), the sheet with the code screen by screen
(`test/unit/auth.test.js`), and every role through the real API (`test/integration/roles.test.js`).

## User types

| Role | In short |
|---|---|
| **System Administrator** | Everything, including the Administration section and Home (System status). Always has every permission. |
| **Admin** | Full Access to every screen except the Administration section. |
| **Approver** | Approves operations; Full Access to Operations, Devices, SIM Cards and the Offline Report; View Only elsewhere; no WASL & TGA or AI Lookup. |
| **Operator** | Confirms FMS updates (and may return operations to approval); edits asset department / project and drivers; View Only on Devices, SIM Cards, Offline Report, SIM Consumption. |
| **Viewer** | View Only on Dashboard, FMS Updates, Duplicate Drivers, Assets, Devices, SIM Cards, Offline Report, SIM Consumption. |
| **TGA Agent** | Full Access to WASL & TGA; View Only on every other operational screen, Approvals included (decision 7 Dec 2026). |

All six are built-in (cannot be deleted). The System Administrator may still change a role's permissions,
or grant one user extra permissions, under *Users & Roles*.

## Screens per role

Full = Full Access, View = View Only, — = no access (the screen is not in the menu and the server refuses it).

| Screen | Admin | Approver | Operator | Viewer | TGA Agent |
|---|---|---|---|---|---|
| Dashboard | Full | Full | Full | View | View |
| Approvals | Full | Full | — | — | View |
| FMS Updates | Full | View | Full | View | View |
| Duplicate Drivers | Full | View | Full | View | View |
| Operations | Full | Full | — | — | View |
| Assets | Full | View | Full | View | View |
| Devices | Full | Full | View | View | View |
| SIM Cards | Full | Full | View | View | View |
| Offline Report (Offline GPS) | Full | Full | View | View | View |
| AI Lookup | Full | — | — | — | View |
| WASL & TGA | Full | — | — | — | Full |
| SIM Consumption | Full | View | View | View | View |
| Cancellation Batches | Full | View | — | — | View |

Decisions behind the table:

- **Approver on Assets** is View Only (decision 3 Dec 2026), like Duplicate Drivers, so Approvers change no driver or department anywhere.
- **Dashboard and Operations** have nothing to edit, so Full Access and View Only are the same there. Correcting an operation stays System Administrator only.
- **Home** (System status, every module) is for the System Administrator only; every other role starts on the Dashboard.
- **Administration** (Users & Roles, Technician List, Audit Log, Employees, Departments, Google Sheets Sync, Legacy Data) and seeing full ID / Iqama and mobile numbers stay System Administrator only for every role.

## Permissions behind each screen

| Screen | View Only needs | Full Access adds | What Full Access allows |
|---|---|---|---|
| Dashboard | `dashboard.view` | — | — |
| Approvals | `approvals.view` (also `operations.view` for the list; migration 026) | `operations.approve` | Approve / reject; Returned by Operator: keep or reverse; Awaiting BQ FLEET: choose the record |
| FMS Updates | `fms.view` | `fms.confirm` (+ `operations.return`) | Confirm that the FMS was updated; Return to Approval |
| Duplicate Drivers | `assets.view` | `assets.manage` | Cancel a duplicate driver; assign drivers to assets with none |
| Operations | `operations.view` | — | Filters and Excel export (view) |
| Assets | `assets.view` | `assets.manage` | Change department / project and driver |
| Devices | `devices.view` | `devices.manage` | Add, import, change status and location, PWAS removal; import the installation sheet (Assets page) |
| SIM Cards | `sims.view` | `sims.manage` | Add, import, change status |
| Offline Report | `offline.view` | `offline.manage` | Import the offline report, close cases |
| AI Lookup | `lookup.view` | `lookup.run` | Import lookup files, confirm differences |
| WASL & TGA | `wasl.manage` | — | Everything on the screen (Full Access only), except deleting a WASL form: System Administrator only (for test or mistaken forms; audited as `wasl.form_deleted`) |
| SIM Consumption | `consumption.view` | `consumption.import` | Import the weekly file |
| Cancellation Batches | `cancellation.view` | `cancellation.manage` | Create, export, send, confirm and cancel batches |

`inventory.view` and `inventory.manage` no longer exist: migration 021 split them into the per-screen
permissions above and moved every existing grant to them.

## System Administrator only

These can never be given to anyone else (the database removes them from other roles, migration 005, and
`resolvePermissions()` ignores them for non-administrators):
`users.manage`, `technicians.manage`, `audit.view`, `employees.view`, `employees.manage`, `employees.import`,
`employees.personal`, `settings.manage`, `integrations.manage`, `legacy.import`, `operations.edit`.

## Notifications

| Notification | Who receives it |
|---|---|
| New operation submitted, operation returned, BQ FLEET decision | `operations.approve` |
| Asset linked to BQ FLEET (FMS update created) | `fms.confirm` |
| SIM consumption warnings after a weekly import | `consumption.view` |

## Decisions for production (3 Dec 2026)

- One System Administrator for now. If that account cannot sign in, another System Administrator is
  created with `npm run admin:create` (see `docs/REPLIT_DEPLOYMENT.md`, step 7).
- The technician form (no sign-in, through the shared technician link) is on in production. It is not a
  user permission: the link's key is the access control, and the System Administrator can replace the
  link at any time (Administration › Technician List).
