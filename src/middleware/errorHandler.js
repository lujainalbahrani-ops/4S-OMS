"use strict";

const path = require("node:path");
const AppError = require("../utils/AppError");
const logger = require("../utils/logger");

/** 404 for unknown API routes (JSON) and unknown pages (static HTML page). */
function notFound(config) {
  const notFoundPage = path.join(config.paths.publicDir, "404.html");
  return function notFoundHandler(req, res, next) {
    if (req.path.startsWith("/api/") || req.path === "/api") {
      return next(AppError.notFound(`Route ${req.method} ${req.path} not found`));
    }
    if (req.accepts("html")) {
      return res.status(404).sendFile(notFoundPage);
    }
    return next(AppError.notFound());
  };
}

/** Map well-known library errors (body-parser, etc.) to AppError. */
function normalize(err) {
  if (err instanceof AppError) return err;
  if (err && err.isJoi) {
    return AppError.validation(err.details.map((d) => ({ field: d.path.join("."), message: d.message })));
  }
  if (err && err.type === "entity.too.large") return AppError.payloadTooLarge("Request body is too large");
  if (err && err.type === "entity.parse.failed") return AppError.badRequest("Malformed JSON request body");
  if (err && err.type === "charset.unsupported") return AppError.unsupportedMediaType("Unsupported charset");
  if (err && Number.isInteger(err.status) && err.status >= 400 && err.status < 500 && err.expose) {
    return new AppError(err.status, "BAD_REQUEST", err.message);
  }
  return null;
}

/**
 * Central error handler. Standard envelope:
 *   { success: false, code, message, errors?, requestId }
 * 5xx responses never reveal internal details; the stack is logged instead.
 */
// eslint-disable-next-line no-unused-vars -- Express identifies error handlers by arity (4 args).
function errorHandler(err, req, res, next) {
  const known = normalize(err);
  const status = known ? known.status : 500;

  if (status >= 500) {
    logger.error("request_failed", { requestId: req.id, method: req.method, path: req.path, error: err });
  } else {
    logger.debug("request_rejected", { requestId: req.id, status, code: known.code });
  }

  if (res.headersSent) return;

  const body =
    status >= 500
      ? { success: false, code: (known && known.code) || "INTERNAL_ERROR", message: status === 503 && known ? known.message : "Internal server error" }
      : { success: false, code: known.code, message: known.message };
  if (known && known.details && status < 500) body.errors = known.details;
  body.requestId = req.id;
  res.status(status).json(body);
}

module.exports = { notFound, errorHandler };
