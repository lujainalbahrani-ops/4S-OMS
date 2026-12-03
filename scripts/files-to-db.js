#!/usr/bin/env node
"use strict";

/**
 * One-time copy of files written to disk before migration 022 into the database:
 *   npm run files:to-db
 * For every storage key recorded by the app (technician photos, offline proof pictures,
 * WASL templates, Iqama pictures, exported WASL forms) that is not yet in stored_files,
 * the file is read from UPLOADS_ROOT and stored. Files already copied are skipped, so it
 * can be run again safely. Nothing on disk is deleted; prints counts only (no file names).
 */

const fs = require("node:fs/promises");
const path = require("node:path");
const { getConfig } = require("../src/config/env");
const db = require("../src/config/db");
const fileStore = require("../src/services/files.service");
const { resolveContainedPath } = require("../src/utils/uploadStorage");
const { detectFileType } = require("../src/utils/fileSignatures");

const SOURCES = [
  ["technician photos", "SELECT storage_key AS key, mime_type FROM attachments"],
  ["offline proof pictures", "SELECT proof_storage_key AS key, proof_mime_type AS mime_type FROM offline_gps_cases WHERE proof_storage_key IS NOT NULL"],
  ["WASL templates", "SELECT storage_key AS key, NULL AS mime_type FROM wasl_templates"],
  ["Iqama pictures", "SELECT iqama_storage_key AS key, NULL AS mime_type FROM wasl_drivers WHERE iqama_storage_key IS NOT NULL"],
  ["WASL forms", "SELECT storage_key AS key, NULL AS mime_type FROM wasl_forms"],
];

async function main() {
  const config = getConfig();
  if (!config.db.configured) {
    console.error("DATABASE_URL is not set.");
    process.exit(2);
  }
  let failed = false;
  try {
    for (const [label, sql] of SOURCES) {
      const { rows } = await db.query(sql);
      const counts = { copied: 0, already: 0, missing: 0 };
      for (const r of rows) {
        if ((await db.query("SELECT 1 FROM stored_files WHERE storage_key = $1", [r.key])).rows.length) {
          counts.already += 1;
          continue;
        }
        let buffer;
        try {
          buffer = await fs.readFile(resolveContainedPath(config.uploads.root, r.key));
        } catch {
          counts.missing += 1;
          continue;
        }
        const ext = path.extname(r.key).toLowerCase();
        const detected = detectFileType(buffer.subarray(0, 64));
        const mimeType = r.mime_type || (detected && detected.mime) || fileStore.MIME_BY_EXT[ext] || "application/octet-stream";
        await fileStore.save({ storageKey: r.key, mimeType, buffer });
        counts.copied += 1;
      }
      console.log(`${label}: ${rows.length} recorded · ${counts.copied} copied · ${counts.already} already in the database · ${counts.missing} not found on disk`);
      if (counts.missing) failed = true;
    }
    if (failed) console.log("Some files were not found on disk: their records stay, but those files cannot be shown.");
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await db.closePool();
  }
}

main();
