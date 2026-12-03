"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { checkEnv } = require("../../scripts/preflight");

/** Sprint 8: the production configuration pre-flight check (fictional values only). */
const good = () => ({
  NODE_ENV: "production",
  HOST: "127.0.0.1",
  PORT: "3140",
  TRUST_PROXY: "true",
  COOKIE_SECURE: "true",
  APP_BASE_URL: "https://oms.example.test",
  SESSION_SECRET: crypto.randomBytes(32).toString("hex"),
  DATABASE_URL: "postgres://oms_app:secret@127.0.0.1:5432/oms_prod",
  UPLOADS_ROOT: "/srv/4s-oms/shared/uploads",
  GOOGLE_CLIENT_ID: "client-id.apps.example.test",
  GOOGLE_CLIENT_SECRET: "client-secret",
  GOOGLE_REDIRECT_URI: "https://oms.example.test/api/admin/integrations/google/callback",
  INTEGRATION_SECRET_KEY: crypto.randomBytes(32).toString("hex"),
  BQ_FLEET_SPREADSHEET_ID: "sheet-id",
});

test("a complete production configuration passes", () => {
  const r = checkEnv(good());
  assert.deepEqual([r.ok, r.errors, r.warnings], [true, [], []]);
});

test("unsafe production settings are reported by name, never with their values", () => {
  const env = {
    ...good(),
    HOST: "0.0.0.0",
    TRUST_PROXY: "false",
    COOKIE_SECURE: "false",
    PORT: "3000",
    APP_BASE_URL: "http://oms.example.test",
    SESSION_SECRET: "CHANGE_ME",
    DATABASE_URL: "postgres://postgres:secret@db.example.test:5432/oms_dev",
    UPLOADS_ROOT: "storage/uploads",
    INTEGRATION_SECRET_KEY: "",
  };
  const r = checkEnv(env);
  assert.equal(r.ok, false);
  const text = r.errors.join("\n");
  for (const m of [/SESSION_SECRET must be at least 32/, /COOKIE_SECURE must be true/, /HOST must be 127\.0\.0\.1/, /TRUST_PROXY must be true/, /PORT is used by DMS/, /APP_BASE_URL must be the https/,
    /development or test database/, /least-privilege app role/, /UPLOADS_ROOT must be an absolute path/, /INTEGRATION_SECRET_KEY/]) assert.match(text, m);
  assert.ok(r.warnings.some((w) => /sslmode=require/.test(w)));
  assert.ok(!text.includes("secret@") && !text.includes("CHANGE_ME"));
});

test("development secrets and DMS databases are refused", () => {
  const env = good();
  const r = checkEnv(env, { devEnv: { SESSION_SECRET: env.SESSION_SECRET } });
  assert.match(r.errors.join("\n"), /SESSION_SECRET is the same as in the local development \.env/);
  const dms = checkEnv({ ...good(), DATABASE_URL: "postgres://oms_app:x@127.0.0.1:5432/bqs_dms" });
  assert.match(dms.errors.join("\n"), /looks like a DMS database/);
});
