# Local Development Setup

Everything in this guide runs on **your own computer only**. It never touches the DMS server, the DMS database or any company infrastructure. The application refuses to connect to a non-local database outside production, and always refuses DMS database names.

## 1. Required software

| Software | Version | Status on this workstation (26 Nov 2026) |
|---|---|---|
| Node.js | 20.19+ (DMS baseline 20.x; 24 LTS recommended) | Installed: **v26.13.0**, which works. Optionally install 20 or 24 to match the server. |
| npm | 10+ | Installed: 11.20.0 |
| PostgreSQL | **16** (DMS baseline) | **Not installed.** Required for database features and database tests. |
| Git | any recent | Installed, but **blocked by Application Control** (git.exe will not run) |
| Microsoft Edge | current | Installed. Used for browser tests because the Playwright Chromium download is blocked here. |

## 2. Install project dependencies

```powershell
npm install
```

## 3. Install PostgreSQL 16 locally

Choose **one** option. Both install a local server that only you use.

**Option A — winget** (may need administrator approval):

```powershell
winget search PostgreSQL
```

```powershell
winget install --id PostgreSQL.PostgreSQL.16 --source winget
```

**Option B — EDB installer:** download PostgreSQL 16 for Windows from postgresql.org → Download → Windows. During setup:

- Set a strong password for the `postgres` superuser and keep it to yourself (not in this project).
- Port: keep `5432`.
- Stack Builder: not needed.

**Keep it local-only.** After installing, open `C:\Program Files\PostgreSQL\16\data\postgresql.conf` and make sure it says:

```
listen_addresses = 'localhost'
```

Then restart the `postgresql-x64-16` service. The default `pg_hba.conf` only allows `127.0.0.1` and `::1`; leave it that way. If the installer added a Windows Firewall rule for port 5432, you can remove it: nothing outside this computer needs to reach the database.

## 4. Create the local databases

Open **SQL Shell (psql)** from the Start menu (or `"C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h 127.0.0.1`) and run the following, using a new local-only password:

```sql
CREATE ROLE its_app LOGIN PASSWORD 'choose-a-local-password';
CREATE DATABASE its_dev  OWNER its_app;
CREATE DATABASE its_test OWNER its_app;
```

- `its_dev` is your development database.
- `its_test` is disposable: tests create and drop throw-away schemas inside it. Its name **must** end in `_test`.
- Never reuse a DMS or production password here.

## 5. Configure the environment

```powershell
Copy-Item .env.example .env
```

Edit `.env`:

- `DATABASE_URL=postgres://its_app:<your local password>@127.0.0.1:5432/its_dev`
- `SESSION_SECRET=` a random value. Generate one with:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

For tests, create `.env.test`. Tests **never** read `.env`, so a development database can never be used by tests:

```
TEST_DATABASE_URL=postgres://its_app:<your local password>@127.0.0.1:5432/its_test
```

Both files are git-ignored. Never commit them.

## 6. Verify the database and run migrations

```powershell
npm run db:check
```

```powershell
npm run db:migrate
```

```powershell
npm run db:migrate:status
```

Expected: `db:check` prints `OK - connected to "its_dev"…`. `db:migrate` applies all migrations (`001_session_store.sql`, `002_access_control.sql`, …). `db:migrate:status` lists them as applied with nothing pending.

### Create your System Administrator account (once)

There are no default accounts. Create yours in a terminal; you type the password twice with hidden input (any password, not empty):

```powershell
npm run admin:create -- --email you@company.com --name "Your Name"
```

Add every other user afterwards from **Users & Roles** in the application; you choose each user's password when adding them (there are no password rules) and share it with them privately. **Reset password** on the same screen sets a new password you choose. Users can still change their own password from the user menu.

## 7. Start the application

```powershell
npm run dev
```

Open http://127.0.0.1:3100 — it redirects to the sign-in page. After signing in, the **System status** card on the home page should show API *Connected*, Database *Connected*, Migrations *Up to date*.

- `npm start` runs without auto-reload.
- Without a database the app still starts in development and the status card shows *Not configured*.
- The server listens on `127.0.0.1` only. Do not change `HOST` to `0.0.0.0`.
- Stop with `Ctrl+C`. The server shuts down gracefully and closes the database pool.

## 8. Run the checks

```powershell
npm run lint
```

```powershell
npm test
```

```powershell
$env:PW_CHANNEL="msedge"; npm run test:e2e
```

- `npm test` runs unit and integration tests. Database tests are **skipped** (with a message) when `TEST_DATABASE_URL` is not set.
- `test:e2e` starts its own server on `127.0.0.1:3199`. On this workstation use `PW_CHANNEL=msedge`, because downloading Playwright's Chromium is blocked. On other machines, `npx playwright install chromium` once, then `npm run test:e2e`.

## 9. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `npm.ps1 cannot be loaded because running scripts is disabled on this system` | Windows PowerShell's execution policy blocks the `npm` script. Type `npm.cmd` instead of `npm` (e.g. `npm.cmd run dev`); no setting needs to change. |
| `DATABASE_URL host "…" is not local` | Working as intended. Only `localhost`, `127.0.0.1` or `::1` are allowed in development. |
| `…looks like a DMS database` | Working as intended. Use `its_dev` / `its_test`. |
| `must end in "_test" when running tests` | Fix `TEST_DATABASE_URL` in `.env.test`. |
| `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL service is not running. Start `postgresql-x64-16` in Services. |
| `password authentication failed` | Password in `.env` does not match the `its_app` role. |
| `Applied migration(s) changed on disk` | An applied migration file was edited. Revert it and add a new numbered migration instead. |
| Playwright: `Failed to download Chrome for Testing` | Use `PW_CHANNEL=msedge`. |
