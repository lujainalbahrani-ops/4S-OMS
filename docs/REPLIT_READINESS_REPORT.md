# 4S-OMS — PostgreSQL file storage and Replit readiness report

3 Dec 2026. Answer to the "PostgreSQL Storage & Replit Deployment Preparation" instructions. Everything was
built and tested on a local development computer only; nothing was deployed, and no Replit, production
server or production database was contacted. The system owner publishes on Replit.

## Summary

| Instruction | Result |
|---|---|
| 1. Files only in PostgreSQL (`bytea`, no Base64, no disk / Object Storage / S3) | Done. Table `stored_files`; static assets stay in the repository. |
| 2. Data integrity and migration | Done. Foreign keys from every record to its file, repeatable copy with SHA-256 verification, nothing deleted on disk, orphan / missing / checksum check. |
| 3. Performance | Done. No file bytes in lists, searches, dashboards or record details (tested: those requests do not query `stored_files`); bytes read only on open / download. Limits unchanged. |
| 4. Security | Done. Authentication, roles and permissions unchanged; file type checked by signature; every file route needs sign-in and the screen's permission; no IDOR (a photo only through its own operation); no public file URLs. |
| 5. Replit compatibility | Done. `DATABASE_URL`, `DATABASE_SSL`, `0.0.0.0` + `PORT`, `TRUST_PROXY` / `COOKIE_SECURE` behind HTTPS, `.replit`, health checks; files survive restarts and republishing; one `pg_dump` holds everything. |
| 6. Testing | Done; results below. |

## Design

- `stored_files` (migration 022): `storage_key` (primary key, format checked), `mime_type`, `size_bytes`,
  `sha256`, `content bytea` (stored out of line, no compression for images), `created_at`; checks that the
  size matches the bytes.
