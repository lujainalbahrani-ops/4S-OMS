"use strict";

/**
 * A throw-away PostgreSQL schema per test file, inside the disposable *_test
 * database: all project migrations are applied to it and the application's
 * shared pool points at it for the duration of the file. Dropped afterwards,
 * so nothing is left behind (the append-only audit log included).
 */

const crypto = require("node:crypto");
const db = require("../../src/config/db");
const migrator = require("../../src/db/migrator");
const { baseConfig } = require("./testEnv");
const { hashPassword } = require("../../src/auth/password");

async function setupIsolatedDb() {
  const schema = `its_t_${crypto.randomBytes(5).toString("hex")}`;
  const admin = db.createPool({ max: 1 });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = db.createPool({ max: 5, options: `-c search_path=${schema}` });
  await migrator.migrateUp({ pool, migrationsDir: baseConfig.paths.migrationsDir, appliedBy: "test" });
  db.setPoolForTesting(pool);

  return {
    schema,
    pool,
    /** Insert a user directly (tests only). */
    async createUser({ email, displayName = email, password, roles = [], mustChangePassword = false, isActive = true }) {
      const hash = await hashPassword(password);
      const { rows } = await pool.query(
        "INSERT INTO users (email, display_name, password_hash, must_change_password, is_active) VALUES ($1, $2, $3, $4, $5) RETURNING id",
        [email, displayName, hash, mustChangePassword, isActive]
      );
      for (const code of roles) {
        await pool.query("INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = $2", [rows[0].id, code]);
      }
      return rows[0].id;
    },
    async teardown() {
      db.setPoolForTesting(null);
      await pool.end();
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
    },
  };
}

module.exports = { setupIsolatedDb };
