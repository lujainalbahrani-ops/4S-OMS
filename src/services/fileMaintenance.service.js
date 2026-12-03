"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const db = require("../config/db");
const fileStore = require("./files.service");
const { resolveContainedPath } = require("../utils/uploadStorage");
const { detectFileType } = require("../utils/fileSignatures");

/**
 * Maintenance of the files kept in the database (stored_files, migrations 022-023):
 *  - copyFromDisk(): one-time, repeatable copy of files written to disk before migration 022,
 *    each one verified by SHA-256 (disk file = stored checksum = bytes in the database);
 *  - check(): files without a record, records without a file, checksum mismatches, and
 *    (optionally) deleting files without a record;
 *  - validateLinks(): turns on the full check of the record -> file foreign keys once no
 *    record points to a missing file.
 * Results are counts only: no file names, keys or contents are returned.
 */

/** Every column that points to a stored file, with its foreign key (migration 023). */
const OWNERS = Object.freeze([
  { label: "technician photos", table: "attachments", column: "storage_key", mimeColumn: "mime_type", constraint: "attachments_stored_file_fk" },
  { label: "offline proof pictures", table: "offline_gps_cases", column: "proof_storage_key", mimeColumn: "proof_mime_type", constraint: "offline_gps_cases_proof_file_fk" },
  { label: "WASL templates", table: "wasl_templates", column: "storage_key", mimeColumn: null, constraint: "wasl_templates_stored_file_fk" },
  { label: "Iqama pictures", table: "wasl_drivers", column: "iqama_storage_key", mimeColumn: null, constraint: "wasl_drivers_iqama_file_fk" },
  { label: "WASL forms", table: "wasl_forms", column: "storage_key", mimeColumn: null, constraint: "wasl_forms_stored_file_fk" },
]);

/** Fixed identifiers only (never user input), so plain interpolation is safe here. */
const referencedBy = (alias) =>
  OWNERS.map((o) => `EXISTS (SELECT 1 FROM ${o.table} x WHERE x.${o.column} = ${alias}.storage_key)`).join(" OR ");

/** Stored checksum and the checksum of the bytes actually in the database. */
async function storedChecksums(storageKey, client = db) {
  const { rows } = await client.query(
    "SELECT sha256 AS stored, encode(sha256(content), 'hex') AS actual FROM stored_files WHERE storage_key = $1",
    [storageKey]
  );
  return rows[0] || null;
}

/**
 * Copy every recorded file still on disk (uploadsRoot) into the database. Files already in the
 * database are skipped, but their checksum is still compared with the disk copy. Nothing on disk
 * is deleted. Returns one line of counts per kind of file.
 */
async function copyFromDisk(uploadsRoot) {
  const results = [];
  for (const o of OWNERS) {
    const { rows } = await db.query(
      `SELECT DISTINCT ${o.column} AS key${o.mimeColumn ? `, ${o.mimeColumn} AS mime_type` : ", NULL AS mime_type"}
         FROM ${o.table} WHERE ${o.column} IS NOT NULL`
    );
    const r = { label: o.label, recorded: rows.length, copied: 0, already: 0, missingOnDisk: 0, verified: 0, mismatched: 0, notInDatabase: 0 };
    for (const row of rows) {
      let buffer = null;
      try {
        buffer = await fs.readFile(resolveContainedPath(uploadsRoot, row.key));
      } catch {
        buffer = null;
      }
      let sums = await storedChecksums(row.key);
      if (sums) {
        r.already += 1;
      } else if (buffer && buffer.length) {
        const ext = path.extname(row.key).toLowerCase();
        const detected = detectFileType(buffer.subarray(0, 64));
        const mimeType = row.mime_type || (detected && detected.mime) || fileStore.MIME_BY_EXT[ext] || "application/octet-stream";
        await fileStore.save({ storageKey: row.key, mimeType, buffer });
        r.copied += 1;
        sums = await storedChecksums(row.key);
      } else {
        r.notInDatabase += 1;
      }
      if (!buffer) r.missingOnDisk += 1;
      if (sums) {
        // Verified when the database bytes match their stored checksum and, if the disk copy
        // still exists, the disk copy too.
        const ok = sums.stored === sums.actual && (!buffer || fileStore.sha256Of(buffer) === sums.stored);
        if (ok) r.verified += 1;
        else r.mismatched += 1;
      }
    }
    results.push(r);
  }
  return results;
}

/** Validate every record -> file foreign key that is not yet validated and has no missing file. */
async function validateLinks() {
  const out = [];
  for (const o of OWNERS) {
    const con = (await db.query("SELECT convalidated FROM pg_constraint WHERE conname = $1 AND conrelid = to_regclass($2)", [o.constraint, o.table])).rows[0];
    if (!con) {
      out.push({ label: o.label, state: "no foreign key (run the migrations)" });
      continue;
    }
    if (con.convalidated) {
      out.push({ label: o.label, state: "checked" });
      continue;
    }
    const missing = (await db.query(
      `SELECT count(*)::int AS n FROM ${o.table} t WHERE t.${o.column} IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM stored_files s WHERE s.storage_key = t.${o.column})`
    )).rows[0].n;
    if (missing) {
      out.push({ label: o.label, state: `not validated: ${missing} record(s) without their file` });
      continue;
    }
    await db.query(`ALTER TABLE ${o.table} VALIDATE CONSTRAINT ${o.constraint}`);
    out.push({ label: o.label, state: "checked (validated now)" });
  }
  return out;
}

/**
 * Health of the stored files. With deleteOrphans, files that no record uses and that are older
 * than graceMinutes are deleted (the grace period protects uploads still being saved).
 */
async function check({ deleteOrphans = false, graceMinutes = 60 } = {}) {
  const totals = (await db.query("SELECT count(*)::int AS files, COALESCE(sum(size_bytes), 0)::bigint AS bytes FROM stored_files")).rows[0];
  const orphans = (await db.query(
    `SELECT count(*)::int AS n, COALESCE(sum(size_bytes), 0)::bigint AS bytes,
            count(*) FILTER (WHERE created_at < now() - make_interval(mins => $1))::int AS old
       FROM stored_files f WHERE NOT (${referencedBy("f")})`,
    [graceMinutes]
  )).rows[0];
  const missing = [];
  for (const o of OWNERS) {
    const n = (await db.query(
      `SELECT count(*)::int AS n FROM ${o.table} t WHERE t.${o.column} IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM stored_files s WHERE s.storage_key = t.${o.column})`
    )).rows[0].n;
    missing.push({ label: o.label, n });
  }
  const mismatched = (await db.query("SELECT count(*)::int AS n FROM stored_files WHERE sha256 <> encode(sha256(content), 'hex') OR octet_length(content) <> size_bytes")).rows[0].n;
  let deleted = 0;
  if (deleteOrphans) {
    const res = await db.query(
      `DELETE FROM stored_files f WHERE f.created_at < now() - make_interval(mins => $1) AND NOT (${referencedBy("f")})`,
      [graceMinutes]
    );
    deleted = res.rowCount;
  }
  return {
    files: totals.files,
    bytes: Number(totals.bytes),
    orphans: { count: orphans.n, bytes: Number(orphans.bytes), olderThanGrace: orphans.old, deleted },
    missing,
    checksumMismatches: mismatched,
  };
}

module.exports = { OWNERS, copyFromDisk, validateLinks, check };
