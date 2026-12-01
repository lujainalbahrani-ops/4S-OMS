"use strict";

/**
 * Private local file storage helpers.
 *
 * Layout under UPLOADS_ROOT (never inside src/public, never served statically):
 *   tmp/                       in-flight uploads (*.part), removed on failure
 *   <category>/YYYY/MM/<uuid>.<ext>   committed files, e.g. operations/2026/11/...
 *
 * The database (Sprint 3+) stores only the relative storage key, the
 * sanitised original name, detected MIME type, size and SHA-256.
 */

const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const CATEGORY_PATTERN = /^[a-z][a-z0-9-]{1,40}$/;
const UPLOAD_CATEGORIES = Object.freeze(["operations"]);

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

async function ensureUploadDirectories(root) {
  await fs.mkdir(path.join(root, "tmp"), { recursive: true });
  for (const category of UPLOAD_CATEGORIES) await fs.mkdir(path.join(root, category), { recursive: true });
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