- Migration 023: foreign keys `ON DELETE RESTRICT` from `attachments.storage_key`,
  `offline_gps_cases.proof_storage_key`, `wasl_templates.storage_key`, `wasl_drivers.iqama_storage_key` and
  `wasl_forms.storage_key`, plus indexes on the two columns that had none. File names stay in the owning
  records (`attachments.original_name`, `wasl_templates.file_name`, `wasl_forms.file_name`), next to their
  business data. The keys are validated in the migration when no record points to a missing file (always on
  a new database such as Replit's); otherwise `npm run files:to-db` validates them after copying the files.
- Replacing an Iqama picture deletes the old one in the same transaction; the Istimara picture is deleted
  right after its export (it is inside the exported form). Refused uploads are deleted at once.
- Uploads stream through a temporary folder (`UPLOADS_ROOT/tmp`) for the size limit, checksum and signature
  check, then go into the database; the temporary file is always removed. This keeps memory use low; it is
  not storage.
- Memory: opening a file reads that one file (at most `UPLOAD_MAX_FILE_MB`, default 10 MB). Connection pool:
  `DB_POOL_MAX`, default 10.

Full description: `docs/FILE_STORAGE.md`.

## Changed files

Commit 15529d8 (files in the database): `sql/migrations/022_stored_files.sql`,
`src/services/files.service.js`, `src/middleware/uploads.js`, `src/utils/uploadStorage.js`,
`src/routes/{index,offlineLookup,technician,transactions,wasl}.routes.js`, `src/services/wasl.service.js`,
`scripts/files-to-db.js`, `docs/FILE_STORAGE.md`, `package.json`, `.env.example`, tests
(`uploads`, `technician`, `technicianOffline`, `wasl`).

Commit 8aecbe2 (Replit setup): `.replit`, `docs/REPLIT_DEPLOYMENT.md`, `src/config/db.js`,
`src/config/env.js`, `scripts/preflight.js`, `scripts/create-admin.js`, `package.json`, `.env.example`,
tests (`db-ssl`, `preflight`).

This change (links, checks, tests): `sql/migrations/023_stored_files_links.sql`,
`src/services/fileMaintenance.service.js` (new), `src/services/files.service.js`,
`src/services/wasl.service.js`, `scripts/files-to-db.js`, `scripts/files-check.js` (new), `package.json`,
`test/integration/fileStorage.test.js` (new), `test/integration/wasl.test.js`, `docs/FILE_STORAGE.md`,
`docs/REPLIT_DEPLOYMENT.md`, this report.

## Database migrations

| Migration | What it does |
|---|---|
| `022_stored_files.sql` | Creates `stored_files` (bytea, type, size, SHA-256, date). |
| `023_stored_files_links.sql` | Foreign keys from the five file columns to `stored_files`, two indexes, validation when complete. |

Migrations run automatically before every start (`npm run start:replit`); the app refuses to start with
pending migrations.

## Test results (local, 3 Dec 2026)

| Suite | Result |
|---|---|
| Unit + integration (`npm test`, real PostgreSQL 16, one throw-away schema per file) | 202 tests: 201 pass, 0 fail, 1 skipped (a no-database variant of the health test, covered by `db.test.js`) |
| Browser end to end (`npm run test:e2e`, Microsoft Edge) | 18 / 18 pass |
| Lint (`eslint src test scripts`) | clean |
| Production start like Replit (`NODE_ENV=production`, `HOST=0.0.0.0`, `npm run start:replit`, disposable test database) | started in about 1 s including migrations; `/api/health/live` 200; `/api/health/ready` 200 (database ok, migrations up to date); HSTS and CSP headers present; signed-out `/api/auth/me` and file request 401 |

What `test/integration/fileStorage.test.js` covers:

- **Upload:** files stored as `bytea` with type, size and checksum. **Preview / download:** returns the same bytes, private caching.
- **Lists, searches, record details:** no file bytes, no query on `stored_files`, small responses, answered in under 2 s; opening a file reads exactly one file.
- **Access:**
  - signed out: 401;
  - no permission: 403;
  - another operation's photo, unknown or invalid ids: 404;
  - a View Only role is allowed;
  - no public static path serves a file.
- **Links:**
  - foreign keys present and validated;
  - a file in use cannot be deleted;
  - a record cannot point to a missing file.
- **`files:check`:**
  - finds orphans and checksum mismatches;
  - `--delete-orphans` deletes only orphans older than one hour.
- **`files:to-db` on an old database:**
  - copies disk-only files;
  - verifies every checksum, and detects a disk copy that differs and a file that is lost;
  - repeatable with no duplicates;
  - deletes nothing on disk;
  - validates the key once complete.
- **Restart:** a new application process with a new connection pool serves the same files.
- **Backup and restore:**
  - `pg_dump` (custom format) of the database, then the schema is dropped and restored with `pg_restore`;
  - every file matches byte for byte;
  - foreign keys are restored;
  - the app serves the restored photo.
- **Replacement** (in `wasl.test.js`): replacing an Iqama picture, alone or while editing the driver, deletes the old picture; editing without a new picture keeps it.

## Required Replit Secrets (names only)

Required: `DATABASE_URL` (set by Replit's database), `SESSION_SECRET`, `INTEGRATION_SECRET_KEY`,
`TRUST_PROXY`, `COOKIE_SECURE`, `APP_BASE_URL`, `SESSION_TTL_HOURS`, `SESSION_REMEMBER_DAYS`,
`TECHNICIAN_SUBMISSION_ENABLED`, `LOG_LEVEL`.

Optional: `DATABASE_SSL`, `DB_POOL_MAX`, `PASSWORD_MIN_LENGTH`; for the BQ FLEET sync only:
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `BQ_FLEET_SPREADSHEET_ID`.
`NODE_ENV`, `HOST` and `PORT` are set by `.replit`; do not add them.

## Commands

| Step | Command |
|---|---|
| Install (Replit build) | `npm ci --omit=dev` (in the Shell for checks: `npm ci`) |
| Check the settings | `npm run preflight:replit` |
| Migrate + start (Run button and deployment) | `NODE_ENV=production HOST=0.0.0.0 PORT=3100 npm run start:replit` (already in `.replit`) |
| Migrate only / status | `npm run db:migrate` / `npm run db:migrate:status` |
| First System Administrator in production | `npm run admin:create -- --email <email> --name "<name>" --ask-database-url` |
| Check stored files | `npm run files:check` |
| Copy files from an old disk (not needed on a new Replit database) | `npm run files:to-db` |
| Backup | `pg_dump --format=custom --file=4s-oms.dump "<DATABASE_URL>"` (trusted computer; never commit it) |
| Restore (test) | `pg_restore --no-owner --dbname="<empty test DATABASE_URL>" 4s-oms.dump`, then `npm run files:check` |
| Deploy | Replit Publishing, deployment type **Reserved VM**; step by step in `docs/REPLIT_DEPLOYMENT.md` |

## Remaining blockers and security concerns

1. **Company approval (blocker for real data):** Replit is a public cloud with servers outside Saudi Arabia;
   the app holds employee data (names, ID / Iqama numbers, mobiles, Iqama pictures). IT and Legal approval
   (Personal Data Protection Law) is needed before real data is loaded.
2. **Backups:** confirm Replit's backup and point-in-time options for the production database, and keep a
   regular `pg_dump` copy stored securely. Backups contain employee data and pictures.
3. **One System Administrator for now** (owner's decision). If that account is lost, another is created with
   `npm run admin:create` from the Replit Shell.
4. **Technician link:** the technician form works without sign-in through the shared link (owner's decision);
   whoever has the link can submit, so replace the link if it is shared too widely.
5. **Database size:** files grow the database (photos about 0.1–3 MB each); watch Replit's database storage
   limit and run `npm run files:check` occasionally.
6. **Pushing to GitHub:** the system owner pushes the commits; nothing is pushed by the development tools.
