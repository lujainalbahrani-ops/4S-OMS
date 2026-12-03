#!/usr/bin/env node
"use strict";

/**
 * One-time copy of files written to disk before migration 022 into the database:
 *   npm run files:to-db
 * For every storage key recorded by the app (technician photos, offline proof pictures,
 * WASL templates, Iqama pictures, exported WASL forms) that is not yet in stored_files, the
 * file is read from UPLOADS_ROOT and stored. Every file is then verified by SHA-256: the disk
 * copy, the stored checksum and the bytes in the database must match. Files already copied are
 * skipped (and verified again), so it can be run again safely. Nothing on disk is deleted.
 * Finally the record -> file foreign keys (migration 023) are validated when no file is missing.
 * Prints counts only (no file names). Exit code 1 when a file is missing or does not match.
 */

const { getConfig } = require("../src/config/env");
const db = require("../src/config/db");
const maintenance = require("../src/services/fileMaintenance.service");

async function main() {
  const config = getConfig();
  if (!config.db.configured) {
    console.error("DATABASE_URL is not set.");
    process.exit(2);
  }
  let problem = false;
  try {
    for (const r of await maintenance.copyFromDisk(config.uploads.root)) {
      console.log(
        `${r.label}: ${r.recorded} recorded · ${r.copied} copied · ${r.already} already in the database · ` +
          `${r.verified} verified by checksum · ${r.mismatched} checksum mismatch · ${r.notInDatabase} not found anywhere`
      );
      if (r.mismatched || r.notInDatabase) problem = true;
    }
    console.log("Links between records and files:");
    for (const l of await maintenance.validateLinks()) console.log(`  ${l.label}: ${l.state}`);
    if (problem) {
      console.log("Some files did not match their checksum or were not found: nothing was deleted; check them before removing the old folders.");
      process.exitCode = 1;
    } else {
      console.log("All recorded files are in the database and match their checksums. Take a database backup before removing the old folders.");
    }
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await db.closePool();
  }
}

main();
