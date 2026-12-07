"use strict";

/**
 * Remove the demo dataset: drops schema its_manual (only that schema, only in the
 * disposable *_test database) and deletes the scratch uploads folder.
 *
 *   node user-manual/tools/manual-env/drop.js
 */

const ENV = require("./env");
const fs = require("node:fs");
const path = require("node:path");

async function main() {
  ENV.safeConfig(); // asserts NODE_ENV=test and a *_test database
  const db = require(path.join(ENV.PROJECT_ROOT, "src", "config", "db"));
  const pool = db.createPool({ max: 1 });
  try {
    await pool.query(`DROP SCHEMA IF EXISTS ${ENV.SCHEMA} CASCADE`);
  } finally {
    await pool.end();
  }
  fs.rmSync(ENV.UPLOADS_ROOT, { recursive: true, force: true });
  fs.rmSync(ENV.GOOGLE_FILE, { force: true });
  console.log(`Dropped schema ${ENV.SCHEMA} and removed the uploads folder.`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
