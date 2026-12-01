"use strict";

const db = require("../config/db");
const migrator = require("../db/migrator");
const logger = require("../utils/logger");

const DB_CHECK_TIMEOUT_MS = 2_000;

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Readiness: database reachable and every migration applied.
 * Detailed errors are logged, never returned to the client.
 */
async function checkReadiness(config) {
  if (!db.isConfigured()) {
    return { ready: false, database: "not_configured", migrations: "unknown" };
  }
  try {
    await withTimeout(db.query("SELECT 1"), DB_CHECK_TIMEOUT_MS);
  } catch (err) {
    logger.warn("readiness_db_unavailable", { error: err.message });
    return { ready: false, database: "unavailable", migrations: "unknown" };
  }
  try {
    const s = await migrator.status({ pool: db.getPool(), migrationsDir: config.paths.migrationsDir });
    const upToDate = s.trackingTable && s.pending.length === 0 && s.mismatched.length === 0;
    return {
      ready: upToDate,
      database: "ok",
      migrations: upToDate ? "up_to_date" : s.mismatched.length ? "checksum_mismatch" : "pending",
      pendingMigrations: s.pending.length,
    };
  } catch (err) {
    logger.warn("readiness_migration_check_failed", { error: err.message });
    return { ready: false, database: "ok", migrations: "error" };
  }
}

module.exports = { checkReadiness };
