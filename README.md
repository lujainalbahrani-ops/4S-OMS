# 4S-OMS : Operations & Maintenance System

*(Formerly the Installations Tracking System; renamed 3 Dec 2026.)*

Bin Quraya's system for the installation lifecycle of **GPS devices, dashcams and their SIM cards** across fleet assets. It replaces the multi-sheet "Installations Tracking" workbook with one controlled application: separate device and SIM inventories, technician operation submissions with photos, administrator approval, assignment history, weekly SIM consumption imports, Public SIM cancellation batches, dashboards and audit.

> **Status: Sprint 1 built (local).**
> - Security: sign-in, Users & Roles, Technician List, Audit Log.
> - Master data: Assets with their profile, Departments, Employees (BQ EMP Excel import), Google Sheets Sync for BQ FLEET. See [SPRINT_1_PROGRESS.md](SPRINT_1_PROGRESS.md), the approved [data model](docs/DATA_MODEL.md) and [SPRINT_0_COMPLETION_REPORT.md](SPRINT_0_COMPLETION_REPORT.md).
>
> **Where it runs.** Development and testing happen on a local copy with fictional data. The live system is published on Replit by the system owner (since 4 Dec 2026; see [docs/REPLIT_DEPLOYMENT.md](docs/REPLIT_DEPLOYMENT.md)); the screens show **Live** there and **Local development** on a local copy. It has no access to company servers and is a separate application from DMS: own code, own database, own configuration.

## Technology

Node.js (20.19+; DMS baseline) · Express 5 · PostgreSQL 16 with raw parameterised SQL (`pg`) · Joi · express-session + connect-pg-simple · bcryptjs · Helmet · express-rate-limit · CORS · morgan + JSON logger · dotenv · busboy (multipart uploads) · static HTML / CSS / vanilla JS (no framework, no build step) · node:test · Supertest · Playwright · ESLint 9 · GitHub Actions.

## Design

The admin interface (desktop only; phones are for the technician app) uses the "Graphite & Ember" design: graphite sidebar, frosted top bar, Bin Quraya red with safety-orange accents, light and dark themes (user menu → Dark theme, remembered per browser). Tokens are in [src/public/shared/css/tokens.css](src/public/shared/css/tokens.css). Fonts (Fira Sans, Fira Code; SIL OFL) and icons (Lucide; ISC) are self-hosted because the Content-Security-Policy allows same-origin files only. Rebuild them after changing the lists in [scripts/build-assets.js](scripts/build-assets.js) with `npm run assets:build`.

## Quick start (local)

Full instructions, including installing PostgreSQL: [LOCAL_DEVELOPMENT_SETUP.md](LOCAL_DEVELOPMENT_SETUP.md).

```powershell
npm install
```

```powershell
Copy-Item .env.example .env
```

Edit `.env` (local `DATABASE_URL`, `SESSION_SECRET`), then:

```powershell
npm run db:check
```

```powershell
npm run db:migrate
```

Create your own System Administrator once (you type the password, hidden):

```powershell
npm run admin:create -- --email you@company.com --name "Your Name"
```

```powershell
npm run dev
```

Open http://127.0.0.1:3100 and sign in. There are no default accounts.

## Environment configuration

All settings are read in one place, [src/config/env.js](src/config/env.js). [.env.example](.env.example) lists every variable with placeholder values only. Important rules:

- `HOST` defaults to `127.0.0.1` (loopback only).
- Outside production, `DATABASE_URL` must point at a **local** server. Names that look like DMS databases (`bqs*`, `*dms*`) are always refused.
- Tests read only `.env.test` / `TEST_DATABASE_URL`, and the database name must end in `_test`.
- In production, the app refuses to start with a weak `SESSION_SECRET`, `COOKIE_SECURE=false`, no database, or pending migrations.
- `TECHNICIAN_SUBMISSION_ENABLED`: `false` by default locally; **on in production** (decision 3 Dec 2026), with the shared technician link as the access control.

## Database

- Migrations: `sql/migrations/NNN_description.sql`, each wrapped in `BEGIN; … COMMIT;`. Applied files are tracked in `schema_migrations` (name, SHA-256 checksum, applied_at, applied_by, duration). Editing an applied file is detected and blocks further migrations.
- `npm run db:migrate` applies pending migrations. `npm run db:migrate:status` shows the state. `npm run db:check` tests the connection.
- `001` creates the session store.
- `002` (Sprint 1) creates users, roles, permissions, the Technician List, the append-only audit log and settings.
- `003` (Sprint 1) creates departments, assets with their history and documents, employees, driver assignments, import batches, sync runs and the encrypted Google connection.
- The full plan is in [docs/DATA_MODEL.md](docs/DATA_MODEL.md).
- BQ FLEET is read from Google Sheets with your own Google account; see [docs/GOOGLE_SHEETS_SETUP.md](docs/GOOGLE_SHEETS_SETUP.md).
- `npm run admin:create -- --email … --name "…"` creates a System Administrator; the password is typed in the terminal with hidden input and is never taken from arguments, files or environment variables.

## Running the application

| Command | Purpose |
|---|---|
| `npm run dev` | Start with auto-reload (nodemon) |
| `npm start` | Start normally |
| `GET /api/health/live` | Liveness (process is up) |
| `GET /api/health/ready` | Readiness (database reachable, migrations up to date). 503 when not ready |

## Tests and checks

| Command | What runs |
|---|---|
| `npm run lint` | ESLint (Node and browser profiles) |
| `npm test` | Unit and integration tests (`node:test` + Supertest). Database suites skip without `TEST_DATABASE_URL` |
| `npm run test:e2e` | Playwright browser tests, desktop and mobile. Use `PW_CHANNEL=msedge` on this workstation |
| `npm run check` | Lint + tests |

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs lint and tests on Node 20 and 24 against a throw-away PostgreSQL 16 container, then the Playwright tests, on the private GitHub repository.

## Documentation

- [SPRINT_0_REVIEW.md](SPRINT_0_REVIEW.md): document review, decisions, conflicts, risks
- [LOCAL_DEVELOPMENT_SETUP.md](LOCAL_DEVELOPMENT_SETUP.md): software, PostgreSQL, environment, running and testing
- [PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md): folders and responsibilities
- [DEPLOYMENT_PREPARATION.md](DEPLOYMENT_PREPARATION.md): future deployment plan and templates (not executed)
- [SPRINT_0_COMPLETION_REPORT.md](SPRINT_0_COMPLETION_REPORT.md): what was delivered and what remains

## Data protection

The source workbook and documents in `Installations_Tracking_Attachments/` contain employee personal data. They are git-ignored and must never be committed, uploaded or used as test fixtures.
