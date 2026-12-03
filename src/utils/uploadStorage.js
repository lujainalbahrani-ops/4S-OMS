"use strict";

/**
 * Upload helpers. Files are kept in the database (stored_files, migration 022; see
 * services/files.service.js) under a storage key "<category>/YYYY/MM/<uuid>.<ext>".
 * The only folder on disk is UPLOADS_ROOT/tmp for in-flight uploads (*.part), which are
 * removed as soon as the file is stored or refused. resolveContainedPath() is kept for the
 * one-time copy of files written to disk before migration 022 (scripts/files-to-db.js).
 */

const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const CATEGORY_PATTERN = /^[a-z][a-z0-9-]{1,40}$/;
const UPLOAD_CATEGORIES = Object.freeze(["operations", "offline", "wasl", "wasl-templates", "wasl-forms"]);

/**
 * Resolve a storage key to an absolute path, refusing anything that could
 * escape the root (absolute paths, "..", NUL bytes, backslashes).
 */
function resolveContainedPath(root, storageKey) {
  if (typeof storageKey !== "string" || !storageKey || storageKey.includes("\0") || storageKey.includes("\\")) {
    throw new Error("Invalid storage key");
  }
  if (path.posix.isAbsolute(storageKey) || path.win32.isAbsolute(storageKey)) throw new Error("Invalid storage key");
  const segments = storageKey.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) throw new Error("Invalid storage key");
  const absoluteRoot = path.resolve(root);
  const resolved = path.resolve(absoluteRoot, ...segments);
  if (!resolved.startsWith(absoluteRoot + path.sep)) throw new Error("Invalid storage key");
  return resolved;
}

/** Keep a display-only copy of the client's file name; it is never used as a path. */
function sanitizeOriginalName(name) {
  const base = String(name || "")
    .split(/[\\/]/)
    .pop()
    .normalize("NFC")
    // eslint-disable-next-line no-control-regex -- intentionally strip control characters
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "")
    .trim();
  return (base || "file").slice(0, 200);
}

function buildStorageKey(category, ext, now = new Date()) {
  if (!CATEGORY_PATTERN.test(category)) throw new Error(`Invalid upload category "${category}"`);
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${category}/${yyyy}/${mm}/${crypto.randomUUID()}${ext}`;
}

/** Only the temp folder for in-flight uploads lives on disk. */
async function ensureUploadDirectories(root) {
  await fs.mkdir(path.join(root, "tmp"), { recursive: true });
}

async function removeQuietly(file) {
  try {
    await fs.rm(file, { force: true });
  } catch {
    /* best effort cleanup */
  }
}

module.exports = {
  resolveContainedPath,
  sanitizeOriginalName,
  buildStorageKey,
  ensureUploadDirectories,
  removeQuietly,
  UPLOAD_CATEGORIES,
};
