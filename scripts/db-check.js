#!/usr/bin/env node
"use strict";

/**
 * Verify the LOCAL development database connection: npm run db:check
 * Prints the server version and database name only (never credentials).
 */

const { getConfig } = require("../src/config/env");
const db = require("../src/config/db");

async function main() {
  const config = getConfig();
  if (!config.db.configured) {
    console.error("DATABASE_URL is not set. Copy .env.example to .env and configure your LOCAL database.");
    process.exit(2);
  }
  try {
    const { rows } = await db.query(
      "SELECT current_database() AS database, current_user AS db_user, current_setting('server_version') AS version"
    );
    const r = rows[0];
    console.log(`OK - connected to "${r.database}" as "${r.db_user}" on ${config.db.host} (PostgreSQL ${r.version})`);
    if (!/^16\./.test(r.version)) {
      console.log("Note: the DMS baseline is PostgreSQL 16; another major version may behave differently.");
    }
  } catch (err) {
    console.error(`FAILED - could not connect to the local database: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await db.closePool();
  }
}

main();
