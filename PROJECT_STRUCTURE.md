# Project Structure

The layout follows the Implementation Blueprint v0.1 §2. Request flow: **routes → middleware → controllers → services → `pg` pool**.

```
Installations Tracking System/
├── server.js                    Process entry: start server, SIGINT/SIGTERM graceful shutdown
├── package.json                 Own dependencies and scripts (independent of DMS)
├── .env.example                 Placeholder-only environment template
├── eslint.config.cjs            ESLint flat config (Node CommonJS + browser script profiles)
├── playwright.config.js         Browser tests (desktop + mobile), local server on 127.0.0.1:3199
├── .github/workflows/ci.yml     CI: lint, tests on PostgreSQL 16 container, Playwright
├── src/
│   ├── app.js                   Express app: middleware order, API mount, static files, 404, errors
│   ├── server.js                HTTP server lifecycle: readiness check, listen, stop()
│   ├── config/
│   │   ├── env.js               All environment variables, defaults, local-only/DMS guards, production fail-closed
│   │   ├── db.js                Lazy pg Pool, query(), withTransaction(), closePool()
│   │   └── session.js           express-session + connect-pg-simple (admin/operator only)
│   ├── db/
│   │   └── migrator.js          Migration runner: format validation, checksums, advisory lock, atomic apply
│   ├── auth/
│   │   ├── permissions.js       Roles, access scopes, permission catalogue, provisional defaults
│   │   └── password.js          bcrypt (cost 12) hashing/verification and password policy
│   ├── middleware/
│   │   ├── requestContext.js    Request ID (X-Request-Id)
│   │   ├── requestLogger.js     morgan → structured JSON access log (query strings redacted)
│   │   ├── security.js          Helmet/CSP/HSTS, CORS allow-list, same-origin mutation guard
│   │   ├── rateLimiters.js      API, login and technician rate limiters
│   │   ├── auth.js              requireAuth, requirePermission, technicianSubmissionScope
│   │   ├── validate.js          Joi request validation
│   │   ├── uploads.js           Streaming multipart uploads (busboy) with signature checks and cleanup
│   │   └── errorHandler.js      404 handling and the central error envelope
│   ├── routes/
│   │   ├── index.js             /api mounting: health, auth, admin, technician
│   │   ├── health.routes.js     /api/health/live, /api/health/ready
│   │   └── auth.routes.js       /api/auth/me (login/logout in Sprint 1)
│   ├── controllers/             Thin HTTP handlers (health, auth)
│   ├── services/                Business rules and SQL (health readiness in Sprint 0)
│   ├── models/                  Joi request schemas: validators, not ORM entities
│   ├── integrations/            External connectors, e.g. googleSheets/ (Sprint 1)
│   ├── jobs/                    In-process background jobs with persisted run state (later)
│   ├── utils/
│   │   ├── logger.js            JSON-lines logger with recursive secret redaction
│   │   ├── AppError.js          Operational errors with HTTP status and stable code
│   │   ├── fileSignatures.js    Magic-byte file type detection
│   │   └── uploadStorage.js     Safe storage keys, path containment, name sanitising, directories
│   └── public/                  Static frontend (served by Express)
│       ├── 404.html
│       ├── admin/               Admin/Operator interface (index.html + js/)
│       ├── technician/          Technician mobile interface (placeholder until Sprint 3)
│       └── shared/              css/ (tokens, base, shell, pages), js/ (api-client, nav-registry, shell), img/
├── sql/
│   ├── migrations/              NNN_description.sql (001_session_store.sql)
│   └── seeds/                   Local/test reference data only (none yet)
├── scripts/
│   ├── migrate.js               npm run db:migrate / db:migrate:status
│   ├── db-check.js              npm run db:check
│   └── run-tests.js             Cross-version node:test launcher
├── storage/uploads/             Private upload root (git-ignored, never served statically)
│   ├── tmp/                     In-flight uploads; removed on failure
│   └── operations/YYYY/MM/      Committed operation photos (Sprint 3+)
├── deploy/                      Future deployment templates (NOT executed)
├── test/
│   ├── helpers/                 testEnv (forces test mode, DB guard), fixtures (synthetic files)
│   ├── unit/                    Config guards, migrator parsing, permissions, passwords, upload utilities
│   ├── integration/             HTTP app, uploads, server lifecycle, PostgreSQL, migrations
│   └── e2e/                     Playwright shell tests
└── docs/                        Further documentation (API, security, data migration) from Sprint 1
```

## Responsibilities and rules

| Layer | Responsibility | Rules |
|---|---|---|
| Routes | Map URL + method to a guard chain and a controller | One router file per module; every route declares its guards |
| Middleware | Cross-cutting concerns | Authorization is enforced here on the server; the UI only mirrors it |
| Controllers | Read the validated request, call a service, shape the response | No SQL, no business rules |
| Services | Business rules and SQL | Parameterised SQL only; multi-step writes use `withTransaction` |
| Models | Joi schemas | Business identifiers (Asset No., IMEI, ICCID) stay text, never numbers |
| Migrations | Schema changes | Never edit an applied file; add a new number |
| Public | Static pages | No inline scripts or styles (strict CSP); pages use the shared shell, tokens and API client |

## Where future modules go

Each Sprint 1+ module adds `routes/<module>.routes.js`, `controllers/<module>.controller.js`, `services/<module>.service.js`, `models/<module>.schemas.js`, a migration, tests and an admin page under `public/admin/`. It is mounted in `routes/index.js` under `/api/admin/<module>` (authenticated) or `/api/technician/...` (submission-only scope).

Response envelope: `{ success: true, data }` or `{ success: false, code, message, errors?, requestId }`.
