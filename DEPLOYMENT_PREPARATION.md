# 4S-OMS — Deployment & Go-live Preparation (future — not executed)

> **Nothing in this document has been done.** There is no deployment, no server access, no DNS/TLS change and no PM2 or nginx change. Every step below needs **explicit approval from the server administrator** first, and then from you. The files in `deploy/` are drafts with placeholder values. None of them has been run.

Sprint 8 adds the following, all prepared and checked locally only:
- the release and backup script drafts;
- the production configuration pre-flight check (`npm run preflight`);
- the permissions matrix ([docs/PERMISSIONS_MATRIX.md](docs/PERMISSIONS_MATRIX.md));
- the go-live runbook with the legacy data import;
- a local security review.

## 1. Target architecture

```
Browser (admin desktop / technician phone)
        │ HTTPS 443  (new subdomain, own certificate)
        ▼
nginx — NEW site file, separate from fleet.bqs-fleet.com
        │ http://127.0.0.1:<approved port, e.g. 3140>
        ▼
PM2 app "4s-oms" (Node.js, single instance, own process)
        │                               │
        ▼                               ▼
PostgreSQL — NEW database           Private uploads root outside releases
(e.g. oms_prod), own roles          (e.g. /srv/4s-oms/shared/uploads)
```

It shares nothing with DMS except, if the administrator approves, the physical host and the PostgreSQL cluster. It needs its own:
- database and roles;
- PM2 process;
- nginx site and certificate;
- uploads root;
- backups and release tool.

(Technical Architecture v0.2 §1, §3; DMS audit §7.3.)

## 2. Decisions needed from the server administrator

| Item | Why |
|---|---|
| Approval to host on the existing DMS server, or a separate server | The DMS host is 4 vCPU / 7.8 GiB with past disk pressure (audit §4.1, §7.4) |
| Subdomain, DNS record and certificate | New nginx site and certbot certificate |
| Free local port (not 3000, 3002, 3018, 5001, 33000, 33010) | Avoid clashes with DMS and the other apps. The pre-flight check refuses these ports |
| PostgreSQL database and roles on the cluster | Separate `oms_prod`, with an owner role for migrations and a least-privilege app role |
| Node.js version | Node 20 is end-of-life since 30 Apr 2026. Recommend Node 24 LTS (the code supports 20+; developed and tested on a newer local Node) |
| Which PM2 daemon runs the app | DMS runs under root's PM2; a dedicated service user is preferable |
| Backup location, retention and off-server copy | Not identified for DMS (audit §3.6) |
| Disk quota for photo storage | Photos accumulate with no fixed count limit |

## 3. Server prerequisites (when approved)

- Ubuntu 24.04 LTS, nginx 1.24+, certbot, PM2, Node.js (approved version), PostgreSQL 16 client tools.
- A dedicated OS user (e.g. `oms`) owning `/srv/4s-oms/`, with:
  - `releases/<commit>/`: immutable checkouts. `current` is a symlink to the active release.
  - `shared/uploads/`: private uploads (mode 700), outside the release folders.
  - `shared/env/production.env`: the environment file (mode 600), never in Git. Template: [deploy/env/production.env.example](deploy/env/production.env.example).
  - `shared/backups/` and `shared/deployments/`: backups and release records.
- PostgreSQL roles following the DMS pattern:
  - `oms_ddl_owner`: owns the schema and is used only for migrations, through `MIGRATION_DATABASE_URL` in the release tool;
  - `oms_app`: LOGIN, DML only.

  Pool size ≤ 10 (audit §7.4).

## 4. Configuration templates and pre-flight check

| File | What it is |
|---|---|
| [deploy/nginx/4s-oms.conf.example](deploy/nginx/4s-oms.conf.example) | HTTP→HTTPS redirect, proxy to 127.0.0.1, 25 MB body limit, request buffering off for streamed uploads, no static serving of uploads |
| [deploy/pm2/ecosystem.config.example.cjs](deploy/pm2/ecosystem.config.example.cjs) | One fork-mode instance named `4s-oms`, memory restart limit, 15 s kill timeout for graceful shutdown |
| [deploy/env/production.env.example](deploy/env/production.env.example) | Every production variable, with placeholders |
| [deploy/release/4s-oms-release.sh.example](deploy/release/4s-oms-release.sh.example) | Release tool draft (§5) |
| [deploy/backup/4s-oms-backup.sh.example](deploy/backup/4s-oms-backup.sh.example) | Daily database and uploads backup draft (§6) |

**Pre-flight check.** Run `node scripts/preflight.js --env-file <file>` (or `npm run preflight -- --env-file <file>`). It reads the env file and checks it the way the app starts in production, plus the rules below. It never connects to anything and never prints a value. Exit code 1 means there are errors. The release tool runs it before migrations.

