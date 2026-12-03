# 4S-OMS — Permissions matrix

Generated on 3 Dec 2026 (Sprint 8) from the `permissions` and `role_permissions` tables after migration 019, and from the sidebar (`src/public/shared/js/nav-registry.js`). The server checks every permission. The screens only show what the user may open.

- **System Administrator** has every permission.
- **Operator** defaults were confirmed on 30 Nov 2026 (CR-7). The System Administrator can change the Operator role, or grant permissions to one user, under *Users & Roles*.
- **System Administrator only:** these permissions can never be given to anyone else (decision 2 Dec 2026: everything under *Administration* is for the System Administrator only). The database removes them from other roles (migration 005), and `resolvePermissions()` ignores them for non-admins.
- User types are still to be defined (decision pending). Until then, everything that is not an Operator default stays with the System Administrator.
| Permission | What it allows | Screens (sidebar) | System Administrator | Operator (default) | Can be granted to an Operator |
|---|---|---|---|---|---|
| `assets.manage` | Edit app-managed asset fields: department / project and driver | — | Yes | Yes | Yes |
| `assets.view` | View assets | Operations › Duplicate Drivers<br>Fleet & Inventory › Assets | Yes | Yes | Yes |
| `audit.view` | View the audit log | Administration › Audit Log | Yes | No | No (System Administrator only) |
| `cancellation.manage` | Manage Public SIM cancellation batches | — | Yes | No | Yes |
| `consumption.import` | Import weekly SIM consumption files | — | Yes | No | Yes |
| `dashboard.view` | View the dashboard | Overview › Dashboard | Yes | Yes | Yes |
| `employees.import` | Import the BQ EMP employee file | — | Yes | No | No (System Administrator only) |
| `employees.manage` | Manage employee-related data in the app | — | Yes | No | No (System Administrator only) |
| `employees.personal` | See employees' ID numbers and mobile numbers | — | Yes | No | No (System Administrator only) |
| `employees.view` | View employees | Administration › Employees | Yes | No | No (System Administrator only) |
| `fms.confirm` | Confirm that a change was entered in the FMS | Operations › FMS Updates | Yes | Yes | Yes |
| `integrations.manage` | Manage the Google Sheets integration (System Administrator only) | Administration › Google Sheets Sync | Yes | No | No (System Administrator only) |
| `inventory.manage` | Add, import and update devices and SIM cards | — | Yes | No | Yes |
| `inventory.view` | View devices and SIM cards | Fleet & Inventory › Devices<br>Fleet & Inventory › SIM Cards<br>Fleet & Inventory › Offline GPS<br>SIM Management › SIM Consumption<br>SIM Management › Cancellation Batches | Yes | Yes | Yes |
| `legacy.import` | Legacy data: import the history kept in the old Installations Tracking workbook (go-live) | Administration › Legacy Data | Yes | No | No (System Administrator only) |
| `lookup.run` | AI Lookup: import Department / Driver lookup files and confirm the differences | Tools › AI Lookup | Yes | No | Yes |
| `operations.approve` | Approve or reject operations | Operations › Approvals | Yes | No | Yes |
| `operations.edit` | Correct an operation (System Administrator only, with a reason) | — | Yes | No | No (System Administrator only) |
| `operations.return` | Return an approved operation to the approver (CR-5) | — | Yes | Yes | Yes |
| `operations.submit` | Submit operations on behalf of a technician | — | Yes | Yes | Yes |
| `operations.view` | View operations and their history | Operations › Operations | Yes | Yes | Yes |
| `reports.view` | View reports | — | Yes | Yes | Yes |
| `settings.manage` | Change application settings | Administration › Departments | Yes | No | No (System Administrator only) |
| `technicians.manage` | Manage the Technician List | Administration › Technician List | Yes | No | No (System Administrator only) |
| `users.manage` | Manage users, roles and permissions | Administration › Users & Roles | Yes | No | No (System Administrator only) |
| `wasl.manage` | WASL & TGA: trucks, WASL forms, WASL drivers and the WASL template | Trucks › WASL & TGA | Yes | No | Yes |

## Actions inside screens

| Action | Permission |
|---|---|
| Change an asset's department / project or driver; cancel a duplicate driver | `assets.manage` |
| Add / import devices and SIM cards, change device status, import the offline report, close offline cases | `inventory.manage` |
| Import a weekly consumption file | `consumption.import` |
| Create, export, send and confirm cancellation batches | `cancellation.manage` |
| See employee ID / Iqama numbers and mobiles (not shown otherwise) | `employees.personal` |
| Return an approved operation to the approver | `operations.return` |
| Correct an approved operation (with a reason) | `operations.edit` |
| See the list of SIMs cancelled before 4S-OMS (Cancellation Batches page) | `inventory.view` |
| Import the old workbook (Legacy Data) | `legacy.import` |
| Technician form (no login) | Not a user permission: the separate technician submission scope, off in production until the access mechanism is approved |

## To decide before go-live

- [ ] User types besides System Administrator and Operator (e.g. Viewer, Approver, SIM team), and which of the grantable permissions each gets.
- [ ] Whether Operators get `operations.approve`, `wasl.manage`, `lookup.run`, `consumption.import` or `cancellation.manage`.
- [ ] Who holds the System Administrator role in production (at least two people, so access is not lost).
