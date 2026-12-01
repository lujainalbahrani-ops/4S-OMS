-- 001_session_store.sql
-- Sprint 0 technical foundation.
--
-- Creates the PostgreSQL session store used by express-session +
-- connect-pg-simple for Operator and System Administrator logins
-- (Technical Architecture v0.2, section 6). No business tables are created here.
--
-- The schema_migrations tracking table is created by the migration runner
-- itself (src/db/migrator.js) so it exists before any migration runs.
BEGIN;

CREATE TABLE sessions (
  sid     varchar     NOT NULL,
  sess    json        NOT NULL,
  expire  timestamptz NOT NULL,
  CONSTRAINT sessions_pkey PRIMARY KEY (sid)
);

CREATE INDEX sessions_expire_idx ON sessions (expire);

COMMENT ON TABLE sessions IS 'Server-side admin/operator sessions (connect-pg-simple). Technicians never have sessions.';

COMMIT;
