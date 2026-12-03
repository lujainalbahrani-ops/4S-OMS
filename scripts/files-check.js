#!/usr/bin/env node
"use strict";

/**
 * Check the files kept in the database:
 *   npm run files:check                     report only
 *   npm run files:check -- --delete-orphans delete files no record uses (older than 1 hour)
 * Reports counts only: files and size, files without a record (orphans), records whose file is
 * missing, and files whose bytes do not match their SHA-256. Also validates the record -> file
 * foreign keys when no file is missing. Exit code 1 when a file is missing or does not match.
 */

const { getConfig } = require("../src/config/env");
const db = require("../src/config/db");
const maintenance = require("../src/services/fileMaintenance.service");

const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;

async function main() {
  const config = getConfig();
  if (!config.db.configured) {
    console.error("DATABASE_URL is not set.");
    process.exit(2);
  }
  const deleteOrphans = process.argv.includes("--delete-orphans");
  try {
    const r = await maintenance.check({ deleteOrphans });
    console.log(`Stored files: ${r.files} (${mb(r.bytes)})`);
    console.log(`Files no record uses: ${r.orphans.count} (${mb(r.orphans.bytes)})${deleteOrphans ? ` · deleted: ${r.orphans.deleted}` : r.orphans.olderThanGrace ? " · remove with --delete-orphans" : ""}`);
    for (const m of r.missing) console.log(`Records without their file — ${m.label}: ${m.n}`);
    console.log(`Checksum mismatches: ${r.checksumMismatches}`);
    console.log("Links between records and files:");
    for (const l of await maintenance.validateLinks()) console.log(`  ${l.label}: ${l.state}`);
    if (r.checksumMismatches || r.missing.some((m) => m.n)) process.exitCode = 1;
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await db.closePool();
  }
}

main();
