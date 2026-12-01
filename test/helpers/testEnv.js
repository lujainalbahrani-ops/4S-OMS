"use strict";

/**
 * Load first in every test file. Forces test mode, silences logs and exposes
 * helpers for building configs and reaching the disposable test database.
 */

process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";

const { getConfig, buildConfig } = require("../../src/config/env");
const logger = require("../../src/utils/logger");

// Loads .env.test (if present) and validates TEST_DATABASE_URL against the guards.
const baseConfig = getConfig();
logger.setLevel("silent");

function makeConfig(overrides = {}) {
  return buildConfig({ ...process.env, NODE_ENV: "test", LOG_LEVEL: "silent", ...overrides });
}

const hasTestDatabase = baseConfig.db.configured;
const NO_DB_REASON =
  "TEST_DATABASE_URL is not set - database tests skipped (see LOCAL_DEVELOPMENT_SETUP.md, section 4)";

module.exports = { baseConfig, makeConfig, hasTestDatabase, NO_DB_REASON };
