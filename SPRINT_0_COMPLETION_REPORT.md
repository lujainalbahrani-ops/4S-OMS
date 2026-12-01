# Sprint 0 Completion Report

**Date:** 26 November 2026
**Location:** `C:\Users\Lujain Al-Bahrani\Documents\Installations Tracking System` (new, independent project; the folder held only the attachments before this sprint, and those were not modified)

## 1. Summary

The technical foundation is in place and **fully verified locally**. PostgreSQL 16.16 was installed on 1 Dec 2026 (listening on `localhost` only); the local database connection, the migration runner and every database test now run and pass (§5). Version control is in place too: the project is a Git repository (using GitHub Desktop's bundled Git, which runs under Smart App Control) and is published to the **private** GitHub repository `lujainalbahrani-ops/4S-OMS` (1 Dec 2026). **Sprint 0 is complete.**

No production server, production database, DMS repository or company infrastructure was accessed, discovered or modified. Nothing was published, pushed or deployed.

## 2. Definition of Done

| Criterion | Status |
|---|---|
| Independent project structure exists | ✅ Done |
| Backend starts locally | ✅ Verified (server test on 127.0.0.1; `node server.js` via the browser preview) |
| Frontend shell loads locally | ✅ Verified (Playwright desktop + mobile; visual check) |
| Local PostgreSQL connection works | ✅ Verified 1 Dec 2026: `npm run db:check` → connected to `its_dev` as `its_app` on 127.0.0.1 (PostgreSQL 16.16) |
| Migration mechanism works | ✅ Verified 1 Dec 2026: `001_session_store.sql` applied to `its_dev`, status shows nothing pending, re-run is a no-op; apply / rollback / checksum-drift tests pass against PostgreSQL |
| Security and error-handling foundations | ✅ Done and tested |
| Test framework configured | ✅ node:test + Supertest + Playwright + CI workflow |
| Initial tests pass or failures documented | ✅ 1 Dec 2026: 59 passed, 0 failed, 1 skipped by design (database suites now included); Playwright 7 passed, 1 skipped by design |
| README and technical documentation complete | ✅ Done |
| No production / DMS / company infrastructure touched | ✅ Confirmed |

## 3. What was implemented

**Backend**
- Express 5 app ([src/app.js](src/app.js)) and lifecycle ([src/server.js](src/server.js), [server.js](server.js)) with graceful shutdown (closes connections, drains the DB pool, 10 s force timeout).
- Configuration ([src/config/env.js](src/config/env.js)): one module for all variables. Loopback binding by default. **Local-only database guard** and **DMS-name refusal**. Test database must end in `_test`. Production fails closed.
- Structured JSON logger with secret redaction, request IDs, morgan access log with query strings redacted.
- Security: Helmet with strict CSP (no `unsafe-inline`), HSTS in production only, `X-Frame-Options: DENY`, explicit CORS allow-list, same-origin guard for state-changing requests, rate limiters (API, login, technician).
- Central error handler with the standard envelope; 5xx never leak internals; JSON 404 for the API, HTML 404 page for the frontend.
- Joi validation middleware; shared identifier schemas (Asset No., IMEI, ICCID kept as text).
- Health: `/api/health/live` and `/api/health/ready` (database plus migration state; 503 when not ready).

**Database**
- Lazy `pg` pool, `query()`, `withTransaction()` (for future atomic approvals).
- Migration runner ([src/db/migrator.js](src/db/migrator.js)): `schema_migrations` (name, SHA-256 checksum, applied_at, applied_by, execution_ms); DMS-compatible file format rules; advisory lock; each migration and its tracking row commit atomically; edited migrations are detected and block further runs.
- CLI: `npm run db:check`, `db:migrate`, `db:migrate:status`.
- Migration `001_session_store.sql`: `sessions` table only. No business tables.

**Authentication and authorization foundation**
- Session middleware (express-session + connect-pg-simple, `sessions` table), mounted only on `/api/auth` and `/api/admin`.
- `requireAuth`, `requirePermission(...)`, and a separate fail-closed `technicianSubmissionScope` (technicians are not users and get no session).
- Role and permission catalogue for System Administrator and Operator, with provisional defaults per Spec v0.4 (see SPRINT_0_REVIEW.md C-03). bcrypt (cost 12) password helpers.
- `GET /api/auth/me` only. **No login endpoint, no users and no default credentials exist.**

**File upload foundation**
- Streaming multipart middleware (busboy). Files stream to a private temp file while being hashed and size-limited, are checked by magic bytes against an allow-list, then moved to `operations/YYYY/MM/<uuid>.<ext>`. Random names; sanitised original name kept as metadata only; path containment checks; all files from a failed request are removed. Configurable size, count and types. Not mounted on any route yet.

**Frontend**
- Admin shell: light theme, design tokens, responsive sidebar with an off-canvas mobile menu, top bar, cards, badges. Navigation registry lists future modules with their planned sprint. Shared fetch client. Status card calling the health endpoints. 404 page and technician placeholder. No inline scripts or styles.

**Quality**
- ESLint 9 flat config (Node and browser profiles), Node test runner launcher, Supertest suites, Playwright suite (desktop + mobile), GitHub Actions workflow (Node 20 and 24, PostgreSQL 16 service, Playwright).

## 4. Files created

Nothing existing was modified. All of these are new:

```
.env.example  .gitignore  .nvmrc  package.json  package-lock.json  server.js
eslint.config.cjs  playwright.config.js  .claude/launch.json (local preview config)
.github/workflows/ci.yml
README.md  SPRINT_0_REVIEW.md  LOCAL_DEVELOPMENT_SETUP.md  PROJECT_STRUCTURE.md
DEPLOYMENT_PREPARATION.md  SPRINT_0_COMPLETION_REPORT.md
deploy/nginx/installations-tracking.conf.example  deploy/pm2/ecosystem.config.example.cjs
docs/README.md
scripts/db-check.js  scripts/migrate.js  scripts/run-tests.js
sql/migrations/001_session_store.sql  sql/seeds/README.md
src/app.js  src/server.js
src/auth/password.js  src/auth/permissions.js
src/config/db.js  src/config/env.js  src/config/session.js
src/controllers/auth.controller.js  src/controllers/health.controller.js
src/db/migrator.js
src/integrations/README.md  src/jobs/README.md
src/middleware/auth.js  errorHandler.js  rateLimiters.js  requestContext.js  requestLogger.js  security.js  uploads.js  validate.js
src/models/common.schemas.js
src/routes/index.js  auth.routes.js  health.routes.js
src/services/health.service.js
src/utils/AppError.js  fileSignatures.js  logger.js  uploadStorage.js
src/public/404.html  admin/index.html  admin/js/home.js  technician/index.html
src/public/shared/css/tokens.css  base.css  shell.css  pages.css
src/public/shared/js/api-client.js  nav-registry.js  shell.js  src/public/shared/img/favicon.svg
storage/uploads/.gitkeep
test/helpers/testEnv.js  test/helpers/fixtures.js
test/unit/env.test.js  migrator.test.js  auth.test.js  uploads-utils.test.js
test/integration/app.test.js  uploads.test.js  server.test.js  db.test.js  migrations.test.js
test/e2e/shell.spec.js
```

## 5. Tests executed and results (26 Nov 2026, Windows 11, Node 26.13.0)

| Check | Result |
|---|---|
| `npm run lint` | ✅ 0 errors, 0 warnings |
| `npm test` (unit + integration) | ✅ **51 passed, 0 failed**. 2 suites skipped: *local PostgreSQL connectivity* and *migration runner against PostgreSQL* (no `TEST_DATABASE_URL`, PostgreSQL not installed) |
| `npm run test:e2e` with `PW_CHANNEL=msedge` | ✅ **7 passed**, 1 skipped by design (mobile-menu test runs only in the mobile project) |
| Local-only guard, manual | ✅ `DATABASE_URL` with host `fleet.bqs-fleet.com` → refused as "not local"; database `bqs_db` → refused as a DMS database. Both refused while loading configuration, before any connection attempt |
| `npm audit` | ⚠️ Not run: the npm audit endpoint returned an error from this network |

What the passing tests cover: startup and graceful stop; health envelopes; readiness without a database; JSON/HTML 404s; malformed and oversized bodies; generic 500s; security headers and CSP; CORS allow and deny; cross-site mutation block; 401 on admin APIs; authenticated `/me`; technician surface disabled (503); rate limiting (429); private storage and dotfiles not served; config guards; migration file rules and checksums; permission defaults and grants; bcrypt; log redaction; upload acceptance, signature rejection, size and count limits, and cleanup.

**Re-run 1 Dec 2026 with PostgreSQL 16.16 installed:**

| Check | Result |
|---|---|
| `npm run lint` | ✅ 0 errors, 0 warnings |
| `npm run db:check` | ✅ connected to `its_dev` as `its_app` on 127.0.0.1 |
| `npm run db:migrate` / `db:migrate:status` / re-run | ✅ applied `001_session_store.sql` (6 ms); 1 applied, 0 pending; re-run "Database is up to date" |
| `npm test` | ✅ **59 passed, 0 failed**, 1 skipped by design (the no-database readiness case, covered by the database suite) |
| `npm run test:e2e` with `PW_CHANNEL=msedge` | ✅ 7 passed, 1 skipped by design |

Database tests now executed and passing: connectivity to the disposable `its_test` database, parameterised queries, `withTransaction` commit/rollback, readiness = ready, migration apply/record, idempotent re-run, failed-migration full rollback, checksum-drift detection.

Local setup done 1 Dec 2026: role `its_app` (random local-only password, stored only in the git-ignored `.env` / `.env.test`), databases `its_dev` and `its_test`; `listen_addresses = 'localhost'`, so the server accepts connections from this computer only.

## 6. Known limitations

- ~~PostgreSQL-dependent behaviour is unverified on this machine.~~ Resolved 1 Dec 2026 (§5).
- ~~No Git history.~~ Resolved 1 Dec 2026: `git init` inside the project folder (separate from the user-profile repository), first commit `7fca040`, pushed from GitHub Desktop to the private repository `lujainalbahrani-ops/4S-OMS`. The standalone `C:\Program Files\Git` is still blocked by Smart App Control; GitHub Desktop's bundled Git works. A `.gitattributes` keeps LF line endings so migration checksums never change on checkout.
- **Upload only through GitHub Desktop (or Git), never by dragging files onto github.com**: the website ignores `.gitignore`. A web upload on 1 Dec 2026 exposed `.env` / `.env.test`; the repository was deleted and recreated empty, and the database password and session secret were rotated.
- Local Node is 26; the server baseline is 20 (end-of-life). CI covers 20 and 24.
- Playwright's bundled Chromium cannot be downloaded here; local browser tests use Edge (`PW_CHANNEL=msedge`). CI uses Chromium.
- Permission defaults are provisional (SPRINT_0_REVIEW.md C-03).
- HEIC photos (iPhone default) are detected but not allowed by default (R-08).

## 7. Remaining prerequisites (your action)

1. ~~Install PostgreSQL 16 locally and create `its_app`, `its_dev`, `its_test`.~~ **Done 1 Dec 2026**, verified (§5).
2. ~~Git.~~ **Done 1 Dec 2026** — repository inside the project folder, published privately to GitHub (`lujainalbahrani-ops/4S-OMS`).
3. Optionally move `Installations_Tracking_Attachments/` outside the project folder (it contains employee personal data; it is git-ignored either way).
4. Confirm or answer the review items in SPRINT_0_REVIEW.md, at minimum before Sprint 1: **C-03** (Operator permissions), **D-03** (busboy), **C-06/C-07** (UUID keys, `installations.device_type`), **C-11** (legacy "Public" SIM type), and the Google Sheet details (R-09).

## 8. Recommended next sprint — Sprint 1: Security and master data

Per Blueprint §11, after the prerequisites above:

1. Migration 002: `roles`, `permissions`, `user_roles`, `users` (UUID PKs), `technicians`, `audit_logs` (append-only).
2. Login/logout with the login rate limiter and same-origin guard, session principal, per-request active-user check. A one-off **local** CLI to create the first System Administrator (no default credentials).
3. Users & Roles admin pages; Technician List management.
4. Migration 003: `assets`, `employees`, `sync_runs`. Google Sheets read-only sync framework (System Administrator only), with a fixture-based test double. No real Google connection until credentials and mapping are approved.
5. Audit logging service used by every state-changing action.
