"use strict";

const crypto = require("node:crypto");
const db = require("../config/db");
const AppError = require("../utils/AppError");
const { buildStorageKey } = require("../utils/uploadStorage");

/**
 * Private files kept in the database (table stored_files, migration 022; decision 3 Dec 2026),
 * so nothing depends on the server's disk: technician photos, offline-report proof pictures,
 * WASL templates, Iqama pictures and exported WASL forms. A file is addressed by its storage
 * key ("<category>/YYYY/MM/<uuid>.<ext>"), which the owning table records. Files are only ever
 * served through authenticated routes (send()).
 */

const MIME_BY_EXT = Object.freeze({
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
});

const sha256Of = (buffer) => crypto.createHash("sha256").update(buffer).digest("hex");

/** Store a file under an existing storage key. */
async function save({ storageKey, mimeType, buffer, sha256 }, client = db) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error("Cannot store an empty file");
  await client.query(
    "INSERT INTO stored_files (storage_key, mime_type, size_bytes, sha256, content) VALUES ($1, $2, $3, $4, $5)",
    [storageKey, mimeType, buffer.length, sha256 || sha256Of(buffer), buffer]
  );
  return storageKey;
}

/** Store a new file in a category (e.g. "wasl-forms", ".xlsx"); returns its storage key. */
async function saveNew(category, ext, buffer, client = db) {
  const storageKey = buildStorageKey(category, ext);
  await save({ storageKey, mimeType: MIME_BY_EXT[ext] || "application/octet-stream", buffer }, client);
  return storageKey;
}

/** { buffer, mimeType, sizeBytes } of a stored file; 404 when it does not exist. */
async function read(storageKey, notFoundMessage = "File not found") {
  const { rows } = await db.query("SELECT mime_type, size_bytes, content FROM stored_files WHERE storage_key = $1", [storageKey]);
  if (!rows[0]) throw AppError.notFound(notFoundMessage);
  return { buffer: rows[0].content, mimeType: rows[0].mime_type, sizeBytes: rows[0].size_bytes };
}

/** Delete files (best effort: used to clean up after a refused request). */
async function remove(storageKeys) {
  const keys = (storageKeys || []).filter(Boolean);
  if (!keys.length) return;
  try {
    await db.query("DELETE FROM stored_files WHERE storage_key = ANY($1::text[])", [keys]);
  } catch {
    /* best effort cleanup */
  }
}

/**
 * Delete files that their record no longer uses (a replaced picture), inside the caller's
 * transaction so the record change and the deletion happen together. Unlike remove(), errors
 * are not swallowed: the database refuses to delete a file that a record still points to.
 */
async function discard(client, storageKeys) {
  const keys = (storageKeys || []).filter(Boolean);
  if (keys.length) await client.query("DELETE FROM stored_files WHERE storage_key = ANY($1::text[])", [keys]);
}

/** Send a stored file. disposition: "inline" (pictures) or null when the caller sets its own header. */
function send(res, file, { cacheControl = "private, max-age=300", disposition = "inline" } = {}) {
  res.setHeader("Content-Type", file.mimeType);
  res.setHeader("Content-Length", String(file.buffer.length));
  res.setHeader("Cache-Control", cacheControl);
  if (disposition) res.setHeader("Content-Disposition", disposition);
  res.end(file.buffer);
}

module.exports = { save, saveNew, read, remove, discard, send, sha256Of, MIME_BY_EXT };
