"use strict";

/**
 * Shared PostgreSQL connection pool (node-postgres). Raw parameterised SQL only.
 *
 * The pool is created lazily so the application (and most tests) can start
 * without a database. The connection string has already passed the local-only
 * and DMS-name guards in env.js before it reaches this module.
 */

const { Pool } = require("pg");
const { getConfig } = require("./env");
const AppError = require("../utils/AppError");
const logger = require("../utils/logger");

let pool = null;

/**
 * Connection settings for DATABASE_SSL. When it is set, the URL's own sslmode / ssl parameters are
 * removed so they cannot override it (node-postgres lets the URL win).
 */
function connectionSettings(url, sslMode) {
  if (!sslMode) return { connectionString: url };
  const u = new URL(url);
  for (const k of ["sslmode", "ssl", "sslrootcert", "sslcert", "sslkey", "uselibpqcompat"]) u.searchParams.delete(k);
  return { connectionString: u.toString(), ssl: { rejectUnauthorized: sslMode === "verify" } };
}

function createPool(overrides = {}) {
  const { db } = getConfig();
  const p = new Pool({
    ...connectionSettings(overrides.connectionString || db.url, db.ssl),
    max: overrides.max || db.poolMax,
    idleTimeoutMillis: db.idleTimeoutMs,
    connectionTimeoutMillis: db.connectionTimeoutMs,
    application_name: "installations-tracking",
    ...(overrides.options ? { options: overrides.options } : {}),
  });
  // An idle client error must not crash the process; log it and let the pool replace the client.
  p.on("error", (err) => logger.error("db_pool_idle_client_error", { error: err }));
  return p;
}

function isConfigured() {
  return getConfig().db.configured;
}

function getPool() {
  if (!isConfigured()) {
    throw AppError.serviceUnavailable("Database is not configured", "DB_NOT_CONFIGURED");
  }
  if (!pool) pool = createPool();
  return pool;
}

function query(text, params) {
  return getPool().query(text, params);
}

/**
 * Run fn(client) inside BEGIN/COMMIT, rolling back on any error.
 * Business services will use this for atomic approval application.
 */
async function withTransaction(fn, { pool: p = getPool() } = {}) {
  const client = await p.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackErr) {
      logger.error("db_rollback_failed", { error: rollbackErr });
    }
    throw err;
  } finally {
    client.release();
  }
}

async function closePool() {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end();
  }
}

/**
 * Tests only: make the shared pool point at a pool of the test's own
 * throw-away schema (see test/helpers/isolatedDb.js). Refused outside tests.
 */
function setPoolForTesting(testPool) {
  if (!getConfig().isTest) throw new Error("setPoolForTesting is only available in tests");
  pool = testPool;
}

module.exports = { getPool, createPool, query, withTransaction, closePool, isConfigured, setPoolForTesting, connectionSettings };
