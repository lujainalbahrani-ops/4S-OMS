"use strict";

/**
 * Streaming multipart/form-data upload middleware (busboy).
 *
 * Replaces the DMS base64-in-JSON pattern: files stream to a private temp file
 * (UPLOADS_ROOT/tmp) while being hashed and size-limited, are type-checked by
 * magic bytes, then stored in the database (stored_files, migration 022) and the
 * temp file is removed. Only one file at a time is read into memory.
 *
 * On success:
 *   req.body          text fields
 *   req.uploadedFiles [{ fieldName, originalName, storageKey, mimeType, sizeBytes, sha256 }]
 * On any failure every file stored by the request is deleted again. A route whose own
 * work fails afterwards removes them with files.service remove().
 */

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const busboy = require("busboy");
const AppError = require("../utils/AppError");
const { detectFileType, SNIFF_BYTES } = require("../utils/fileSignatures");
const { buildStorageKey, sanitizeOriginalName, removeQuietly } = require("../utils/uploadStorage");
const fileStore = require("../services/files.service");

const MAX_FIELDS = 50;
const MAX_FIELD_BYTES = 64 * 1024;

/** Pass-through stream that hashes, counts and captures the first bytes. */
function createInspector() {
  const hash = crypto.createHash("sha256");
  const head = [];
  let headLength = 0;
  let size = 0;
  const stream = new Transform({
    transform(chunk, enc, cb) {
      hash.update(chunk);
      size += chunk.length;
      if (headLength < SNIFF_BYTES) {
        head.push(chunk.subarray(0, SNIFF_BYTES - headLength));
        headLength += Math.min(chunk.length, SNIFF_BYTES - headLength);
      }
      cb(null, chunk);
    },
  });
  return {
    stream,
    result: () => ({ sha256: hash.digest("hex"), size, head: Buffer.concat(head) }),
  };
}

function createUploadMiddleware(config, options = {}) {
  const {
    category = "operations",
    fieldName = null, // restrict files to one form field; null = any
    maxFileBytes = config.uploads.maxFileBytes,
    maxFiles = config.uploads.maxFilesPerRequest,
    allowedTypes = config.uploads.allowedTypes,
    minFiles = 1,
  } = options;
  const allowed = new Set(allowedTypes);
  const tmpDir = path.join(config.uploads.root, "tmp");

  return function uploadMiddleware(req, res, next) {
    if (!req.is("multipart/form-data")) {
      return next(AppError.unsupportedMediaType("Expected multipart/form-data"));
    }

    let parser;
    try {
      parser = busboy({
        headers: req.headers,
        limits: { fileSize: maxFileBytes, files: maxFiles, fields: MAX_FIELDS, fieldSize: MAX_FIELD_BYTES, parts: maxFiles + MAX_FIELDS },
        defParamCharset: "utf8",
      });
    } catch {
      return next(AppError.badRequest("Malformed multipart request"));
    }

    const fields = {};
    const pending = [];
    const tempFiles = new Set();
    const storedKeys = new Set();
    let failure = null;
    let finished = false;

    const fail = (err) => {
      if (!failure) failure = err;
    };

    const finish = async () => {
      if (finished) return;
      finished = true;
      const results = await Promise.allSettled(pending);
      const files = results.filter((r) => r.status === "fulfilled" && r.value).map((r) => r.value);
      if (!failure && files.length < minFiles) failure = AppError.badRequest("No file was uploaded");
      if (failure) {
        await Promise.all([...tempFiles].map(removeQuietly));
        await fileStore.remove([...storedKeys]);
        // Drain the rest of the request so the client receives the error response.
        req.unpipe(parser);
        req.resume();
        return next(failure);
      }
      req.body = fields;
      req.uploadedFiles = files;
      return next();
    };

    parser.on("field", (name, value, info) => {
      if (info.nameTruncated || info.valueTruncated) return fail(AppError.payloadTooLarge("A form field is too large", "FIELD_TOO_LARGE"));
      if (name === "__proto__" || name === "constructor" || name === "prototype") return undefined;
      fields[name] = value;
      return undefined;
    });

    parser.on("file", (name, file, info) => {
      if (failure || (fieldName && name !== fieldName)) {
        if (!failure) fail(AppError.badRequest(`Unexpected file field "${name}"`));
        file.resume();
        return;
      }
      const tempPath = path.join(tmpDir, `${crypto.randomUUID()}.part`);
      tempFiles.add(tempPath);
      let truncated = false;
      file.on("limit", () => {
        truncated = true;
      });
      const inspector = createInspector();

      pending.push(
        (async () => {
          try {
            await pipeline(file, inspector.stream, fs.createWriteStream(tempPath, { flags: "wx", mode: 0o600 }));
          } catch (err) {
            fail(new AppError(400, "UPLOAD_INTERRUPTED", "Upload was interrupted", { cause: err }));
            return null;
          }
          if (truncated) {
            fail(AppError.payloadTooLarge(`Each file must be at most ${Math.floor(maxFileBytes / (1024 * 1024))} MB`, "FILE_TOO_LARGE"));
            return null;
          }
          const { sha256, size, head } = inspector.result();
          if (size === 0) {
            fail(AppError.badRequest("Empty files are not allowed"));
            return null;
          }
          const detected = detectFileType(head);
          if (!detected || !allowed.has(detected.mime)) {
            fail(AppError.unsupportedMediaType(`File type is not allowed. Allowed: ${[...allowed].join(", ")}`, "UNSUPPORTED_FILE_TYPE"));
            return null;
          }
          const storageKey = buildStorageKey(category, detected.ext);
          try {
            await fileStore.save({ storageKey, mimeType: detected.mime, buffer: await fsp.readFile(tempPath), sha256 });
          } catch (err) {
            fail(new AppError(500, "FILE_NOT_STORED", "The file could not be stored", { cause: err }));
            return null;
          }
          storedKeys.add(storageKey);
          await removeQuietly(tempPath);
          tempFiles.delete(tempPath);
          return {
            fieldName: name,
            originalName: sanitizeOriginalName(info.filename),
            storageKey,
            mimeType: detected.mime,
            sizeBytes: size,
            sha256,
          };
        })()
      );
    });

    parser.on("filesLimit", () => fail(AppError.payloadTooLarge(`At most ${maxFiles} files per request`, "TOO_MANY_FILES")));
    parser.on("fieldsLimit", () => fail(AppError.payloadTooLarge("Too many form fields", "TOO_MANY_FIELDS")));
    parser.on("partsLimit", () => fail(AppError.payloadTooLarge("Too many form parts", "TOO_MANY_PARTS")));
    parser.on("error", (err) => {
      fail(new AppError(400, "MALFORMED_MULTIPART", "Malformed multipart request", { cause: err }));
      finish();
    });
    parser.on("close", () => finish());
    req.on("aborted", () => {
      fail(AppError.badRequest("Upload was aborted"));
    });

    req.pipe(parser);
    return undefined;
  };
}

module.exports = { createUploadMiddleware };
