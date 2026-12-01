"use strict";

/**
 * Browser-test setup: bring the disposable *_test database up to date and
 * create (or refresh) a test System Administrator with a random password that
 * exists only for this run. The password is passed to the tests through
 * process.env and never written to disk.
 */
const crypto = require("node:crypto");

module.exports = async function globalSetup() {
  process.env.NODE_ENV = "test";
  process.env.LOG_LEVEL = "silent";
  const { getConfig } = require("../../src/config/env");
  const config = getConfig();
  if (!config.db.configured) {
    process.env.E2E_NO_DB = "1";
    return;
  }
  const db = require("../../src/config/db");
  const migrator = require("../../src/db/migrator");
  const { hashPassword } = require("../../src/auth/password");

  await migrator.migrateUp({ pool: db.getPool(), migrationsDir: config.paths.migrationsDir, appliedBy: "e2e" });
  const email = "e2e-admin@its.test";
  const password = "E2e-" + crypto.randomBytes(12).toString("base64url");
  const hash = await hashPassword(password);
  await db.withTransaction(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO users (email, display_name, password_hash)
       VALUES ($1, 'E2E Admin', $2)
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = true,
         must_change_password = false, failed_login_count = 0, locked_until = NULL, updated_at = now()
       RETURNING id`,
      [email, hash]
    );
    await c.query(
      "INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = 'system_administrator' ON CONFLICT DO NOTHING",
      [rows[0].id]
    );
  });
  await db.closePool();
  process.env.E2E_ADMIN_EMAIL = email;
  process.env.E2E_ADMIN_PASSWORD = password;
};
