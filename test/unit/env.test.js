"use strict";

require("../helpers/testEnv");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { buildConfig, ConfigError, PROJECT_ROOT } = require("../../src/config/env");

const LOCAL_DEV = "postgres://its_app:x@127.0.0.1:5432/its_dev";

test("development defaults bind to loopback and use a non-DMS port", () => {
  const c = buildConfig({ NODE_ENV: "development" });
  assert.equal(c.host, "127.0.0.1");
  assert.equal(c.port, 3100);
  assert.equal(c.db.configured, false);
  assert.equal(c.session.cookieSecure, false);
  assert.equal(c.technician.submissionEnabled, false, "technician surface must be disabled by default");
  assert.equal(c.session.secretEphemeral, true);
});

test("local database URLs are accepted in development", () => {
  for (const url of [LOCAL_DEV, "postgres://u:p@localhost/its_dev", "postgresql://u@[::1]:5432/its_dev", "postgres:///its_dev?host=/var/run/postgresql"]) {
    const c = buildConfig({ NODE_ENV: "development", DATABASE_URL: url });
    assert.equal(c.db.name, "its_dev", url);
  }
});

test("non-local database hosts are refused outside production", () => {
  for (const host of ["fleet.bqs-fleet.com", "10.0.0.5", "db.example.com"]) {
    assert.throws(
      () => buildConfig({ NODE_ENV: "development", DATABASE_URL: `postgres://u:p@${host}:5432/its_dev` }),
      (err) => err instanceof ConfigError && /not local/.test(err.message),
      host
    );
  }
});

test("DMS database names are always refused, even in production", () => {
  for (const env of ["development", "production"]) {
    assert.throws(
      () =>
        buildConfig({
          NODE_ENV: env,
          DATABASE_URL: "postgres://u:p@127.0.0.1:5432/bqs_db",
          SESSION_SECRET: "x".repeat(40),
          COOKIE_SECURE: "true",
        }),
      /DMS database/
    );
  }
  assert.throws(() => buildConfig({ NODE_ENV: "development", DATABASE_URL: "postgres://u@localhost/bqs_dev_lujain" }), /DMS/);
});

test("tests may only use a database whose name ends in _test", () => {
  assert.throws(() => buildConfig({ NODE_ENV: "test", TEST_DATABASE_URL: LOCAL_DEV }), /_test/);
  const c = buildConfig({ NODE_ENV: "test", TEST_DATABASE_URL: "postgres://u:p@127.0.0.1/its_test" });
  assert.equal(c.db.name, "its_test");
});

test("tests ignore DATABASE_URL and use only TEST_DATABASE_URL", () => {
  const c = buildConfig({ NODE_ENV: "test", DATABASE_URL: LOCAL_DEV });
  assert.equal(c.db.configured, false);
});

test("production fails closed on weak secrets and insecure cookies", () => {
  assert.throws(
    () => buildConfig({ NODE_ENV: "production", DATABASE_URL: "postgres://u:p@127.0.0.1/its_prod", SESSION_SECRET: "CHANGE_ME_GENERATE_A_LONG_RANDOM_VALUE_123" }),
    (err) => /SESSION_SECRET/.test(err.message)
  );
  assert.throws(
    () => buildConfig({ NODE_ENV: "production", DATABASE_URL: "postgres://u:p@127.0.0.1/its_prod", SESSION_SECRET: "s".repeat(48), COOKIE_SECURE: "false" }),
    /COOKIE_SECURE/
  );
  assert.throws(() => buildConfig({ NODE_ENV: "production", SESSION_SECRET: "s".repeat(48) }), /DATABASE_URL is required/);
});

test("upload storage may not live inside the public web root", () => {
  assert.throws(() => buildConfig({ NODE_ENV: "development", UPLOADS_ROOT: "./src/public/uploads" }), /UPLOADS_ROOT/);
  const c = buildConfig({ NODE_ENV: "development" });
  assert.equal(c.uploads.root, path.join(PROJECT_ROOT, "storage", "uploads"));
});

test("invalid numeric settings are rejected", () => {
  assert.throws(() => buildConfig({ NODE_ENV: "development", PORT: "abc" }), /PORT/);
  assert.throws(() => buildConfig({ NODE_ENV: "development", UPLOAD_MAX_FILE_MB: "0" }), /UPLOAD_MAX_FILE_MB/);
  assert.throws(() => buildConfig({ NODE_ENV: "staging" }), /NODE_ENV/);
});
