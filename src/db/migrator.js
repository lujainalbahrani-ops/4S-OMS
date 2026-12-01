"use strict";

/**
 * Plain-SQL migration runner with a schema_migrations tracking table.
 *
 * File rules (compatible with the DMS release-tool convention):
 *  - Name: NNN_description.sql (three digits, lowercase snake_case).
 *  - Optional leading "--" comment header, then the first statement is BEGIN;
 *  - The last statement is COMMIT;
 *  - No psql meta-commands (lines starting with a backslash).
 *
 * The runner strips the outer BEGIN/COMMIT and runs the body inside its own
 * transaction together with the schema_migrations insert, so a migration and
 * its tracking record are committed atomically or not at all.
 * Applied files are checksum-verified on every run to detect edits.
 */

const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");

const FILE_PATTERN = /^(\d{3})_([a-z0-9]+(?:_[a-z0-9]+)*)\.sql$/;
// Arbitrary constant key so two migration runs can never overlap.
const ADVISORY_LOCK_KEY = 732041;

class MigrationError extends Error {
  constructor(message, { file, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = "MigrationError";
    this.file = file;
  }
}

const CREATE_TRACKING_TABLE = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  name          text PRIMARY KEY,
  checksum      char(64) NOT NULL,
  applied_at    timestamptz NOT NULL DEFAULT now(),
  applied_by    text NOT NULL DEFAULT current_user,
  execution_ms  integer NOT NULL CHECK (execution_ms >= 0)
)`;

function checksum(content) {
  return crypto.createHash("sha256").update(content.replace(/\r\n/g, "\n"), "utf8").digest("hex");
}

/** Validate the wrapper format and return the SQL body without BEGIN/COMMIT. */
function extractBody(content, file) {
  const normalized = content.replace(/\r\n/g, "\n");
  if (/^\s*\\/m.test(normalized)) {
    throw new MigrationError(`${file}: psql meta-commands (lines starting with "\\") are not allowed`, { file });
  }
  const lines = normalized.split("\n");
  let i = 0;
  while (i < lines.length && (lines[i].trim() === "" || lines[i].trim().startsWith("--"))) i++;
  if (i >= lines.length || !/^BEGIN;\s*$/i.test(lines[i].trim())) {
    throw new MigrationError(`${file}: the first statement must be "BEGIN;" (after optional -- comments)`, { file });
  }
  let j = lines.length - 1;
  while (j > i && lines[j].trim() === "") j--;
  if (!/^COMMIT;\s*$/i.test(lines[j].trim())) {
    throw new MigrationError(`${file}: the last statement must be "COMMIT;"`, { file });
  }
  const body = lines.slice(i + 1, j).join("\n").trim();
  if (!body) throw new MigrationError(`${file}: migration body is empty`, { file });
  if (/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im.test(body)) {
    throw new MigrationError(`${file}: nested BEGIN/COMMIT/ROLLBACK statements are not allowed`, { file });
  }
  return body;
}

async function readMigrationFiles(migrationsDir) {
  const entries = await fs.readdir(migrationsDir);
  const files = [];
  const seenNumbers = new Map();
  for (const name of entries.sort()) {
    if (!name.endsWith(".sql")) continue;
    const match = FILE_PATTERN.exec(name);
    if (!match) throw new MigrationError(`Invalid migration file name "${name}" (expected NNN_description.sql)`, { file: name });
    if (seenNumbers.has(match[1])) {
      throw new MigrationError(`Duplicate migration number ${match[1]}: ${seenNumbers.get(match[1])} and ${name}`, { file: name });
    }
    seenNumbers.set(match[1], name);
    const content = await fs.readFile(path.join(migrationsDir, name), "utf8");
    files.push({ name, checksum: checksum(content), body: extractBody(content, name) });
  }
  return files;
}

async function ensureTrackingTable(client) {
  await client.query(CREATE_TRACKING_TABLE);
}

async function loadApplied(client) {
  const { rows } = await client.query(
    "SELECT name, checksum, applied_at, applied_by, execution_ms FROM schema_migrations ORDER BY name"
  );
  return rows;
}

function compare(files, applied) {
  const appliedByName = new Map(applied.map((r) => [r.name, r]));
  const fileNames = new Set(files.map((f) => f.name));
  const mismatched = files.filter((f) => appliedByName.has(f.name) && appliedByName.get(f.name).checksum.trim() !== f.checksum);
  const pending = files.filter((f) => !appliedByName.has(f.name));
  const missingFiles = applied.filter((r) => !fileNames.has(r.name)).map((r) => r.name);
  return { pending, mismatched, missingFiles };
}

/**
 * Report migration status without changing anything except creating the
 * tracking table if it does not yet exist (when createTable is true).
 */
async function status({ pool, migrationsDir, createTable = false }) {
  const files = await readMigrationFiles(migrationsDir);
  const client = await pool.connect();
  try {
    if (createTable) {
      await ensureTrackingTable(client);
    } else {
      const { rows } = await client.query("SELECT to_regclass('schema_migrations') AS t");
      if (!rows[0].t) {
        return { trackingTable: false, applied: [], pending: files.map((f) => f.name), mismatched: [], missingFiles: [] };
      }
    }
    const applied = await loadApplied(client);
    const { pending, mismatched, missingFiles } = compare(files, applied);
    return {
      trackingTable: true,
      applied: applied.map((r) => r.name),
      pending: pending.map((f) => f.name),
      mismatched: mismatched.map((f) => f.name),
      missingFiles,
    };
  } finally {
    client.release();
  }
}

/** Apply all pending migrations in order. Returns the names applied. */
async function migrateUp({ pool, migrationsDir, appliedBy = `${os.userInfo().username}@${os.hostname()}`, log = () => {} }) {
  const files = await readMigrationFiles(migrationsDir);
  const client = await pool.connect();
  const appliedNow = [];
  try {
    await client.query("SELECT pg_advisory_lock($1)", [ADVISORY_LOCK_KEY]);
    try {
      await ensureTrackingTable(client);
      const applied = await loadApplied(client);
      const { pending, mismatched, missingFiles } = compare(files, applied);
      if (mismatched.length) {
        throw new MigrationError(
          `Applied migration(s) changed on disk: ${mismatched.map((f) => f.name).join(", ")}. ` +
            "Never edit an applied migration; add a new one instead."
        );
      }
      if (missingFiles.length) {
        log(`warning: applied migrations not found on disk: ${missingFiles.join(", ")}`);
      }
      for (const file of pending) {
        const started = Date.now();
        try {
          await client.query("BEGIN");
          await client.query("SET LOCAL lock_timeout = '10s'");
          await client.query(file.body);
          await client.query(
            "INSERT INTO schema_migrations (name, checksum, applied_by, execution_ms) VALUES ($1, $2, $3, $4)",
            [file.name, file.checksum, appliedBy, Date.now() - started]
          );
          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK").catch(() => {});
          throw new MigrationError(`Migration ${file.name} failed and was rolled back: ${err.message}`, {
            file: file.name,
            cause: err,
          });
        }
        appliedNow.push(file.name);
        log(`applied ${file.name} (${Date.now() - started} ms)`);
      }
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [ADVISORY_LOCK_KEY]).catch(() => {});
    }
  } finally {
    client.release();
  }
  return appliedNow;
}

module.exports = { migrateUp, status, readMigrationFiles, extractBody, checksum, MigrationError, FILE_PATTERN };