It refuses:
- placeholder values;
- a weak `SESSION_SECRET`, or `COOKIE_SECURE` off;
- `HOST` other than 127.0.0.1;
- `TRUST_PROXY` off;
- DMS ports;
- an http `APP_BASE_URL`;
- DMS, `_dev` or `_test` databases;
- the owner or superuser role in `DATABASE_URL`;
- an `UPLOADS_ROOT` that is relative or inside the release;
- Google settings without `INTEGRATION_SECRET_KEY`, or with a callback not on the app's address;
- secrets reused from the local development `.env`.

It warns about:
- a remote database without TLS;
- a pool above 10;
- debug logging;
- the technician form left on;
- the BQ FLEET sync not being configured.

Production environment (values chosen at deployment time, not here):

| Variable | Production value |
|---|---|
| `NODE_ENV` | `production` |
| `HOST` / `PORT` | `127.0.0.1` / approved port |
| `TRUST_PROXY` | `true` (behind nginx) |
| `COOKIE_SECURE` | `true` (required; startup fails otherwise) |
| `APP_BASE_URL` | `https://<approved subdomain>` |
| `SESSION_SECRET` | ≥ 32 random characters, not the development one (startup fails otherwise) |
| `DATABASE_URL` | `oms_app` role on `oms_prod` (DMS names are refused) |
| `MIGRATION_DATABASE_URL` | `oms_ddl_owner`, used only by the release tool |
| `UPLOADS_ROOT` | `/srv/4s-oms/shared/uploads` |
| `TECHNICIAN_SUBMISSION_ENABLED` | `true` (decision 3 Dec 2026: the technician form is on, through the shared technician link) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | A production OAuth client with the https callback on the subdomain (docs/GOOGLE_SHEETS_SETUP.md) |
| `INTEGRATION_SECRET_KEY` | 64 hex characters, different from the session secret |

## 5. Release procedure

Draft: [deploy/release/4s-oms-release.sh.example](deploy/release/4s-oms-release.sh.example). It is a dedicated release tool for this app only. **Never** use or modify `/usr/local/sbin/bqs-release`.

1. Accept only an exact 40-character commit that is on GitHub `main` with green CI.
2. Check free disk space. Then `pg_dump -Fc` the app database and verify the dump (`pg_restore --list`, SHA-256).
3. Check out the commit into `releases/<commit>` and run `npm ci --omit=dev`.
4. Run the pre-flight check on the production env file.
5. Run pending migrations as `oms_ddl_owner` (`lock_timeout=10s`). The runner refuses edited migrations.
6. Switch the `current` symlink and `pm2 reload 4s-oms` (this app only).
7. Check `GET /api/health/ready` through nginx. On failure, switch the code back automatically. The database stays as migrated, and the backup from step 2 is named in the log.
8. Record a deployment ID, commit, previous release, backup file and migration list. `rollback <id>` switches back to the previous release's code.

Migrations only add (tables, columns, permissions). Rolling back the code after a migration is safe for this project's migrations so far. A database restore is a separate, deliberate step (§6).

## 6. Backup and restore

Draft: [deploy/backup/4s-oms-backup.sh.example](deploy/backup/4s-oms-backup.sh.example). It runs daily as the app user. Each run:
1. dumps the database (`pg_dump -Fc`, verified, with a SHA-256);
2. (files are kept in the database since migration 022, so the dump already includes the photos, Iqama and proof pictures and WASL files; no separate archive is needed);
3. copies everything off the server;
4. keeps 14 days on the server.

Since migration 022 the database holds the files as well (docs/FILE_STORAGE.md): restoring the database restores them too.

**Restore (rehearse before go-live on a non-production machine):**
1. Stop the app: `pm2 stop 4s-oms`.
2. Check the files: `sha256sum -c db-<stamp>.dump.sha256 uploads-<stamp>.tar.gz.sha256`.
3. Restore into an empty database owned by `oms_ddl_owner`: `pg_restore --no-owner --role=oms_ddl_owner -d oms_prod db-<stamp>.dump`. Then re-grant DML to `oms_app`.
4. (No separate uploads restore: the files are in the database.)
5. Start the app and check `/api/health/ready`.
6. Sign in and open an asset with photos, an operation with a technician report, a WASL form and an offline proof picture.
7. Record the restore time and result in the go-live log.

## 7. Go-live runbook (order)

