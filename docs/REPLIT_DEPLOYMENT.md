# Publishing 4S-OMS on Replit

Prepared 3 Dec 2026. Follow the steps in order. Nothing in this repository connects to Replit by
itself: you import the code, set the secrets and press Publish.

## 0. Before you start (decisions and approvals)

- [x] **Company approval: received** (confirmed by the system owner, 3 Dec 2026). Replit is a public
  cloud outside the Bin Quraya network, with servers outside Saudi Arabia, and the app holds employee
  data (names, ID / Iqama numbers, mobiles) and fleet data; the approval covers loading real data there.
- [x] **Technician form: on in production** (decision 3 Dec 2026). Technicians submit without signing
  in, through the shared technician link / QR code (`TECHNICIAN_SUBMISSION_ENABLED=true`).
- [x] **System Administrator: one person for now** (decision 3 Dec 2026). If that account is ever locked
  out or its password forgotten, a second System Administrator can be created from the Replit Shell at
  any time (step 7, with another email address).
- [ ] **Address.** Replit's `….replit.app` address, or a company domain connected in Replit.

## What is already prepared in the code

| Item | Where |
|---|---|
| Replit setup: Node.js 20, build `npm ci --omit=dev`, start in production mode on `0.0.0.0:3100`, port 3100 published as 80 | `.replit` |
| The database is brought up to date before every start (the app refuses to start otherwise) | `npm run start:replit` |
| Files (photos, pictures, WASL files) are kept in the database, so nothing is lost when Replit replaces the disk; no Object Storage | `docs/FILE_STORAGE.md` |
| File check: files without a record, records without a file, checksum mismatches | `npm run files:check` |
| Health checks for the platform: `/api/health/live` (process) and `/api/health/ready` (database + migrations) | `src/routes/health.routes.js` |
| Settings check for Replit, reading the Secrets directly and never printing a value | `npm run preflight:replit` |
| First System Administrator in the production database, with the database address typed hidden | `npm run admin:create -- … --ask-database-url` |
| `DATABASE_SSL=no-verify` for Replit's production database certificate, if needed | `src/config/db.js` |

`NODE_ENV`, `HOST` and `PORT` are set by the `.replit` run command: do not add them as secrets.

## 1. Import the code

1. In Replit: **Create App → Import from GitHub**, and choose the private repository
   `lujainalbahrani-ops/4S-OMS`. You approve Replit's access to GitHub yourself.
2. In the Replit **Shell**, check the Node.js version: `node -v` must be **20.19 or newer**. Then
   install the packages: `npm ci`.

## 2. Add the database

Open the **Database** tool and create a PostgreSQL database. Replit sets `DATABASE_URL` for the
workspace. When you publish, Replit gives the published app its own production database with a
separate `DATABASE_URL` (shown under Publishing → Adjust settings → Production app secrets).

## 3. Secrets

Generate **new** values; never copy anything from the local `.env`. In the Replit Shell:

```
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

The first line is for `SESSION_SECRET`, the second (64 characters) for `INTEGRATION_SECRET_KEY`.
Add these in the **Secrets** tool (workspace) and in **Production app secrets** (Publishing →
Adjust settings). Use different values for the workspace and production.

| Secret | Value |
|---|---|
| `SESSION_SECRET` | the 96-character value generated above |
| `INTEGRATION_SECRET_KEY` | the 64-character value generated above (must differ from `SESSION_SECRET`) |
| `TRUST_PROXY` | `true` |
| `COOKIE_SECURE` | `true` |
| `APP_BASE_URL` | the app's https address, e.g. `https://<name>.replit.app` (set after the first publish shows it) |
| `SESSION_TTL_HOURS` | `12` |
| `SESSION_REMEMBER_DAYS` | `30` |
| `TECHNICIAN_SUBMISSION_ENABLED` | `true` (the technician form is on in production, decision 3 Dec 2026) |
| `LOG_LEVEL` | `info` |
| `DATABASE_SSL` | only if the app reports a certificate error when connecting: `no-verify` |
| `DB_POOL_MAX` | optional; database connections kept open by the app (default `10`, enough for this app on a Reserved VM) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `BQ_FLEET_SPREADSHEET_ID` | only for the BQ FLEET sync; the redirect address must be `<APP_BASE_URL>/api/admin/integrations/google/callback` and be added in Google Cloud (see `GOOGLE_SHEETS_SETUP.md`) |

## 4. Check the settings

In the Shell: `npm run preflight:replit`. It lists any problem by name only and never shows a value.
Fix every **ERROR**; the warning about the database owner is normal on Replit.

## 5. Try it in the workspace

Press **Run**. The database is brought up to date and the app starts; open it in the Webview. To sign
in here, create a test administrator for the workspace database first:
`npm run admin:create -- --email you@company.com --name "Your Name"` (password typed hidden).

## 6. Publish

1. Open **Publishing → Adjust settings** and choose **Reserved VM** as the deployment type (always on,
   so technicians' offline sending and reminders keep working).
2. Check that the build and run commands match `.replit`, and that every production secret is set.
3. **Publish.** On start, the production database is brought up to date automatically.
4. Put the published https address in `APP_BASE_URL` (production secrets) and publish again.

## 7. First System Administrator in production

In the Shell:

```
npm run admin:create -- --email you@company.com --name "Your Name" --ask-database-url
```

When asked, paste the **production** `DATABASE_URL` (Publishing → Adjust settings → Production app
secrets); it is typed hidden, used for this command only and never stored. Then type the password
twice. Use your own work email. Sign in at `<APP_BASE_URL>/admin/login.html` and add the other users
under **Users & Roles**, each with one of the six user types (`docs/PERMISSIONS_MATRIX.md`). You choose
each user's password (any password; there are no password rules) and share it with them privately; they can sign in at
once. **Reset password** there sets a new password you choose.

There is one System Administrator for now. **If you ever cannot sign in** (forgotten password, or the
account deactivated), run the same command with a second email address of yours: it creates another
System Administrator, who can then reset the first account under Users & Roles.

## 8. Load the real data (approved, step 0)

In this order: BQ FLEET sync (Google Sheets Sync) or the assets, then the device / SIM imports, the
installation sheet, the BQ EMP employee file, and finally the legacy workbook (Legacy Data). Then
create the technician link and QR code in **Administration → Technician List** and share it with the
technicians (links from the local copy do not work).

## Updating the published app later

1. Commit and push the change to GitHub as usual.
2. In Replit, pull the latest code (Git tool), then **Publish** again. New database updates run
   automatically on start.

## If something goes wrong

| What you see | What to do |
|---|---|
| The app stops at start with "Refusing to start in production" | A secret is missing or too short; run `npm run preflight:replit` |
| A certificate / SSL error when connecting to the database | Add the production secret `DATABASE_SSL=no-verify` and publish again |
| Sign-in works but you are signed out at once | `COOKIE_SECURE` and `TRUST_PROXY` must both be `true` |
| The technician link does not open | Check `APP_BASE_URL` and `TECHNICIAN_SUBMISSION_ENABLED`, then create the link again |
| Photos or WASL files are missing | Files written to a local disk are not on Replit; they are only in the database they were saved to |

## Backups

The database holds everything, including the files. Check Replit's backup options for the production
database, and keep your own copy regularly, run from a trusted computer and stored securely (never in
GitHub): `pg_dump --format=custom --file=4s-oms.dump "<production DATABASE_URL>"`. To check a backup,
restore it into an empty test database (`pg_restore --no-owner --dbname="<test DATABASE_URL>" 4s-oms.dump`)
and run `npm run files:check` against it. Details: `docs/FILE_STORAGE.md`.
