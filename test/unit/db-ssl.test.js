"use strict";

require("../helpers/testEnv");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { connectionSettings } = require("../../src/config/db");

/** DATABASE_SSL (Replit production database): the setting wins over the address's own ssl parameters. */
test("without DATABASE_SSL the address is used as it is", () => {
  const url = "postgresql://u:p@db.example.test:5432/app?sslmode=require";
  assert.deepEqual(connectionSettings(url, null), { connectionString: url });
});

test("DATABASE_SSL=no-verify encrypts without checking the certificate, and removes sslmode from the address", () => {
  const s = connectionSettings("postgresql://u:p@db.example.test:5432/app?sslmode=require&application_name=x", "no-verify");
  assert.deepEqual(s.ssl, { rejectUnauthorized: false });
  assert.ok(!/sslmode/.test(s.connectionString));
  assert.match(s.connectionString, /application_name=x/);
});

test("DATABASE_SSL=verify encrypts and checks the certificate", () => {
  assert.deepEqual(connectionSettings("postgresql://u:p@db.example.test/app", "verify").ssl, { rejectUnauthorized: true });
});