1. Server administrator approvals (§2) and the pre-deployment checklist (§9).
2. Create the database, roles, folders and env file. `npm run preflight -- --env-file …` must show no errors.
3. First release (§5). This creates the schema through all migrations (001–022).
4. Create the System Administrator account (`node scripts/create-admin.js`; one person for now, decision 3 Dec 2026; a second can be created the same way at any time).
5. Load the master data, in this order, each with its own exception report:
   1. Departments.
   2. BQ FLEET sync (Google connection).
   3. BQ EMP employees.
   4. Devices and SIM cards (inventory files).
   5. PWAS.
   6. The installation sheet.
6. **Legacy data** (*Administration › Legacy Data*):
   1. Choose the old Installations Tracking workbook and click **Check**.
   2. Download the exception report and review it. Then import the ticked parts: cancelled SIMs, blank installation dates, repetitive installations and, if wanted, the weekly consumption blocks whose figures run from the 28th.
   3. The import is safe to repeat: nothing is added twice or overwritten.
7. Reconcile with the business owner:
   - counts of assets, GPS / Dashcam installed, SIMs by status and drivers, compared with the old workbook;
   - every exception report signed off or fixed at the source.
8. Set the user types and permissions ([docs/PERMISSIONS_MATRIX.md](docs/PERMISSIONS_MATRIX.md)). Then create the Operator accounts.
9. Upload the WASL vendor template and add the WASL drivers.
10. Turn on the daily backup. Run the first backup and a restore rehearsal (§6).
11. Announce go-live. From then on, the old workbook is read-only and new work is entered only in 4S-OMS.

## 8. Security review (Sprint 8, local)

Checked locally on 3 Dec 2026. No external scan was run: `npm audit` contacts the registry and was not run. Run it, or an approved dependency scanner, from an approved machine before go-live.

| Area | Finding |
|---|---|
| Authentication | Sessions in PostgreSQL. Cookie `httpOnly`, `sameSite`, `secure` (required in production). bcrypt cost 12. Minimum password length 12. Login rate limit. Password change forced on first sign-in |
| Authorisation | Every admin router is behind the sign-in check, and every data route has a permission guard. Two routes are open to any signed-in user and return only their own data: the sidebar counts and the bell (counts only for what the user may open). Administration permissions are System-Administrator-only in code and in the database (migration 005, 019 for `legacy.import`) |
| Browser | Strict CSP: no inline scripts, styles or event handlers in any page (checked on all HTML files). HSTS in production. `no-referrer`. Same-origin check on every state-changing request |
| Input | SQL is parameterised. The only interpolated values are validated integers (paging) and fixed column lists. Excel uploads are checked by signature and size (20 MB at most). Pictures are checked by content (JPEG / PNG / WebP) and stored privately in the database (migration 022) under generated keys, served only to signed-in users |
| Personal data | Employee ID / Iqama numbers and mobiles need `employees.personal`. WASL driver IDs are masked in lists. Istimara pictures are deleted after the WASL form is built. Personal values are never written to logs or audit text by the import services. Real company files are git-ignored and never used as test fixtures |
| Secrets | `.env*` files are git-ignored. The Google token is encrypted at rest with `INTEGRATION_SECRET_KEY`. The pre-flight check refuses placeholders and reused development secrets |
| Production dependencies | bcryptjs, busboy, connect-pg-simple, cors, dotenv, express 5, express-rate-limit, express-session, fflate, helmet, joi, morgan, pg, read-excel-file. To scan before go-live (see above) |
| Audit | Every change is recorded in the append-only `audit_logs` (updates and deletes are blocked by triggers), including legacy imports (`legacy.imported`) |

**Open items before go-live**
- Lockout after repeated failed sign-ins, and MFA for System Administrators.
- Antivirus scanning of uploads (not present in DMS either).
- Log rotation (`pm2-logrotate`).
- Technician access: decided 3 Dec 2026 — the shared technician link (its key is the access control); the form is on in production.
- Technician offline mode: the phone keeps the asset and stock lists (no personal data) while the link is valid. Decide whether that is acceptable for the chosen access mechanism. Service workers need HTTPS, which is already planned.
- A dependency scan from an approved machine.

## 9. Pre-deployment checklist

- [ ] Server administrator approval in writing (host, port, subdomain, database, backups)
- [x] Technician access mechanism: the shared technician link; the technician form is on in production (decision 3 Dec 2026)
- [ ] Node.js version agreed
- [ ] CI green on `main` for the release commit
- [ ] `npm run preflight -- --env-file <production env>`: no errors
- [ ] Release tool written from the draft and rehearsed on a non-production machine (deploy, failed-health rollback, `rollback <id>`)
- [ ] Backup and restore rehearsed (§6), with the restore time recorded
- [ ] Legacy data import rehearsed on a copy, with the exception report reviewed by the business owner
- [x] User types and permissions agreed (migration 021); one System Administrator for now (decision 3 Dec 2026)
- [ ] Open security items (§8) decided
- [ ] UAT sign-off
